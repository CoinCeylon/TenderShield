import { describe, expect, it } from 'vitest'
import { advanceTx, initialTx, isInFlight, journalKey, loadJournal, recoverAfterReload, saveJournalEntry, TxTransitionError } from './transaction'
import { classifyWalletError, connectWallet, discoverWallets, readWalletAccount, TRANSACTION_BUILDER_VALIDATED, walletCapability, WrongNetworkError } from './wallet'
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
  it('accepts the connector version the owner observed from Lace (4.x canary prerelease, rdns io.lace.wallet)', () => {
    const [lace] = discoverWallets({ midnight: { mnLace: { ...connector('4.1.0-canary.20260819082604-3b622cb'), name: 'lace', rdns: 'io.lace.wallet' } } })
    expect(lace).toMatchObject({ supported: true, rdns: 'io.lace.wallet', apiVersion: '4.1.0-canary.20260819082604-3b622cb' })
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
    const ready = walletCapability({ wallets, connection: { status: 'connected', networkId: 'preview' }, provingProviderExposed: true, transactionBuilderValidated: true })
    expect(ready.state).toBe('ready')
    expect(ready.blockers.join(' ')).toMatch(/not authorized/)
  })
  it('marks the builder validated but never submission (no mock-success fallback)', () => {
    expect(TRANSACTION_BUILDER_VALIDATED).toBe(true)
  })
})

describe('transaction progress model', () => {
  const H = 'a'.repeat(64)
  const toApproval = () => {
    let s = advanceTx(initialTx, { type: 'prepare' })
    s = advanceTx(s, { type: 'prove' })
    s = advanceTx(s, { type: 'prepared', identifiers: ['id-1'] })
    s = advanceTx(s, { type: 'balance' })
    return advanceTx(s, { type: 'request-approval', txHash: H })
  }
  it('never finalizes from a submission response; needs the same transaction and its state transition', () => {
    let s = advanceTx(toApproval(), { type: 'submitted' })
    expect(s.stage).toBe('submitted')
    expect(isInFlight(s)).toBe(true)
    s = advanceTx(s, { type: 'observed-pending', txHash: H, blockHeight: 9 })
    expect(() => advanceTx(s, { type: 'observed-finalized', txHash: 'b'.repeat(64), blockHeight: 10, stateTransitionVerified: true })).toThrow(/different transaction/)
    expect(() => advanceTx(s, { type: 'observed-finalized', txHash: H, blockHeight: 10, stateTransitionVerified: false })).toThrow(/state transition/)
    s = advanceTx(s, { type: 'observed-finalized', txHash: H, blockHeight: 10, stateTransitionVerified: true })
    expect(s).toMatchObject({ stage: 'finalized', blockHeight: 10 })
    expect(isInFlight(s)).toBe(false)
  })
  it('treats a submission error as uncertain, blocks new attempts and never retries blindly', () => {
    const s = advanceTx(toApproval(), { type: 'submit-error', reason: 'timeout' })
    expect(s.stage).toBe('uncertain')
    expect(isInFlight(s)).toBe(true)
    expect(() => advanceTx(s, { type: 'prepare' })).toThrow(TxTransitionError)
    expect(() => advanceTx(s, { type: 'submitted' })).toThrow(TxTransitionError)
    expect(advanceTx(s, { type: 'observed-finalized', txHash: H, blockHeight: 3, stateTransitionVerified: true }).stage).toBe('finalized')
    expect(advanceTx(s, { type: 'observed-expired' }).stage).toBe('failed')
  })
  it('lets the user retry only after a rejection, when nothing was submitted', () => {
    const r = advanceTx(toApproval(), { type: 'rejected' })
    expect([r.stage, isInFlight(r)]).toEqual(['user-rejected', false])
    expect(advanceTx(r, { type: 'balance' }).stage).toBe('balancing')
  })
  it('returns to observation after a provider outage', () => {
    let s = advanceTx(advanceTx(toApproval(), { type: 'submitted' }), { type: 'observed-pending', txHash: H, blockHeight: 4 })
    s = advanceTx(s, { type: 'provider-unavailable', reason: 'indexer down' })
    expect([s.stage, isInFlight(s)]).toEqual(['provider-unavailable', true])
    expect(advanceTx(s, { type: 'resume-observation' }).stage).toBe('pending-finalization')
  })
  it('rejects skipped stages, malformed hashes and records failures', () => {
    expect(() => advanceTx(initialTx, { type: 'submitted' })).toThrow()
    expect(() => advanceTx(advanceTx(advanceTx(advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'prove' }), { type: 'prepared', identifiers: ['x'] }), { type: 'balance' }), { type: 'request-approval', txHash: 'zz' })).toThrow(/malformed/)
    const failed = advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'fail', reason: 'proof server unavailable' })
    expect(failed).toMatchObject({ stage: 'failed', error: 'proof server unavailable' })
  })
  it('journals public progress so a reload cannot start a duplicate', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
    saveJournalEntry(journalKey('c'.repeat(64), 'submit'), advanceTx(toApproval(), { type: 'submit-error', reason: 'x' }), storage)
    const j = loadJournal(storage)
    expect(j[journalKey('c'.repeat(64), 'submit')]?.stage).toBe('uncertain')
    expect(JSON.stringify(j)).not.toMatch(/secret|nonce|amount/i)
  })
  it('recovers after a reload without ever resubmitting blindly', () => {
    const prepared = advanceTx(advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'prove' }), { type: 'prepared', identifiers: ['id-1'] })
    expect(recoverAfterReload(prepared).stage).toBe('failed')
    expect(recoverAfterReload(advanceTx(prepared, { type: 'balance' })).stage).toBe('failed')
    const interrupted = recoverAfterReload(toApproval())
    expect(interrupted).toMatchObject({ stage: 'uncertain', txHash: H, observing: 'uncertain' })
    expect(isInFlight(interrupted)).toBe(true)
    expect(() => advanceTx(interrupted, { type: 'prepare' })).toThrow(TxTransitionError)
    expect(() => advanceTx(interrupted, { type: 'balance' })).toThrow(TxTransitionError)
    const submitted = advanceTx(toApproval(), { type: 'submitted' })
    expect(recoverAfterReload(submitted)).toBe(submitted)
    // Only an expiry observation (TTL passed, never included) frees the step for a new attempt.
    const expired = advanceTx(interrupted, { type: 'observed-expired' })
    expect(expired.stage).toBe('failed')
    expect(advanceTx(expired, { type: 'prepare' }).stage).toBe('preparing')
  })
  it('records the time-to-live with the hash and rejects a malformed one', () => {
    const s = advanceTx(advanceTx(advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'prove' }), { type: 'prepared', identifiers: ['x'] }), { type: 'balance' })
    expect(advanceTx(s, { type: 'request-approval', txHash: H, ttl: '2026-12-10T10:00:00.000Z' }).ttl).toBe('2026-12-10T10:00:00.000Z')
    expect(() => advanceTx(s, { type: 'request-approval', txHash: H, ttl: 'soon' })).toThrow(/time-to-live/)
    expect(advanceTx(toApproval(), { type: 'fail', reason: 'stopped' }).stage).toBe('failed')
  })
})

