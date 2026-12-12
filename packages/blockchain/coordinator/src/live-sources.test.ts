// M06-C2 verification with recorded plus live sources, on an isolated PostgreSQL schema with a fake
// Cardano provider built from the recorded public observations (deterministic; no network).
// FIXTURE NOTE: the "live" events below are the recorded primary tender's public evidence rebound to the
// M06-B3 contract address and tender identity. They are NOT the real M06-B3 events (which cannot be
// collected while the Preview providers refuse access); they exercise the live-source code paths only.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildPayload, type BuiltPayload, type SourceEvidence } from '@tendershield/cardano-feasibility/audit/schema'
import { auditMetadata } from '@tendershield/cardano-feasibility/audit/metadata'
import { anchorStates, indexAnchors } from '@tendershield/cardano-feasibility/audit/auditor'
import { eventChainProblems, validateAuditSources } from '@tendershield/cardano-feasibility/audit/sources'
import type { Destination } from '@tendershield/cardano-feasibility/audit/coordinator'
import { importSnapshot } from './index-store.js'
import { runVerification } from './verification.js'
import { assertIsolated, createIsolatedDatabase, type IsolatedDatabase } from './test-support.js'
import type { PublicIndexSnapshot } from './snapshot.js'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const snapshot = read('../evidence/recorded-snapshot.v1.json') as PublicIndexSnapshot
const sources = validateAuditSources(read('../../cardano/evidence/m02-preview-sources.json'), read('../../cardano/evidence/m06-live-sources.json'))
const b3 = sources.sources.find(s => s.scenario === 'm06b3')!
const recordedEvents = snapshot.tenders.flatMap(t => t.events.map(buildPayload))
const primary = snapshot.tenders.find(t => t.scenario === 'primary')!
const fixtureEvidence: SourceEvidence[] = (primary.events as unknown as SourceEvidence[]).map(e => ({ ...structuredClone(e), contract: b3.contract, tender: b3.tender! }))
const liveEvents = fixtureEvidence.map(buildPayload)

type Extra = { hash: string; metadata: unknown; included?: { blockHeight: number; blockHash: string } }
function cardano(extra: Extra[] = []): Destination {
  const byHash = new Map(snapshot.anchors.map(a => [a.txHash, { hash: a.txHash, blockHeight: a.blockHeight, blockHash: a.blockHash, fee: a.feeLovelace, metadata: a.metadata }]))
  for (const x of extra) if (x.included) byHash.set(x.hash, { hash: x.hash, ...x.included, fee: '181100', metadata: x.metadata as Record<string, string | number> })
  return {
    identity: async () => ({ network: 'preprod', magic: '1' }),
    tip: async () => ({ height: snapshot.cardano.tipHeight, slot: 0, hash: 'h' }),
    parameters: async () => { throw new Error('not used') },
    transaction: async hash => byHash.get(hash) ?? null,
    blockHashAt: async h => [...byHash.values()].find(a => a.blockHeight === h)?.blockHash ?? null,
    anchorHistory: async () => [...snapshot.anchors.map(a => ({ hash: a.txHash, metadata: a.metadata })), ...extra.map(x => ({ hash: x.hash, metadata: x.metadata }))],
    isUnspent: async () => true,
    submit: async () => { throw new Error('verification must never submit') },
  }
}
const input = (events: BuiltPayload[], destination: Destination) => ({ events, destination, anchoringAddress: sources.anchoringAddress, kind: 'LIVE' as const, sourceMode: 'fresh' as const, midnightFinalizedHeight: snapshot.midnight.finalizedHeight })
const metadataOf = (b: BuiltPayload) => auditMetadata(b) as unknown
const hash = (n: number) => n.toString(16).padStart(64, 'a')

let iso: IsolatedDatabase
beforeAll(async () => {
  iso = await createIsolatedDatabase(); await assertIsolated(iso)
  await importSnapshot(iso.db, structuredClone(snapshot), { evidenceClass: 'RECORDED_DEMONSTRATION', observationKind: 'RECORDED' })
})
afterAll(async () => { await iso?.drop() })

