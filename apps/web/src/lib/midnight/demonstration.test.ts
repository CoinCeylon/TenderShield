// M06-B1 demonstration flow against a mock wallet and a simulated Midnight Preview chain.
// Deploy and revoke are genuine transactions applied to the ledger's reference LedgerState; the
// circuit calls use the contract's genuine local execution for their post-states (proofs need the
// local proof server, covered by proving.integration.test.ts). Nothing here reaches a network.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryVaultStorage } from '../vault/storage'
import { BrowserBidVault } from '../vault/vault'
import { CIRCUIT_NAMES, type CircuitName, type VerifiedArtifactProvider } from './artifacts'
import type { ChainClient, ChainTransaction, LatestContractState } from './chain'
import { decide, markPrepared, observeStep, submitStep, type FlowWallet } from './demo-flow'
import {
  CLOCK_MARGIN_SECONDS, createScenario, DEMO_TERMS, ensureStoredBid, feeLimitFor, finalizedOps, loadRecord, preparedTtl, prepareCall, prepareDeploy, readStoredRecord, recordProblems, saveRecord, stateHexOf, staleness, timingProblems,
  UnresolvedAttemptError, type DemoPrepared, type DemoRecord,
} from './demonstration'
import { approvalStatement, DEMO_OPERATIONS, issueGrant, type DemoOperation, type DemonstrationGrant } from './grant'
import { constructCall, decodeLedger, fromHex, lr, toHex, type WitnessInput } from './procurement'
import type { VerificationReport } from './publication'
import { EXPIRY_MARGIN_MS, PreflightError, SubmissionNotAuthorizedError, type BalancedSummary } from './runner'
import { SPECK_PER_DUST } from './units'

