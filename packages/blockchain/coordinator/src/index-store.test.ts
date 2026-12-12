// Public index import: deterministic, offline (recorded public snapshot), isolated schema.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertIsolated, createIsolatedDatabase, type IsolatedDatabase } from './test-support.js'
import { CanonicalMismatch, IndexConflict, MIDNIGHT_CURSOR, advanceCursor, importSnapshot, recheckCanonical } from './index-store.js'
import { assertPrivacy, validateSnapshot, type PublicIndexSnapshot } from './snapshot.js'

const recorded = JSON.parse(readFileSync(new URL('../evidence/recorded-snapshot.v1.json', import.meta.url), 'utf8')) as PublicIndexSnapshot
const copy = () => structuredClone(recorded)
const recordedOptions = { evidenceClass: 'RECORDED_DEMONSTRATION', observationKind: 'RECORDED' } as const
let iso: IsolatedDatabase
beforeAll(async () => { iso = await createIsolatedDatabase(); await assertIsolated(iso) })
afterAll(async () => { await iso?.drop() })
const counts = async () => ({ tenders: await iso.db.tender.count(), actions: await iso.db.contractAction.count(), events: await iso.db.auditEvent.count(), anchors: await iso.db.cardanoAnchor.count(), runs: await iso.db.verificationRun.count() })

describe('recorded snapshot', () => {
  it('validates by rebuilding every audit payload with the M03 implementation', () => {
    const { tenders } = validateSnapshot(copy())
    expect(tenders.map(t => t.tender.scenario)).toEqual(['primary', 'capacity', 'empty', 'withheld'])
    expect(tenders.reduce((s, t) => s + t.events.length, 0)).toBe(33)
    expect(tenders.every(t => t.referenceAgrees === true)).toBe(true)
    expect(recorded.anchors.filter(a => a.classification === 'audit-v1')).toHaveLength(33)
  })
  it('carries no private field names and no amount for unrevealed slots', () => {
    expect(() => assertPrivacy(recorded)).not.toThrow()
    for (const t of recorded.tenders) for (const s of t.slots) expect(s.revealed || s.amountCents === null).toBe(true)
    const tampered = copy() as unknown as { tenders: { slots: Record<string, unknown>[] }[] }
    tampered.tenders[0]!.slots[0]!.nonce = '00'
    expect(() => validateSnapshot(tampered as unknown as PublicIndexSnapshot)).toThrow(/private field/)
  })
  it('binds decoded tender fields to the digest-bound audit evidence', () => {
    const amount = copy(); const revealed = amount.tenders[0]!.slots.find(x => x.revealed)!; revealed.amountCents = '1'
    expect(() => validateSnapshot(amount)).toThrow(/slots differ from the closing evidence/)
    const outcome = copy(); outcome.tenders[2]!.outcome = { present: true, supplier: 'a'.repeat(64), index: 0, amountCents: '5' }
    expect(() => validateSnapshot(outcome)).toThrow(/outcome differs/)
    const phase = copy(); phase.tenders[0]!.phase = 5
    expect(() => validateSnapshot(phase)).toThrow(/incomplete event chain|phase is not implied/)
    const slot = copy(); slot.tenders[1]!.slots[3]!.supplier = 'b'.repeat(64)
    expect(() => validateSnapshot(slot)).toThrow(/bid slot 3 differs/)
    const rules = copy(); rules.tenders[0]!.rules.budgetCents = '1'
    expect(() => validateSnapshot(rules)).toThrow(/rules\/registry differ/)
  })
  it('rejects altered evidence (digest no longer matches the anchored metadata)', () => {
    const s = copy(); (s.tenders[0]!.events[1] as unknown as { bid: { commitment: string } }).bid.commitment = 'a'.repeat(64)
    expect(() => validateSnapshot(s)).toThrow()
  })
})

