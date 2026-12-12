import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { advanceTx, initialTx, type TxProgress } from '../transaction'
import { CIRCUIT_NAMES } from './artifacts'
import type { ChainClient } from './chain'
import { constructDeployment, createMaintenanceKey, deriveIdentity, lr, padText, prepareForWallet, proveTransaction, toHex } from './procurement'
import {
  balanceAndSubmit, balancedProblems, ConcurrentOperationError, observeOnce, PreflightError, SubmissionNotAuthorizedError, withSubmissionLock,
  type BalancedSummary, type SubmissionGuards,
} from './runner'
import { SPECK_PER_DUST } from './units'

const verifierKeys = new Map(CIRCUIT_NAMES.map(n => [n, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${n}.verifier`, import.meta.url))))]))
const fill = (b: number) => new Uint8Array(32).fill(b)
const noProver: lr.ProvingProvider = { check: async () => { throw new Error('unused') }, prove: async () => { throw new Error('unused') }, lookupKey: async () => undefined }
const ttl = new Date(Date.now() + 600_000)
const params = lr.LedgerState.blank('preview').parameters
const D = SPECK_PER_DUST

async function preparedDeploy() {
  const deploy = await constructDeployment({ ttl, maintenanceKey: createMaintenanceKey(), verifierKeys, config: { buyerIdentity: deriveIdentity(fill(1)), tender: fill(2), budget: 10n, submissionEnd: 2_000_000_000n, revealEnd: 2_000_000_100n, minExperience: 0n, minWarranty: 0n, registry: [{ identity: deriveIdentity(fill(3)), organization: padText('org'), experienceCeiling: 1n, warrantyCeiling: 1n, attestation: padText('att') }] } })
  const proven = await proveTransaction(deploy, noProver)
  return { deploy, proven, prepared: prepareForWallet(proven, [fill(1), fill(3)]), sealedHex: toHex(proven.proven.bind().serialize()) }
}
const toPrepared = (identifiers: string[]): TxProgress => advanceTx(advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'prove' }), { type: 'prepared', identifiers })
const HASH = 'a1'.repeat(32)

function mockWallet(sealedHex: string, over: Record<string, unknown> = {}) {
  return {
    getConnectionStatus: vi.fn(async () => ({ status: 'connected' as const, networkId: 'preview' })),
    getDustBalance: vi.fn(async () => ({ balance: 30n * D, cap: 25_000n * D })),
    balanceUnsealedTransaction: vi.fn(async () => ({ tx: sealedHex })),
    submitTransaction: vi.fn(async () => {}),
    ...over,
  }
}
const guards = (over: Partial<SubmissionGuards> = {}): SubmissionGuards => ({ authorize: async () => ({ ok: true }), staleness: async () => null, confirm: async () => true, ...over })
const summary = (over: Partial<BalancedSummary> = {}): BalancedSummary => ({ txHash: HASH, operation: 'deploy', address: 'cd'.repeat(32), dustFeePaid: 10n * D, dustSpends: 1, ledgerFee: 9n * D, intents: 1, ttl, latestTtl: ttl, unshieldedInputs: 0, unshieldedOutputs: 0, shieldedOffers: 0, ...over })
/** A mock wallet cannot produce a genuine DUST spend, so these tests inject the inspection result. */
const inspectAs = (s: BalancedSummary) => () => s
const limits = { params, feeLimit: 21n * D, minDustBalance: 25n * D }
type W = Parameters<typeof balanceAndSubmit>[0]['wallet']
const w = (x: ReturnType<typeof mockWallet>) => x as unknown as W

describe('guarded balancing and submission (mock wallet; never a public network)', () => {
  it('refuses without a matching grant and never touches the wallet', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    const wallet = mockWallet(sealedHex)
    await expect(balanceAndSubmit({ wallet: w(wallet), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards({ authorize: async () => ({ ok: false, reasons: ['The grant has expired.'] }) }), limits })).rejects.toBeInstanceOf(SubmissionNotAuthorizedError)
    expect(wallet.getConnectionStatus).not.toHaveBeenCalled()
    expect(wallet.balanceUnsealedTransaction).not.toHaveBeenCalled()
  })

  it.each([
    ['disconnected', { getConnectionStatus: async () => ({ status: 'disconnected' }) }, /disconnected/],
    ['on the wrong network', { getConnectionStatus: async () => ({ status: 'connected', networkId: 'mainnet' }) }, /not Midnight Preview/],
    ['short of tDUST', { getDustBalance: async () => ({ balance: 24n * D, cap: 25_000n * D }) }, /Insufficient tDUST: the wallet holds 24\.000 tDUST/],
    ['unable to report its balance', { getDustBalance: async () => { throw new Error('locked') } }, /could not be read/],
    ['missing the balance method', { getDustBalance: undefined }, /does not report its DUST balance/],
  ])('fails closed before balancing when the wallet is %s', async (_name, over, message) => {
    const { prepared, sealedHex } = await preparedDeploy()
    const wallet = mockWallet(sealedHex, over)
    const persist = vi.fn()
    await expect(balanceAndSubmit({ wallet: w(wallet), prepared, progress: toPrepared(prepared.identifiers), persist, guards: guards(), limits })).rejects.toThrow(message)
    expect(wallet.balanceUnsealedTransaction).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })

  it('refuses a stale prepared transaction, and anything not freshly prepared (duplicate after submission)', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    const wallet = mockWallet(sealedHex)
    await expect(balanceAndSubmit({ wallet: w(wallet), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards({ staleness: async () => 'The contract state changed since preparation.' }), limits })).rejects.toBeInstanceOf(PreflightError)
    const submitted: TxProgress = { ...toPrepared(prepared.identifiers), stage: 'submitted', txHash: HASH }
    await expect(balanceAndSubmit({ wallet: w(wallet), prepared, progress: submitted, persist: () => {}, guards: guards(), limits })).rejects.toThrow(/only a freshly prepared transaction/)
    expect(wallet.balanceUnsealedTransaction).not.toHaveBeenCalled()
  })

  it('persists the exact hash before submitting, asks the owner, and never finalizes from the wallet response', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    const order: string[] = []
    const wallet = mockWallet(sealedHex, { submitTransaction: vi.fn(async () => { order.push('wallet.submit') }) })
    const confirm = vi.fn(async (s: BalancedSummary) => { order.push(`confirm ${s.txHash.slice(0, 4)}`); return true })
    const out = await balanceAndSubmit({ wallet: w(wallet), prepared, progress: toPrepared(prepared.identifiers), persist: p => { order.push(p.stage) }, guards: guards({ confirm }), limits, inspect: inspectAs(summary()) })
    expect(order).toEqual(['balancing', 'awaiting-approval', 'confirm a1a1', 'wallet.submit', 'submitted'])
    expect(out.progress).toMatchObject({ stage: 'submitted', txHash: HASH, ttl: ttl.toISOString() })
    expect(wallet.submitTransaction).toHaveBeenCalledWith(sealedHex)
  })

  it('owner rejection in the confirmation step submits nothing', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    const wallet = mockWallet(sealedHex)
    const out = await balanceAndSubmit({ wallet: w(wallet), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards({ confirm: async () => false }), limits, inspect: inspectAs(summary()) })
    expect(out.progress.stage).toBe('user-rejected')
    expect(wallet.submitTransaction).not.toHaveBeenCalled()
  })

  it('records a wallet rejection and an insufficient-funds report without submitting', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    const rejecting = mockWallet(sealedHex, { balanceUnsealedTransaction: async () => { throw Object.assign(new Error('no'), { type: 'DAppConnectorAPIError', code: 'Rejected', reason: 'User declined' }) } })
    expect((await balanceAndSubmit({ wallet: w(rejecting), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards(), limits })).progress.stage).toBe('user-rejected')
    const poor = mockWallet(sealedHex, { balanceUnsealedTransaction: async () => { throw Object.assign(new Error('no'), { type: 'DAppConnectorAPIError', code: 'InsufficientFunds', reason: 'Not enough DUST' }) } })
    const out = await balanceAndSubmit({ wallet: w(poor), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards(), limits })
    expect(out.progress.stage).toBe('failed')
    expect(out.progress.error).toMatch(/Insufficient tDUST/)
    expect(rejecting.submitTransaction).not.toHaveBeenCalled()
    expect(poor.submitTransaction).not.toHaveBeenCalled()
  })

  it('real inspection: refuses a different transaction and one without a DUST fee payment', async () => {
    const a = await preparedDeploy(), b = await preparedDeploy()
    const other = mockWallet(b.sealedHex)
    const diff = await balanceAndSubmit({ wallet: w(other), prepared: a.prepared, progress: toPrepared(a.prepared.identifiers), persist: () => {}, guards: guards(), limits })
    expect(diff.progress.stage).toBe('failed')
    expect(diff.progress.error).toMatch(/different transaction/)
    const unpaid = mockWallet(a.sealedHex)
    const nofee = await balanceAndSubmit({ wallet: w(unpaid), prepared: a.prepared, progress: toPrepared(a.prepared.identifiers), persist: () => {}, guards: guards(), limits })
    expect(nofee.progress.error).toMatch(/did not add a DUST fee payment/)
    expect(other.submitTransaction).not.toHaveBeenCalled()
    expect(unpaid.submitTransaction).not.toHaveBeenCalled()
  })

  it.each([
    ['a fee above the limit', summary({ dustFeePaid: 22n * D }), /above the limit/],
    ['added token transfers', summary({ unshieldedOutputs: 1 }), /token transfers/],
    ['an underpaid fee', summary({ dustFeePaid: 1n, ledgerFee: 2n }), /below the ledger-computed fee/],
    ['an imminent expiry', summary({ ttl: new Date(Date.now() + 30_000) }), /expires too soon/],
  ])('refuses a balanced transaction with %s', async (_n, s, message) => {
    const { prepared, sealedHex } = await preparedDeploy()
    const wallet = mockWallet(sealedHex)
    const out = await balanceAndSubmit({ wallet: w(wallet), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards(), limits, inspect: inspectAs(s) })
    expect(out.progress.stage).toBe('failed')
    expect(out.progress.error).toMatch(message)
    expect(wallet.submitTransaction).not.toHaveBeenCalled()
  })

  it('re-checks the grant and staleness after confirmation: expiry or a moved state stops before broadcast', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    let calls = 0
    const expiring = mockWallet(sealedHex)
    const a = await balanceAndSubmit({ wallet: w(expiring), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards({ authorize: async () => (++calls === 1 ? { ok: true } : { ok: false, reasons: ['The grant has expired.'] }) }), limits, inspect: inspectAs(summary()) })
    expect(a.progress.stage).toBe('failed')
    expect(a.progress.error).toMatch(/nothing broadcast.*expired/)
    let checks = 0
    const moved = mockWallet(sealedHex)
    const b = await balanceAndSubmit({ wallet: w(moved), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards({ staleness: async () => (++checks === 1 ? null : 'The contract state changed since preparation.') }), limits, inspect: inspectAs(summary()) })
    expect(b.progress.error).toMatch(/state changed/)
    expect(expiring.submitTransaction).not.toHaveBeenCalled()
    expect(moved.submitTransaction).not.toHaveBeenCalled()
  })

  it('an ambiguous submission error is uncertain (never failed, never retried); a pre-broadcast rejection is a rejection', async () => {
    const { prepared, sealedHex } = await preparedDeploy()
    const flaky = mockWallet(sealedHex, { submitTransaction: vi.fn(async () => { throw new Error('network timeout') }) })
    const u = await balanceAndSubmit({ wallet: w(flaky), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards(), limits, inspect: inspectAs(summary()) })
    expect(u.progress).toMatchObject({ stage: 'uncertain', txHash: HASH, observing: 'uncertain' })
    await expect(balanceAndSubmit({ wallet: w(flaky), prepared, progress: u.progress, persist: () => {}, guards: guards(), limits, inspect: inspectAs(summary()) })).rejects.toThrow(/only a freshly prepared transaction/)
    expect(flaky.submitTransaction).toHaveBeenCalledTimes(1)
    const declined = mockWallet(sealedHex, { submitTransaction: async () => { throw Object.assign(new Error('no'), { type: 'DAppConnectorAPIError', code: 'Rejected', reason: 'declined' }) } })
    expect((await balanceAndSubmit({ wallet: w(declined), prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, guards: guards(), limits, inspect: inspectAs(summary()) })).progress.stage).toBe('user-rejected')
  })

  it('serializes operations: a duplicate click or a second tab cannot start a second wallet request', async () => {
    let release!: () => void
    const first = withSubmissionLock(() => new Promise<void>(r => { release = r }), undefined)
    await expect(withSubmissionLock(async () => 'second', undefined)).rejects.toBeInstanceOf(ConcurrentOperationError)
    release(); await first
    await expect(withSubmissionLock(async () => 'third', undefined)).resolves.toBe('third')
    const busyLocks = { request: async (_n: string, _o: unknown, cb: (l: Lock | null) => Promise<unknown>) => cb(null) } as unknown as LockManager
    await expect(withSubmissionLock(async () => 'x', busyLocks)).rejects.toBeInstanceOf(ConcurrentOperationError)
  })

  it('balancedProblems accepts a clean, paid, procurement-only transaction', () => {
    expect(balancedProblems(summary(), { feeLimit: 21n * D, now: new Date() })).toEqual([])
  })
})

describe('independent observation', () => {
  async function setup() {
    const { deploy, proven } = await preparedDeploy()
    const sealed = proven.proven.bind()
    const hash = sealed.transactionHash()
    const ids = sealed.identifiers()
    const progress = { ...toPrepared(ids), stage: 'uncertain' as const, txHash: hash, observing: 'uncertain' as const }
    const tx = { hash, raw: toHex(sealed.serialize()), height: 50, blockHash: '0'.repeat(63) + '1', status: 'SUCCESS', actions: [{ address: deploy.address, kind: 'ContractDeploy' as const, entryPoint: null, state: toHex(deploy.localState!.serialize()) }] }
    /** Finalized head 60; its indexed block carries `headTime`; lookups by hash/identifier find `tx` only when `found`. */
    const client = (o: { found?: boolean; byId?: typeof tx | null; finalized?: number; canonical?: string; headTime?: number; indexedHash?: string | null; capabilities?: boolean } = {}): ChainClient => {
      const finalized = o.finalized ?? 60
      const c: ChainClient = {
        systemChain: async () => 'Midnight Preview', finalizedHeight: async () => finalized,
        canonicalHash: async h => h === tx.height ? (o.canonical ?? tx.blockHash) : 'e'.repeat(64),
        transaction: async () => (o.found ? tx : null), latest: async () => null, currentParameters: async () => { throw new Error('unused') },
      }
      if (o.capabilities === false) return c
      return { ...c,
        transactionsByIdentifier: async id => (o.byId && ids.includes(id) ? [o.byId] : []),
        indexedBlock: async () => (o.indexedHash === null ? null : { hash: o.indexedHash ?? 'e'.repeat(64), timestamp: o.headTime ?? Date.now() }) }
    }
    return { deploy, hash, ids, progress, tx, client }
  }

  it('finalizes only an exact, canonical, finalized observation with the expected state transition', async () => {
    const { deploy, hash, progress, client } = await setup()
    expect(await observeOnce({ client: client({ found: true, finalized: 49 }), progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'observed-pending' })
    expect(await observeOnce({ client: client({ found: true, canonical: 'f'.repeat(64) }), progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'observed-pending' })
    expect(await observeOnce({ client: client({ found: true }), progress, address: deploy.address, operation: 'deploy', ttl })).toEqual({ type: 'observed-finalized', txHash: hash, blockHeight: 50, stateTransitionVerified: true })
    expect(await observeOnce({ client: client({ found: true }), progress, address: deploy.address, operation: 'revoke', ttl })).toMatchObject({ type: 'observed-failed' })
    const down: ChainClient = { ...client({ found: true }), transaction: async () => { throw new Error('indexer down') } }
    expect(await observeOnce({ client: down, progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'provider-unavailable' })
  })

  it('elapsed time alone never concludes expiry: chain evidence past the TTL is required', async () => {
    const { deploy, progress, client } = await setup()
    const later = new Date(ttl.getTime() + 86_400_000) // a day after the TTL by the local clock
    const past = ttl.getTime() + 61_000
    const observe = (c: ChainClient, t: Date | null = ttl) => observeOnce({ client: c, progress, address: deploy.address, operation: 'deploy', ttl: t, now: later })
    // Finalized chain time not yet past TTL + margin: still uncertain, whatever the device clock says.
    expect(await observe(client({ headTime: ttl.getTime() + 30_000 }))).toBeNull()
    // Unknown TTL, provider without the needed queries, head not indexed yet, or indexer/node disagreement: uncertain.
    expect(await observe(client({ headTime: past }), null)).toBeNull()
    expect(await observe(client({ headTime: past, capabilities: false }))).toBeNull()
    expect(await observe(client({ headTime: past, indexedHash: null }))).toBeNull()
    expect(await observe(client({ headTime: past, indexedHash: 'd'.repeat(64) }))).toBeNull()
    // A provider error keeps it in flight.
    const failing: ChainClient = { ...client({ headTime: past }), indexedBlock: async () => { throw new Error('indexer down') } }
    expect(await observe(failing)).toMatchObject({ type: 'provider-unavailable' })
    // Finalized, indexed, canonical block past the TTL, and absent by hash and by every identifier: expired, with evidence.
    expect(await observe(client({ headTime: past }))).toEqual({ type: 'observed-expired', evidence: { finalizedHeight: 60, blockTimestamp: past } })
  })

  it('looks the transaction up by identifier too, and never resolves an identifier seen under another hash', async () => {
    const { deploy, hash, progress, tx, client } = await setup()
    const past = ttl.getTime() + 61_000
    expect(await observeOnce({ client: client({ byId: tx, headTime: past }), progress, address: deploy.address, operation: 'deploy', ttl })).toEqual({ type: 'observed-finalized', txHash: hash, blockHeight: 50, stateTransitionVerified: true })
    const foreign = { ...tx, hash: 'b'.repeat(64) }
    expect(await observeOnce({ client: client({ byId: foreign, headTime: past }), progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'provider-unavailable', reason: expect.stringMatching(/different hash/) })
    // Indexed between the two lookups (race): found, not expired.
    let calls = 0
    const racing: ChainClient = { ...client({ headTime: past }), transaction: async () => (++calls > 1 ? tx : null) }
    expect(await observeOnce({ client: racing, progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'observed-finalized' })
  })
})
