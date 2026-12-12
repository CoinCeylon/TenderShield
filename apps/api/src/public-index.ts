// Read model for the public, non-authoritative index. Requests read PostgreSQL only: no chain
// scans, no provider calls, no signing. Every response is parsed against the shared public
// schemas (strict allowlists) before it is sent; anything else fails closed.
import { evaluateReference, auditSummarySchema, tenderDetailSchema, tenderEventsSchema, tenderListSchema, tenderVerificationSchema, type AuditSummary, type EventVerification, type MidnightTxEvidence, type PublicBidSlot, type PublicOutcome, type SourceFreshness, type TenderDetail, type TenderSummary, type VerificationVerdict } from '@tendershield/shared'
import type { z } from 'zod'
import type { Database } from '@tendershield/database'

export const REQUIRED_DEPTH = 10
const PHASES = ['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED', 'NO_AWARD', 'CANCELLED'] as const
const VERDICTS: VerificationVerdict[] = ['VERIFIED', 'PENDING_ANCHOR', 'MISMATCH', 'UNAVAILABLE', 'DUPLICATE']
const EVENTS = ['TENDER_CREATED', 'BID_COMMITTED', 'TENDER_CLOSED', 'TENDER_AWARDED', 'TENDER_NO_AWARD'] as const
export interface Page { limit: number; offset: number }
export interface PublicIndex {
  listTenders(page: Page): Promise<z.infer<typeof tenderListSchema>>
  getTender(contract: string): Promise<TenderDetail | null>
  getEvents(contract: string, page: Page): Promise<z.infer<typeof tenderEventsSchema> | null>
  getVerification(contract: string, page: Page): Promise<z.infer<typeof tenderVerificationSchema> | null>
  getSummary(): Promise<AuditSummary>
}
export interface PublicIndexOptions { staleAfterSeconds: number; anchoringAddress: string | null; now?: () => Date }

export type Run = { id: string; kind: 'RECORDED' | 'LIVE' | 'CACHED'; status: string; sourceMode: string; completedAt: Date | null; startedAt: Date; midnightFinalizedHeight: number | null; cardanoTipHeight: number | null; reason: string | null; summary: unknown }
const iso = (d: Date) => d.toISOString()
const sourceMode = (m: string) => (['fresh', 'verified-cache', 'incremental'].includes(m) ? m : 'recorded') as 'recorded' | 'fresh' | 'verified-cache' | 'incremental'
const cardanoUrl = (tx: string) => `https://preprod.cardanoscan.io/transaction/${tx}`

