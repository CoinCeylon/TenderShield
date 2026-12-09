// Encrypted private bid vault (implements the shared EncryptedBidStore interface).
//
// - Key: PBKDF2-HMAC-SHA-256 over the passphrase with a random 16-byte salt (default 600,000
//   iterations) derives a non-extractable AES-GCM-256 CryptoKey. The key exists only in memory
//   while unlocked; lock() drops the reference. The passphrase is never stored.
// - Records: AES-GCM with a fresh random 12-byte IV per encryption. The record format, id and
//   public context (network, contract, tender, supplier identity) are bound as additional
//   authenticated data, so a record moved to another context or edited fails to decrypt.
// - Backup: the whole record set re-encrypted under the vault key with its own IV and AAD,
//   plus the public KDF parameters needed to re-derive the key from the passphrase.
//
// Limits (documented in M05_EVIDENCE.md): JavaScript cannot reliably erase memory; this does not
// protect against malicious extensions, compromised application code or an untrusted prover.
import type { EncryptedBidStore, PrivateBidContext, PrivateBidV2 } from '@tendershield/shared'
import { canonical, sha256Hex } from '../digest'
import { RecordExistsError, type EncryptedBidRecord, type EncryptedSecretRecord, type SecretContext, type SecretKind, type StoredContext, type VaultMeta, type VaultRecord, type VaultStorage } from './storage'

export const DEFAULT_ITERATIONS = 600_000
export const MIN_ITERATIONS = 100_000
export const MIN_PASSPHRASE_LENGTH = 12
/** Upper bounds for untrusted backups: stop a crafted file from hanging the tab or filling storage. */
export const MAX_ITERATIONS = 5_000_000
export const MAX_BACKUP_BYTES = 1_048_576
export const MAX_BACKUP_RECORDS = 1_000
const CHECK_TEXT = 'TenderShield.vault.v1 key check'
const CHECK_AAD = 'TenderShield.vault.v1/check'
const BACKUP_FORMAT = 'TenderShield.vault-backup.v1'

export class VaultLockedError extends Error { constructor() { super('The vault is locked.'); this.name = 'VaultLockedError' } }
export class WrongPassphraseError extends Error { constructor() { super('The passphrase is incorrect.'); this.name = 'WrongPassphraseError' } }
export class TamperedRecordError extends Error { constructor(what = 'record') { super(`The encrypted ${what} failed authentication (corrupted, tampered or bound to another context).`); this.name = 'TamperedRecordError' } }
export class InvalidBackupError extends Error { constructor(why: string) { super(`Invalid backup: ${why}`); this.name = 'InvalidBackupError' } }

const enc = new TextEncoder()
const dec = new TextDecoder()
const b64 = (bytes: Uint8Array) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s) }
const unb64 = (text: string) => { const s = atob(text); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out }
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const unhex = (text: string) => { if (!/^([0-9a-f]{2})*$/.test(text)) throw new TamperedRecordError(); return Uint8Array.from(text.match(/../g) ?? [], h => parseInt(h, 16)) }
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const HEX64 = /^[0-9a-f]{64}$/

function checkContext(context: PrivateBidContext): StoredContext {
  if (context.network !== 'midnight-preview') throw new Error('Only midnight-preview contexts are supported.')
  for (const field of ['contract', 'tender', 'supplier'] as const) if (!HEX64.test(context[field])) throw new Error(`${field} must be 64 lowercase hex characters`)
  return { network: context.network, contract: context.contract, tender: context.tender, supplier: context.supplier }
}

export async function recordId(context: PrivateBidContext): Promise<string> {
  return sha256Hex(`TenderShield.bid-record.v1|${canonical(checkContext(context))}`)
}

function recordAad(id: string, context: StoredContext): Uint8Array {
  return enc.encode(canonical({ format: 'TenderShield.bid-record.v1', id, context }))
}

