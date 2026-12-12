// Public verification service (reuses the M03 auditor). Inputs are audit payloads rebuilt from
// freshly retrieved, verified Midnight evidence; outputs are persisted as a VerificationRun.
// A provider failure is recorded as UNAVAILABLE and never replaces the last completed results;
// it is never reported as verified, not found or empty-valid. Depth is observed, not finality.
import { randomUUID } from 'node:crypto'
import { anchorStates, indexAnchors, verifyEvent, type AnchorStates, type EventVerdict } from '@tendershield/cardano-feasibility/audit/auditor'
import { CONFIRMATION_DEPTH, ProviderUnavailable, type Destination } from '@tendershield/cardano-feasibility/audit/coordinator'
import { parseMetadata } from '@tendershield/cardano-feasibility/audit/metadata'
import { buildPayload, rulesDigest, type BuiltPayload, type SourceEvidence } from '@tendershield/cardano-feasibility/audit/schema'
import { Prisma, type Database } from '@tendershield/database'
import { tenderBindingProblems, type BoundTenderFields } from './snapshot.js'

export interface VerificationInput {
  /** Payloads rebuilt from freshly verified Midnight evidence (never from the database). */
  events: BuiltPayload[]
  destination: Destination
  anchoringAddress: string
  kind: 'LIVE' | 'CACHED'
  sourceMode: 'fresh' | 'verified-cache' | 'incremental'
  midnightFinalizedHeight: number
  /** Optional: chain-completeness / outcome agreement observed by the source adapter. */
  sourceChecks?: { chainsComplete: boolean; outcomesAgree: boolean }
  /** Optional: freshly verified source actions, to compare indexed block and state hashes. */
  sourceActions?: SourceAction[]
  depth?: number
  now?: () => Date
}
export interface VerificationOutcome { runId: string; status: 'COMPLETED' | 'UNAVAILABLE' | 'FAILED'; counts: Record<string, number>; reason?: string; indexDrift: string[]; unexpectedAnchors: string[]; anchorStates?: AnchorStates }

export interface SourceAction { contract: string; tx: string; actionPosition: number; blockHash: string; stateSha256: string }

/**
 * Offline integrity of the index itself (PostgreSQL is not trusted): every stored event must rebuild from its
 * stored evidence to the stored payload, digest and key; every tender's served fields must be bound to that
 * evidence; and (when source actions are given) indexed block/state hashes must equal the source.
 * Returns event key -> problem. Any problem is reported as MISMATCH, never preferred over the chain.
 */
export async function indexIntegrity(db: Database, sourceActions?: SourceAction[]): Promise<Map<string, string>> {
  const problems = new Map<string, string>()
  const tenders = await db.tender.findMany({ include: { events: { orderBy: { sequence: 'asc' } }, actions: true } })
  for (const t of tenders) {
    const flag = (detail: string) => { for (const e of t.events) if (!problems.has(e.key)) problems.set(e.key, detail.slice(0, 200)) }
    for (const e of t.events) {
      try {
        const b = buildPayload(e.evidence as unknown as SourceEvidence)
        if (b.key !== e.key || b.digest !== e.digest || b.contract !== t.contract || stableJson(b.payload) !== stableJson(e.payload)) problems.set(e.key, 'indexed event payload or digest is not re-derivable from its stored evidence')
      } catch { problems.set(e.key, 'indexed event evidence is malformed') }
    }
    const fields = { tenderId: t.tenderId, rules: t.rules, registry: t.registry, phase: t.phase, nextIndex: t.nextIndex, slots: t.slots, outcome: (t.outcome as { outcome: unknown }).outcome, latestActionTx: t.latestActionTx } as unknown as BoundTenderFields
    let bound: string[]
    try { bound = tenderBindingProblems(fields, t.events.map(e => e.evidence as unknown as SourceEvidence)); if (rulesDigest(t.tenderId, fields.rules, fields.registry) !== t.rulesDigest) bound.push('rulesDigest differs') }
    catch { bound = ['tender fields are malformed'] }
    if (bound.length) flag(`indexed tender state is not bound to its audit evidence: ${bound.join('; ')}`)
    const source = sourceActions?.filter(a => a.contract === t.contract) ?? []
    if (source.length) {
      const same = source.length === t.actions.length && t.actions.every(a => source.some(x => x.tx === a.tx && x.actionPosition === a.actionPosition && x.blockHash === a.blockHash && x.stateSha256 === a.stateSha256))
      if (!same) flag('indexed Midnight actions (block or state hash) differ from source')
    }
  }
  return problems
}
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v)
}

