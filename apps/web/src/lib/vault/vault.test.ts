import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newPrivateBid, type PrivateBidContext } from '@tendershield/shared'
import { MemoryVaultStorage, RecordExistsError, type EncryptedBidRecord } from './storage'
import { BrowserBidVault, InvalidBackupError, MAX_BACKUP_BYTES, MAX_ITERATIONS, TamperedRecordError, VaultLockedError, WrongPassphraseError, recordId, secretRecordId } from './vault'
import type { SecretContext } from './storage'

// Synthetic test material only.
const PASS = 'correct horse battery staple'
const ITER = 100_000
const ctx = (n: number): PrivateBidContext => ({ network: 'midnight-preview', contract: String(n).repeat(64).slice(0, 64), tender: 'b'.repeat(64), supplier: 'c'.repeat(64) })
const secret = () => Uint8Array.from({ length: 32 }, (_, i) => i + 1)
const bid = (amount = 1_650_000_000n) => newPrivateBid(secret(), amount, 5n, 3n)
const flip = (b64: string) => { const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); bytes[0]! ^= 1; return btoa(String.fromCharCode(...bytes)) }

let fetchSpy: ReturnType<typeof vi.fn>
beforeEach(() => { fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy) })
afterEach(() => { expect(fetchSpy).not.toHaveBeenCalled(); vi.unstubAllGlobals() })

async function newVault() {
  const storage = new MemoryVaultStorage()
  const vault = new BrowserBidVault(storage, { iterations: ITER })
  await vault.initialize(PASS)
  return { storage, vault }
}