// ---- Secret records (M06): application identities and contract maintenance keys ------------
const SECRET_FORMAT = 'TenderShield.secret-record.v1'
const SECRET_KINDS: readonly SecretKind[] = ['buyer-identity', 'supplier-identity', 'maintenance-key']
function checkSecretContext(context: SecretContext): SecretContext {
  if (context.network !== 'midnight-preview') throw new Error('Only midnight-preview contexts are supported.')
  if (!SECRET_KINDS.includes(context.kind)) throw new Error('Unknown secret kind.')
  if (!HEX64.test(context.handle)) throw new Error('handle must be 64 lowercase hex characters')
  return { network: context.network, kind: context.kind, handle: context.handle }
}
export async function secretRecordId(context: SecretContext): Promise<string> {
  return sha256Hex(`${SECRET_FORMAT}|${canonical(checkSecretContext(context))}`)
}
function secretAad(id: string, context: SecretContext): Uint8Array {
  return enc.encode(canonical({ format: SECRET_FORMAT, id, context }))
}
/** Plaintext of a secret record. `secret` is hex; `publicData` is non-secret JSON kept alongside (e.g. the deployed configuration). */
export interface SecretPayload { secret: string; label: string; publicData?: unknown }
const MAX_SECRET_BYTES = 32_768
function serializeSecret(payload: SecretPayload): Uint8Array {
  if (!/^([0-9a-f]{2}){1,256}$/.test(payload.secret)) throw new Error('secret must be lowercase hex')
  if (typeof payload.label !== 'string' || payload.label.length > 80) throw new Error('label must be at most 80 characters')
  const bytes = enc.encode(JSON.stringify({ v: 1, secret: payload.secret, label: payload.label, publicData: payload.publicData ?? null }))
  if (bytes.length > MAX_SECRET_BYTES) throw new Error('secret record too large')
  return bytes
}
function parseSecret(bytes: Uint8Array): SecretPayload {
  let body: { v?: unknown; secret?: unknown; label?: unknown; publicData?: unknown }
  try { body = JSON.parse(dec.decode(bytes)) as typeof body } catch { throw new TamperedRecordError() }
  if (body.v !== 1 || typeof body.secret !== 'string' || !/^([0-9a-f]{2}){1,256}$/.test(body.secret) || typeof body.label !== 'string') throw new TamperedRecordError()
  return { secret: body.secret, label: body.label, publicData: body.publicData ?? undefined }
}
export interface SecretEntry { id: string; context: SecretContext; createdAt: string }
const isSecret = (r: VaultRecord): r is EncryptedSecretRecord => r.format === SECRET_FORMAT
const aadFor = (r: VaultRecord) => isSecret(r) ? secretAad(r.id, r.context) : recordAad(r.id, r.context)

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  if (!Number.isSafeInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) throw new Error('KDF iteration count outside the vault limits')
  if (salt.length !== 16) throw new Error('KDF salt must be 16 bytes')
  // NFC so the same passphrase typed on another device or keyboard derives the same key.
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function seal(key: CryptoKey, plaintext: Uint8Array, aad: Uint8Array) {
  const iv = random(12)
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource }, key, plaintext as BufferSource))
  return { iv: b64(iv), ciphertext: b64(ciphertext) }
}
async function open(key: CryptoKey, sealed: { iv: string; ciphertext: string }, aad: Uint8Array): Promise<Uint8Array> {
  let iv: Uint8Array, data: Uint8Array
  try { iv = unb64(sealed.iv); data = unb64(sealed.ciphertext) } catch { throw new TamperedRecordError() }
  if (iv.length !== 12) throw new TamperedRecordError()
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource }, key, data as BufferSource))
  } catch { throw new TamperedRecordError() }
}

interface BidPlaintext { v: 2; identitySecret: string; nonce: string; amount: string; experience: string; warranty: string }
function serializeBid(bid: PrivateBidV2): Uint8Array {
  const body: BidPlaintext = { v: 2, identitySecret: hex(bid.identitySecret), nonce: hex(bid.nonce), amount: bid.amount.toString(), experience: bid.experience.toString(), warranty: bid.warranty.toString() }
  return enc.encode(JSON.stringify(body))
}
function parseBid(bytes: Uint8Array): PrivateBidV2 {
  let body: BidPlaintext
  try { body = JSON.parse(dec.decode(bytes)) as BidPlaintext } catch { throw new TamperedRecordError() }
  const d = /^(0|[1-9][0-9]*)$/
  if (body.v !== 2 || !HEX64.test(body.identitySecret) || !HEX64.test(body.nonce) || ![body.amount, body.experience, body.warranty].every(x => typeof x === 'string' && d.test(x))) throw new TamperedRecordError()
  return { identitySecret: unhex(body.identitySecret), nonce: unhex(body.nonce), amount: BigInt(body.amount), experience: BigInt(body.experience), warranty: BigInt(body.warranty) }
}

export interface VaultEntry { id: string; context: StoredContext; createdAt: string }