describe('verification with recorded and live sources', () => {
  it('fixture live events form a valid, deterministic chain bound to the configured live source', () => {
    expect(eventChainProblems(b3, fixtureEvidence, { phase: primary.phase, nextIndex: primary.nextIndex }, { requireTerminal: true })).toEqual([])
    expect(new Set(liveEvents.map(e => e.key)).size).toBe(liveEvents.length)
    expect(liveEvents.every(e => !recordedEvents.some(r => r.key === e.key))).toBe(true)
  })
  it('keeps the 33 recorded events VERIFIED and reports live events without anchors as missing, never verified', async () => {
    const r = await runVerification(iso.db, input([...recordedEvents, ...liveEvents], cardano()))
    expect(r.status).toBe('COMPLETED')
    expect(r.counts).toEqual({ VERIFIED: 33, PENDING_ANCHOR: liveEvents.length })
    expect(r.anchorStates?.verified).toHaveLength(33)
    expect(new Set(r.anchorStates?.missing)).toEqual(new Set(liveEvents.map(e => e.key)))
    expect(r.unexpectedAnchors).toEqual([]); expect(r.indexDrift).toEqual([])
    const run = await iso.db.verificationRun.findUniqueOrThrow({ where: { id: r.runId } })
    const summary = run.summary as { m01: string[]; unindexed: string[]; anchorStates: { missing: string[] } }
    expect(summary.m01).toHaveLength(1)
    expect(new Set(summary.unindexed)).toEqual(new Set(liveEvents.map(e => e.key)))
    expect(summary.anchorStates.missing).toHaveLength(liveEvents.length)
    expect(await iso.db.eventVerification.count({ where: { runId: r.runId, verdict: 'VERIFIED' } })).toBe(33)
    expect(await iso.db.eventVerification.count({ where: { runId: r.runId, verdict: { not: 'VERIFIED' } } })).toBe(0)
  })
  it('flags a live anchor as unexpected only when the live source is left out (the M06-C gap)', async () => {
    const anchor = { hash: hash(1), metadata: metadataOf(liveEvents[0]!) }
    const recordedOnly = await runVerification(iso.db, input(recordedEvents, cardano([anchor])))
    expect(recordedOnly.unexpectedAnchors).toEqual([anchor.hash])
    const combined = await runVerification(iso.db, input([...recordedEvents, ...liveEvents], cardano([anchor])))
    expect(combined.unexpectedAnchors).toEqual([])
    expect(combined.anchorStates?.pending).toEqual([liveEvents[0]!.key])
  })
  it('distinguishes missing, pending, invalid and conflicting live anchors', async () => {
    const [created, bid, closed, ...rest] = liveEvents
    const wrong = JSON.parse(JSON.stringify(metadataOf(bid!)).replace(bid!.digest, '0'.repeat(64)))
    const shallow = snapshot.cardano.tipHeight - 2
    const extra: Extra[] = [
      { hash: hash(2), metadata: metadataOf(created!), included: { blockHeight: shallow, blockHash: 'b'.repeat(64) } },
      { hash: hash(3), metadata: wrong },
      { hash: hash(4), metadata: metadataOf(closed!) }, { hash: hash(5), metadata: metadataOf(closed!) },
    ]
    const r = await runVerification(iso.db, input([...recordedEvents, ...liveEvents], cardano(extra)))
    expect(r.anchorStates?.pending).toEqual([created!.key])
    expect(r.anchorStates?.invalid).toEqual([bid!.key])
    expect(r.anchorStates?.conflicting).toEqual([closed!.key])
    expect(new Set(r.anchorStates?.missing)).toEqual(new Set(rest.map(e => e.key)))
    expect(r.anchorStates?.verified).toHaveLength(33)
    expect(r.counts.VERIFIED).toBe(33)
  })
  it('classifies anchor states without touching the M01 anchor', () => {
    const index = indexAnchors(snapshot.anchors.map(a => ({ hash: a.txHash, metadata: a.metadata })))
    const s = anchorStates([{ key: recordedEvents[0]!.key, verdict: 'VERIFIED' }, { key: liveEvents[0]!.key, verdict: 'PENDING_ANCHOR' }, { key: 'x', verdict: 'UNAVAILABLE' }], index)
    expect(s).toEqual({ verified: [recordedEvents[0]!.key], missing: [liveEvents[0]!.key], pending: [], invalid: [], conflicting: [], unavailable: ['x'] })
    expect(index.m01).toHaveLength(1); expect([...index.byKey.values()].flat().some(a => index.m01.includes(a.hash))).toBe(false)
  })
})
