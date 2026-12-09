import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { advanceTx, initialTx, type TxProgress } from '../transaction'
import { CIRCUIT_NAMES } from './artifacts'
import type { ChainClient } from './chain'
import { constructDeployment, createMaintenanceKey, deriveIdentity, lr, padText, prepareForWallet, proveTransaction, toHex } from './procurement'
import { balanceAndSubmit, observeOnce, SubmissionNotAuthorizedError } from './runner'

const verifierKeys = new Map(CIRCUIT_NAMES.map(n => [n, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${n}.verifier`, import.meta.url))))]))
const fill = (b: number) => new Uint8Array(32).fill(b)
const noProver: lr.ProvingProvider = { check: async () => { throw new Error('unused') }, prove: async () => { throw new Error('unused') }, lookupKey: async () => undefined }
const ttl = new Date(Date.now() + 600_000)

async function preparedDeploy() {
  const deploy = await constructDeployment({ ttl, maintenanceKey: createMaintenanceKey(), verifierKeys, config: { buyerIdentity: deriveIdentity(fill(1)), tender: fill(2), budget: 10n, submissionEnd: 2_000_000_000n, revealEnd: 2_000_000_100n, minExperience: 0n, minWarranty: 0n, registry: [{ identity: deriveIdentity(fill(3)), organization: padText('org'), experienceCeiling: 1n, warrantyCeiling: 1n, attestation: padText('att') }] } })
  const proven = await proveTransaction(deploy, noProver)
  return { deploy, proven, prepared: prepareForWallet(proven, [fill(1), fill(3)]) }
}
const toPrepared = (identifiers: string[]): TxProgress => advanceTx(advanceTx(advanceTx(initialTx, { type: 'prepare' }), { type: 'prove' }), { type: 'prepared', identifiers })

describe('wallet balancing and submission (mock wallet; never a public network)', () => {
  it('refuses to run without explicit submission authorization', async () => {
    const { prepared } = await preparedDeploy()
    const wallet = { balanceUnsealedTransaction: vi.fn(), submitTransaction: vi.fn() }
    await expect(balanceAndSubmit({ wallet, prepared, progress: toPrepared(prepared.identifiers), persist: () => {} })).rejects.toBeInstanceOf(SubmissionNotAuthorizedError)
    expect(wallet.balanceUnsealedTransaction).not.toHaveBeenCalled()
  })
  it('persists the exact transaction hash before submitting and never finalizes from the response', async () => {
    const { prepared, proven } = await preparedDeploy()
    const sealed = proven.proven.bind()
    const order: string[] = []
    const wallet = { balanceUnsealedTransaction: async () => ({ tx: toHex(sealed.serialize()) }), submitTransaction: async () => { order.push('submit') } }
    const p = await balanceAndSubmit({ wallet, prepared, progress: toPrepared(prepared.identifiers), persist: q => { order.push(q.stage) }, authorized: true })
    expect(order).toEqual(['balancing', 'awaiting-approval', 'submit', 'submitted'])
    expect(p).toMatchObject({ stage: 'submitted', txHash: sealed.transactionHash() })
  })
  it('records a wallet rejection without submitting', async () => {
    const { prepared } = await preparedDeploy()
    const submit = vi.fn()
    const wallet = { balanceUnsealedTransaction: async () => { throw Object.assign(new Error('no'), { type: 'DAppConnectorAPIError', code: 'Rejected', reason: 'User declined' }) }, submitTransaction: submit }
    const p = await balanceAndSubmit({ wallet, prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, authorized: true })
    expect(p.stage).toBe('user-rejected')
    expect(submit).not.toHaveBeenCalled()
  })
  it('refuses a different transaction returned by the wallet', async () => {
    const a = await preparedDeploy(), b = await preparedDeploy()
    const submit = vi.fn()
    const wallet = { balanceUnsealedTransaction: async () => ({ tx: toHex(b.proven.proven.bind().serialize()) }), submitTransaction: submit }
    const p = await balanceAndSubmit({ wallet, prepared: a.prepared, progress: toPrepared(a.prepared.identifiers), persist: () => {}, authorized: true })
    expect(p.stage).toBe('failed')
    expect(p.error).toMatch(/different transaction/)
    expect(submit).not.toHaveBeenCalled()
  })
  it('marks an ambiguous submission error as uncertain, not failed', async () => {
    const { prepared, proven } = await preparedDeploy()
    const wallet = { balanceUnsealedTransaction: async () => ({ tx: toHex(proven.proven.bind().serialize()) }), submitTransaction: async () => { throw new Error('network timeout') } }
    const p = await balanceAndSubmit({ wallet, prepared, progress: toPrepared(prepared.identifiers), persist: () => {}, authorized: true })
    expect(p.stage).toBe('uncertain')
    expect(p.txHash).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('independent observation', () => {
  it('waits, detects expiry, pending inclusion and finalization with the expected state transition', async () => {
    const { deploy, proven } = await preparedDeploy()
    const sealed = proven.proven.bind()
    const hash = sealed.transactionHash()
    const progress = { ...toPrepared(['x']), stage: 'submitted' as const, txHash: hash, observing: 'submitted' as const }
    const tx = { hash, raw: toHex(sealed.serialize()), height: 50, blockHash: '0'.repeat(63) + '1', status: 'SUCCESS', actions: [{ address: deploy.address, kind: 'ContractDeploy' as const, entryPoint: null, state: toHex(deploy.localState!.serialize()) }] }
    const client = (found: boolean, finalized: number, canonical = tx.blockHash): ChainClient => ({ systemChain: async () => 'Midnight Preview', finalizedHeight: async () => finalized, canonicalHash: async () => canonical, transaction: async () => found ? tx : null, latest: async () => null })
    expect(await observeOnce({ client: client(false, 0), progress, address: deploy.address, operation: 'deploy', ttl })).toBeNull()
    expect(await observeOnce({ client: client(false, 0), progress, address: deploy.address, operation: 'deploy', ttl, now: new Date(ttl.getTime() + 600_000) })).toEqual({ type: 'observed-expired' })
    expect(await observeOnce({ client: client(true, 49), progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'observed-pending' })
    expect(await observeOnce({ client: client(true, 60, 'f'.repeat(64)), progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'observed-pending' })
    expect(await observeOnce({ client: client(true, 60), progress, address: deploy.address, operation: 'deploy', ttl })).toEqual({ type: 'observed-finalized', txHash: hash, blockHeight: 50, stateTransitionVerified: true })
    expect(await observeOnce({ client: client(true, 60), progress, address: deploy.address, operation: 'revoke', ttl })).toMatchObject({ type: 'observed-failed' })
    const down: ChainClient = { ...client(true, 60), transaction: async () => { throw new Error('indexer down') } }
    expect(await observeOnce({ client: down, progress, address: deploy.address, operation: 'deploy', ttl })).toMatchObject({ type: 'provider-unavailable' })
  })
})