describe('encrypted private bid vault', () => {
  it('round-trips a bid and stores only ciphertext', async () => {
    const { storage, vault } = await newVault()
    const b = bid()
    await vault.save(ctx(1), b)
    expect(await vault.load(ctx(1))).toEqual(b)
    const persisted = JSON.stringify({ meta: storage.meta, records: [...storage.records.values()] })
    for (const plain of ['1650000000', Buffer.from(b.nonce).toString('hex'), Buffer.from(b.identitySecret).toString('hex'), PASS]) expect(persisted).not.toContain(plain)
    expect(storage.meta?.kdf).toMatchObject({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITER })
  })

  it('uses a fresh random IV and salt for every encryption', async () => {
    const a = await newVault(), b = await newVault()
    expect(a.storage.meta!.kdf.salt).not.toBe(b.storage.meta!.kdf.salt)
    await a.vault.save(ctx(1), bid())
    await a.vault.save(ctx(2), bid())
    const ivs = [...a.storage.records.values()].map(r => r.iv)
    expect(new Set(ivs).size).toBe(2)
  })

  it('rejects a wrong passphrase and requires unlocking', async () => {
    const { storage, vault } = await newVault()
    await vault.save(ctx(1), bid())
    vault.lock()
    await expect(vault.load(ctx(1))).rejects.toBeInstanceOf(VaultLockedError)
    const other = new BrowserBidVault(storage, { iterations: ITER })
    await expect(other.unlock('wrong passphrase!!')).rejects.toBeInstanceOf(WrongPassphraseError)
    expect(other.unlocked).toBe(false)
    await other.unlock(PASS)
    expect((await other.load(ctx(1)))?.amount).toBe(1_650_000_000n)
  })

  it('rejects tampered ciphertext and tampered authenticated metadata', async () => {
    const { storage, vault } = await newVault()
    await vault.save(ctx(1), bid())
    const id = await recordId(ctx(1))
    const original = (storage.records.get(id) as EncryptedBidRecord)
    storage.records.set(id, { ...original, ciphertext: flip(original.ciphertext) })
    await expect(vault.load(ctx(1))).rejects.toBeInstanceOf(TamperedRecordError)
    storage.records.set(id, { ...original, iv: flip(original.iv) })
    await expect(vault.load(ctx(1))).rejects.toBeInstanceOf(TamperedRecordError)
    // Context is bound as AAD: re-labelling the stored context breaks authentication.
    storage.records.set(id, { ...original, context: { ...original.context, supplier: 'd'.repeat(64) } })
    const moved = { ...ctx(1), supplier: 'd'.repeat(64) }
    storage.records.set(await recordId(moved), { ...original, id: await recordId(moved), context: moved })
    await expect(vault.load(moved)).rejects.toBeInstanceOf(TamperedRecordError)
  })

  it('isolates records by context and never overwrites opening material', async () => {
    const { vault } = await newVault()
    await vault.save(ctx(1), bid(100n))
    await vault.save(ctx(2), bid(200n))
    expect((await vault.load(ctx(1)))?.amount).toBe(100n)
    expect((await vault.load(ctx(2)))?.amount).toBe(200n)
    expect(await vault.load(ctx(3))).toBeUndefined()
    await expect(vault.save(ctx(1), bid(300n))).rejects.toBeInstanceOf(RecordExistsError)
    expect((await vault.load(ctx(1)))?.amount).toBe(100n)
    expect((await vault.list()).map(e => e.context.contract)).toEqual([ctx(1).contract, ctx(2).contract])
  })

  it('exports an encrypted backup and restores it on a fresh browser profile', async () => {
    const { vault } = await newVault()
    // Distinctive plaintext needles: a short needle such as "111" occasionally occurs by chance in
    // random base64 ciphertext and made this test flaky (about 1 run in 30 under load).
    const first = bid(1_234_567_891n), second = bid(222n)
    await vault.save(ctx(1), first)
    await vault.save(ctx(2), second)
    const backup = await vault.exportEncryptedBackup()
    const text = new TextDecoder().decode(backup)
    for (const plain of ['1234567891', Buffer.from(first.nonce).toString('hex'), Buffer.from(first.identitySecret).toString('hex'), Buffer.from(first.nonce).toString('base64'), PASS]) expect(text).not.toContain(plain)
    const fresh = new BrowserBidVault(new MemoryVaultStorage(), { iterations: ITER })
    await expect(fresh.restore(backup, 'not the passphrase')).rejects.toBeInstanceOf(WrongPassphraseError)
    expect(await fresh.restore(backup, PASS)).toEqual({ added: 2, skipped: 0 })
    expect((await fresh.load(ctx(2)))?.amount).toBe(222n)
  })

  it('restores into an existing vault with a different key, keeping existing records', async () => {
    const a = await newVault()
    await a.vault.save(ctx(1), bid(111n))
    const backup = await a.vault.exportEncryptedBackup()
    const b = await newVault()
    await b.vault.save(ctx(1), bid(999n))
    expect(await b.vault.restore(backup, PASS)).toEqual({ added: 0, skipped: 1 })
    expect((await b.vault.load(ctx(1)))?.amount).toBe(999n)
    await expect(b.vault.importEncryptedBackup(backup)).rejects.toBeInstanceOf(InvalidBackupError)
  })

  it('rejects corrupted or foreign backups', async () => {
    const { vault } = await newVault()
    await vault.save(ctx(1), bid())
    const backup = JSON.parse(new TextDecoder().decode(await vault.exportEncryptedBackup())) as { payload: { ciphertext: string }; kdf: { iterations: number } }
    const tampered = structuredClone(backup); tampered.payload.ciphertext = flip(tampered.payload.ciphertext)
    await expect(vault.importEncryptedBackup(new TextEncoder().encode(JSON.stringify(tampered)))).rejects.toBeInstanceOf(TamperedRecordError)
    const weak = structuredClone(backup); weak.kdf.iterations = 1000
    await expect(vault.restore(new TextEncoder().encode(JSON.stringify(weak)), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    await expect(vault.restore(new TextEncoder().encode('not json'), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
  })

  it('enforces passphrase length, KDF floor and valid contexts', async () => {
    await expect(new BrowserBidVault(new MemoryVaultStorage(), { iterations: ITER }).initialize('short')).rejects.toThrow(/at least 12/)
    expect(() => new BrowserBidVault(new MemoryVaultStorage(), { iterations: 1000 })).toThrow()
    const { vault } = await newVault()
    await expect(vault.initialize(PASS)).rejects.toThrow(/already exists/)
    await expect(vault.save({ ...ctx(1), contract: 'XYZ' }, bid())).rejects.toThrow()
  })

  it('rejects tampered vault metadata and cannot read another vault\'s records', async () => {
    const a = await newVault(), b = await newVault()
    await a.vault.save(ctx(1), bid())
    const id = await recordId(ctx(1))
    b.storage.records.set(id, a.storage.records.get(id)!)
    await expect(b.vault.load(ctx(1))).rejects.toBeInstanceOf(TamperedRecordError)
    const meta = a.storage.meta!
    a.storage.meta = { ...meta, kdf: { ...meta.kdf, salt: b.storage.meta!.kdf.salt } }
    await expect(new BrowserBidVault(a.storage, { iterations: ITER }).unlock(PASS)).rejects.toBeInstanceOf(WrongPassphraseError)
    a.storage.meta = { ...meta, kdf: { ...meta.kdf, salt: 'AAAA' } }
    await expect(new BrowserBidVault(a.storage, { iterations: ITER }).unlock(PASS)).rejects.toBeInstanceOf(TamperedRecordError)
    a.storage.meta = { ...meta, check: { ...meta.check, ciphertext: flip(meta.check.ciphertext) } }
    await expect(new BrowserBidVault(a.storage, { iterations: ITER }).unlock(PASS)).rejects.toBeInstanceOf(WrongPassphraseError)
  })

  it('normalizes the passphrase (NFC) so the same text unlocks on another keyboard', async () => {
    const storage = new MemoryVaultStorage()
    await new BrowserBidVault(storage, { iterations: ITER }).initialize('caf\u00e9 passphrase long')
    await expect(new BrowserBidVault(storage, { iterations: ITER }).unlock('cafe\u0301 passphrase long')).resolves.toBeUndefined()
  })
})

describe('hostile or malformed backups (all-or-nothing restore)', () => {
  const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))
  async function backupWith(mutate: (storage: MemoryVaultStorage) => void | Promise<void>) {
    const { storage, vault } = await newVault()
    await vault.save(ctx(1), bid(111n))
    await vault.save(ctx(2), bid(222n))
    await mutate(storage)
    return vault.exportEncryptedBackup()
  }
  const expectEmpty = (s: MemoryVaultStorage) => { expect(s.meta).toBeUndefined(); expect(s.records.size).toBe(0) }

  it('refuses oversized files and excessive key-derivation cost before deriving a key', async () => {
    const { vault } = await newVault()
    const parsed = JSON.parse(new TextDecoder().decode(await vault.exportEncryptedBackup())) as { kdf: { iterations: number; salt: string } }
    const target = new MemoryVaultStorage()
    const fresh = new BrowserBidVault(target, { iterations: ITER })
    const started = Date.now()
    await expect(fresh.restore(encode({ ...parsed, kdf: { ...parsed.kdf, iterations: MAX_ITERATIONS + 1 } }), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    await expect(fresh.restore(encode({ ...parsed, kdf: { ...parsed.kdf, iterations: 1e12 } }), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    expect(Date.now() - started).toBeLessThan(1000)
    await expect(fresh.restore(encode({ ...parsed, kdf: { ...parsed.kdf, salt: 'AAAA' } }), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    await expect(fresh.restore(new Uint8Array(MAX_BACKUP_BYTES + 1), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    await expect(fresh.restore(encode([1, 2]), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    await expect(fresh.restore(encode({ ...parsed, format: 'TenderShield.vault-backup.v2' }), PASS)).rejects.toBeInstanceOf(InvalidBackupError)
    expectEmpty(target)
  })

  it('writes nothing when any record fails authentication', async () => {
    const backup = await backupWith(async s => { const id = await recordId(ctx(2)); const r = (s.records.get(id) as EncryptedBidRecord); s.records.set(id, { ...r, ciphertext: flip(r.ciphertext) }) })
    const target = new MemoryVaultStorage()
    await expect(new BrowserBidVault(target, { iterations: ITER }).restore(backup, PASS)).rejects.toBeInstanceOf(TamperedRecordError)
    expectEmpty(target)
  })

  it('rejects unsupported versions, unbound ids, invalid contexts and duplicates without partial writes', async () => {
    const cases: ((s: MemoryVaultStorage, id: string) => void)[] = [
      (s, id) => { s.records.set(id, { ...(s.records.get(id) as EncryptedBidRecord), format: 'TenderShield.bid-record.v2' as 'TenderShield.bid-record.v1' }) },
      (s, id) => { s.records.set(id, { ...(s.records.get(id) as EncryptedBidRecord), id: 'f'.repeat(64) }) },
      (s, id) => { const r = (s.records.get(id) as EncryptedBidRecord); s.records.set(id, { ...r, context: { ...r.context, contract: 'XYZ' } }) },
      (s, id) => { const r = (s.records.get(id) as EncryptedBidRecord); s.records.set(id, { ...r, context: { ...r.context, network: 'mainnet' as 'midnight-preview' } }) },
      (s, id) => { s.records.set('copy', (s.records.get(id) as EncryptedBidRecord)) },
    ]
    for (const mutate of cases) {
      const backup = await backupWith(async s => mutate(s, await recordId(ctx(2))))
      const target = new MemoryVaultStorage()
      await expect(new BrowserBidVault(target, { iterations: ITER }).restore(backup, PASS)).rejects.toBeInstanceOf(InvalidBackupError)
      expectEmpty(target)
    }
  })

  it('does not write into a locked existing vault', async () => {
    const backup = await backupWith(() => {})
    const { storage, vault } = await newVault()
    vault.lock()
    await expect(vault.restore(backup, PASS)).rejects.toBeInstanceOf(VaultLockedError)
    expect(storage.records.size).toBe(0)
  })

  it('aborts the whole batch if a concurrent writer adds one of the records first', async () => {
    const backup = await backupWith(() => {})
    const { storage, vault } = await newVault()
    const racing = Object.assign(Object.create(Object.getPrototypeOf(storage) as object) as MemoryVaultStorage, storage)
    // Simulate a write landing between the existence check and the batch: the check sees nothing.
    racing.getRecord = async () => undefined
    await vault.save(ctx(2), bid(999n))
    const view = new BrowserBidVault(racing, { iterations: ITER })
    await view.unlock(PASS)
    await expect(view.restore(backup, PASS)).rejects.toBeInstanceOf(RecordExistsError)
    expect(storage.records.size).toBe(1)
    expect((await vault.load(ctx(2)))?.amount).toBe(999n)
  })

  it('imports a same-key backup atomically and reports added and skipped records', async () => {
    const { storage, vault } = await newVault()
    await vault.save(ctx(1), bid(111n))
    await vault.save(ctx(2), bid(222n))
    const backup = await vault.exportEncryptedBackup()
    await vault.remove(await recordId(ctx(2)))
    expect(await vault.mergeEncryptedBackup(backup)).toEqual({ added: 1, skipped: 1 })
    await expect(vault.importEncryptedBackup(backup)).resolves.toBeUndefined()
    expect(storage.records.size).toBe(2)
    expect((await vault.load(ctx(2)))?.amount).toBe(222n)
  })
})

describe('identity and maintenance-key records (M06)', () => {
  const sctx = (kind: SecretContext['kind'], h = 'a'): SecretContext => ({ network: 'midnight-preview', kind, handle: h.repeat(64) })
  const SECRET = '11'.repeat(32)
  it('stores identities write-once and only as ciphertext', async () => {
    const { storage, vault } = await newVault()
    await vault.saveSecret(sctx('buyer-identity'), { secret: SECRET, label: 'Buyer test identity' })
    expect(await vault.loadSecret(sctx('buyer-identity'))).toEqual({ secret: SECRET, label: 'Buyer test identity', publicData: undefined })
    await expect(vault.saveSecret(sctx('buyer-identity'), { secret: '22'.repeat(32), label: 'x' })).rejects.toBeInstanceOf(RecordExistsError)
    expect(JSON.stringify([...storage.records.values()])).not.toContain(SECRET)
    expect(await vault.list()).toEqual([])
    expect((await vault.listSecrets('buyer-identity')).map(e => e.context.kind)).toEqual(['buyer-identity'])
    expect(await vault.loadSecret(sctx('supplier-identity'))).toBeUndefined()
  })
  it('binds kind and handle as authenticated data', async () => {
    const { storage, vault } = await newVault()
    await vault.saveSecret(sctx('maintenance-key'), { secret: SECRET, label: 'k', publicData: { address: 'a'.repeat(64) } })
    const id = await secretRecordId(sctx('maintenance-key'))
    const original = storage.records.get(id)!
    const moved = sctx('maintenance-key', 'b')
    storage.records.set(await secretRecordId(moved), { ...original, id: await secretRecordId(moved), context: moved } as never)
    await expect(vault.loadSecret(moved)).rejects.toBeInstanceOf(TamperedRecordError)
    storage.records.set(id, { ...original, ciphertext: flip(original.ciphertext) })
    await expect(vault.loadSecret(sctx('maintenance-key'))).rejects.toBeInstanceOf(TamperedRecordError)
  })
  it('rejects malformed contexts and payloads, and requires an unlocked vault', async () => {
    const { vault } = await newVault()
    await expect(vault.saveSecret({ ...sctx('buyer-identity'), handle: 'XYZ' }, { secret: SECRET, label: '' })).rejects.toThrow(/handle/)
    await expect(vault.saveSecret({ ...sctx('buyer-identity'), kind: 'wallet-seed' as never }, { secret: SECRET, label: '' })).rejects.toThrow(/kind/)
    await expect(vault.saveSecret(sctx('buyer-identity'), { secret: 'not hex', label: '' })).rejects.toThrow(/hex/)
    vault.lock()
    await expect(vault.loadSecret(sctx('buyer-identity'))).rejects.toBeInstanceOf(VaultLockedError)
  })
  it('backs up and restores bids and secrets together', async () => {
    const { vault } = await newVault()
    const b = bid()
    await vault.save(ctx(1), b)
    await vault.saveSecret(sctx('supplier-identity'), { secret: SECRET, label: 'Supplier A' })
    await vault.saveSecret(sctx('maintenance-key'), { secret: '33'.repeat(32), label: 'Tender key', publicData: { budget: '1' } })
    const backup = await vault.exportEncryptedBackup()
    expect(new TextDecoder().decode(backup)).not.toContain(SECRET)
    const target = new BrowserBidVault(new MemoryVaultStorage(), { iterations: ITER })
    expect(await target.restore(backup, PASS)).toEqual({ added: 3, skipped: 0 })
    expect(await target.loadSecret(sctx('supplier-identity'))).toMatchObject({ secret: SECRET })
    expect(await target.loadSecret(sctx('maintenance-key'))).toMatchObject({ publicData: { budget: '1' } })
    expect(await target.load(ctx(1))).toEqual(b)
    expect(await vault.mergeEncryptedBackup(backup)).toEqual({ added: 0, skipped: 3 })
  })
})
