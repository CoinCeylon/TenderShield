// Public verification service (reuses the M03 auditor). Inputs are audit payloads rebuilt from
// freshly retrieved, verified Midnight evidence; outputs are persisted as a VerificationRun.
// A provider failure is recorded as UNAVAILABLE and never replaces the last completed results;
// it is never reported as verified, not found or empty-valid. Depth is observed, not finality.
import { randomUUID } from 'node:crypto'
import { indexAnchors, verifyEvent, type EventVerdict } from '@tendershield/cardano-feasibility/audit/auditor'
import { CONFIRMATION_DEPTH, ProviderUnavailable, type Destination } from '@tendershield/cardano-feasibility/audit/coordinator'
import { parseMetadata } from '@tendershield/cardano-feasibility/audit/metadata'
import type { BuiltPayload } from '@tendershield/cardano-feasibility/audit/schema'
import { Prisma, type Database } from '@tendershield/database'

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
  depth?: number
  now?: () => Date
}
export interface VerificationOutcome { runId: string; status: 'COMPLETED' | 'UNAVAILABLE' | 'FAILED'; counts: Record<string, number>; reason?: string; indexDrift: string[]; unexpectedAnchors: string[] }

export async function runVerification(db: Database, input: VerificationInput): Promise<VerificationOutcome> {
  const now = input.now ?? (() => new Date()), startedAt = now(), id = `${input.kind.toLowerCase()}-${randomUUID()}`
  const depth = input.depth ?? CONFIRMATION_DEPTH
  const base = { id, kind: input.kind, sourceMode: input.sourceMode, startedAt, midnightFinalizedHeight: input.midnightFinalizedHeight, requiredDepth: depth }
  // 1. Index drift: every indexed event must be re-derived with the same digest from the source.
  const indexed = await db.auditEvent.findMany({ select: { key: true, digest: true } })
  const fromSource = new Map(input.events.map(e => [e.key, e]))
  const drift = indexed.filter(e => fromSource.get(e.key)?.digest !== e.digest).map(e => e.key)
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
      verdicts.push(drift.includes(e.key) ? { ...v, verdict: 'MISMATCH', detail: `indexed digest differs from source-derived digest; ${v.detail}` } : v)
    }
    for (const key of drift.filter(k => !fromSource.has(k))) {
      const ev = await db.auditEvent.findUniqueOrThrow({ where: { key } })
      verdicts.push({ key, event: ev.event, contract: ev.contract, midnightTx: ev.sourceTx, expectedDigest: ev.digest, verdict: 'MISMATCH', detail: 'indexed event is not re-derivable from current source evidence' })
    }
    const observedAt = now()
    const unexpected = [...index.byKey.keys()].filter(k => !fromSource.has(k)).flatMap(k => index.byKey.get(k)!.map(a => a.hash))
    const anchors = await observeAnchors(input.destination, history, tip.height)
    const counts = verdicts.reduce<Record<string, number>>((m, v) => ({ ...m, [v.verdict]: (m[v.verdict] ?? 0) + 1 }), {})
    const status = verdicts.some(v => v.verdict === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'COMPLETED'
    await db.$transaction(async tx => {
      for (const a of anchors) {
        const eventKey = a.classification === 'audit-v1' && a.key && indexed.some(i => i.key === a.key) ? a.key : null
        const known = await tx.cardanoAnchor.findUnique({ where: { txHash: a.hash } })
        if (known) await tx.cardanoAnchor.update({ where: { txHash: a.hash }, data: { observedDepth: a.depth, lastObservedAt: observedAt, observationKind: input.kind } })
        else if (a.blockHash) await tx.cardanoAnchor.create({ data: { txHash: a.hash, classification: a.classification, eventKey, blockHeight: a.blockHeight!, blockHash: a.blockHash, feeLovelace: a.fee!, metadata: a.metadata as Prisma.InputJsonValue, observedDepth: a.depth, observationKind: input.kind, firstObservedAt: observedAt, lastObservedAt: observedAt } })
      }
      await tx.verificationRun.create({ data: { ...base, status, completedAt: observedAt, cardanoTipHeight: tip.height, summary: { counts, unindexed, indexDrift: drift, unexpectedAnchors: unexpected, malformed: index.malformed, m01: index.m01, sourceChecks: input.sourceChecks ?? null } as Prisma.InputJsonValue } })
      const known = new Set(indexed.map(i => i.key))
      await tx.eventVerification.createMany({ data: verdicts.filter(v => known.has(v.key)).map(v => ({ runId: id, key: v.key, verdict: v.verdict, detail: v.detail.slice(0, 300), anchorTxs: (index.byKey.get(v.key) ?? []).map(a => a.hash), depth: v.cardano?.depth ?? null, observedAt })) })
    })
    return { runId: id, status, counts, indexDrift: drift, unexpectedAnchors: unexpected }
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