export function createPrismaPublicIndex(db: Database, options: PublicIndexOptions): PublicIndex {
  const now = options.now ?? (() => new Date())
  async function runs() {
    const [lastCompleted, lastAttempt] = await Promise.all([
      db.verificationRun.findFirst({ where: { status: 'COMPLETED' }, orderBy: [{ completedAt: 'desc' }, { startedAt: 'desc' }] }),
      db.verificationRun.findFirst({ orderBy: [{ startedAt: 'desc' }] }),
    ])
    return { lastCompleted: lastCompleted as Run | null, lastAttempt: lastAttempt as Run | null }
  }
  const freshness = (r: { lastCompleted: Run | null; lastAttempt: Run | null }) => freshnessOf(r, now(), options.staleAfterSeconds)
  async function verdictCounts(contract: string | null, runId: string | null) {
    const counts = Object.fromEntries(VERDICTS.map(v => [v, 0])) as Record<VerificationVerdict, number>
    if (!runId) return counts
    const rows = await db.eventVerification.groupBy({ by: ['verdict'], where: { runId, ...(contract ? { auditEvent: { contract } } : {}) }, _count: { _all: true } })
    for (const r of rows) counts[r.verdict as VerificationVerdict] = r._count._all
    return counts
  }
  type TenderRow = NonNullable<Awaited<ReturnType<typeof db.tender.findUnique>>>
  function lifecycle(t: TenderRow) { return { phase: PHASES[t.phase]!, phaseCode: t.phase, acceptedBids: t.nextIndex, latestActionTx: t.latestActionTx, latestActionHeight: t.latestActionHeight } }
  const outcomeOf = (t: TenderRow) => t.outcome as { evaluated: boolean; outcome: PublicOutcome | null }
  async function summaryOf(t: TenderRow, r: Awaited<ReturnType<typeof runs>>): Promise<TenderSummary> {
    return {
      contract: t.contract, scenario: t.scenario, label: t.label, evidenceClass: t.evidenceClass, lifecycle: lifecycle(t), outcome: outcomeOf(t),
      audit: { events: await db.auditEvent.count({ where: { contract: t.contract } }), counts: await verdictCounts(t.contract, r.lastCompleted?.id ?? null), freshness: freshness(r) },
      observation: { kind: t.observationKind, observedAt: iso(t.observedAt), sourceMode: sourceMode(t.sourceMode) },
    }
  }
  const actionView = (a: { tx: string; actionPosition: number; txPosition: number; blockHeight: number; blockHash: string; operation: string; sequence: number; stateSha256: string }): MidnightTxEvidence => ({
    network: 'midnight-preview', tx: a.tx, actionPosition: a.actionPosition, txPosition: a.txPosition, blockHeight: a.blockHeight, blockHash: a.blockHash, operation: a.operation as MidnightTxEvidence['operation'], sequence: a.sequence, stateSha256: a.stateSha256,
  })

  return {
    async listTenders(page) {
      const [rows, total, r] = await Promise.all([db.tender.findMany({ orderBy: [{ deployHeight: 'asc' }, { contract: 'asc' }], skip: page.offset, take: page.limit }), db.tender.count(), runs()])
      return tenderListSchema.parse({ items: await Promise.all(rows.map(t => summaryOf(t, r))), page: { ...page, total } })
    },
    async getTender(contract) {
      const t = await db.tender.findUnique({ where: { contract } })
      if (!t) return null
      const r = await runs()
      const slots = t.slots as PublicBidSlot[]
      const reference = referenceOutcome(slots)
      const contractOutcome = outcomeOf(t).outcome
      const agrees = contractOutcome === null ? null : sameOutcome(contractOutcome, reference)
      const rules = t.rules as Record<string, string>
      const actions = await db.contractAction.findMany({ where: { contract }, orderBy: { sequence: 'asc' } })
      return tenderDetailSchema.parse({
        ...(await summaryOf(t, r)), deployTx: t.deployTx,
        rules: { tender: t.tenderId, buyer: rules.buyer, budgetCents: rules.budgetCents, submissionEnd: rules.submissionEnd, revealEnd: rules.revealEnd, minExperience: rules.minExperience, minWarranty: rules.minWarranty, rulesDigest: t.rulesDigest },
        registry: t.registry, slots, revealedBids: slots.filter(s => s.revealed).map(s => ({ index: s.index, supplier: s.supplier, amountCents: s.amountCents })),
        reference: { evaluator: 'TenderShield.evaluateReference (bigint, lowest revealed amount, earliest index)', outcome: reference, agreesWithContract: agrees },
        midnightFinalizedHeight: t.midnightFinalizedHeight, actions: actions.map(actionView),
      })
    },
    async getEvents(contract, page) {
      const t = await db.tender.findUnique({ where: { contract } })
      if (!t) return null
      const [rows, total] = await Promise.all([db.auditEvent.findMany({ where: { contract }, orderBy: { sequence: 'asc' }, skip: page.offset, take: page.limit }), db.auditEvent.count({ where: { contract } })])
      const actions = new Map((await db.contractAction.findMany({ where: { contract } })).map(a => [`${a.tx}:${a.actionPosition}`, a]))
      const all = await db.auditEvent.findMany({ where: { contract }, select: { event: true } })
      const n = (e: string) => all.filter(x => x.event === e).length
      const terminal = t.phase === 4 ? 'TENDER_AWARDED' : t.phase === 5 ? 'TENDER_NO_AWARD' : null
      const chainComplete = terminal !== null && n('TENDER_CREATED') === 1 && n('TENDER_CLOSED') === 1 && n(terminal) === 1 && n('BID_COMMITTED') === t.nextIndex
      return tenderEventsSchema.parse({
        contract, evidenceClass: t.evidenceClass, chainComplete, page: { ...page, total },
        items: rows.map(e => ({ key: e.key, sequence: e.sequence, event: e.event, schema: 'TenderShield.audit.v1', digest: e.digest, payload: e.payload, midnight: actionView(actions.get(`${e.sourceTx}:${e.sourceActionPosition}`)!) })),
      })
    },
    async getVerification(contract, page) {
      const t = await db.tender.findUnique({ where: { contract } })
      if (!t) return null
      const r = await runs()
      const [events, total] = await Promise.all([db.auditEvent.findMany({ where: { contract }, orderBy: { sequence: 'asc' }, skip: page.offset, take: page.limit, include: { anchors: true } }), db.auditEvent.count({ where: { contract } })])
      const results = r.lastCompleted ? new Map((await db.eventVerification.findMany({ where: { runId: r.lastCompleted.id, key: { in: events.map(e => e.key) } } })).map(v => [v.key, v])) : new Map()
      const coordination = await db.anchorCoordination.findMany({ where: { key: { in: events.map(e => e.key) } } })
      const run = r.lastCompleted
      const items: EventVerification[] = events.map(e => {
        // Coverage is the existence of this event's own result in the selected (latest completed) run, nothing else.
        const v = results.get(e.key)
        const covered = v !== undefined
        const shown = v ? e.anchors.filter(a => v.anchorTxs.includes(a.txHash)) : e.anchors
        return {
          key: e.key, event: e.event as EventVerification['event'], sequence: e.sequence, expectedDigest: e.digest, requiredDepth: REQUIRED_DEPTH,
          // Without a result nothing is claimed: the placeholder verdict is UNAVAILABLE, never verified, not-found or empty-valid.
          verdict: (v?.verdict as VerificationVerdict | undefined) ?? 'UNAVAILABLE',
          detail: v?.detail ?? (run ? 'not covered by the last completed verification run' : 'no completed verification run recorded for this event'),
          covered,
          anchors: shown.map(a => ({ network: 'cardano-preprod' as const, tx: a.txHash, blockHeight: a.blockHeight, blockHash: a.blockHash, feeLovelace: a.feeLovelace, label: 65536 as const, metadata: a.metadata as Record<string, string>, observedDepth: a.observedDepth, observedAt: iso(a.lastObservedAt), explorerUrl: cardanoUrl(a.txHash) })),
          // A run's time is reported only for events that run actually covered.
          observation: covered && run?.completedAt ? { kind: run.kind, observedAt: iso(run.completedAt), sourceMode: sourceMode(run.sourceMode) } : { kind: t.observationKind, observedAt: iso(t.observedAt), sourceMode: sourceMode(t.sourceMode) },
        }
      })
      return tenderVerificationSchema.parse({
        contract, evidenceClass: t.evidenceClass, freshness: freshness(r), items, page: { ...page, total },
        coordination: Object.fromEntries(coordination.map(c => {
          const inclusion = c.inclusion as { txHash?: string } | null
          return [c.key, { status: c.status, attempts: (c.attempts as unknown[]).length, anchorTx: inclusion?.txHash ?? null, updatedAt: iso(c.updatedAt) }]
        })),
      })
    },
    async getSummary() {
      const r = await runs()
      const [tenders, events, anchors] = await Promise.all([db.tender.findMany({ select: { evidenceClass: true, phase: true, slots: true, outcome: true } }), db.auditEvent.groupBy({ by: ['event'], _count: { _all: true } }), db.cardanoAnchor.findMany({ select: { txHash: true, classification: true, eventKey: true } })])
      const byClass = { RECORDED_DEMONSTRATION: 0, LIVE: 0 }, byPhase = Object.fromEntries(PHASES.map(p => [p, 0])) as Record<typeof PHASES[number], number>
      let agree: boolean | null = null
      for (const t of tenders) {
        byClass[t.evidenceClass]++; byPhase[PHASES[t.phase]!]++
        const o = (t.outcome as { outcome: PublicOutcome | null }).outcome
        if (o) agree = (agree ?? true) && sameOutcome(o, referenceOutcome(t.slots as PublicBidSlot[]))
      }
      const byType = Object.fromEntries(EVENTS.map(e => [e, 0])) as Record<typeof EVENTS[number], number>
      for (const e of events) byType[e.event as typeof EVENTS[number]] = e._count._all
      const summary = (r.lastCompleted?.summary ?? {}) as { unexpectedAnchors?: string[] }
      const providers = providerStatus(r)
      return auditSummarySchema.parse({
        tenders: { total: tenders.length, byEvidenceClass: byClass, byPhase },
        events: { total: Object.values(byType).reduce((a, b) => a + b, 0), byType },
        verification: { counts: await verdictCounts(null, r.lastCompleted?.id ?? null), requiredDepth: REQUIRED_DEPTH, outcomesAgree: agree },
        anchors: { total: anchors.length, unexpected: (summary.unexpectedAnchors ?? []).filter(h => /^[0-9a-f]{64}$/.test(h)), malformed: anchors.filter(a => a.classification === 'malformed').map(a => a.txHash), m01Feasibility: anchors.filter(a => a.classification === 'm01-feasibility').map(a => a.txHash), anchoringAddress: options.anchoringAddress },
        freshness: freshness(r), providers,
        trust: { authoritative: 'midnight-preview', cardano: 'evidence-digest-anchors-not-proof-verification', depthIsFinality: false, exceptions: ['EX-01', 'EX-02'] },
      })
    },
  }
}

