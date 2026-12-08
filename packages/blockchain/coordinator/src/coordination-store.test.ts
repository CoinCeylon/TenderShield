/* eslint-disable @typescript-eslint/no-explicit-any -- fake transactions are untyped JSON */
// PostgreSQL coordination store: the M03 coordinator guarantees hold unchanged over PostgreSQL.
// Fake replaceable providers only; nothing is built, signed or submitted on a real network.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildPayload, type BuiltPayload } from '@tendershield/cardano-feasibility/audit/schema'
import { FileStore, type Input } from '@tendershield/cardano-feasibility/audit/store'
import { AuditCoordinator, ProviderUnavailable, type BuiltTx, type Destination, type IncludedTx, type InspectedTx, type Signer } from '@tendershield/cardano-feasibility/audit/coordinator'
import { ConcurrentModification, DuplicateKey, LeaseLost, PrismaCoordinationStore, SignedTxVault, acquireDbWorkerLock, importFileRecords } from './coordination-store.js'
import { assertIsolated, createIsolatedDatabase, type IsolatedDatabase } from './test-support.js'
import type { PublicIndexSnapshot } from './snapshot.js'

const snapshot = JSON.parse(readFileSync(new URL('../evidence/recorded-snapshot.v1.json', import.meta.url), 'utf8')) as PublicIndexSnapshot
const payloads: BuiltPayload[] = snapshot.tenders.flatMap(t => t.events.map(buildPayload))
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const ADDRESS = 'addr_test1fake'

class FakeChain implements Destination {
  tipHeight = 100; tipSlot = 1000; outage = false; submitFails = 0
  included = new Map<string, IncludedTx>(); blocks = new Map<number, string>(); history: { hash: string; metadata: unknown }[] = []; submits = 0
  private check() { if (this.outage) throw new ProviderUnavailable('outage') }
  async identity() { this.check(); return { network: 'preprod', magic: '1' } }
  async tip() { this.check(); return { height: this.tipHeight, slot: this.tipSlot, hash: 'h' } }
  async parameters() { this.check(); return { minFeeA: 44, minFeeB: 155381, maxTxSize: 16384, coinsPerUtxoSize: 4310 } }
  async transaction(hash: string) { this.check(); return this.included.get(hash) ?? null }
  async blockHashAt(height: number) { this.check(); return this.blocks.get(height) ?? null }
  async anchorHistory() { this.check(); return this.history }
  async isUnspent() { return true }
  include(cbor: string) { const tx = JSON.parse(Buffer.from(cbor, 'hex').toString()); const block = sha(`block${this.tipHeight}`); this.blocks.set(this.tipHeight, block); this.included.set(tx.hash, { hash: tx.hash, blockHash: block, blockHeight: this.tipHeight, fee: tx.fee, metadata: tx.metadata }); this.history.push({ hash: tx.hash, metadata: tx.metadata }) }
  async submit(cbor: string) { this.submits++; this.check(); if (this.submitFails > 0) { this.submitFails--; throw new Error('timeout') } this.include(cbor); return JSON.parse(Buffer.from(cbor, 'hex').toString()).hash as string }
}
class FakeSigner implements Signer {
  n = 0; wrongInput = false
  async address() { return ADDRESS }
  async build(metadata: unknown, o: { ttlSlot: number; spend?: Input[] }): Promise<BuiltTx> {
    this.n++
    const input = this.wrongInput ? { txHash: 'e'.repeat(64), index: 0 } : o.spend?.[0] ?? { txHash: sha(`utxo${this.n}`), index: 0 }
    const body = { fee: '180000', size: 400, ttlSlot: o.ttlSlot, inputs: [input], outputs: [{ address: ADDRESS, lovelace: '9999820000', onlyLovelace: true }], metadata, networkId: 0, n: this.n }
    const tx = { ...body, hash: sha(JSON.stringify(body)) }
    return { cborHex: Buffer.from(JSON.stringify(tx)).toString('hex'), inputValue: 10_000_000_000n }
  }
  inspect(cbor: string): InspectedTx { const t = JSON.parse(Buffer.from(cbor, 'hex').toString()); return { ...t, fee: BigInt(t.fee), outputs: t.outputs.map((o: any) => ({ ...o, lovelace: BigInt(o.lovelace) })) } }
}

let iso: IsolatedDatabase, dir: string
beforeAll(async () => { iso = await createIsolatedDatabase(); await assertIsolated(iso) })
afterAll(async () => { await iso?.drop() })
beforeEach(async () => { await iso.db.anchorCoordination.deleteMany(); await iso.db.workerLock.deleteMany(); dir = await mkdtemp(`${tmpdir()}/ts-m04-`) })
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })
async function setup(options: { rebroadcast?: boolean } = {}) {
  const vault = new SignedTxVault(`${dir}/signed`); await vault.init()
  const store = new PrismaCoordinationStore(iso.db, vault), chain = new FakeChain(), signer = new FakeSigner()
  return { vault, store, chain, signer, c: new AuditCoordinator(store, chain, signer, { depth: 10, ttlSlots: 100, ...options }) }
}
const B = payloads[0]!