describe('wallet connection', () => {
  const connected = (networkId = 'preview', config: Partial<Record<string, unknown>> = {}) => ({
    getConnectionStatus: async () => ({ status: 'connected', networkId }),
    getConfiguration: async () => ({ indexerUri: 'https://indexer.preview.midnight.network/api/v4/graphql', indexerWsUri: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws', substrateNodeUri: 'https://rpc.preview.midnight.network', networkId, ...config }),
    getProvingProvider: async () => ({}), balanceUnsealedTransaction: async () => ({ tx: '' }), submitTransaction: async () => undefined, getDustBalance: async () => ({ cap: 0n, balance: 0n }),
    getUnshieldedAddress: async () => ({ unshieldedAddress: 'mn_addr_preview1v0ucqglzh4vt6ztt24zmsmxq3y2jxxf4k0k6mnfgu6mr9u7cxrfq05tacq' }),
  })
  const g = (api: unknown, apiVersion = '4.1.0') => ({ midnight: { lace: connector(apiVersion, { connect: async (n: string) => { if (n !== 'preview') throw new Error('bad'); return api } }) } })
  it('connects on Preview and validates configuration', async () => {
    const s = await connectWallet('lace', g(connected()))
    expect([s.status, s.provingProvider, s.configIssues, s.missingMethods]).toEqual([{ status: 'connected', networkId: 'preview' }, true, [], []])
  })
  it('reads the public wallet account for grant binding, and refuses a non-Preview or missing address', async () => {
    const s = await connectWallet('lace', g(connected()))
    expect(await readWalletAccount(s)).toEqual({ rdns: s.rdns, address: 'mn_addr_preview1v0ucqglzh4vt6ztt24zmsmxq3y2jxxf4k0k6mnfgu6mr9u7cxrfq05tacq' })
    await expect(readWalletAccount({ ...s, api: { ...s.api, getUnshieldedAddress: async () => ({ unshieldedAddress: 'mn_addr1mainnetaddressqqqqqqqqqqqqqqqqqq' }) } })).rejects.toThrow(/not a Midnight Preview/)
    await expect(readWalletAccount({ ...s, api: { ...s.api, getUnshieldedAddress: undefined } as unknown as typeof s.api })).rejects.toThrow(/does not expose/)
  })
  it('rejects the wrong network and reports unexpected services and non-local provers', async () => {
    await expect(connectWallet('lace', g(connected('mainnet')))).rejects.toBeInstanceOf(WrongNetworkError)
    const s = await connectWallet('lace', g(connected('preview', { indexerUri: 'https://indexer.example.com/graphql', proverServerUri: 'https://prover.example.com' })))
    expect(s.configIssues.join(' ')).toMatch(/indexer\.example\.com.*non-local proof server/)
  })
  it('reports missing methods and an unsupported version', async () => {
    const { getProvingProvider: _p, ...noProver } = connected(); void _p
    expect((await connectWallet('lace', g(noProver))).provingProvider).toBe(false)
    await expect(connectWallet('lace', g(connected(), '3.0.0'))).rejects.toThrow(/validated major/)
  })
  it('classifies connector errors, including user rejection', () => {
    expect(classifyWalletError({ type: 'DAppConnectorAPIError', code: 'Rejected', reason: 'User declined' })).toEqual({ kind: 'rejected', message: 'Wallet rejected: User declined' })
    expect(classifyWalletError({ type: 'DAppConnectorAPIError', code: 'Disconnected', reason: '' }).kind).toBe('disconnected')
    expect(classifyWalletError(new Error('x')).kind).toBe('unknown')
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
