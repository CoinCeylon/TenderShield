// PostgreSQL implementation of the M03 CoordinationStore. The coordinator's guarantees are
// unchanged: unique keys (create fails if present), durable puts before submission, and
// optimistic concurrency (a stale writer cannot overwrite a newer state). Signed transaction
// bytes never enter PostgreSQL: they live in a restricted, ignored operator vault (mode 0700/0600)
// and the database keeps only a reference (the transaction hash).
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, readdir, rename } from 'node:fs/promises'
import type { AnchorRecord, AnchorStatus, Attempt, CoordinationStore, FileStore } from '@tendershield/cardano-feasibility/audit/store'
import { Prisma, type Database } from '@tendershield/database'

const HEX64 = /^[0-9a-f]{64}$/
export class ConcurrentModification extends Error {}
export class DuplicateKey extends Error {}

/** Restricted local store for signed transaction bytes (operator machine only, never the database). */
export class SignedTxVault {
  constructor(readonly directory: string) {}
  async init() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const info = await lstat(this.directory)
    assert.ok(info.isDirectory() && !info.isSymbolicLink() && (info.mode & 0o077) === 0, 'signed-transaction vault must be private (0700)')
  }
  private path(txHash: string) { assert.match(txHash, HEX64); return `${this.directory}/${txHash}.cbor` }
  async put(txHash: string, cborHex: string) {
    assert.ok(/^[0-9a-f]+$/.test(cborHex), 'cbor must be lowercase hex')
    const existing = await this.get(txHash)
    if (existing !== null) { assert.equal(existing, cborHex, 'vault already holds different bytes for this transaction'); return }
    const tmp = `${this.path(txHash)}.${randomUUID()}.tmp`
    const h = await open(tmp, 'wx', 0o600); try { await h.writeFile(cborHex, 'utf8'); await h.sync() } finally { await h.close() }
    await rename(tmp, this.path(txHash))
  }
  async get(txHash: string): Promise<string | null> {
    try { return await readFile(this.path(txHash), 'utf8') } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e }
  }
  async list() { return (await readdir(this.directory)).filter(n => /^[0-9a-f]{64}\.cbor$/.test(n)).map(n => n.slice(0, 64)) }
}

type StoredAttempt = Omit<Attempt, 'cborHex'> & { signedRef: string | null }
const toJson = (v: unknown) => v as Prisma.InputJsonValue

export class LeaseLost extends Error {}
export interface WorkerLease { name: string; holder: string }

export class PrismaCoordinationStore implements CoordinationStore {
  private readonly versions = new Map<string, number>()
  /** Signed-bytes references last read per key/attempt, so a store without the vault never erases them. */
  private readonly refs = new Map<string, Map<string, string>>()
  /**
   * `vault` is required to journal attempts carrying signed bytes; without it, such writes are refused.
   * `lease` (from acquireDbWorkerLock) fences every write: a worker whose lease expired or was taken over
   * cannot create or update records, even ones the new holder has not touched.
   */
  constructor(private readonly db: Database, private readonly vault?: SignedTxVault, private readonly lease?: WorkerLease) {}

  /** Inside the write transaction: lock the lease row and require it to be ours and unexpired (database clock). */
  private async fence(tx: Prisma.TransactionClient) {
    if (!this.lease) return
    const rows = await tx.$queryRaw<{ holder: string }[]>`SELECT holder FROM "WorkerLock" WHERE name = ${this.lease.name} AND holder = ${this.lease.holder} AND "expiresAt" > now() FOR UPDATE`
    if (rows.length !== 1) throw new LeaseLost(`worker lease ${this.lease.name} is no longer held by this worker; refusing to write`)
  }

  private async strip(record: AnchorRecord): Promise<StoredAttempt[]> {
    const out: StoredAttempt[] = []
    for (const a of record.attempts) {
      const { cborHex, ...rest } = a
      if (cborHex) {
        assert.ok(this.vault, 'a signed-transaction vault is required to persist signed attempts')
        await this.vault.put(a.txHash, cborHex) // vault write completes BEFORE the database journal entry
      }
      out.push({ ...rest, signedRef: cborHex ? `vault:${a.txHash}` : this.refs.get(record.key)?.get(a.txHash) ?? null })
    }
    return out
  }
  private async hydrate(row: { key: string; event: string; contract: string; sourceTx: string; digest: string; metadata: unknown; status: string; attempts: unknown; inclusion: unknown; confirmation: unknown; notes: unknown; version: number }): Promise<AnchorRecord> {
    this.versions.set(row.key, row.version)
    const attempts: Attempt[] = [], refs = new Map<string, string>()
    for (const a of row.attempts as StoredAttempt[]) {
      const { signedRef, ...rest } = a
      if (signedRef) refs.set(a.txHash, signedRef)
      const cborHex = signedRef && this.vault ? (await this.vault.get(a.txHash)) ?? '' : ''
      attempts.push({ ...rest, cborHex })
    }
    this.refs.set(row.key, refs)
    const r: AnchorRecord = { key: row.key, event: row.event as AnchorRecord['event'], contract: row.contract, sourceTx: row.sourceTx, digest: row.digest, metadata: row.metadata as AnchorRecord['metadata'], status: row.status as AnchorStatus, attempts, notes: row.notes as string[] }
    if (row.inclusion) r.inclusion = row.inclusion as NonNullable<AnchorRecord['inclusion']>
    if (row.confirmation) r.confirmation = row.confirmation as NonNullable<AnchorRecord['confirmation']>
    return r
  }