/**
 * Freshness of the served verdicts. A failed latest attempt is UNAVAILABLE even if an earlier run verified;
 * a recorded snapshot run is RECORDED, never FRESH; earlier results stay visible only with their own timestamps.
 */
export function freshnessOf(r: { lastCompleted: Run | null; lastAttempt: Run | null }, at: Date, staleAfterSeconds: number): SourceFreshness {
  const { lastCompleted: c, lastAttempt: a } = r
  let status: SourceFreshness['status'] = 'NEVER_VERIFIED'
  if (a && a.status !== 'COMPLETED') status = 'UNAVAILABLE'
  else if (c?.completedAt) status = c.kind === 'RECORDED' ? 'RECORDED' : at.getTime() - c.completedAt.getTime() > staleAfterSeconds * 1000 ? 'STALE' : 'FRESH'
  return {
    status, lastSuccessfulAt: c?.completedAt ? iso(c.completedAt) : null, lastSuccessfulKind: c?.kind ?? null,
    lastAttemptAt: a ? iso(a.completedAt ?? a.startedAt) : null, lastAttemptStatus: (a?.status as SourceFreshness['lastAttemptStatus']) ?? null,
    staleAfterSeconds, midnightFinalizedHeight: c?.midnightFinalizedHeight ?? null, cardanoTipHeight: c?.cardanoTipHeight ?? null,
  }
}

