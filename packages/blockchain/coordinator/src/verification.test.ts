// Verification service over the indexed data with a fake Cardano provider built from the
// recorded public observations (deterministic; no network). Provider failures never read as verified.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildPayload } from '@tendershield/cardano-feasibility/audit/schema'
import { ProviderUnavailable, type Destination } from '@tendershield/cardano-feasibility/audit/coordinator'
import { importSnapshot } from './index-store.js'
import { recordSourceUnavailable, runVerification } from './verification.js'
import { assertIsolated, createIsolatedDatabase, type IsolatedDatabase } from './test-support.js'
import type { PublicIndexSnapshot } from './snapshot.js'

const snapshot = JSON.parse(readFileSync(new URL('../evidence/recorded-snapshot.v1.json', import.meta.url), 'utf8')) as PublicIndexSnapshot
const events = snapshot.tenders.flatMap(t => t.events.map(buildPayload))
function recordedCardano(extra: { hash: string; metadata: unknown }[] = [], outage = false): Destination {
  const byHash = new Map(snapshot.anchors.map(a => [a.txHash, a]))
  const fail = () => { if (outage) throw new ProviderUnavailable('Koios HTTP 403 (reason not stated by provider)') }
  return {
    identity: async () => { fail(); return { network: 'preprod', magic: '1' } },
    tip: async () => { fail(); return { height: snapshot.cardano.tipHeight, slot: 0, hash: 'h' } },
    parameters: async () => { throw new Error('not used') },
    transaction: async hash => { fail(); const a = byHash.get(hash); return a ? { hash, blockHeight: a.blockHeight, blockHash: a.blockHash, fee: a.feeLovelace, metadata: a.metadata } : null },
    blockHashAt: async h => { fail(); return snapshot.anchors.find(a => a.blockHeight === h)?.blockHash ?? null },
    anchorHistory: async () => { fail(); return [...snapshot.anchors.map(a => ({ hash: a.txHash, metadata: a.metadata })), ...extra] },
    isUnspent: async () => true,
    submit: async () => { throw new Error('verification must never submit') },
  }
}
const input = (destination: Destination) => ({ events, destination, anchoringAddress: snapshot.cardano.anchoringAddress, kind: 'LIVE' as const, sourceMode: 'fresh' as const, midnightFinalizedHeight: snapshot.midnight.finalizedHeight })
let iso: IsolatedDatabase
beforeAll(async () => {
  iso = await createIsolatedDatabase(); await assertIsolated(iso)
  await importSnapshot(iso.db, structuredClone(snapshot), { evidenceClass: 'RECORDED_DEMONSTRATION', observationKind: 'RECORDED' })
})
afterAll(async () => { await iso?.drop() })
const latestCompleted = () => iso.db.verificationRun.findFirst({ where: { status: 'COMPLETED' }, orderBy: { completedAt: 'desc' } })