describe('PostgreSQL coordination store', () => {
  it('journals SIGNED before submission and keeps signed bytes out of PostgreSQL', async () => {
    const { c, chain, vault } = await setup()
    const r = await c.step(B)
    expect(r.action).toBe('submitted'); expect(chain.submits).toBe(1)
    const row = await iso.db.anchorCoordination.findUniqueOrThrow({ where: { key: B.key } })
    expect(JSON.stringify(row)).not.toMatch(/cborHex/); expect(JSON.stringify(row)).not.toContain(r.record.attempts[0]!.cborHex)
    expect((row.attempts as any[])[0].signedRef).toBe(`vault:${r.record.attempts[0]!.txHash}`)
    expect(await vault.get(r.record.attempts[0]!.txHash)).toBe(r.record.attempts[0]!.cborHex)
    expect((await stat(`${dir}/signed/${r.record.attempts[0]!.txHash}.cbor`)).mode & 0o777).toBe(0o600)
    chain.tipHeight += 10; expect((await c.step(B)).record.status).toBe('CONFIRMED')
  })
  it('is idempotent across restarts: a new store instance never duplicates a submission', async () => {
    const { c, chain } = await setup(); await c.step(B)
    const restarted = new AuditCoordinator(new PrismaCoordinationStore(iso.db, new SignedTxVault(`${dir}/signed`)), chain, new FakeSigner(), { depth: 10, ttlSlots: 100 })
    for (let i = 0; i < 3; i++) await restarted.step(B)
    expect(chain.submits).toBe(1); expect((await iso.db.anchorCoordination.count())).toBe(1)
  })
  it('enforces unique keys and optimistic concurrency between writers', async () => {
    const { store, c } = await setup(); await c.step(B)
    const record = (await store.get(B.key))!
    await expect(store.create(record)).rejects.toThrow(DuplicateKey)
    const a = new PrismaCoordinationStore(iso.db), b = new PrismaCoordinationStore(iso.db)
    const ra = (await a.get(B.key))!, rb = (await b.get(B.key))!
    ra.notes.push('writer a'); await a.put({ ...ra, attempts: ra.attempts.map(x => ({ ...x, cborHex: '' })) })
    rb.notes.push('writer b'); await expect(b.put({ ...rb, attempts: rb.attempts.map(x => ({ ...x, cborHex: '' })) })).rejects.toThrow(ConcurrentModification)
    expect(((await iso.db.anchorCoordination.findUniqueOrThrow({ where: { key: B.key } })).notes as string[])).toContain('writer a')
  })
  it('refuses to persist signed bytes without the restricted vault', async () => {
    const { c, chain } = await setup(); chain.submitFails = 1; await c.step(B)
    const record = (await new PrismaCoordinationStore(iso.db, new SignedTxVault(`${dir}/signed`)).get(B.key))!
    const noVault = new PrismaCoordinationStore(iso.db); await noVault.get(B.key)
    await expect(noVault.put(record)).rejects.toThrow(/vault is required/)
  })
  it('expired replacement spends exactly the expired inputs (M03 fix preserved)', async () => {
    const { c, chain, signer } = await setup(); chain.submitFails = 1
    const first = await c.step(B); chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1
    expect((await c.step(B)).record.status).toBe('EXPIRED')
    signer.wrongInput = true
    await expect(c.step(B)).rejects.toThrow(/exactly the expired attempt inputs/)
    signer.wrongInput = false
    const next = await c.step(B)
    expect(next.record.attempts[1]!.inputs).toEqual(first.record.attempts[0]!.inputs); expect(chain.submits).toBe(2)
  })
  it('adopts its own expired attempt that resurfaces on chain instead of submitting again (M03 fix preserved)', async () => {
    const { c, chain } = await setup(); chain.submitFails = 1
    const first = await c.step(B); chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1
    await c.step(B); chain.include(first.record.attempts[0]!.cborHex)
    const r = await c.step(B)
    expect(r.action).toBe('adopted-existing'); expect(r.record.attempts).toHaveLength(1); expect(chain.submits).toBe(1)
  })
  it('never submits while a listed anchor is unresolved, and cannot rebroadcast without vault bytes', async () => {
    const { c, chain } = await setup()
    chain.history.push({ hash: 'a'.repeat(64), metadata: (await import('@tendershield/cardano-feasibility/audit/metadata')).auditMetadata(B) })
    expect((await c.step(B)).action).toBe('existing-anchor-unresolved'); expect(chain.submits).toBe(0)
    const other = await setup({ rebroadcast: true }); other.chain.submitFails = 1
    const C = payloads[1]!; await other.c.step(C)
    const noBytes = new AuditCoordinator(new PrismaCoordinationStore(iso.db), other.chain, other.signer, { depth: 10, ttlSlots: 100, rebroadcast: true })
    expect((await noBytes.step(C)).action).toBe('rebroadcast-unavailable'); expect(other.chain.submits).toBe(1)
  })
  it('reports provider outages without state changes', async () => {
    const { c, chain } = await setup(); await c.step(B)
    const before = await iso.db.anchorCoordination.findUniqueOrThrow({ where: { key: B.key } })
    chain.outage = true
    expect((await c.step(B)).unavailable).toBe(true)
    expect((await iso.db.anchorCoordination.findUniqueOrThrow({ where: { key: B.key } })).version).toBe(before.version)
  })
  it('allows a single worker lease at a time', async () => {
    const lock = await acquireDbWorkerLock(iso.db, 'cardano-anchor')
    await expect(acquireDbWorkerLock(iso.db, 'cardano-anchor')).rejects.toThrow(/held by another worker/)
    await lock.release()
    await (await acquireDbWorkerLock(iso.db, 'cardano-anchor')).release()
  })
  it('imports the M03 file journal without resubmission; divergent records are conflicts', async () => {
    const { c, chain } = await setup(); await c.step(B)
    const files = new FileStore(`${dir}/journal`); await files.init()
    await files.create((await new PrismaCoordinationStore(iso.db, new SignedTxVault(`${dir}/signed`)).get(B.key))!)
    const C = payloads[1]!
    await files.create({ key: C.key, event: C.event, contract: C.contract, sourceTx: C.tx, digest: C.digest, metadata: (await import('@tendershield/cardano-feasibility/audit/metadata')).auditMetadata(C), status: 'CONFIRMED', attempts: [], inclusion: { txHash: 'b'.repeat(64), blockHash: 'c'.repeat(64), blockHeight: 5, fee: '170000' }, confirmation: { depth: 20, tipHeight: 25 }, notes: [] })
    const target = new PrismaCoordinationStore(iso.db, new SignedTxVault(`${dir}/signed`))
    expect(await importFileRecords(files, target)).toEqual({ created: 1, unchanged: 1, conflicts: [] })
    expect(await importFileRecords(files, target)).toEqual({ created: 0, unchanged: 2, conflicts: [] })
    const diverged = (await files.get(C.key))!; diverged.notes.push('edited elsewhere'); await files.put(diverged)
    expect((await importFileRecords(files, target)).conflicts).toEqual([C.key])
    expect(chain.submits).toBe(1)
  })
  it('fences writes by the worker lease: an expired or taken-over worker cannot update records', async () => {
    const vault = new SignedTxVault(`${dir}/signed`); await vault.init()
    const lease = await acquireDbWorkerLock(iso.db, 'cardano-anchor', 60_000)
    const chain = new FakeChain(), owner = new PrismaCoordinationStore(iso.db, vault, lease)
    const c = new AuditCoordinator(owner, chain, new FakeSigner(), { depth: 10, ttlSlots: 100 })
    await c.step(B); expect(chain.submits).toBe(1)
    // Lease expires while the old worker still runs: its next write is refused.
    await iso.db.workerLock.update({ where: { name: 'cardano-anchor' }, data: { expiresAt: new Date(Date.now() - 1000) } })
    chain.tipHeight += 10
    await expect(c.step(B)).rejects.toThrow(LeaseLost)
    await expect(c.step(payloads[1]!)).rejects.toThrow(/store create failed/) // coordinator fails closed on a refused create
    const C = payloads[1]!
    await expect(owner.create({ key: C.key, event: C.event, contract: C.contract, sourceTx: C.tx, digest: C.digest, metadata: (await import('@tendershield/cardano-feasibility/audit/metadata')).auditMetadata(C), status: 'PENDING', attempts: [], notes: [] })).rejects.toThrow(LeaseLost)
    expect(await iso.db.anchorCoordination.count()).toBe(1); expect(chain.submits).toBe(1)
    // A new worker takes over; the old worker stays fenced even for records the new holder has not touched.
    const next = await acquireDbWorkerLock(iso.db, 'cardano-anchor', 60_000)
    expect(next.holder).not.toBe(lease.holder)
    const stale = (await owner.get(B.key))!; stale.notes.push('late write')
    await expect(owner.put(stale)).rejects.toThrow(LeaseLost)
    const fresh = new AuditCoordinator(new PrismaCoordinationStore(iso.db, vault, next), chain, new FakeSigner(), { depth: 10, ttlSlots: 100 })
    expect((await fresh.step(B)).record.status).toBe('CONFIRMED')
    await lease.release(); expect(await iso.db.workerLock.count()).toBe(1) // releasing a lost lease cannot remove the new holder's lease
    await next.release()
  })
  it('a store without the vault never erases the signed-bytes reference', async () => {
    const { c, chain, vault } = await setup(); chain.submitFails = 1
    const first = await c.step(B); const tx = first.record.attempts[0]!.txHash
    const noVault = new PrismaCoordinationStore(iso.db)
    const read = (await noVault.get(B.key))!
    expect(read.attempts[0]!.cborHex).toBe('')
    read.notes.push('reviewed without vault access'); await noVault.put(read)
    const row = await iso.db.anchorCoordination.findUniqueOrThrow({ where: { key: B.key } })
    expect((row.attempts as { signedRef: string | null }[])[0]!.signedRef).toBe(`vault:${tx}`)
    expect((await new PrismaCoordinationStore(iso.db, vault).get(B.key))!.attempts[0]!.cborHex).toBe(await vault.get(tx))
  })
})