  async create(record: AnchorRecord) {
    assert.match(record.key, HEX64)
    const attempts = await this.strip(record)
    try {
      await this.db.$transaction(async tx => { await this.fence(tx); await tx.anchorCoordination.create({ data: { key: record.key, event: record.event, contract: record.contract, sourceTx: record.sourceTx, digest: record.digest, metadata: toJson(record.metadata), status: record.status, attempts: toJson(attempts), inclusion: record.inclusion ? toJson(record.inclusion) : Prisma.DbNull, confirmation: record.confirmation ? toJson(record.confirmation) : Prisma.DbNull, notes: toJson(record.notes) } }) })
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DuplicateKey(`coordination key ${record.key} already exists`)
      throw e
    }
    this.versions.set(record.key, 1)
  }
  async get(key: string) {
    const row = await this.db.anchorCoordination.findUnique({ where: { key } })
    return row ? this.hydrate(row) : null
  }
  /** Durable, optimistic replace: succeeds only if nobody else changed the record since this store last read/wrote it. */
  async put(record: AnchorRecord) {
    const expected = this.versions.get(record.key)
    assert.ok(expected !== undefined, 'put requires a prior get/create/list by this store (optimistic concurrency)')
    const attempts = await this.strip(record)
    const updated = await this.db.$transaction(async tx => { await this.fence(tx); return tx.anchorCoordination.updateMany({
      where: { key: record.key, version: expected, digest: record.digest },
      data: { status: record.status, attempts: toJson(attempts), inclusion: record.inclusion ? toJson(record.inclusion) : Prisma.DbNull, confirmation: record.confirmation ? toJson(record.confirmation) : Prisma.DbNull, notes: toJson(record.notes), metadata: toJson(record.metadata), version: { increment: 1 } },
    }) })
    if (updated.count !== 1) throw new ConcurrentModification(`coordination record ${record.key} changed concurrently (expected version ${expected}); re-read and reconcile`)
    this.versions.set(record.key, expected + 1)
  }
  async list() { return Promise.all((await this.db.anchorCoordination.findMany({ orderBy: { createdAt: 'asc' } })).map(r => this.hydrate(r))) }
}

/** Single-worker lease in PostgreSQL. Returns a release function; throws if another live holder exists. */
export async function acquireDbWorkerLock(db: Database, name: string, ttlMs = 15 * 60_000): Promise<WorkerLease & { release: () => Promise<void> }> {
  const holder = `${process.pid}-${randomUUID()}`, now = new Date()
  await db.workerLock.deleteMany({ where: { name, expiresAt: { lt: now } } })
  try { await db.workerLock.create({ data: { name, holder, acquiredAt: now, expiresAt: new Date(now.getTime() + ttlMs) } }) }
  catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new Error(`worker lock ${name} is held by another worker; inspect before overriding`); throw e }
  return { name, holder, release: async () => { await db.workerLock.deleteMany({ where: { name, holder } }) } }
}

/** Import M03 file-journal records without resubmission: signed bytes go to the vault, everything else to PostgreSQL. */
export async function importFileRecords(source: FileStore, target: PrismaCoordinationStore) {
  const result = { created: 0, unchanged: 0, conflicts: [] as string[] }
  for (const record of await source.list()) {
    const existing = await target.get(record.key)
    if (!existing) { await target.create(record); result.created++; continue }
    // Compare everything except the signed bytes (held in the vault), independent of key order.
    const comparable = (r: AnchorRecord) => stable({ ...r, attempts: r.attempts.map(({ cborHex: _bytes, ...a }) => a) })
    if (comparable(existing) === comparable(record)) result.unchanged++
    else result.conflicts.push(record.key) // never merge divergent journals automatically; operator review required
  }
  return result
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).filter(k => (v as Record<string, unknown>)[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v)
}