const keys = new Map(CIRCUIT_NAMES.map(n => [n, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${n}.verifier`, import.meta.url))))]))
const artifacts = { getVerifierKey: async (n: string) => keys.get(n as never)! } as unknown as VerifiedArtifactProvider
const noProver: lr.ProvingProvider = { check: async () => { throw new Error('no prover in unit tests') }, prove: async () => { throw new Error('no prover in unit tests') }, lookupKey: async () => undefined }
const D = SPECK_PER_DUST
const WALLET = { rdns: 'io.lace.wallet', address: 'mn_addr_preview1v0ucqglzh4vt6ztt24zmsmxq3y2jxxf4k0k6mnfgu6mr9u7cxrfq05tacq' }
const hashFor = (op: DemoOperation) => (DEMO_OPERATIONS.indexOf(op) + 1).toString(16).padStart(2, '0').repeat(32)
const strict = new lr.WellFormedStrictness(); strict.enforceBalancing = false

/**
 * Simulated Midnight Preview: includes what the mock wallet submits, finalizes it immediately, and
 * serves the indexer queries (by hash and by identifier) and block timestamps (chain time).
 */
function simulatedChain(startSeconds: number) {
  const txs = new Map<string, ChainTransaction & { identifiers: string[] }>()
  const latestMap = new Map<string, LatestContractState>()
  const blocks = new Map<number, number>()
  let height = 1000
  let clock = startSeconds * 1000
  blocks.set(height, clock)
  let ref = lr.LedgerState.blank('preview')
  const params = ref.parameters
  const blockHash = (h: number) => h.toString(16).padStart(64, '0')
  const chain: ChainClient = {
    systemChain: async () => 'Midnight Preview',
    finalizedHeight: async () => height,
    canonicalHash: async h => blockHash(h),
    transaction: async hash => txs.get(hash) ?? null,
    transactionsByIdentifier: async id => [...txs.values()].filter(t => t.identifiers.includes(id)),
    indexedBlock: async h => (blocks.has(h) ? { hash: blockHash(h), timestamp: blocks.get(h)! } : null),
    latest: async a => latestMap.get(a) ?? null,
    currentParameters: async () => ({ ledgerParameters: toHex(params.serialize()), height, protocolVersion: 1 }),
  }
  /** Produces an empty block `ms` later (chain time moves only with blocks). */
  const tick = (ms: number) => { clock += ms; height += 1; blocks.set(height, clock) }
  const include = (hash: string, address: string, kind: ChainTransaction['actions'][number]['kind'], entryPoint: string | null, state: lr.ContractState, identifiers: string[] = [], status = 'SUCCESS') => {
    tick(6_000)
    const hex = toHex(state.serialize())
    txs.set(hash, { hash, raw: '', height, blockHash: blockHash(height), status, actions: [{ address, kind, entryPoint, state: hex }], identifiers })
    if (status === 'SUCCESS') latestMap.set(address, { state: hex, kind, txHash: hash, height, ledgerParameters: toHex(params.serialize()), protocolVersion: 1, tipHeight: height })
  }
  /** Genuine ledger application for the proof-free maintenance transactions (deploy, revoke). */
  const applyReal = (serialized: string, address: string, t: number) => {
    const tx = lr.Transaction.deserialize('signature', 'proof', 'pre-binding', fromHex(serialized)).bind()
    const [after, r] = ref.apply(tx.wellFormed(ref, strict, new Date(t * 1000)), new lr.TransactionContext(ref, { secondsSinceEpoch: BigInt(t), secondsSinceEpochErr: 0, parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(t - 6) }))
    if (r.type !== 'success') throw new Error(`reference ledger rejected the transaction: ${r.type}`)
    ref = after
    return ref.index(address)!
  }
  return { chain, include, applyReal, tick, params, txs, latestMap }
}
type Sim = ReturnType<typeof simulatedChain>

/** Test double of verifyPublication (which has its own tests): level from finalized steps, phase and snapshot from the simulated chain. */
const verifier = (sim: Sim) => async (r: DemoRecord): Promise<VerificationReport> => {
  const latest = await sim.chain.latest(r.expectedAddress!)
  const state = lr.ContractState.deserialize(fromHex(latest!.state))
  const ledger = decodeLedger(state)
  const f = finalizedOps(r)
  const level = f.includes('publish') ? 'published' : f.includes('revoke') ? 'revoked' : f.includes('deploy') ? 'deployment' : 'none'
  return { address: r.expectedAddress!, status: 'verified', level, phase: Number(ledger.phase), checks: [], facts: {}, snapshot: { state, ledger, parameters: sim.params, height: 0 }, observedAt: '', scope: 'test double' }
}

function mockWallet(onSubmit: () => void) {
  const api = {
    getConnectionStatus: vi.fn(async () => ({ status: 'connected' as const, networkId: 'preview' })),
    getDustBalance: vi.fn(async () => ({ balance: 30n * D, cap: 25_000n * D })),
    balanceUnsealedTransaction: vi.fn(async (tx: string) => ({ tx })),
    submitTransaction: vi.fn(async () => { onSubmit() }),
  }
  const wallet: FlowWallet = { api: api as unknown as FlowWallet['api'], readAccount: async () => ({ ...WALLET }) }
  return { api, wallet }
}
const inspectFor = (prepared: DemoPrepared, op: DemoOperation) => (): BalancedSummary => ({ txHash: hashFor(op), operation: op, address: prepared.prepared.address, dustFeePaid: prepared.feeEstimate + D / 100n, dustSpends: 1, ledgerFee: prepared.feeEstimate, intents: 2, ttl: prepared.ttl, latestTtl: prepared.ttl, unshieldedInputs: 0, unshieldedOutputs: 0, shieldedOffers: 0 })
/** Durable browser storage for one tab or several (shared map). */
function browserStorage(shared = new Map<string, string>()) {
  const storage = { getItem: (k: string) => shared.get(k) ?? null, setItem: (k: string, v: string) => { shared.set(k, v) } }
  return { shared, storage, save: (r: DemoRecord) => saveRecord(r, storage), load: () => readStoredRecord(storage) }
}

async function setup() {
  const vault = new BrowserBidVault(new MemoryVaultStorage(), { iterations: 100_000 })
  await vault.initialize('synthetic passphrase 1')
  const t0 = Math.floor(Date.now() / 1000)
  const record = await createScenario(vault, new Date(t0 * 1000))
  const grant = issueGrant({ scenario: record.scenario, tender: record.tender, wallet: WALLET, statement: approvalStatement(record.scenario), hours: 3, now: new Date((t0 - 10) * 1000) })
  return { vault, t0, record, grant, sim: simulatedChain(t0) }
}

/** Circuit calls built by genuine local execution; the wallet-facing bytes are placeholders because the mock wallet never decodes them. */
async function constructedCall(sim: Sim, record: DemoRecord, report: VerificationReport, op: CircuitName, witness: WitnessInput, t: number) {
  const ttl = new Date((t + 900) * 1000)
  const c = await constructCall({ circuit: op, address: record.contract!, state: report.snapshot!.state, parameters: sim.params, witness, timeSeconds: t, ttl })
  const latest = await sim.chain.latest(record.contract!)
  const margin = D / 8n
  const prepared: DemoPrepared = { operation: op as DemoOperation, prepared: { stage: 'wallet-prepared', kind: op, address: record.contract!, serialized: '00', identifiers: [`id-${op}`] }, ttl, params: sim.params, feeEstimate: D / 10n, feeEstimateMargin: margin, feeLimit: feeLimitFor(margin), minDustBalance: feeLimitFor(margin), stateTx: latest!.txHash, stateHex: stateHexOf(report.snapshot!.state), zkProofs: 1, provingMs: 0, bytes: 0, publicValues: [], privateValues: [] }
  return { prepared, postState: c.postState! }
}

describe('M06-B1 demonstration lifecycle (mock wallet, simulated chain)', () => {
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => { ctx = await setup() })

  it('runs deploy -> revoke -> publish -> submit -> advance -> reveal -> evaluate -> award, finalizing only by observation', async () => {
    const { vault, t0, sim } = ctx
    let record = ctx.record
    let grant: DemonstrationGrant = ctx.grant
    const { save, load, storage } = browserStorage()
    let include: () => void = () => { throw new Error('nothing to include') }
    const { api, wallet } = mockWallet(() => include())
    const verify = verifier(sim)
    let report: VerificationReport | null = null

    // 1. Deploy: genuine construction; the maintenance key is in the vault before anything is sent.
    const dep = await prepareDeploy({ vault, record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    expect(await vault.loadSecret({ network: 'midnight-preview', kind: 'maintenance-key', handle: record.tender })).toBeDefined()
    expect(dep.prepared.zkProofs).toBe(0)
    expect(dep.prepared.minDustBalance).toBe(25n * D)
    expect(Number(dep.record.config!.submissionEnd) - t0).toBe(120 * 60)
    expect(Number(dep.record.config!.revealEnd) - Number(dep.record.config!.submissionEnd)).toBe(20 * 60)
    record = markPrepared(dep.record, dep.prepared)
    save(record)
    const S = Number(record.config!.submissionEnd), R = Number(record.config!.revealEnd)
    const at = (t: number) => () => new Date(t * 1000)

    const step = async (op: DemoOperation, prepared: DemoPrepared, t: number, onInclude: () => void) => {
      include = onInclude
      const out = await submitStep({ wallet, record, prepared, grant, report, chain: sim.chain, save, load, confirm: async () => true, buildEnabled: true, now: at(t), inspect: inspectFor(prepared, op), locks: undefined })
      expect(out.record.steps[op], out.record.steps[op].error ?? '').toMatchObject({ stage: 'submitted', txHash: hashFor(op) })
      expect(finalizedOps(out.record)).not.toContain(op) // a wallet response never finalizes
      const observed = await observeStep({ record: out.record, operation: op, chain: sim.chain, grant, verify, save, saveGrant: g => { grant = g }, now: new Date(t * 1000) })
      expect(observed.record.steps[op].stage).toBe('finalized')
      record = observed.record
      grant = observed.grant ?? grant
      report = await verify(record)
    }

    await step('deploy', dep.prepared, t0, () => sim.include(hashFor('deploy'), dep.prepared.prepared.address, 'ContractDeploy', null, sim.applyReal(dep.prepared.prepared.serialized, dep.prepared.prepared.address, t0)))
    expect(record.contract).toBe(dep.prepared.prepared.address)
    expect(grant.contract).toBe(record.contract)
    expect(report!.level).toBe('deployment')

    // 2. Revoke: genuine maintenance update signed by the vault key.
    const rev = await prepareCall({ vault, record, operation: 'revoke', report: report!, artifacts, prover: noProver, chain: sim.chain, now: new Date((t0 + 60) * 1000) })
    expect(rev.prepared.ttl.getTime()).toBeLessThanOrEqual((Number(record.config!.submissionEnd) - 30) * 1000)
    record = markPrepared(rev.record, rev.prepared)
    save(record)
    await step('revoke', rev.prepared, t0 + 60, () => sim.include(hashFor('revoke'), record.contract!, 'ContractUpdate', null, sim.applyReal(rev.prepared.prepared.serialized, record.contract!, t0 + 60)))
    expect(report!.level).toBe('revoked')
    expect(report!.snapshot!.state.maintenanceAuthority.committee.length).toBe(0)

    // 3-8. Circuit calls, each against the freshly verified snapshot.
    const buyer = fromHex((await vault.loadSecret({ network: 'midnight-preview', kind: 'buyer-identity', handle: record.buyerIdentity }))!.secret, 32)
    const call = async (op: CircuitName, t: number, witness: WitnessInput = {}) => {
      const c = await constructedCall(sim, record, report!, op, witness, t)
      record = markPrepared(record, c.prepared)
      save(record)
      await step(op as DemoOperation, c.prepared, t, () => sim.include(hashFor(op as DemoOperation), record.contract!, 'ContractCall', op, c.postState))
    }
    await call('publish', t0 + 120, { identitySecret: buyer })
    expect(report!).toMatchObject({ level: 'published', phase: 1 })
    const commitment = await ensureStoredBid(vault, record)
    record = { ...record, commitment }
    save(record)
    const bid = (await vault.load({ network: 'midnight-preview', contract: record.contract!, tender: record.tender, supplier: record.supplierIdentity }))!
    const supplier: WitnessInput = { identitySecret: bid.identitySecret, amount: bid.amount, experience: bid.experience, warranty: bid.warranty, nonce: bid.nonce }
    await call('submit', t0 + 300, supplier)
    expect(toHex(report!.snapshot!.ledger.commitments.lookup(fromHex(record.supplierIdentity, 32)))).toBe(commitment)
    await call('advance', S + CLOCK_MARGIN_SECONDS + 10)
    expect(report!.phase).toBe(2)
    await call('reveal', S + CLOCK_MARGIN_SECONDS + 60, supplier)
    await call('evaluate', R + CLOCK_MARGIN_SECONDS + 10)
    const evaluated = report!.snapshot!.ledger
    expect(evaluated.winnerPresent).toBe(true)
    expect(toHex(evaluated.winner)).toBe(record.supplierIdentity)
    expect(evaluated.winningAmount).toBe(DEMO_TERMS.bid.amountCents)
    await call('award', R + CLOCK_MARGIN_SECONDS + 60, { identitySecret: buyer })

    expect(finalizedOps(record)).toEqual([...DEMO_OPERATIONS])
    expect(report!.phase).toBe(4) // AWARDED
    expect(api.submitTransaction).toHaveBeenCalledTimes(8)
    // The public record never carries private values.
    const json = storage.getItem('tendershield.m06b-demo.v1')!
    expect(JSON.parse(json).steps.award.stage).toBe('finalized')
    for (const secret of [toHex(buyer), toHex(bid.nonce), toHex(bid.identitySecret), (await vault.loadSecret({ network: 'midnight-preview', kind: 'maintenance-key', handle: record.tender }))!.secret]) expect(json).not.toContain(secret)
    expect(json).not.toContain(String(DEMO_TERMS.bid.amountCents))
  })

  it('refuses submission in a default build, for a mismatched grant, and for a recorded tender, without touching the wallet', async () => {
    const { vault, t0, sim } = ctx
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    const record = markPrepared(dep.record, dep.prepared)
    const { save, load } = browserStorage()
    save(record)
    const { api, wallet } = mockWallet(() => {})
    const base = { wallet, record, prepared: dep.prepared, report: null, chain: sim.chain, save, load, confirm: async () => true, now: () => new Date(t0 * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined }
    await expect(submitStep({ ...base, grant: ctx.grant, buildEnabled: false })).rejects.toBeInstanceOf(SubmissionNotAuthorizedError)
    const other = issueGrant({ scenario: 'm06b-demo-other-1', tender: record.tender, wallet: WALLET, statement: approvalStatement('m06b-demo-other-1'), hours: 1, now: new Date(t0 * 1000) })
    await expect(submitStep({ ...base, grant: other, buildEnabled: true })).rejects.toThrow(/different demonstration scenario/)
    await expect(submitStep({ ...base, grant: null, buildEnabled: true })).rejects.toThrow(/No grant/)
    // A grant bound to a recorded tender cannot be produced: binding requires this scenario's own deployment.
    const recorded = 'ef'.repeat(32)
    await expect(decide({ wallet, record: { ...record, contract: recorded, expectedAddress: recorded }, operation: 'revoke', grant: ctx.grant, report: null, now: new Date(t0 * 1000), buildEnabled: true })).resolves.toMatchObject({ ok: false })
    expect(api.balanceUnsealedTransaction).not.toHaveBeenCalled()
    expect(api.submitTransaction).not.toHaveBeenCalled()
  })

  it('an unknown outcome survives a reload, blocks resubmission, and is resolved only by chain evidence', async () => {
    const { vault, t0, sim } = ctx
    const { storage, save, load } = browserStorage()
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    let record = markPrepared(dep.record, dep.prepared)
    save(record)
    const { api, wallet } = mockWallet(() => { throw new Error('connection reset') })
    const out = await submitStep({ wallet, record, prepared: dep.prepared, grant: ctx.grant, report: null, chain: sim.chain, save, load, confirm: async () => true, buildEnabled: true, now: () => new Date(t0 * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined })
    expect(out.record.steps.deploy.stage).toBe('uncertain')
    // Reload: the uncertain step, its hash, identifiers and latest TTL are still there.
    record = loadRecord(storage, new Date((t0 + 5) * 1000)).record!
    expect(record.steps.deploy).toMatchObject({ stage: 'uncertain', txHash: hashFor('deploy'), identifiers: dep.prepared.prepared.identifiers, ttl: dep.prepared.ttl.toISOString() })
    // Resubmission is refused by the grant (in flight), by durable storage and by the state model.
    expect(await decide({ wallet, record, operation: 'deploy', grant: ctx.grant, report: null, now: new Date((t0 + 5) * 1000), buildEnabled: true })).toMatchObject({ ok: false })
    await expect(submitStep({ wallet, record, prepared: dep.prepared, grant: ctx.grant, report: null, chain: sim.chain, save, load, confirm: async () => true, buildEnabled: true, now: () => new Date((t0 + 5) * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined })).rejects.toThrow()
    expect(() => markPrepared(record, dep.prepared)).toThrow()
    expect(api.submitTransaction).toHaveBeenCalledTimes(1)
    const verify = verifier(sim)
    const observe = (now: Date) => observeStep({ record, operation: 'deploy', chain: sim.chain, grant: ctx.grant, verify, save, saveGrant: () => {}, now })
    // A day later by the device clock, but the chain has not produced a block past the TTL: still uncertain.
    expect((await observe(new Date(dep.prepared.ttl.getTime() + 86_400_000))).record.steps.deploy.stage).toBe('uncertain')
    sim.tick(dep.prepared.ttl.getTime() - t0 * 1000) // chain time reaches the TTL, but not TTL + margin
    expect((await observe(new Date(t0 * 1000))).record.steps.deploy.stage).toBe('uncertain')
    // A finalized, indexed block timestamped past the TTL (+ margin) and no trace by hash or identifier: expired, with evidence.
    sim.tick(EXPIRY_MARGIN_MS + 1_000)
    const late = await observe(new Date(t0 * 1000))
    expect(late.record.steps.deploy.stage).toBe('failed')
    expect(late.record.steps.deploy.error).toMatch(/finalized block \d+ .* past the time-to-live/)
    record = late.record
    expect(markPrepared(late.record, dep.prepared).steps.deploy.stage).toBe('prepared')
  })

  it('an unresolved attempt cannot be bypassed by a stale tab, a reload, a new scenario, a new grant or another wallet account', async () => {
    const { vault, t0, sim } = ctx
    const tabA = browserStorage()
    const tabB = browserStorage(tabA.shared) // same browser profile, second tab
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    const prepared = markPrepared(dep.record, dep.prepared)
    tabA.save(prepared)
    const staleCopyInB = prepared // tab B rendered the same prepared step earlier
    const a = mockWallet(() => { throw new Error('timeout') })
    const outA = await submitStep({ wallet: a.wallet, record: prepared, prepared: dep.prepared, grant: ctx.grant, report: null, chain: sim.chain, save: tabA.save, load: tabA.load, confirm: async () => true, buildEnabled: true, now: () => new Date(t0 * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined })
    expect(outA.record.steps.deploy.stage).toBe('uncertain')
    // Tab B still shows "prepared": its attempt is refused inside the lock from durable storage, before the wallet.
    const b = mockWallet(() => {})
    await expect(submitStep({ wallet: b.wallet, record: staleCopyInB, prepared: dep.prepared, grant: ctx.grant, report: null, chain: sim.chain, save: tabB.save, load: tabB.load, confirm: async () => true, buildEnabled: true, now: () => new Date(t0 * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined })).rejects.toBeInstanceOf(PreflightError)
    expect(b.api.balanceUnsealedTransaction).not.toHaveBeenCalled()
    // Tab B re-preparing from its stale copy, or creating a new scenario, cannot overwrite the unresolved attempt.
    expect(() => tabB.save(markPrepared({ ...staleCopyInB, steps: { ...staleCopyInB.steps, deploy: { ...staleCopyInB.steps.deploy, stage: 'failed' } } }, dep.prepared))).toThrow(UnresolvedAttemptError)
    expect(() => tabB.save({ ...prepared, steps: { ...prepared.steps, deploy: { ...prepared.steps.deploy, stage: 'failed' } } })).toThrow(UnresolvedAttemptError)
    const fresh = await createScenario(vault)
    expect(() => tabB.save(fresh)).toThrow(UnresolvedAttemptError)
    // A newly issued grant, even for another wallet account, still sees the step in flight.
    const otherAccount = { rdns: 'io.lace.wallet', address: 'mn_addr_preview1' + 'q'.repeat(58) }
    const regrant = issueGrant({ scenario: prepared.scenario, tender: prepared.tender, wallet: otherAccount, statement: approvalStatement(prepared.scenario), hours: 1, now: new Date(t0 * 1000) })
    const other = { ...b.wallet, readAccount: async () => otherAccount }
    const decision = await decide({ wallet: other, record: tabB.load()!, operation: 'deploy', grant: regrant, report: null, now: new Date(t0 * 1000), buildEnabled: true })
    expect(decision.ok).toBe(false)
    expect(JSON.stringify(decision)).toMatch(/An earlier attempt for this step may be on chain/)
    expect(tabA.load()!.steps.deploy).toMatchObject({ stage: 'uncertain', txHash: hashFor('deploy') })
    expect(a.api.submitTransaction).toHaveBeenCalledTimes(1)
    expect(b.api.submitTransaction).not.toHaveBeenCalled()
  })

  it('nothing is submitted when the hash cannot be persisted, the stored step changes, or the wallet account changes before submission', async () => {
    const { vault, t0, sim } = ctx
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    const record = markPrepared(dep.record, dep.prepared)
    const run = async (o: { save?: (r: DemoRecord) => void; confirm?: () => Promise<boolean>; wallet?: ReturnType<typeof mockWallet>; tab?: ReturnType<typeof browserStorage> } = {}) => {
      const tab = o.tab ?? browserStorage()
      tab.save(record)
      const m = o.wallet ?? mockWallet(() => {})
      const out = await submitStep({ wallet: m.wallet, record, prepared: dep.prepared, grant: ctx.grant, report: null, chain: sim.chain, save: o.save ?? tab.save, load: tab.load, confirm: o.confirm ?? (async () => true), buildEnabled: true, now: () => new Date(t0 * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined }).catch((e: Error) => e)
      return { out, m, tab }
    }
    // Storage full when the hash is recorded: the attempt aborts before the confirmation and before submitTransaction.
    const full = browserStorage()
    const r1 = await run({ tab: full, save: r => { if (r.steps.deploy.stage === 'awaiting-approval') throw new Error('QuotaExceededError'); full.save(r) } })
    expect(r1.out).toBeInstanceOf(Error)
    expect(r1.m.api.submitTransaction).not.toHaveBeenCalled()
    // Another tab reloads while the owner is confirming and rewrites the step (recovery to uncertain): stop before submission.
    const shared = browserStorage()
    const r2 = await run({ tab: shared, confirm: async () => { shared.save(loadRecord(shared.storage).record!); return true } })
    expect(r2.m.api.submitTransaction).not.toHaveBeenCalled()
    expect((r2.out as { record: DemoRecord }).record.steps.deploy.error).toMatch(/changed in storage/)
    // The wallet switches to another account between balancing and submission: the grant re-check stops it.
    let reads = 0
    const switching = mockWallet(() => {})
    switching.wallet.readAccount = async () => (++reads === 1 ? { ...WALLET } : { ...WALLET, address: 'mn_addr_preview1' + 'z'.repeat(58) })
    const r3 = await run({ wallet: switching })
    expect(switching.api.submitTransaction).not.toHaveBeenCalled()
    expect((r3.out as { record: DemoRecord }).record.steps.deploy).toMatchObject({ stage: 'failed', error: expect.stringMatching(/nothing broadcast/) })
  })

  it('an interrupted confirmation becomes uncertain on reload; a different included action fails observation', async () => {
    const { vault, t0, sim } = ctx
    const { storage, save, load, shared } = browserStorage()
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    const record = markPrepared(dep.record, dep.prepared)
    save(record)
    const { api, wallet } = mockWallet(() => {})
    // The page closes while the owner is looking at the confirmation (hash and TTL already persisted).
    let answer!: (ok: boolean) => void
    const pending = submitStep({ wallet, record, prepared: dep.prepared, grant: ctx.grant, report: null, chain: sim.chain, save, load, confirm: () => new Promise<boolean>(r => { answer = r }), buildEnabled: true, now: () => new Date(t0 * 1000), inspect: inspectFor(dep.prepared, 'deploy'), locks: undefined })
    await vi.waitFor(() => expect(JSON.parse(shared.get('tendershield.m06b-demo.v1')!).steps.deploy.stage).toBe('awaiting-approval'))
    const reloaded = loadRecord(storage).record!
    expect(reloaded.steps.deploy).toMatchObject({ stage: 'uncertain', txHash: hashFor('deploy') })
    // The chain shows a different action under that hash: observation fails it rather than finalizing.
    sim.include(hashFor('deploy'), dep.prepared.prepared.address, 'ContractCall', 'publish', sim.applyReal(dep.prepared.prepared.serialized, dep.prepared.prepared.address, t0))
    const o = await observeStep({ record: reloaded, operation: 'deploy', chain: sim.chain, grant: ctx.grant, verify: verifier(sim), save: () => {}, saveGrant: () => {}, now: new Date((t0 + 30) * 1000) })
    expect(o.record.steps.deploy.stage).toBe('failed')
    expect(o.record.contract).toBeNull()
    answer(false)
    await pending
    expect(api.submitTransaction).not.toHaveBeenCalled()
  })

  it('stores the bid opening durably before the submit transaction is constructed', async () => {
    const { vault, t0, sim } = ctx
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    sim.include(hashFor('deploy'), dep.prepared.prepared.address, 'ContractDeploy', null, sim.applyReal(dep.prepared.prepared.serialized, dep.prepared.prepared.address, t0))
    const record: DemoRecord = { ...markPrepared(dep.record, dep.prepared), contract: dep.prepared.prepared.address }
    // The contract is still DRAFT, so the circuit's own assertion stops construction: the bid must already be stored by then.
    const report = { ...(await verifier(sim)(record)), level: 'published' as const, phase: 1 }
    const context = { network: 'midnight-preview', contract: record.contract!, tender: record.tender, supplier: record.supplierIdentity } as const
    expect(await vault.load(context)).toBeUndefined()
    await expect(prepareCall({ vault, record, operation: 'submit', report, artifacts, prover: noProver, chain: sim.chain, now: new Date((t0 + 300) * 1000) })).rejects.toThrow(/not open/)
    const stored = await vault.load(context)
    expect(stored).toMatchObject({ amount: DEMO_TERMS.bid.amountCents, experience: DEMO_TERMS.bid.experience, warranty: DEMO_TERMS.bid.warranty })
    // Preparing again reuses the same opening (no second, conflicting bid).
    await expect(prepareCall({ vault, record, operation: 'submit', report, artifacts, prover: noProver, chain: sim.chain, now: new Date((t0 + 300) * 1000) })).rejects.toThrow(/not open/)
    expect(toHex((await vault.load(context))!.nonce)).toBe(toHex(stored!.nonce))
  })

  it('binds each call to the exact verified state, before preparation and before submission', async () => {
    const { vault, t0, sim } = ctx
    const dep = await prepareDeploy({ vault, record: ctx.record, artifacts, prover: noProver, chain: sim.chain, now: new Date(t0 * 1000) })
    sim.include(hashFor('deploy'), dep.prepared.prepared.address, 'ContractDeploy', null, sim.applyReal(dep.prepared.prepared.serialized, dep.prepared.prepared.address, t0))
    const record: DemoRecord = { ...markPrepared(dep.record, dep.prepared), contract: dep.prepared.prepared.address }
    const report = await verifier(sim)(record)
    // Preparation refuses a snapshot that is not the indexer's latest state.
    const latest = sim.latestMap.get(record.contract!)!
    const altered = lr.ContractState.deserialize(fromHex(latest.state)); altered.maintenanceAuthority = new lr.ContractMaintenanceAuthority([], 1, 1n)
    sim.latestMap.set(record.contract!, { ...latest, state: toHex(altered.serialize()) })
    await expect(prepareCall({ vault, record, operation: 'revoke', report, artifacts, prover: noProver, chain: sim.chain, now: new Date((t0 + 60) * 1000) })).rejects.toThrow(/changed after the last verification/)
    sim.latestMap.set(record.contract!, latest)
    const rev = await prepareCall({ vault, record, operation: 'revoke', report, artifacts, prover: noProver, chain: sim.chain, now: new Date((t0 + 60) * 1000) })
    expect(rev.prepared.stateHex).toBe(stateHexOf(report.snapshot!.state))
    expect(await staleness({ chain: sim.chain, record, prepared: rev.prepared, now: new Date((t0 + 60) * 1000) })).toBeNull()
    // Same last transaction hash but different state bytes: stale.
    sim.latestMap.set(record.contract!, { ...latest, state: toHex(altered.serialize()) })
    expect(await staleness({ chain: sim.chain, record, prepared: rev.prepared, now: new Date((t0 + 60) * 1000) })).toMatch(/differs from the state/)
    sim.latestMap.set(record.contract!, latest)
    // Submission refuses a verification report that does not describe the state the call was built on.
    const prepared = markPrepared(rev.record, rev.prepared)
    const tab = browserStorage(); tab.save(prepared)
    const m = mockWallet(() => {})
    const otherReport = { ...report, snapshot: { ...report.snapshot!, state: altered } }
    await expect(submitStep({ wallet: m.wallet, record: prepared, prepared: rev.prepared, grant: { ...ctx.grant }, report: otherReport, chain: sim.chain, save: tab.save, load: tab.load, confirm: async () => true, buildEnabled: true, now: () => new Date((t0 + 60) * 1000), inspect: inspectFor(rev.prepared, 'revoke'), locks: undefined })).rejects.toThrow(/does not describe the state/)
    expect(m.api.balanceUnsealedTransaction).not.toHaveBeenCalled()
  })

  it('validates timing, refuses tampered records, and keeps the scenario synthetic and public-only', async () => {
    const { vault, t0 } = ctx
    const config = { submissionEnd: String(t0 + 2700), revealEnd: String(t0 + 3900) } as DemoRecord['config']
    expect(timingProblems('submit', config, new Date((t0 + 2650) * 1000), 'submit').join(' ')).toMatch(/too close or past/)
    expect(timingProblems('advance', config, new Date((t0 + 100) * 1000), 'submit').join(' ')).toMatch(/not passed yet/)
    // Opening checks wait a clock margin past the deadline (block time decides, the device clock may run ahead).
    expect(timingProblems('advance', config, new Date((t0 + 2700 + 30) * 1000), 'submit').join(' ')).toMatch(/clock margin/)
    expect(timingProblems('advance', config, new Date((t0 + 2700 + CLOCK_MARGIN_SECONDS) * 1000), 'submit')).toEqual([])
    expect(timingProblems('reveal', config, new Date((t0 + 2730) * 1000), 'submit').join(' ')).toMatch(/clock margin/)
    expect(timingProblems('reveal', config, new Date((t0 + 2800) * 1000), 'submit')).toEqual([])
    expect(timingProblems('evaluate', config, new Date((t0 + 3800) * 1000), 'submit').join(' ')).toMatch(/not passed yet/)
    expect(timingProblems('evaluate', config, new Date((t0 + 3930) * 1000), 'submit').join(' ')).toMatch(/clock margin/)
    // Deadline-bound steps carry a TTL that ends before their deadline: a late transaction is dropped, not failed on chain.
    expect(preparedTtl('submit', config, new Date((t0 + 2400) * 1000)).getTime()).toBe((t0 + 2700 - 30) * 1000)
    expect(preparedTtl('reveal', config, new Date((t0 + 3600) * 1000)).getTime()).toBe((t0 + 3900 - 30) * 1000)
    expect(preparedTtl('advance', config, new Date((t0 + 2800) * 1000)).getTime()).toBe((t0 + 2800 + 900) * 1000)
    expect(recordProblems({ ...ctx.record, contract: 'ab'.repeat(32) })).toContain('The bound contract is not the prepared deployment.')
    expect(recordProblems({ ...ctx.record, scenario: 'recorded-m02' })).toContain('Invalid scenario identifier.')
    expect(loadRecord({ getItem: () => '{"version":1}' }).problems.length).toBeGreaterThan(0)
    expect(ctx.record.title).toMatch(/Synthetic.*illustrative/)
    const json = JSON.stringify(ctx.record)
    const buyerSecret = (await vault.loadSecret({ network: 'midnight-preview', kind: 'buyer-identity', handle: ctx.record.buyerIdentity }))!.secret
    expect(json).not.toContain(buyerSecret)
  })
})