export class BrowserBidVault implements EncryptedBidStore {
  private key: CryptoKey | null = null
  private meta: VaultMeta | null = null
  private readonly storage: VaultStorage
  private readonly iterations: number
  constructor(storage: VaultStorage, options: { iterations?: number } = {}) {
    this.storage = storage
    this.iterations = options.iterations ?? DEFAULT_ITERATIONS
    if (this.iterations < MIN_ITERATIONS || this.iterations > MAX_ITERATIONS) throw new Error('KDF iteration count outside the vault limits')
  }

  get unlocked(): boolean { return this.key !== null }
  async initialized(): Promise<boolean> { return (await this.storage.getMeta()) !== undefined }

  /** Creates a new empty vault. Refuses to replace an existing one. */
  async initialize(passphrase: string): Promise<void> {
    if (passphrase.normalize('NFC').length < MIN_PASSPHRASE_LENGTH) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`)
    if (await this.storage.getMeta()) throw new Error('A vault already exists in this browser profile.')
    const salt = random(16)
    const key = await deriveKey(passphrase, salt, this.iterations)
    const check = await seal(key, enc.encode(CHECK_TEXT), enc.encode(CHECK_AAD))
    const meta: VaultMeta = { format: 'TenderShield.vault.v1', kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: this.iterations, salt: b64(salt) }, check, createdAt: new Date().toISOString() }
    await this.storage.putMeta(meta)
    this.key = key
    this.meta = meta
  }

  async unlock(passphrase: string): Promise<void> {
    const meta = await this.storage.getMeta()
    if (!meta) throw new Error('No vault exists in this browser profile.')
    let key: CryptoKey
    try { key = await deriveKey(passphrase, unb64(meta.kdf.salt), meta.kdf.iterations) } catch { throw new TamperedRecordError('vault metadata') }
    try { await open(key, meta.check, enc.encode(CHECK_AAD)) } catch { throw new WrongPassphraseError() }
    this.key = key
    this.meta = meta
  }

  /** Drops the in-memory key. Decrypted bids previously returned to callers are the caller's to discard. */
  lock(): void { this.key = null; this.meta = null }

  private requireKey(): CryptoKey { if (!this.key) throw new VaultLockedError(); return this.key }

  async list(): Promise<VaultEntry[]> {
    this.requireKey()
    return (await this.storage.listRecords()).filter((r): r is EncryptedBidRecord => r.format === 'TenderShield.bid-record.v1').map(r => ({ id: r.id, context: r.context, createdAt: r.createdAt })).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  /** Identities and maintenance keys (public context only). */
  async listSecrets(kind?: SecretKind): Promise<SecretEntry[]> {
    this.requireKey()
    return (await this.storage.listRecords()).filter(isSecret).filter(r => !kind || r.context.kind === kind).map(r => ({ id: r.id, context: r.context, createdAt: r.createdAt })).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  /** Write-once: an identity or maintenance key is never overwritten. Resolves only after the encrypted record is stored. */
  async saveSecret(context: SecretContext, payload: SecretPayload): Promise<void> {
    const key = this.requireKey()
    const ctx = checkSecretContext(context)
    const id = await secretRecordId(ctx)
    const record: EncryptedSecretRecord = { format: SECRET_FORMAT, id, context: ctx, ...(await seal(key, serializeSecret(payload), secretAad(id, ctx))), createdAt: new Date().toISOString() }
    if (await this.storage.getRecord(id)) throw new RecordExistsError('This identity or key is already stored. It is never overwritten.')
    await this.storage.addRecord(record)
  }

  async loadSecret(context: SecretContext): Promise<SecretPayload | undefined> {
    const key = this.requireKey()
    const ctx = checkSecretContext(context)
    const id = await secretRecordId(ctx)
    const record = await this.storage.getRecord(id)
    if (!record) return undefined
    if (!isSecret(record) || record.id !== id) throw new TamperedRecordError()
    return parseSecret(await open(key, record, secretAad(id, ctx)))
  }

  async save(context: PrivateBidContext, bid: PrivateBidV2): Promise<void> {
    const key = this.requireKey()
    const ctx = checkContext(context)
    if (bid.identitySecret.length !== 32 || bid.nonce.length !== 32) throw new Error('identity secret and nonce must be 32 bytes')
    const id = await recordId(ctx)
    const sealed = await seal(key, serializeBid(bid), recordAad(id, ctx))
    const record: EncryptedBidRecord = { format: 'TenderShield.bid-record.v1', id, context: ctx, ...sealed, createdAt: new Date().toISOString() }
    if (await this.storage.getRecord(id)) throw new RecordExistsError()
    await this.storage.addRecord(record)
  }

  async load(context: PrivateBidContext): Promise<PrivateBidV2 | undefined> {
    const key = this.requireKey()
    const ctx = checkContext(context)
    const id = await recordId(ctx)
    const record = await this.storage.getRecord(id)
    if (!record) return undefined
    if (record.format !== 'TenderShield.bid-record.v1' || record.id !== id) throw new TamperedRecordError()
    return parseBid(await open(key, record, recordAad(id, record.context)))
  }

  async remove(id: string): Promise<void> { this.requireKey(); await this.storage.deleteRecord(id) }

  /** Encrypted backup of every record. Restoring needs the same passphrase. */
  async exportEncryptedBackup(): Promise<Uint8Array> {
    const key = this.requireKey()
    const meta = this.meta!
    const records = await this.storage.listRecords()
    const inner = await seal(key, enc.encode(JSON.stringify(records)), enc.encode(BACKUP_FORMAT))
    return enc.encode(JSON.stringify({ format: BACKUP_FORMAT, kdf: meta.kdf, check: meta.check, payload: inner, exportedAt: new Date().toISOString() }))
  }

  /**
   * Imports a backup made with this vault's key (same salt). Use restore() for another device.
   * All-or-nothing: every record is validated and authenticated before one atomic write.
   */
  async importEncryptedBackup(backup: Uint8Array): Promise<void> { await this.mergeEncryptedBackup(backup) }

  /** importEncryptedBackup with the number of records added and skipped. */
  async mergeEncryptedBackup(backup: Uint8Array): Promise<{ added: number; skipped: number }> {
    const key = this.requireKey()
    const parsed = parseBackup(backup)
    if (parsed.kdf.salt !== this.meta!.kdf.salt || parsed.kdf.iterations !== this.meta!.kdf.iterations) throw new InvalidBackupError('made with a different vault key; use restore with its passphrase')
    const records = await decryptBackup(key, parsed)
    for (const r of records) await open(key, r, aadFor(r))
    const fresh: VaultRecord[] = []
    for (const r of records) if (!(await this.storage.getRecord(r.id))) fresh.push(r)
    await this.storage.writeBatch({ records: fresh })
    return { added: fresh.length, skipped: records.length - fresh.length }
  }

  /**
   * Restores a backup with its passphrase. On a browser without a vault the backup's KDF
   * parameters are adopted; into an unlocked vault the records are re-encrypted under its key.
   * Existing records are never overwritten. All-or-nothing: every record is authenticated and
   * re-encrypted in memory first, then the vault metadata (if new) and the records are written in
   * one atomic batch. Returns the number of records added and skipped.
   */
  async restore(backup: Uint8Array, passphrase: string): Promise<{ added: number; skipped: number }> {
    const parsed = parseBackup(backup)
    const backupKey = await deriveKey(passphrase, unb64(parsed.kdf.salt), parsed.kdf.iterations)
    try { await open(backupKey, parsed.check, enc.encode(CHECK_AAD)) } catch { throw new WrongPassphraseError() }
    const records = await decryptBackup(backupKey, parsed)
    const existingMeta = await this.storage.getMeta()
    const newMeta: VaultMeta | undefined = existingMeta ? undefined : { format: 'TenderShield.vault.v1', kdf: parsed.kdf, check: parsed.check, createdAt: new Date().toISOString() }
    const targetKey = newMeta ? backupKey : this.requireKey()
    const fresh: VaultRecord[] = []
    let skipped = 0
    for (const r of records) {
      if (isSecret(r)) {
        const plain = await open(backupKey, r, secretAad(r.id, r.context))
        try {
          const payload = parseSecret(plain)
          if (await this.storage.getRecord(r.id)) { skipped++; continue }
          fresh.push({ format: SECRET_FORMAT, id: r.id, context: r.context, ...(await seal(targetKey, serializeSecret(payload), secretAad(r.id, r.context))), createdAt: new Date().toISOString() })
        } finally { plain.fill(0) }
        continue
      }
      const bid = parseBid(await open(backupKey, r, recordAad(r.id, r.context)))
      try {
        if (await this.storage.getRecord(r.id)) { skipped++; continue }
        fresh.push({ format: 'TenderShield.bid-record.v1', id: r.id, context: r.context, ...(await seal(targetKey, serializeBid(bid), recordAad(r.id, r.context))), createdAt: new Date().toISOString() })
      } finally { bid.identitySecret.fill(0); bid.nonce.fill(0) }
    }
    await this.storage.writeBatch({ meta: newMeta, records: fresh })
    if (newMeta) { this.key = backupKey; this.meta = newMeta }
    return { added: fresh.length, skipped }
  }
}

interface ParsedBackup { kdf: VaultMeta['kdf']; check: VaultMeta['check']; payload: { iv: string; ciphertext: string } }
const isSealed = (x: unknown): x is { iv: string; ciphertext: string } => typeof x === 'object' && x !== null && typeof (x as { iv?: unknown }).iv === 'string' && typeof (x as { ciphertext?: unknown }).ciphertext === 'string'
function parseBackup(bytes: Uint8Array): ParsedBackup {
  if (bytes.length > MAX_BACKUP_BYTES) throw new InvalidBackupError(`larger than ${MAX_BACKUP_BYTES} bytes`)
  let value: unknown
  try { value = JSON.parse(dec.decode(bytes)) } catch { throw new InvalidBackupError('not a TenderShield backup file') }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidBackupError('not a TenderShield backup file')
  const v = value as Partial<ParsedBackup> & { format?: unknown }
  if (v.format !== BACKUP_FORMAT) throw new InvalidBackupError('unsupported format or version')
  const kdf = v.kdf
  if (!kdf || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || !Number.isSafeInteger(kdf.iterations) || kdf.iterations < MIN_ITERATIONS || kdf.iterations > MAX_ITERATIONS || typeof kdf.salt !== 'string') throw new InvalidBackupError('unsupported key derivation parameters')
  let salt: Uint8Array
  try { salt = unb64(kdf.salt) } catch { throw new InvalidBackupError('malformed salt') }
  if (salt.length !== 16) throw new InvalidBackupError('malformed salt')
  if (!isSealed(v.check) || !isSealed(v.payload)) throw new InvalidBackupError('missing encrypted sections')
  return { kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: kdf.iterations, salt: kdf.salt }, check: { iv: v.check.iv, ciphertext: v.check.ciphertext }, payload: { iv: v.payload.iv, ciphertext: v.payload.ciphertext } }
}

/** Decrypts the authenticated record list and validates every record's version, id and context binding. */
async function decryptBackup(key: CryptoKey, parsed: ParsedBackup): Promise<VaultRecord[]> {
  let bytes: Uint8Array
  try { bytes = await open(key, parsed.payload, enc.encode(BACKUP_FORMAT)) } catch { throw new TamperedRecordError('backup') }
  let list: unknown
  try { list = JSON.parse(dec.decode(bytes)) } catch { throw new TamperedRecordError('backup') }
  if (!Array.isArray(list)) throw new TamperedRecordError('backup')
  if (list.length > MAX_BACKUP_RECORDS) throw new InvalidBackupError(`more than ${MAX_BACKUP_RECORDS} records`)
  const out: VaultRecord[] = []
  const ids = new Set<string>()
  for (const item of list) {
    const s = item as Partial<EncryptedSecretRecord>
    if (typeof item === 'object' && item !== null && s.format === SECRET_FORMAT) {
      if (typeof s.id !== 'string' || typeof s.iv !== 'string' || typeof s.ciphertext !== 'string' || typeof s.createdAt !== 'string' || typeof s.context !== 'object' || s.context === null) throw new InvalidBackupError('unsupported or malformed record')
      let context: SecretContext
      try { context = checkSecretContext(s.context) } catch { throw new InvalidBackupError('record context is invalid') }
      if (s.id !== await secretRecordId(context)) throw new InvalidBackupError('record id is not bound to its context')
      if (ids.has(s.id)) throw new InvalidBackupError('duplicate record')
      ids.add(s.id)
      out.push({ format: SECRET_FORMAT, id: s.id, context, iv: s.iv, ciphertext: s.ciphertext, createdAt: s.createdAt })
      continue
    }
    const r = item as Partial<EncryptedBidRecord>
    if (typeof item !== 'object' || item === null || r.format !== 'TenderShield.bid-record.v1' || typeof r.id !== 'string' || typeof r.iv !== 'string' || typeof r.ciphertext !== 'string' || typeof r.createdAt !== 'string' || typeof r.context !== 'object' || r.context === null) throw new InvalidBackupError('unsupported or malformed record')
    let context: StoredContext
    try { context = checkContext(r.context) } catch { throw new InvalidBackupError('record context is invalid') }
    if (r.id !== await recordId(context)) throw new InvalidBackupError('record id is not bound to its context')
    if (ids.has(r.id)) throw new InvalidBackupError('duplicate record')
    ids.add(r.id)
    out.push({ format: 'TenderShield.bid-record.v1', id: r.id, context, iv: r.iv, ciphertext: r.ciphertext, createdAt: r.createdAt })
  }
  return out
}
