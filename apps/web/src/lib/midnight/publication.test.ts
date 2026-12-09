import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CIRCUIT_NAMES } from './artifacts'
import { ProviderUnavailableError, type ChainClient, type ChainTransaction } from './chain'
import { constructDeployment, constructRevocation, createMaintenanceKey, deriveIdentity, lr, padText, toHex, verifierOperations, type DeploymentConfig } from './procurement'
import { evidenceFromClaims, verifyPublication, type ExpectedContract } from './publication'

const verifierKeys = new Map(CIRCUIT_NAMES.map(n => [n, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${n}.verifier`, import.meta.url))))]))
const operations = verifierOperations(verifierKeys)
const fill = (b: number) => new Uint8Array(32).fill(b)
const config: DeploymentConfig = {
  buyerIdentity: deriveIdentity(fill(0x11)), tender: fill(0x31), budget: 2_000_000_000n, submissionEnd: 2_000_000_000n, revealEnd: 2_000_003_600n, minExperience: 3n, minWarranty: 2n,
  registry: [{ identity: deriveIdentity(fill(0x21)), organization: padText('synthetic-org-a'), experienceCeiling: 10n, warrantyCeiling: 5n, attestation: padText('synthetic-evidence-a') }],
}
const noProver: lr.ProvingProvider = { check: async () => { throw new Error('unused') }, prove: async () => { throw new Error('unused') }, lookupKey: async () => undefined }
const strict = new lr.WellFormedStrictness(); strict.enforceBalancing = false
const now = Math.floor(Date.now() / 1000)
const ttl = new Date((now + 600) * 1000)

async function bound(unproven: lr.UnprovenTransaction) { return (await unproven.prove(noProver, lr.CostModel.initialCostModel())).bind() }
function apply(ref: lr.LedgerState, tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.Binding>) {
  const [after, r] = ref.apply(tx.wellFormed(ref, strict, new Date(now * 1000)), new lr.TransactionContext(ref, { secondsSinceEpoch: BigInt(now), secondsSinceEpochErr: 0, parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(now - 6) }))
  expect(r.type).toBe('success')
  return after
}
const record = (tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.Binding>, address: string, kind: ChainTransaction['actions'][number]['kind'], state: lr.ContractState, height: number): ChainTransaction => ({
  hash: tx.transactionHash(), raw: toHex(tx.serialize()), height, blockHash: height.toString(16).padStart(64, '0'), status: 'SUCCESS', actions: [{ address, kind, entryPoint: null, state: toHex(state.serialize()) }],
})

async function scenario() {
  const key = createMaintenanceKey()
  const deploy = await constructDeployment({ config, verifierKeys, maintenanceKey: key, ttl })
  const address = deploy.address
  const deployTx = await bound(deploy.unproven)
  const afterDeploy = apply(lr.LedgerState.blank('preview'), deployTx)
  const deployedState = afterDeploy.index(address)!
  const revokeTx = await bound(constructRevocation({ address, state: deployedState, maintenanceKey: key, ttl }).unproven)
  const afterRevoke = apply(afterDeploy, revokeTx)
  const revokedState = afterRevoke.index(address)!
  const txs = new Map([[deployTx.transactionHash(), record(deployTx, address, 'ContractDeploy', deploy.localState!, 100)], [revokeTx.transactionHash(), record(revokeTx, address, 'ContractUpdate', revokedState, 105)]])
  return { key, address, deployTx, revokeTx, deployedState, revokedState, afterDeploy, afterRevoke, txs }
}
type Scenario = Awaited<ReturnType<typeof scenario>>

function client(s: Scenario, latest: lr.ContractState, overrides: Partial<ChainClient> & { finalized?: number; params?: lr.LedgerParameters } = {}): ChainClient {
  return {
    systemChain: async () => 'Midnight Preview',
    finalizedHeight: async () => overrides.finalized ?? 200,
    canonicalHash: async h => h.toString(16).padStart(64, '0'),
    transaction: async hash => s.txs.get(hash) ?? null,
    latest: async () => ({ state: toHex(latest.serialize()), kind: 'ContractUpdate', txHash: 'aa'.repeat(32), height: 105, ledgerParameters: toHex((overrides.params ?? s.afterRevoke.parameters).serialize()), protocolVersion: 1, tipHeight: 200 }),
    currentParameters: async () => ({ ledgerParameters: toHex((overrides.params ?? s.afterRevoke.parameters).serialize()), height: 200, protocolVersion: 1 }),
    ...overrides,
  }
}
const expected = (address: string, overrides: Partial<ExpectedContract> = {}): ExpectedContract => ({ address, rules: { buyer: config.buyerIdentity, tender: config.tender, budget: config.budget, submissionEnd: config.submissionEnd, revealEnd: config.revealEnd, minExperience: config.minExperience, minWarranty: config.minWarranty }, registry: config.registry, ...overrides })
const failedAt = (r: { status: string; checks: { id: string; ok: boolean }[] }) => r.checks.find(c => !c.ok)?.id

describe('browser publication verification', () => {
  it('verifies a deployed, unrevoked DRAFT only to the deployment level', async () => {
    const s = await scenario()
    const r = await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash() }, operations })
    expect(r.status).toBe('verified')
    expect(r.level).toBe('deployment')
    expect(r.facts).toMatchObject({ committee: 1, counter: '0' })
    expect(r.snapshot?.ledger.phase).toBe(0)
  })
  it('verifies a finalized revocation to the revoked level (publication allowed for DRAFT)', async () => {
    const s = await scenario()
    const r = await verifyPublication({ client: client(s, s.revokedState), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash(), revocationTx: s.revokeTx.transactionHash() }, operations })
    expect(r.status, JSON.stringify(r.checks)).toBe('verified')
    expect(r.level).toBe('revoked')
    expect(r.facts).toMatchObject({ committee: 0, threshold: 1, counter: '1', deployHeight: 100, revocationHeight: 105 })
  })
  it('fails closed on the wrong network', async () => {
    const s = await scenario()
    const r = await verifyPublication({ client: client(s, s.revokedState, { systemChain: async () => 'Midnight Mainnet' }), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash() }, operations })
    expect([r.status, failedAt(r), r.level]).toEqual(['failed', 'network', 'none'])
  })
  it('fails closed on an unfinalized or noncanonical deployment', async () => {
    const s = await scenario()
    const ev = { deployTx: s.deployTx.transactionHash(), revocationTx: s.revokeTx.transactionHash() }
    expect(failedAt(await verifyPublication({ client: client(s, s.revokedState, { finalized: 99 }), expected: expected(s.address), evidence: ev, operations }))).toBe('deployment')
    expect(failedAt(await verifyPublication({ client: client(s, s.revokedState, { canonicalHash: async () => 'ff'.repeat(32) }), expected: expected(s.address), evidence: ev, operations }))).toBe('deployment')
  })
  it('fails closed on an unfinalized revocation (publication must wait)', async () => {
    const s = await scenario()
    const r = await verifyPublication({ client: client(s, s.revokedState, { finalized: 102 }), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash(), revocationTx: s.revokeTx.transactionHash() }, operations })
    expect([r.status, failedAt(r), r.level]).toEqual(['failed', 'revocation', 'none'])
  })
  it('fails closed on a failed transaction, a missing one, or raw bytes that do not hash to the id', async () => {
    const s = await scenario()
    const id = s.deployTx.transactionHash()
    s.txs.set(id, { ...s.txs.get(id)!, status: 'FAILURE' })
    expect(failedAt(await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address), evidence: { deployTx: id }, operations }))).toBe('deployment')
    expect(failedAt(await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address), evidence: { deployTx: 'ab'.repeat(32) }, operations }))).toBe('deployment')
    s.txs.set(id, { ...s.txs.get(id)!, status: 'SUCCESS', raw: s.txs.get(s.revokeTx.transactionHash())!.raw })
    const r = await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address), evidence: { deployTx: id }, operations })
    expect(r.checks.at(-1)?.detail).toMatch(/hash/)
  })
  it('fails closed when the deployed configuration differs from the claims', async () => {
    const s = await scenario()
    const ev = { deployTx: s.deployTx.transactionHash() }
    expect(failedAt(await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address, { rules: { ...expected(s.address).rules, budget: 1n } }), evidence: ev, operations }))).toBe('deployment-config')
    expect(failedAt(await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address, { registry: [] }), evidence: ev, operations }))).toBe('deployment-config')
    const otherKeys = verifierOperations(new Map(CIRCUIT_NAMES.map(n => [n, verifierKeys.get(n === 'submit' ? 'reveal' : n)!])))
    expect(failedAt(await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address), evidence: ev, operations: otherKeys }))).toBe('verifier-keys')
  })
  it('rejects a claimed revocation when the authority is still active, and a revocation for another contract', async () => {
    const s = await scenario(), t = await scenario()
    s.txs.set(t.revokeTx.transactionHash(), t.txs.get(t.revokeTx.transactionHash())!)
    expect(failedAt(await verifyPublication({ client: client(s, s.deployedState), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash(), revocationTx: s.revokeTx.transactionHash() }, operations }))).toBe('current-state')
    expect(failedAt(await verifyPublication({ client: client(s, s.revokedState), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash(), revocationTx: t.revokeTx.transactionHash() }, operations }))).toBe('revocation')
  })
  it('rejects any intermediate maintenance before the revocation', async () => {
    const s = await scenario()
    const second = createMaintenanceKey()
    const handover = new lr.MaintenanceUpdate(s.address, [new lr.ReplaceAuthority(new lr.ContractMaintenanceAuthority([lr.signatureVerifyingKey(second)], 1, 1n))], 0n)
    const handoverTx = await bound(lr.Transaction.fromParts('preview', undefined, undefined, lr.Intent.new(ttl).addMaintenanceUpdate(handover.addSignature(0n, lr.signData(s.key, handover.dataToSign)))))
    const afterHandover = apply(s.afterDeploy, handoverTx)
    const revokeTx = await bound(constructRevocation({ address: s.address, state: afterHandover.index(s.address)!, maintenanceKey: second, ttl }).unproven)
    const afterRevoke = apply(afterHandover, revokeTx)
    s.txs.set(revokeTx.transactionHash(), record(revokeTx, s.address, 'ContractUpdate', afterRevoke.index(s.address)!, 110))
    const r = await verifyPublication({ client: client(s, afterRevoke.index(s.address)!), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash(), revocationTx: revokeTx.transactionHash() }, operations })
    expect([r.status, failedAt(r)]).toEqual(['failed', 'revocation'])
    expect(r.checks.at(-1)?.detail).toMatch(/first and only/)
  })
  it('reports provider outages as unavailable, never as verified', async () => {
    const s = await scenario()
    const r = await verifyPublication({ client: client(s, s.revokedState, { finalizedHeight: async () => { throw new ProviderUnavailableError('rpc down') } }), expected: expected(s.address), evidence: { deployTx: s.deployTx.transactionHash() }, operations })
    expect([r.status, r.level]).toEqual(['unavailable', 'none'])
  })
  it('derives lookup hashes from public claims without trusting them', () => {
    const a = (operation: string, sequence: number, tx: string) => ({ operation, sequence, tx }) as never
    expect(evidenceFromClaims({ deployTx: 'aa'.repeat(32), actions: [a('publish', 2, 'cc'.repeat(32)), a('ContractUpdate', 1, 'bb'.repeat(32)), a('ContractDeploy', 0, 'aa'.repeat(32))] }))
      .toEqual({ deployTx: 'aa'.repeat(32), revocationTx: 'bb'.repeat(32), publishTx: 'cc'.repeat(32) })
  })
})
