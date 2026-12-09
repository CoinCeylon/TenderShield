// Persistence boundary for the private bid vault. Only encrypted records and public KDF
// parameters are ever written through this interface; plaintext bid material, identity secrets
// and maintenance keys never are.

export interface VaultMeta {
  format: 'TenderShield.vault.v1'
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string }
  /** AES-GCM encryption of a fixed verifier under the vault key; detects a wrong passphrase. */
  check: { iv: string; ciphertext: string }
  createdAt: string
}

/** Public context bound into each record as AES-GCM additional authenticated data. */
export interface StoredContext { network: 'midnight-preview'; contract: string; tender: string; supplier: string }

export interface EncryptedBidRecord {
  format: 'TenderShield.bid-record.v1'
  id: string
  context: StoredContext
  iv: string
  ciphertext: string
  createdAt: string
}

/** Application identities and contract maintenance keys (M06). handle: identity or contract address (64 hex). */
export type SecretKind = 'buyer-identity' | 'supplier-identity' | 'maintenance-key'
export interface SecretContext { network: 'midnight-preview'; kind: SecretKind; handle: string }
export interface EncryptedSecretRecord {
  format: 'TenderShield.secret-record.v1'
  id: string
  context: SecretContext
  iv: string
  ciphertext: string
  createdAt: string
}
export type VaultRecord = EncryptedBidRecord | EncryptedSecretRecord

export interface VaultStorage {
  getMeta(): Promise<VaultMeta | undefined>
  putMeta(meta: VaultMeta): Promise<void>
  getRecord(id: string): Promise<VaultRecord | undefined>
  /** Adds a record; must fail if the id already exists (opening material is never overwritten). */
  addRecord(record: VaultRecord): Promise<void>
  /**
   * Atomically writes optional vault metadata and a batch of new records: either everything is
   * written or nothing is. Fails with RecordExistsError if any id already exists.
   */
  writeBatch(batch: { meta?: VaultMeta; records: VaultRecord[] }): Promise<void>
  listRecords(): Promise<VaultRecord[]>
  deleteRecord(id: string): Promise<void>
}

export class RecordExistsError extends Error {
  constructor(message = 'A prepared bid already exists for this tender and supplier identity. It is never overwritten.') { super(message); this.name = 'RecordExistsError' }
}

/** In-memory storage for tests and for browsers without IndexedDB. Holds ciphertext only. */
export class MemoryVaultStorage implements VaultStorage {
  meta: VaultMeta | undefined
  readonly records = new Map<string, VaultRecord>()
  async getMeta() { return this.meta && structuredClone(this.meta) }
  async putMeta(meta: VaultMeta) { this.meta = structuredClone(meta) }
  async getRecord(id: string) { const r = this.records.get(id); return r && structuredClone(r) }
  async addRecord(record: VaultRecord) {
    if (this.records.has(record.id)) throw new RecordExistsError()
    this.records.set(record.id, structuredClone(record))
  }
  async writeBatch({ meta, records }: { meta?: VaultMeta; records: VaultRecord[] }) {
    const ids = new Set(records.map(r => r.id))
    if (ids.size !== records.length || records.some(r => this.records.has(r.id))) throw new RecordExistsError()
    if (meta) this.meta = structuredClone(meta)
    for (const r of records) this.records.set(r.id, structuredClone(r))
  }
  async listRecords() { return [...this.records.values()].map(r => structuredClone(r)) }
  async deleteRecord(id: string) { this.records.delete(id) }
}

const DB_NAME = 'tendershield-vault'
const DB_VERSION = 1
function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error) })
}

/** IndexedDB storage: object stores `meta` (one row) and `records` (keyed by record id). */
export class IndexedDbVaultStorage implements VaultStorage {
  private db: Promise<IDBDatabase> | undefined
  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
        if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    return this.db
  }
  private async store(name: 'meta' | 'records', mode: IDBTransactionMode) {
    return (await this.open()).transaction(name, mode).objectStore(name)
  }
  async getMeta() { return request<VaultMeta | undefined>((await this.store('meta', 'readonly')).get('meta')) }
  async putMeta(meta: VaultMeta) { await request((await this.store('meta', 'readwrite')).put(meta, 'meta')) }
  async getRecord(id: string) { return request<VaultRecord | undefined>((await this.store('records', 'readonly')).get(id)) }
  async addRecord(record: VaultRecord) {
    try { await request((await this.store('records', 'readwrite')).add(record)) } catch (error) {
      if (error instanceof DOMException && error.name === 'ConstraintError') throw new RecordExistsError()
      throw error
    }
  }
  async writeBatch({ meta, records }: { meta?: VaultMeta; records: VaultRecord[] }) {
    const db = await this.open()
    await new Promise<void>((resolve, reject) => {
      // One readwrite transaction over both stores: any failed add aborts every write in it.
      const tx = db.transaction(['meta', 'records'], 'readwrite')
      let constraint = false
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(constraint ? new RecordExistsError() : tx.error ?? new Error('Vault write aborted'))
      if (meta) tx.objectStore('meta').put(meta, 'meta')
      const store = tx.objectStore('records')
      for (const r of records) {
        const req = store.add(r)
        req.onerror = () => { if (req.error?.name === 'ConstraintError') constraint = true }
      }
    })
  }
  async listRecords() { return request<VaultRecord[]>((await this.store('records', 'readonly')).getAll()) }
  async deleteRecord(id: string) { await request((await this.store('records', 'readwrite')).delete(id)) }
}

export function defaultVaultStorage(): VaultStorage {
  return typeof indexedDB === 'undefined' ? new MemoryVaultStorage() : new IndexedDbVaultStorage()
}