/** Informational reference evaluation over public revealed slots (bigint, earliest index on ties). */
export function referenceOutcome(slots: readonly PublicBidSlot[]): PublicOutcome {
  const ref = evaluateReference(slots.map(s => ({ supplier: s.supplier, index: BigInt(s.index), amount: s.revealed && s.amountCents ? BigInt(s.amountCents) : 0n, revealed: s.revealed })))
  return ref.present ? { present: true, supplier: ref.supplier, index: Number(ref.index), amountCents: ref.amount.toString() } : { present: false }
}
function sameOutcome(a: PublicOutcome, b: PublicOutcome): boolean {
  if (!a.present || !b.present) return a.present === b.present
  return a.supplier === b.supplier && a.index === b.index && a.amountCents === b.amountCents
}

function providerStatus(r: { lastAttempt: Run | null }) {
  const a = r.lastAttempt, at = a ? (a.completedAt ?? a.startedAt).toISOString() : null
  const midnightDown = a?.status === 'UNAVAILABLE' && (a.reason ?? '').startsWith('Midnight source')
  const cardanoDown = a?.status === 'UNAVAILABLE' && !midnightDown
  const live = a && a.kind !== 'RECORDED'
  const state = (down: boolean) => !live ? 'UNKNOWN' : down ? 'UNAVAILABLE' : 'AVAILABLE'
  const detail = (down: boolean) => down ? (a?.reason ?? null)?.slice(0, 200) ?? null : null
  return [
    { provider: 'midnight-indexer', status: state(midnightDown), checkedAt: live ? at : null, detail: detail(midnightDown) },
    { provider: 'midnight-node', status: state(midnightDown), checkedAt: live ? at : null, detail: detail(midnightDown) },
    { provider: 'cardano-koios', status: state(cardanoDown), checkedAt: live ? at : null, detail: detail(cardanoDown) },
  ]
}