export async function runVerification(db: Database, input: VerificationInput): Promise<VerificationOutcome> {
  const now = input.now ?? (() => new Date()), startedAt = now(), id = `${input.kind.toLowerCase()}-${randomUUID()}`
  const depth = input.depth ?? CONFIRMATION_DEPTH
  const base = { id, kind: input.kind, sourceMode: input.sourceMode, startedAt, midnightFinalizedHeight: input.midnightFinalizedHeight, requiredDepth: depth }
  // 1. Index drift: every indexed event must be re-derived with the same digest from the source.
  const indexed = await db.auditEvent.findMany({ select: { key: true, digest: true } })
  const fromSource = new Map(input.events.map(e => [e.key, e]))
  const driftDetail = new Map(indexed.filter(e => fromSource.get(e.key)?.digest !== e.digest).map(e => [e.key, fromSource.has(e.key) ? 'indexed digest differs from source-derived digest' : 'indexed event is not re-derivable from current source evidence']))
  for (const [key, detail] of await indexIntegrity(db, input.sourceActions)) if (!driftDetail.has(key)) driftDetail.set(key, detail)
  const drift = [...driftDetail.keys()]
  const unindexed = input.events.filter(e => !indexed.some(i => i.key === e.key)).map(e => e.key)
  try {
    const identity = await input.destination.identity()
    if (identity.network !== 'preprod' || identity.magic !== '1') throw new Error('Cardano destination is not Preprod')
    const tip = await input.destination.tip()
    const history = await input.destination.anchorHistory(input.anchoringAddress)
    const index = indexAnchors(history)
    const verdicts: (EventVerdict & { key: string })[] = []
    for (const e of input.events) {
      const v = await verifyEvent(e, index, input.destination, tip.height, depth)
      verdicts.push(driftDetail.has(e.key) ? { ...v, verdict: 'MISMATCH', detail: `${driftDetail.get(e.key)}; ${v.detail}` } : v)
    }
    for (const key of drift.filter(k => !fromSource.has(k))) {
      const ev = await db.auditEvent.findUniqueOrThrow({ where: { key } })
      verdicts.push({ key, event: ev.event, contract: ev.contract, midnightTx: ev.sourceTx, expectedDigest: ev.digest, verdict: 'MISMATCH', detail: driftDetail.get(key)! })
    }
    const observedAt = now()
    const unexpected = [...index.byKey.keys()].filter(k => !fromSource.has(k)).flatMap(k => index.byKey.get(k)!.map(a => a.hash))
    const anchors = await observeAnchors(input.destination, history, tip.height)
    const counts = verdicts.reduce<Record<string, number>>((m, v) => ({ ...m, [v.verdict]: (m[v.verdict] ?? 0) + 1 }), {})
    // M06-C2: missing anchors are distinguished from pending, invalid (MISMATCH) and conflicting (DUPLICATE) ones.
    const states = anchorStates(verdicts, index)
    const status = verdicts.some(v => v.verdict === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'COMPLETED'
    await db.$transaction(async tx => {
      for (const a of anchors) {
        const eventKey = a.classification === 'audit-v1' && a.key && indexed.some(i => i.key === a.key) ? a.key : null
        const known = await tx.cardanoAnchor.findUnique({ where: { txHash: a.hash } })
        if (known) await tx.cardanoAnchor.update({ where: { txHash: a.hash }, data: { observedDepth: a.depth, lastObservedAt: observedAt, observationKind: input.kind } })
        else if (a.blockHash) await tx.cardanoAnchor.create({ data: { txHash: a.hash, classification: a.classification, eventKey, blockHeight: a.blockHeight!, blockHash: a.blockHash, feeLovelace: a.fee!, metadata: a.metadata as Prisma.InputJsonValue, observedDepth: a.depth, observationKind: input.kind, firstObservedAt: observedAt, lastObservedAt: observedAt } })
      }
      await tx.verificationRun.create({ data: { ...base, status, completedAt: observedAt, cardanoTipHeight: tip.height, summary: { counts, anchorStates: { ...states } as Record<string, string[]>, unindexed, indexDrift: drift, unexpectedAnchors: unexpected, malformed: index.malformed, m01: index.m01, sourceChecks: input.sourceChecks ?? null } as Prisma.InputJsonValue } })
      const known = new Set(indexed.map(i => i.key))
      await tx.eventVerification.createMany({ data: verdicts.filter(v => known.has(v.key)).map(v => ({ runId: id, key: v.key, verdict: v.verdict, detail: v.detail.slice(0, 300), anchorTxs: (index.byKey.get(v.key) ?? []).map(a => a.hash), depth: v.cardano?.depth ?? null, observedAt })) })
    })
    return { runId: id, status, counts, indexDrift: drift, unexpectedAnchors: unexpected, anchorStates: states }
  } catch (error) {
    const unavailable = error instanceof ProviderUnavailable
    const reason = (unavailable ? 'Cardano provider unavailable: ' : 'verification failed: ') + String((error as Error).message).slice(0, 160)
    await db.verificationRun.create({ data: { ...base, status: unavailable ? 'UNAVAILABLE' : 'FAILED', completedAt: now(), summary: { indexDrift: drift, unindexed } as Prisma.InputJsonValue, reason } })
    if (!unavailable) throw error
    return { runId: id, status: 'UNAVAILABLE', counts: {}, reason, indexDrift: drift, unexpectedAnchors: [] }
  }
}

/** Record a Midnight-source outage as an UNAVAILABLE run (no verdicts; previous results remain current). */
export async function recordSourceUnavailable(db: Database, input: { kind: 'LIVE' | 'CACHED'; sourceMode: string; reason: string; now?: Date }) {
  const at = input.now ?? new Date()
  await db.verificationRun.create({ data: { id: `${input.kind.toLowerCase()}-${randomUUID()}`, kind: input.kind, status: 'UNAVAILABLE', sourceMode: input.sourceMode, startedAt: at, completedAt: at, requiredDepth: CONFIRMATION_DEPTH, summary: {}, reason: `Midnight source unavailable: ${input.reason.slice(0, 160)}` } })
}

async function observeAnchors(destination: Destination, history: { hash: string; metadata: unknown }[], tipHeight: number) {
  const out: { hash: string; classification: 'audit-v1' | 'm01-feasibility' | 'malformed'; key: string | null; metadata: unknown; blockHeight?: number; blockHash?: string; fee?: string; depth: number | null }[] = []
  for (const a of history) {
    let classification: 'audit-v1' | 'm01-feasibility' | 'malformed' = 'malformed', key: string | null = null
    try { const p = parseMetadata(a.metadata); classification = p.kind; key = p.kind === 'audit-v1' ? p.key : null } catch { /* malformed */ }
    const tx = await destination.transaction(a.hash)
    out.push({ hash: a.hash, classification, key, metadata: a.metadata, ...(tx ? { blockHeight: tx.blockHeight, blockHash: tx.blockHash, fee: tx.fee } : {}), depth: tx ? tipHeight - tx.blockHeight : null })
  }
  return out
}