describe('verification service', () => {
  it('re-verifies all 33 events and persists a completed run', async () => {
    const r = await runVerification(iso.db, input(recordedCardano()))
    expect(r.status).toBe('COMPLETED'); expect(r.counts).toEqual({ VERIFIED: 33 }); expect(r.indexDrift).toEqual([]); expect(r.unexpectedAnchors).toEqual([])
    expect(await iso.db.eventVerification.count({ where: { runId: r.runId, verdict: 'VERIFIED' } })).toBe(33)
    expect((await latestCompleted())?.id).toBe(r.runId)
  })
  it('records a provider outage as UNAVAILABLE, issues no verdicts and keeps the last completed results', async () => {
    const before = await latestCompleted()
    const r = await runVerification(iso.db, input(recordedCardano([], true)))
    expect(r.status).toBe('UNAVAILABLE'); expect(r.counts).toEqual({})
    expect(await iso.db.eventVerification.count({ where: { runId: r.runId } })).toBe(0)
    expect((await latestCompleted())?.id).toBe(before?.id)
    const run = await iso.db.verificationRun.findUniqueOrThrow({ where: { id: r.runId } })
    expect(run.reason).toMatch(/^Cardano provider unavailable/); expect(run.reason).not.toMatch(/rate limit/i)
  })
  it('records a Midnight source outage without verdicts', async () => {
    await recordSourceUnavailable(iso.db, { kind: 'LIVE', sourceMode: 'fresh', reason: 'indexer HTTP 403 after 6 attempts' })
    const last = await iso.db.verificationRun.findFirstOrThrow({ orderBy: { startedAt: 'desc' } })
    expect(last.status).toBe('UNAVAILABLE'); expect(await iso.db.eventVerification.count({ where: { runId: last.id } })).toBe(0)
  })
  it('reports a second anchor for one key as DUPLICATE, never as verified', async () => {
    const target = snapshot.anchors.find(a => a.classification === 'audit-v1')!
    const r = await runVerification(iso.db, input(recordedCardano([{ hash: 'f'.repeat(64), metadata: target.metadata }])))
    expect(r.counts).toEqual({ VERIFIED: 32, DUPLICATE: 1 })
    const row = await iso.db.eventVerification.findUniqueOrThrow({ where: { runId_key: { runId: r.runId, key: target.eventKey! } } })
    expect(row.verdict).toBe('DUPLICATE'); expect(row.anchorTxs).toEqual([target.txHash, 'f'.repeat(64)])
  })
  it('reports index drift (stored digest differs from source-derived digest) as MISMATCH', async () => {
    const e = events[3]!
    await iso.db.auditEvent.update({ where: { key: e.key }, data: { digest: '0'.repeat(64) } })
    try {
      const r = await runVerification(iso.db, input(recordedCardano()))
      expect(r.indexDrift).toEqual([e.key]); expect(r.counts).toEqual({ VERIFIED: 32, MISMATCH: 1 })
    } finally { await iso.db.auditEvent.update({ where: { key: e.key }, data: { digest: e.digest } }) }
  })
  it('PostgreSQL cannot override Midnight: an edited outcome, payload or state hash surfaces as MISMATCH', async () => {
    const primary = snapshot.tenders[0]!, empty = snapshot.tenders[2]!
    const row = await iso.db.tender.findUniqueOrThrow({ where: { contract: empty.contract } })
    await iso.db.tender.update({ where: { contract: empty.contract }, data: { outcome: { evaluated: true, outcome: { present: true, supplier: 'a'.repeat(64), index: 0, amountCents: '1' } } } })
    try {
      const r = await runVerification(iso.db, input(recordedCardano()))
      expect(r.counts).toEqual({ VERIFIED: 33 - empty.events.length, MISMATCH: empty.events.length })
      const detail = (await iso.db.eventVerification.findFirstOrThrow({ where: { runId: r.runId, verdict: 'MISMATCH' } })).detail
      expect(detail).toMatch(/not bound to its audit evidence: outcome differs/)
    } finally { await iso.db.tender.update({ where: { contract: empty.contract }, data: { outcome: row.outcome as object } }) }
    const e = events.find(x => x.event === 'BID_COMMITTED')!
    const stored = await iso.db.auditEvent.findUniqueOrThrow({ where: { key: e.key } })
    await iso.db.auditEvent.update({ where: { key: e.key }, data: { payload: { ...(stored.payload as object), bid: { tampered: 'true' } } } })
    try {
      const r = await runVerification(iso.db, input(recordedCardano()))
      expect(r.counts).toEqual({ VERIFIED: 32, MISMATCH: 1 }); expect(r.indexDrift).toEqual([e.key])
    } finally { await iso.db.auditEvent.update({ where: { key: e.key }, data: { payload: stored.payload as object } }) }
    const sourceActions = snapshot.tenders.flatMap(t => t.actions.map(a => ({ contract: t.contract, tx: a.tx, actionPosition: a.actionPosition, blockHash: a.blockHash, stateSha256: a.stateSha256 })))
    expect((await runVerification(iso.db, { ...input(recordedCardano()), sourceActions })).counts).toEqual({ VERIFIED: 33 })
    sourceActions.find(a => a.contract === primary.contract)!.stateSha256 = 'f'.repeat(64)
    const r = await runVerification(iso.db, { ...input(recordedCardano()), sourceActions })
    expect(r.counts).toEqual({ VERIFIED: 33 - primary.events.length, MISMATCH: primary.events.length })
  })
})
