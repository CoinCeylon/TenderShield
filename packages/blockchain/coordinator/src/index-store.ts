// Idempotent, transactional writer for the non-authoritative public index. Immutable public
// facts (actions, events, digests, anchors' blocks) are inserted once; repeated imports with
// identical data change nothing, and conflicting data is refused (never silently overwritten).
// Observation fields (observedAt, depth, finalized height) are refreshed explicitly.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { rulesDigest } from '@tendershield/cardano-feasibility/audit/schema'
import { Prisma, type Database } from '@tendershield/database'
import { validateSnapshot, type PublicIndexSnapshot, type SnapshotAnchor, type ValidatedTender } from './snapshot.js'

export const MIDNIGHT_CURSOR = { network: 'midnight-preview', scope: 'procurement' } as const
export class IndexConflict extends Error {}
export class CanonicalMismatch extends Error {}
type Tx = Prisma.TransactionClient
type Kind = 'RECORDED' | 'LIVE' | 'CACHED'
const json = (v: unknown) => v as Prisma.InputJsonValue

export interface ImportOptions { evidenceClass: 'RECORDED_DEMONSTRATION' | 'LIVE'; observationKind: Kind }
export interface ImportResult { tenders: { created: number; unchanged: number; refreshed: number }; actions: { created: number; unchanged: number }; events: { created: number; unchanged: number }; anchors: { created: number; refreshed: number }; verificationRun: { id: string; created: boolean } | null }