describe('public index import (isolated PostgreSQL schema)', () => {
  it('imports the 4 tenders, 60 actions, 33 events and 34 anchors, labelled recorded', async () => {
    const r = await importSnapshot(iso.db, copy(), recordedOptions)
    expect(r.tenders.created).toBe(4); expect(r.events.created).toBe(33); expect(r.anchors.created).toBe(34)
    expect(r.verificationRun?.created).toBe(true)
    expect(await counts()).toEqual({ tenders: 4, actions: 60, events: 33, anchors: 34, runs: 1 })
    const tenders = await iso.db.tender.findMany()
    expect(tenders.every(t => t.evidenceClass === 'RECORDED_DEMONSTRATION' && t.observationKind === 'RECORDED')).toBe(true)
    const verified = await iso.db.eventVerification.count({ where: { verdict: 'VERIFIED' } })
    expect(verified).toBe(33)
  })
  it('is idempotent: a repeated import changes nothing', async () => {
    const before = await counts()
    const r = await importSnapshot(iso.db, copy(), recordedOptions)
    expect(r.tenders.created + r.actions.created + r.events.created + r.anchors.created).toBe(0)
    expect(r.verificationRun).toEqual({ id: expect.any(String), created: false })
    expect(await counts()).toEqual(before)
  })
  it('keeps one action identity per (tx, actionPosition), not per transaction hash', async () => {
    const actions = await iso.db.contractAction.findMany({ select: { tx: true, actionPosition: true } })
    expect(new Set(actions.map(a => `${a.tx}:${a.actionPosition}`)).size).toBe(actions.length)
  })
  it('advances the durable cursor forward only', async () => {
    const cursor = await iso.db.indexerCursor.findUniqueOrThrow({ where: { network_scope: MIDNIGHT_CURSOR } })
    expect(cursor.height).toBe(Math.max(...recorded.tenders.map(t => t.latestActionHeight)))
    await iso.db.$transaction(tx => advanceCursor(tx, cursor.height - 5, 'b'.repeat(64)))
    expect((await iso.db.indexerCursor.findUniqueOrThrow({ where: { network_scope: MIDNIGHT_CURSOR } })).height).toBe(cursor.height)
    await expect(iso.db.$transaction(tx => advanceCursor(tx, cursor.height, 'c'.repeat(64)))).rejects.toThrow(CanonicalMismatch)
  })
  it('refuses a reorganised action block and rolls back the whole import', async () => {
    const s = copy(); s.anchors = []; s.verification = null
    const reveal = s.tenders[0]!.actions.find(a => a.operation === 'reveal')!
    reveal.blockHash = 'd'.repeat(64)
    const before = await counts()
    await expect(importSnapshot(iso.db, s, recordedOptions)).rejects.toThrow(CanonicalMismatch)
    expect(await counts()).toEqual(before)
  })
  it('refuses conflicting event evidence instead of overwriting it', async () => {
    const s = copy(); s.anchors = []; s.verification = null
    // Consistently altered (event evidence and decoded slot agree), so it passes validation and must hit the stored-digest conflict.
    const bid = s.tenders[0]!.events.find(e => e.event === 'BID_COMMITTED') as unknown as { bid: { commitment: string; index: string } }
    bid.bid.commitment = 'e'.repeat(64); s.tenders[0]!.slots[Number(bid.bid.index)]!.commitment = 'e'.repeat(64)
    for (const e of s.tenders[0]!.events) for (const slot of (e as unknown as { slots?: { index: string; commitment: string }[] }).slots ?? []) if (slot.index === bid.bid.index) slot.commitment = 'e'.repeat(64)
    await expect(importSnapshot(iso.db, s, recordedOptions)).rejects.toThrow(IndexConflict)
  })
  it('refuses an observation older than the indexed state', async () => {
    const s = copy(); s.anchors = []; s.verification = null
    const t = s.tenders[0]!; t.actions = t.actions.slice(0, -1); t.latestActionTx = t.actions.at(-1)!.tx; t.latestActionHeight = t.actions.at(-1)!.blockHeight
    t.events = t.events.filter(e => e.event !== 'TENDER_AWARDED'); t.phase = 3
    await expect(importSnapshot(iso.db, s, recordedOptions)).rejects.toThrow(/older than the indexed state/)
  })
  it('reports canonical mismatches on re-check without modifying data', async () => {
    const a = await iso.db.contractAction.findFirstOrThrow({ orderBy: { blockHeight: 'asc' } })
    const ok = await recheckCanonical(iso.db, new Map([[a.blockHeight, a.blockHash]]))
    expect(ok.mismatches).toHaveLength(0)
    const bad = await recheckCanonical(iso.db, new Map([[a.blockHeight, 'f'.repeat(64)]]))
    expect(bad.mismatches.map(m => m.tx)).toContain(a.tx)
  })
  it('database enforces public-only shapes (constraints reject malformed or signed data)', async () => {
    await expect(iso.db.$executeRawUnsafe(`UPDATE "Tender" SET "phase" = 9`)).rejects.toThrow()
    await expect(iso.db.$executeRawUnsafe(`INSERT INTO "AnchorCoordination" ("key","event","contract","sourceTx","digest","metadata","status","attempts","notes","updatedAt") VALUES ('${'1'.repeat(64)}','TENDER_CREATED','${'2'.repeat(64)}','${'3'.repeat(64)}','${'4'.repeat(64)}','{}','SIGNED','[{"cborHex":"84a4"}]','[]',now())`)).rejects.toThrow()
    const columns = await iso.db.$queryRawUnsafe<{ column_name: string }[]>(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema()`)
    expect(columns.map(c => c.column_name).filter(n => /secret|nonce|witness|seed|mnemonic|private|opening|cbor|password/i.test(n))).toEqual([])
  })
})
