import { describe, expect, it } from 'vitest'
import { advanceTx, initialTx } from './transaction'
import { discoverWallets, TRANSACTION_BUILDER_VALIDATED, walletCapability } from './wallet'
import { emptyRegistryEntry, loadDrafts, MAX_REGISTRY, saveDrafts, validateDraft, type DraftInput } from './draft'

const connector = (apiVersion: string, extra: Record<string, unknown> = {}) => ({ name: 'Test Wallet', rdns: 'test.wallet', icon: '', apiVersion, connect: () => Promise.resolve({}), ...extra })
const base = { connection: null, provingProviderExposed: false, transactionBuilderValidated: false }

describe('Midnight connector discovery and capability states', () => {
  it('reports wallet unavailable when window.midnight is absent', () => {
    expect(discoverWallets({})).toEqual([])
    expect(walletCapability({ ...base, wallets: [] }).state).toBe('wallet-unavailable')
  })
  it('flags unsupported connector versions and shapes', () => {
    const wallets = discoverWallets({ midnight: { a: connector('3.0.0'), b: { name: 'No connect', apiVersion: '4.1.0' } } })
    expect(wallets.map(w => w.supported)).toEqual([false, false])
    expect(walletCapability({ ...base, wallets }).state).toBe('unsupported-connector')
  })
  it('walks disconnected, wrong network, prover unavailable and connected states', () => {
    const wallets = discoverWallets({ midnight: { w: connector('4.1.0') } })
    expect(wallets[0]!.supported).toBe(true)
    expect(walletCapability({ ...base, wallets }).state).toBe('disconnected')
    expect(walletCapability({ ...base, wallets, connection: { status: 'connected', networkId: 'mainnet' } }).state).toBe('wrong-network')
    expect(walletCapability({ ...base, wallets, connection: { status: 'connected', networkId: 'preview' } }).state).toBe('prover-unavailable')
    const connected = walletCapability({ ...base, wallets, connection: { status: 'connected', networkId: 'preview' }, provingProviderExposed: true })
    expect(connected.state).toBe('connected')
    expect(connected.blockers.join(' ')).toMatch(/not validated/)
    expect(walletCapability({ wallets, connection: { status: 'connected', networkId: 'preview' }, provingProviderExposed: true, transactionBuilderValidated: true }).state).toBe('ready')
  })
  it('keeps transaction preparation disabled in this build (no mock-success fallback)', () => {
    expect(TRANSACTION_BUILDER_VALIDATED).toBe(false)
  })
})

describe('transaction progress model', () => {
  it('never finalizes from a submission response', () => {
    let s = advanceTx(initialTx, { type: 'prepare' })
    s = advanceTx(s, { type: 'prove' })
    s = advanceTx(s, { type: 'request-approval' })
    s = advanceTx(s, { type: 'submitted', txHash: 'a'.repeat(64) })
    expect(s.stage).toBe('submitted')
    s = advanceTx(s, { type: 'observed-pending' })
    expect(() => advanceTx(s, { type: 'observed-finalized', txHash: 'b'.repeat(64), blockHeight: 1 })).toThrow(/different transaction/)
    s = advanceTx(s, { type: 'observed-finalized', txHash: 'a'.repeat(64), blockHeight: 10 })
    expect(s).toMatchObject({ stage: 'finalized', blockHeight: 10 })
  })
  it('rejects skipped stages and records failures', () => {
    expect(() => advanceTx(initialTx, { type: 'submitted', txHash: 'a'.repeat(64) })).toThrow()
    const failed = advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'fail', reason: 'proof server unavailable' })
    expect(failed).toMatchObject({ stage: 'failed', error: 'proof server unavailable' })
  })
})

describe('local tender draft validation', () => {
  const now = 1_800_000_000
  const valid = (): DraftInput => ({ title: 'Laptops', description: '', budget: '20,000,000', submissionEnd: String(now + 3600), revealEnd: String(now + 7200), minExperience: '3', minWarranty: '2',
    registry: [{ identity: 'a'.repeat(64), organization: 'synthetic-org-1', experienceCeiling: '10', warrantyCeiling: '5', attestation: 'test-evidence-1' }] })
  it('produces the contract configuration with integer cents and padded identifiers', () => {
    const r = validateDraft(valid(), now)
    expect(r.errors).toEqual({})
    expect(r.config).toMatchObject({ budgetCents: '2000000000', minExperience: '3', registry: [{ organization: '73796e7468657469632d6f72672d310000000000000000000000000000000000' }] })
  })
  it('rejects deadline order, lead time, duplicates and impossible ceilings', () => {
    const d = valid()
    d.revealEnd = d.submissionEnd
    d.registry.push({ ...d.registry[0]!, experienceCeiling: '1' }, emptyRegistryEntry())
    const r = validateDraft(d, now)
    expect(r.config).toBeNull()
    expect(Object.keys(r.errors)).toEqual(expect.arrayContaining(['revealEnd', 'registry.1.identity', 'registry.1.organization', 'registry.1.experienceCeiling', 'registry.2.identity']))
    expect(validateDraft({ ...valid(), submissionEnd: String(now + 60) }, now).errors.submissionEnd).toMatch(/15 minutes/)
    expect(validateDraft({ ...valid(), budget: '0.001' }, now).errors.budget).toBeDefined()
  })
  it('enforces registry capacity, required fields, warranty bounds and positive budgets', () => {
    const full = valid()
    full.registry = Array.from({ length: MAX_REGISTRY + 1 }, (_, i) => ({ identity: i.toString(16).padStart(64, '0'), organization: `org-${i}`, experienceCeiling: '10', warrantyCeiling: '5', attestation: 'a' }))
    expect(validateDraft(full, now).errors.registry).toMatch(/At most 16/)
    expect(validateDraft({ ...valid(), registry: [] }, now).errors.registry).toMatch(/at least one/)
    const missing = validateDraft({ ...valid(), title: ' ', budget: '', submissionEnd: '', revealEnd: '', minExperience: '', minWarranty: '' }, now)
    expect(Object.keys(missing.errors)).toEqual(expect.arrayContaining(['title', 'budget', 'submissionEnd', 'revealEnd', 'minExperience', 'minWarranty']))
    expect(validateDraft({ ...valid(), budget: '0' }, now).errors.budget).toMatch(/greater than zero/)
    expect(validateDraft({ ...valid(), budget: '-5' }, now).errors.budget).toBeDefined()
    const war = valid(); war.registry[0]!.warrantyCeiling = '1'
    expect(validateDraft(war, now).errors['registry.0.warrantyCeiling']).toMatch(/never be eligible/)
    const upper = valid(); upper.registry[0]!.identity = 'A'.repeat(64)
    expect(validateDraft(upper, now).config?.registry[0]?.identity).toBe('a'.repeat(64))
  })
  it('loads only well-formed public drafts from local storage', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
    saveDrafts([{ id: '1', savedAt: '2026-12-08T00:00:00Z', input: valid() }], storage)
    expect(loadDrafts(storage)).toHaveLength(1)
    store.set('tendershield.buyer-drafts.v1', JSON.stringify([{ id: '1', savedAt: 'x', input: valid() }, { id: 2 }, null, { id: 'x', savedAt: 'x', input: { ...valid(), registry: 'bad' } }]))
    expect(loadDrafts(storage)).toHaveLength(1)
    store.set('tendershield.buyer-drafts.v1', '{not json')
    expect(loadDrafts(storage)).toEqual([])
  })
})