/** Validate and import a snapshot. Safe to repeat and to resume after a crash (single transaction). */
export async function importSnapshot(db: Database, snapshot: PublicIndexSnapshot, options: ImportOptions): Promise<ImportResult> {
  const { tenders } = validateSnapshot(snapshot)
  for (const t of tenders) assert.equal(rulesDigest(t.tender.tenderId, t.tender.rules, t.tender.registry), t.tender.rulesDigest, 'rulesDigest does not match public rules/registry')
  const observedAt = new Date(snapshot.recordedAt)
  const result: ImportResult = { tenders: { created: 0, unchanged: 0, refreshed: 0 }, actions: { created: 0, unchanged: 0 }, events: { created: 0, unchanged: 0 }, anchors: { created: 0, refreshed: 0 }, verificationRun: null }
  await db.$transaction(async tx => {
    await assertCursor(tx, snapshot)
    for (const t of tenders) await upsertTender(tx, t, snapshot, options, observedAt, result)
    for (const a of snapshot.anchors) await upsertAnchor(tx, a, options.observationKind, observedAt, result)
    if (snapshot.verification) result.verificationRun = await recordSnapshotVerification(tx, snapshot, options.observationKind)
    const latest = tenders.map(t => t.tender.actions.at(-1)!).sort((a, b) => b.blockHeight - a.blockHeight)[0]
    if (latest) await advanceCursor(tx, latest.blockHeight, latest.blockHash)
  }, { timeout: 60000, maxWait: 10000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
  return result
}

async function upsertTender(tx: Tx, v: ValidatedTender, s: PublicIndexSnapshot, o: ImportOptions, observedAt: Date, r: ImportResult) {
  const t = v.tender
  const existing = await tx.tender.findUnique({ where: { contract: t.contract } })
  const immutable = { scenario: t.scenario, deployTx: t.deployTx, deployHeight: t.deployHeight, tenderId: t.tenderId, rulesDigest: t.rulesDigest, registryCount: t.registryCount }
  const state = { phase: t.phase, nextIndex: t.nextIndex, slots: json(t.slots), outcome: json({ evaluated: t.outcome !== null, outcome: t.outcome }), latestActionTx: t.latestActionTx, latestActionHeight: t.latestActionHeight }
  const observation = { midnightFinalizedHeight: s.midnight.finalizedHeight, observationKind: o.observationKind, sourceMode: s.sourceMode, observedAt }
  if (!existing) {
    await tx.tender.create({ data: { contract: t.contract, label: t.label, evidenceClass: o.evidenceClass, ...immutable, rules: json(t.rules), registry: json(t.registry), ...state, ...observation } })
    r.tenders.created++
  } else {
    for (const [k, val] of Object.entries(immutable)) if ((existing as Record<string, unknown>)[k] !== val) throw new IndexConflict(`tender ${t.contract} ${k} differs from indexed value`)
    if (!same(existing.rules, t.rules) || !same(existing.registry, t.registry)) throw new IndexConflict(`tender ${t.contract} sealed rules/registry differ from indexed value`)
    if (existing.latestActionHeight > t.latestActionHeight) throw new IndexConflict(`tender ${t.contract} observation is older than the indexed state`)
    // Never let an older observation replace a newer one; equal-height observations refresh timestamps only.
    const newer = observedAt > existing.observedAt
    const changedState = existing.latestActionTx !== t.latestActionTx || !same(existing.slots, t.slots) || existing.phase !== t.phase
    if (changedState || newer) { await tx.tender.update({ where: { contract: t.contract }, data: { ...state, ...(newer ? observation : {}) } }); r.tenders.refreshed++ } else r.tenders.unchanged++
  }
  for (const a of t.actions) {
    const found = await tx.contractAction.findUnique({ where: { tx_actionPosition: { tx: a.tx, actionPosition: a.actionPosition } } })
    const data = { contract: t.contract, sequence: a.sequence, txPosition: a.txPosition, blockHeight: a.blockHeight, blockHash: a.blockHash, kind: a.kind, entryPoint: a.entryPoint, operation: a.operation, stateSha256: a.stateSha256, status: a.status, rawVerified: a.rawVerified, stateBound: a.stateBound }
    if (!found) { await tx.contractAction.create({ data: { tx: a.tx, actionPosition: a.actionPosition, ...data, observedAt } }); r.actions.created++; continue }
    for (const [k, val] of Object.entries(data)) if ((found as Record<string, unknown>)[k] !== val) {
      if (k === 'blockHash') throw new CanonicalMismatch(`action ${a.tx}:${a.actionPosition} indexed in block ${found.blockHash}, now observed in ${a.blockHash}`)
      throw new IndexConflict(`action ${a.tx}:${a.actionPosition} ${k} differs from indexed value`)
    }
    r.actions.unchanged++
  }
  for (const e of v.events) {
    const found = await tx.auditEvent.findUnique({ where: { key: e.key } })
    if (!found) {
      await tx.auditEvent.create({ data: { key: e.key, contract: t.contract, sequence: e.sequence, event: e.event, sourceTx: e.sourceTx, sourceActionPosition: e.sourceActionPosition, sourceBlockHeight: e.sourceBlockHeight, digest: e.digest, payload: json(e.payload), evidence: json(e.evidence) } })
      r.events.created++; continue
    }
    if (found.digest !== e.digest || found.contract !== t.contract || found.sequence !== e.sequence || found.sourceTx !== e.sourceTx) throw new IndexConflict(`event ${e.key} differs from indexed value (digest/sequence/source)`)
    r.events.unchanged++
  }
}

async function upsertAnchor(tx: Tx, a: SnapshotAnchor, kind: Kind, observedAt: Date, r: ImportResult) {
  const found = await tx.cardanoAnchor.findUnique({ where: { txHash: a.txHash } })
  if (!found) {
    await tx.cardanoAnchor.create({ data: { txHash: a.txHash, classification: a.classification, eventKey: a.eventKey, blockHeight: a.blockHeight, blockHash: a.blockHash, feeLovelace: a.feeLovelace, metadata: json(a.metadata), observedDepth: a.observedDepth, observationKind: kind, firstObservedAt: observedAt, lastObservedAt: observedAt } })
    r.anchors.created++; return
  }
  if (found.classification !== a.classification || found.eventKey !== a.eventKey || found.feeLovelace !== a.feeLovelace || !same(found.metadata, a.metadata)) throw new IndexConflict(`anchor ${a.txHash} differs from indexed value`)
  if (found.blockHash !== a.blockHash || found.blockHeight !== a.blockHeight) throw new CanonicalMismatch(`anchor ${a.txHash} moved from block ${found.blockHash} to ${a.blockHash}`)
  if (observedAt > found.lastObservedAt) { await tx.cardanoAnchor.update({ where: { txHash: a.txHash }, data: { observedDepth: a.observedDepth, lastObservedAt: observedAt, observationKind: kind } }); r.anchors.refreshed++ }
}

/** Deterministic run id: re-importing the same recorded verification never duplicates it. */
async function recordSnapshotVerification(tx: Tx, s: PublicIndexSnapshot, kind: Kind) {
  const v = s.verification!
  const id = `${kind.toLowerCase()}-${createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32)}`
  if (await tx.verificationRun.findUnique({ where: { id } })) return { id, created: false }
  const counts = v.results.reduce<Record<string, number>>((m, x) => ({ ...m, [x.verdict]: (m[x.verdict] ?? 0) + 1 }), {})
  const allVerified = v.results.every(x => x.verdict === 'VERIFIED')
  await tx.verificationRun.create({ data: { id, kind, status: v.results.some(x => x.verdict === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'COMPLETED', sourceMode: v.sourceMode, startedAt: new Date(v.observedAt), completedAt: new Date(v.observedAt), midnightFinalizedHeight: v.midnightFinalizedHeight, cardanoTipHeight: v.cardanoTipHeight, requiredDepth: v.requiredDepth, summary: json({ counts, allVerified, events: v.results.length, unexpectedAnchors: v.unexpectedAnchors }) } })
  await tx.eventVerification.createMany({ data: v.results.map(x => ({ runId: id, key: x.key, verdict: x.verdict, detail: x.detail.slice(0, 300), anchorTxs: x.anchorTxs, depth: x.depth, observedAt: new Date(v.observedAt) })) })
  return { id, created: true }
}

async function assertCursor(tx: Tx, s: PublicIndexSnapshot) {
  const cursor = await tx.indexerCursor.findUnique({ where: { network_scope: MIDNIGHT_CURSOR } })
  if (!cursor) return
  // A known action at the cursor height must still be in the same block.
  const atCursor = s.tenders.flatMap(t => t.actions).find(a => a.blockHeight === cursor.height)
  if (atCursor && atCursor.blockHash !== cursor.blockHash) throw new CanonicalMismatch(`cursor block ${cursor.height} was ${cursor.blockHash}, snapshot has ${atCursor.blockHash}`)
}
/** Forward-only cursor. */
export async function advanceCursor(tx: Tx, height: number, blockHash: string) {
  const cursor = await tx.indexerCursor.findUnique({ where: { network_scope: MIDNIGHT_CURSOR } })
  if (cursor && cursor.height > height) return cursor
  if (cursor && cursor.height === height && cursor.blockHash !== blockHash) throw new CanonicalMismatch(`cursor block ${height} hash changed`)
  return tx.indexerCursor.upsert({ where: { network_scope: MIDNIGHT_CURSOR }, create: { ...MIDNIGHT_CURSOR, height, blockHash }, update: { height, blockHash } })
}

/** Canonical re-check of every indexed action block against node observations (height -> canonical hash). */
export async function recheckCanonical(db: Database, canonical: Map<number, string | null>) {
  const actions = await db.contractAction.findMany({ select: { tx: true, actionPosition: true, blockHeight: true, blockHash: true } })
  const mismatches = actions.filter(a => canonical.has(a.blockHeight) && canonical.get(a.blockHeight) !== a.blockHash)
  return { checked: actions.filter(a => canonical.has(a.blockHeight)).length, mismatches }
}

function same(a: unknown, b: unknown) { return stable(a) === stable(b) }
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v)
}
