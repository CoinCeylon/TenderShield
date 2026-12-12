// M06-B1 live demonstration: one synthetic tender on Midnight Preview, one buyer identity, one
// supplier identity, one eligible sealed bid, carried through the fixed lifecycle
// deploy -> revoke -> publish -> submit -> advance -> reveal -> evaluate -> award.
//
// Boundaries kept here:
// - Private values (identity secrets, maintenance key, bid opening) live only in the encrypted
//   vault and are written there BEFORE any transaction that depends on them is constructed.
// - The scenario record in browser storage is public-only (identities, tender id, rules,
//   deadlines, transaction hashes and stages). It is validated on load and fails closed.
// - Nothing in this module talks to a wallet; balancing and submission go through runner.ts
//   under a scoped grant (grant.ts), and finalization only through independent observation.
// All values are synthetic and illustrative: no real organization, person or commercial data.
import { newPrivateBid } from '@tendershield/shared'
import type { ContractConfig } from '../draft'
import { initialTx, isInFlight, recoverAfterReload, type TxProgress } from '../transaction'
import type { BrowserBidVault } from '../vault/vault'
import { CIRCUIT_NAMES, type CircuitName, type VerifiedArtifactProvider } from './artifacts'
import { createStoredIdentity, deploymentConfig } from './buyer'
import type { ChainClient } from './chain'
import { DEMO_OPERATIONS, SCENARIO_PATTERN, type DemoOperation, type DemonstrationGrant, type GrantRequest } from './grant'
import {
  addressBytes, bidCommitment, constructCall, constructDeployment, constructRevocation, createMaintenanceKey, deriveIdentity, fromHex, lr, padText,
  prepareForWallet, proveTransaction, toHex, type ConstructedTransaction, type WalletPreparedTransaction, type WitnessInput,
} from './procurement'
import type { ExpectedContract, PublicationEvidence, VerificationReport } from './publication'
import { SPECK_PER_DUST } from './units'
import { bidDisclosure } from './privacy'

const NETWORK = 'midnight-preview' as const
const HEX64 = /^[0-9a-f]{64}$/

/** Synthetic, illustrative public terms. Amounts are integer cents (LKR). */
export const DEMO_TERMS = {
  title: 'Synthetic demonstration: municipal road-maintenance services (illustrative)',
  budgetCents: 2_000_000_000n,
  minExperience: 3n,
  minWarranty: 2n,
  supplier: { organization: 'TS-DEMO-SUPPLIER-A', attestation: 'synthetic-demo-attestation-a', experienceCeiling: 10n, warrantyCeiling: 5n },
  /** The single eligible bid: within budget, experience 4 >= 3, warranty 2 >= 2, within ceilings. */
  bid: { amountCents: 1_650_000_000n, experience: 4n, warranty: 2n },
} as const
/** Demonstration windows. Submission is 120 min (M06-B2, owner-approved 2026-12-09) so a review between the deploy and
 * revoke still leaves time to publish and submit before it closes; reveal stays 20 min. */
export const DEFAULT_SCHEDULE = { submissionMinutes: 120, revealMinutes: 20 } as const
/** Planned minimum tDUST before the first deployment (M06-A evidence §14). */
export const MIN_START_DUST = 25n * SPECK_PER_DUST
/** Time-to-live given to prepared transactions. */
export const PREPARED_TTL_SECONDS = 15 * 60

export interface DemoRecord {
  version: 1
  scenario: string
  title: string
  createdAt: string
  tender: string
  buyerIdentity: string
  supplierIdentity: string
  schedule: { submissionMinutes: number; revealMinutes: number }
  /** Public constructor configuration; fixed when the deployment is prepared (deadlines included). */
  config: ContractConfig | null
  /** Address of the deployment prepared (and possibly submitted) for this scenario. */
  expectedAddress: string | null
  /** Bound only after the scenario's own deployment is finalized and verified. */
  contract: string | null
  /** Public bid commitment (hex), once the bid opening is stored in the vault. */
  commitment: string | null
  steps: Record<DemoOperation, TxProgress>
}

const RECORD_KEY = 'tendershield.m06b-demo.v1'

export function newScenarioId(now: Date, random: Uint8Array = crypto.getRandomValues(new Uint8Array(3))): string {
  const day = now.toISOString().slice(0, 10).replaceAll('-', '')
  return `m06b-demo-${day}-${toHex(random)}`
}

/** Creates the synthetic scenario. Both identity secrets are stored in the vault before anything is returned. */
export async function createScenario(vault: BrowserBidVault, now: Date = new Date()): Promise<DemoRecord> {
  const scenario = newScenarioId(now)
  const buyerIdentity = await createStoredIdentity(vault, 'buyer-identity', `${scenario} buyer (synthetic)`)
  const supplierIdentity = await createStoredIdentity(vault, 'supplier-identity', `${scenario} supplier (synthetic)`)
  const steps = Object.fromEntries(DEMO_OPERATIONS.map(op => [op, { ...initialTx }])) as Record<DemoOperation, TxProgress>
  return {
    version: 1, scenario, title: DEMO_TERMS.title, createdAt: now.toISOString(), tender: toHex(crypto.getRandomValues(new Uint8Array(32))),
    buyerIdentity, supplierIdentity, schedule: { ...DEFAULT_SCHEDULE }, config: null, expectedAddress: null, contract: null, commitment: null, steps,
  }
}

/** Public constructor configuration with deadlines measured from `now` (T0). */
export function scheduledConfig(record: Pick<DemoRecord, 'supplierIdentity' | 'schedule'>, now: Date): ContractConfig {
  const t0 = Math.floor(now.getTime() / 1000)
  const S = t0 + record.schedule.submissionMinutes * 60
  const t = DEMO_TERMS
  return {
    budgetCents: t.budgetCents.toString(), submissionEnd: String(S), revealEnd: String(S + record.schedule.revealMinutes * 60),
    minExperience: t.minExperience.toString(), minWarranty: t.minWarranty.toString(),
    registry: [{ identity: record.supplierIdentity, organization: toHex(padText(t.supplier.organization)), experienceCeiling: t.supplier.experienceCeiling.toString(), warrantyCeiling: t.supplier.warrantyCeiling.toString(), attestation: toHex(padText(t.supplier.attestation)) }],
  }
}

export function recordProblems(value: unknown): string[] {
  const r = value as Partial<DemoRecord> | null
  if (!r || typeof r !== 'object') return ['No demonstration record.']
  const p: string[] = []
  if (r.version !== 1) p.push('Unknown record version.')
  if (typeof r.scenario !== 'string' || !SCENARIO_PATTERN.test(r.scenario)) p.push('Invalid scenario identifier.')
  for (const f of ['tender', 'buyerIdentity', 'supplierIdentity'] as const) if (typeof r[f] !== 'string' || !HEX64.test(r[f])) p.push(`Invalid ${f}.`)
  for (const f of ['expectedAddress', 'contract', 'commitment'] as const) if (r[f] !== null && (typeof r[f] !== 'string' || !HEX64.test(r[f]))) p.push(`Invalid ${f}.`)
  if (r.contract && r.contract !== r.expectedAddress) p.push('The bound contract is not the prepared deployment.')
  const s = r.schedule
  if (!s || !Number.isInteger(s.submissionMinutes) || !Number.isInteger(s.revealMinutes) || s.submissionMinutes < 20 || s.submissionMinutes > 240 || s.revealMinutes < 5 || s.revealMinutes > 240) p.push('Invalid schedule.')
  if (!r.steps || typeof r.steps !== 'object' || DEMO_OPERATIONS.some(op => !r.steps![op] || typeof r.steps![op].stage !== 'string')) p.push('Invalid step journal.')
  return p
}

/** Loads the public record and applies reload recovery to interrupted steps. Invalid records are refused. */
export function loadRecord(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage, now: Date = new Date()): { record: DemoRecord | null; problems: string[] } {
  let value: unknown = null
  try { const raw = storage?.getItem(RECORD_KEY); value = raw ? JSON.parse(raw) as unknown : null } catch { return { record: null, problems: ['The stored demonstration record is not valid JSON.'] } }
  if (value === null) return { record: null, problems: [] }
  const problems = recordProblems(value)
  if (problems.length) return { record: null, problems }
  const record = value as DemoRecord
  const steps = Object.fromEntries(DEMO_OPERATIONS.map(op => [op, recoverAfterReload(record.steps[op], now)])) as Record<DemoOperation, TxProgress>
  return { record: { ...record, steps }, problems: [] }
}
/** The stored record exactly as persisted (validated, no reload recovery applied); for checks inside the submission lock. */
export function readStoredRecord(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): DemoRecord | null {
  try { const raw = storage?.getItem(RECORD_KEY); const value = raw ? JSON.parse(raw) as unknown : null; return value && recordProblems(value).length === 0 ? value as DemoRecord : null } catch { return null }
}

/**
 * Stores the record, refusing any write that would lose track of a possibly broadcast attempt,
 * whichever tab, scenario or code path makes it: while the stored record has a step in flight
 * (awaiting approval, submitted, pending, uncertain or provider-unavailable, all with a persisted
 * transaction hash), a write for another scenario is refused, and a write for the same scenario
 * must keep that step's hash (so it can only move on by its own approval, rejection,
 * pre-submission stop or independent observation; never back to a new preparation).
 */
export class UnresolvedAttemptError extends Error { override name = 'UnresolvedAttemptError' }
export function saveRecord(record: DemoRecord, storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> | undefined = globalThis.localStorage): void {
  const problems = recordProblems(record)
  if (problems.length) throw new Error(`Refusing to store an invalid demonstration record: ${problems.join(' ')}`)
  let stored: unknown = null
  try { const raw = storage?.getItem?.(RECORD_KEY); stored = raw ? JSON.parse(raw) as unknown : null } catch { stored = null }
  if (stored && recordProblems(stored).length === 0) {
    const old = stored as DemoRecord
    for (const op of DEMO_OPERATIONS) {
      const before = old.steps[op]
      if (!isInFlight(before)) continue
      if (old.scenario !== record.scenario) throw new UnresolvedAttemptError(`Scenario ${old.scenario} has an unresolved ${op} attempt (${before.stage}); resolve it by observation before replacing the scenario.`)
      if (record.steps[op].txHash !== before.txHash) throw new UnresolvedAttemptError(`The ${op} step has an unresolved attempt (${before.stage}, ${before.txHash?.slice(0, 12)}…) recorded by this or another tab; it cannot be replaced.`)
    }
  }
  storage?.setItem(RECORD_KEY, JSON.stringify(record))
}

export const finalizedOps = (record: DemoRecord): DemoOperation[] => DEMO_OPERATIONS.filter(op => record.steps[op].stage === 'finalized')
export const nextOperation = (record: DemoRecord): DemoOperation | null => DEMO_OPERATIONS.find(op => record.steps[op].stage !== 'finalized') ?? null

export function expectedContract(record: DemoRecord): ExpectedContract {
  if (!record.config || !record.expectedAddress) throw new Error('The deployment has not been prepared.')
  const d = deploymentConfig(record.config, record.buyerIdentity, record.tender)
  return { address: record.expectedAddress, rules: { buyer: d.buyerIdentity, tender: d.tender, budget: d.budget, submissionEnd: d.submissionEnd, revealEnd: d.revealEnd, minExperience: d.minExperience, minWarranty: d.minWarranty }, registry: d.registry }
}
/** Transaction hashes for independent verification; only finalized steps count. */
export function evidence(record: DemoRecord): PublicationEvidence {
  const tx = (op: DemoOperation) => record.steps[op].stage === 'finalized' ? record.steps[op].txHash : null
  const deployTx = tx('deploy')
  if (!deployTx) throw new Error('The deployment is not finalized.')
  return { deployTx, revocationTx: tx('revoke'), publishTx: tx('publish') }
}

export function grantRequest(record: DemoRecord, operation: DemoOperation, args: { network: string | null; wallet: { rdns: string; address: string } | null; report: VerificationReport | null; now: Date }): GrantRequest {
  return {
    network: args.network, scenario: record.scenario, tender: record.tender, wallet: args.wallet, operation,
    contract: operation === 'deploy' ? null : record.contract,
    verification: operation === 'deploy' || !args.report ? null : { status: args.report.status, level: args.report.level, phase: args.report.phase },
    finalized: finalizedOps(record), inFlight: isInFlight(record.steps[operation]), now: args.now,
  }
}

/**
 * Local-clock timing checks (fail closed for the demonstration so no fee is spent on a step the
 * contract would reject; the contract itself decides by block time).
 */
export const CLOCK_MARGIN_SECONDS = 60
export function timingProblems(operation: DemoOperation, config: ContractConfig | null, now: Date, phase: 'prepare' | 'submit'): string[] {
  if (operation === 'deploy' || !config) return []
  const t = Math.floor(now.getTime() / 1000), S = Number(config.submissionEnd), R = Number(config.revealEnd)
  const p: string[] = []
  const margin = phase === 'submit' ? 120 : 300
  // Opening checks wait CLOCK_MARGIN past the deadline: the contract compares with block time, and
  // a device clock running ahead must not cause a fee-paying transaction the contract rejects.
  const open = CLOCK_MARGIN_SECONDS
  if ((operation === 'revoke' || operation === 'publish') && t > S - margin - 600) p.push('Too little time remains before the submission deadline to publish and bid; prepare a new scenario.')
  if (operation === 'submit' && t > S - margin) p.push('The submission deadline is too close or past by this device\'s clock.')
  if (operation === 'advance' && t < S + open) p.push('The submission deadline has not passed yet (with a one-minute clock margin).')
  if (operation === 'reveal' && (t < S + open || t > R - margin)) p.push(t < S + open ? 'The reveal window has not opened yet (with a one-minute clock margin).' : 'The reveal deadline is too close or past.')
  if (operation === 'evaluate' && t < R + open) p.push('The reveal deadline has not passed yet (with a one-minute clock margin).')
  return p
}

export interface DemoPrepared {
  operation: DemoOperation
  prepared: WalletPreparedTransaction
  ttl: Date
  params: lr.LedgerParameters
  /** Ledger fee of the unbalanced, proven transaction (lower bound), and with a 3-block margin, in SPECK. */
  feeEstimate: bigint
  feeEstimateMargin: bigint
  feeLimit: bigint
  minDustBalance: bigint
  /** Last contract action hash when prepared (calls); a different value means the state moved. */
  stateTx: string | null
  /** Exact contract state (hex) the call was built on, equal to the verified snapshot and to the indexer's latest state at preparation. */
  stateHex: string | null
  zkProofs: number
  provingMs: number
  bytes: number
  /** Public values this transaction reveals or changes, for the owner confirmation. */
  publicValues: [string, string][]
  /** Private inputs shown only to the operator from the local vault; this transaction does not disclose them on-chain. */
  privateValues: [string, string][]
}

/** Fee limit: twice the margin estimate plus 1 tDUST for the unknown balancing overhead. */
export const feeLimitFor = (feeEstimateMargin: bigint) => feeEstimateMargin * 2n + SPECK_PER_DUST
export const minBalanceFor = (operation: DemoOperation, feeLimit: bigint) => operation === 'deploy' ? (feeLimit > MIN_START_DUST ? feeLimit : MIN_START_DUST) : feeLimit

async function finish(operation: DemoOperation, constructed: ConstructedTransaction, prover: lr.ProvingProvider, params: lr.LedgerParameters, ttl: Date, secrets: Uint8Array[], stateTx: string | null, stateHex: string | null, publicValues: [string, string][], privateValues: [string, string][] = []): Promise<DemoPrepared> {
  const proven = await proveTransaction(constructed, prover)
  const prepared = prepareForWallet(proven, secrets)
  const feeEstimate = proven.proven.fees(params)
  const feeEstimateMargin = proven.proven.feesWithMargin(params, 3)
  const feeLimit = feeLimitFor(feeEstimateMargin)
  return { operation, prepared, ttl, params, feeEstimate, feeEstimateMargin, feeLimit, minDustBalance: minBalanceFor(operation, feeLimit), stateTx, stateHex, zkProofs: constructed.keyLocations.length, provingMs: proven.provingMs, bytes: proven.bytes, publicValues, privateValues }
}

async function loadMaintenanceKey(vault: BrowserBidVault, record: DemoRecord): Promise<lr.SigningKey | null> {
  const stored = await vault.loadSecret({ network: NETWORK, kind: 'maintenance-key', handle: record.tender })
  if (!stored) return null
  const tag = (stored.publicData as { tag?: unknown } | undefined)?.tag
  if (typeof tag !== 'string') throw new Error('The stored maintenance key has no key kind.')
  return { tag, value: stored.secret } as lr.SigningKey
}

/** Reuses the scenario's stored maintenance key, or creates one and stores it (write-once) before use. */
async function maintenanceKey(vault: BrowserBidVault, record: DemoRecord): Promise<lr.SigningKey> {
  const existing = await loadMaintenanceKey(vault, record)
  if (existing) return existing
  const key = createMaintenanceKey()
  await vault.saveSecret({ network: NETWORK, kind: 'maintenance-key', handle: record.tender }, {
    secret: key.value, label: `${record.scenario} maintenance key`,
    publicData: { tag: key.tag, verifyingKey: lr.signatureVerifyingKey(key).value, tender: record.tender, buyerIdentity: record.buyerIdentity, scenario: record.scenario },
  })
  const check = await loadMaintenanceKey(vault, record)
  if (!check || check.value !== key.value) throw new Error('The maintenance key could not be read back from the vault; refusing to continue.')
  return key
}

async function identitySecret(vault: BrowserBidVault, kind: 'buyer-identity' | 'supplier-identity', handle: string): Promise<Uint8Array> {
  const stored = await vault.loadSecret({ network: NETWORK, kind, handle })
  if (!stored) throw new Error(`The ${kind === 'buyer-identity' ? 'buyer' : 'supplier'} identity is not in this vault.`)
  const secret = fromHex(stored.secret, 32)
  if (toHex(deriveIdentity(secret)) !== handle) { secret.fill(0); throw new Error('The stored identity secret does not derive the expected public identity.') }
  return secret
}

/**
 * Deployment preparation. The maintenance key is stored (or reused) in the vault first; the
 * deadlines are fixed from `now`; the deployment address is computed locally. The caller must
 * persist the returned record (config and expectedAddress) before balancing.
 */
export async function prepareDeploy(args: { vault: BrowserBidVault; record: DemoRecord; artifacts: VerifiedArtifactProvider; prover: lr.ProvingProvider; chain: ChainClient; now?: Date }): Promise<{ record: DemoRecord; prepared: DemoPrepared }> {
  const { record } = args
  const step = record.steps.deploy
  if (record.contract || step.stage === 'finalized' || isInFlight(step)) throw new Error('The deployment is already submitted or finalized; it cannot be prepared again.')
  const now = args.now ?? new Date()
  const buyer = await identitySecret(args.vault, 'buyer-identity', record.buyerIdentity)
  buyer.fill(0)
  const key = await maintenanceKey(args.vault, record)
  const config = scheduledConfig(record, now)
  const keys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await args.artifacts.getVerifierKey(n)] as const)))
  const ttl = new Date(now.getTime() + PREPARED_TTL_SECONDS * 1000)
  const constructed = await constructDeployment({ config: deploymentConfig(config, record.buyerIdentity, record.tender), verifierKeys: keys, maintenanceKey: key, ttl })
  const current = await args.chain.currentParameters()
  const params = lr.LedgerParameters.deserialize(fromHex(current.ledgerParameters))
  const S = Number(config.submissionEnd), R = Number(config.revealEnd)
  const prepared = await finish('deploy', constructed, args.prover, params, ttl, [fromHex(key.value)], null, null, [
    ['Tender id', record.tender], ['Buyer identity (public)', record.buyerIdentity], ['Contract address (computed locally)', constructed.address],
    ['Budget', `${DEMO_TERMS.budgetCents} cents (LKR)`], ['Submission closes', new Date(S * 1000).toISOString()], ['Reveal closes', new Date(R * 1000).toISOString()],
    ['Approved suppliers', '1 (synthetic)'], ['Maintenance authority', `single key ${lr.signatureVerifyingKey(key).value.slice(0, 16)}… (revoked in the next step)`],
  ])
  return { record: { ...record, config, expectedAddress: constructed.address }, prepared }
}

/** Ensures the bid opening is durably stored before the submit transaction exists; returns the public commitment. */
export async function ensureStoredBid(vault: BrowserBidVault, record: DemoRecord): Promise<string> {
  if (!record.contract) throw new Error('The contract is not bound yet.')
  const context = { network: NETWORK, contract: record.contract, tender: record.tender, supplier: record.supplierIdentity } as const
  let bid = await vault.load(context)
  if (!bid) {
    const secret = await identitySecret(vault, 'supplier-identity', record.supplierIdentity)
    try { bid = newPrivateBid(secret, DEMO_TERMS.bid.amountCents, DEMO_TERMS.bid.experience, DEMO_TERMS.bid.warranty) } finally { secret.fill(0) }
    await vault.save(context, bid)
    const check = await vault.load(context)
    if (!check) throw new Error('The bid opening could not be read back from the vault; refusing to continue.')
  }
  try { return toHex(bidCommitment({ address: addressBytes(record.contract), tender: fromHex(record.tender, 32), supplier: fromHex(record.supplierIdentity, 32) }, bid, bid.nonce)) }
  finally { bid.identitySecret.fill(0); bid.nonce.fill(0) }
}

const PHASE_CHANGE: Partial<Record<CircuitName, string>> = { publish: 'DRAFT → OPEN', advance: 'OPEN → REVEAL', evaluate: 'REVEAL → EVALUATED (contract selects the winner)', award: 'EVALUATED → AWARDED' }

/** Revocation and circuit calls, built against a fresh verified snapshot of the bound contract. */
export async function prepareCall(args: { vault: BrowserBidVault; record: DemoRecord; operation: Exclude<DemoOperation, 'deploy'>; report: VerificationReport; artifacts: VerifiedArtifactProvider; prover: lr.ProvingProvider; chain: ChainClient; now?: Date }): Promise<{ record: DemoRecord; prepared: DemoPrepared }> {
  const { record, operation, report } = args
  const step = record.steps[operation]
  if (!record.contract) throw new Error('The contract is not bound to this scenario yet.')
  if (step.stage === 'finalized' || isInFlight(step)) throw new Error('This step is already submitted or finalized.')
  if (report.address !== record.contract || report.status === 'unavailable' || !report.snapshot) throw new Error('A fresh independent verification of this contract is required first.')
  const now = args.now ?? new Date()
  const timing = timingProblems(operation, record.config, now, 'prepare')
  if (timing.length) throw new Error(timing.join(' '))
  const latest = await args.chain.latest(record.contract)
  if (!latest) throw new Error('The contract is not visible on the indexer.')
  const { state, parameters } = report.snapshot
  // The call is built on the verified snapshot; it must be exactly the indexer's latest state, so
  // the recorded state transaction (checked again before submission) identifies that state.
  const base = stateHexOf(state)
  if (stateHexOf(lr.ContractState.deserialize(fromHex(latest.state))) !== base) throw new Error('The contract changed after the last verification; verify again before preparing.')
  const ttl = preparedTtl(operation, record.config, now)
  const secrets: Uint8Array[] = []
  try {
    if (operation === 'revoke') {
      const key = await loadMaintenanceKey(args.vault, record)
      if (!key) throw new Error('No maintenance key is stored for this scenario; the deployment cannot be revoked from this vault.')
      secrets.push(fromHex(key.value))
      const constructed = constructRevocation({ address: record.contract, state, maintenanceKey: key, ttl })
      return { record, prepared: await finish(operation, constructed, args.prover, parameters, ttl, secrets, latest.txHash, base, [['Contract', record.contract], ['Maintenance authority', 'single key → empty committee (permanent; rules become immutable)']]) }
    }
    const witness: WitnessInput = {}
    let updated = record
    const values: [string, string][] = [['Contract', record.contract]]
    let privateValues: [string, string][] = []
    if (operation === 'publish' || operation === 'award') {
      witness.identitySecret = await identitySecret(args.vault, 'buyer-identity', record.buyerIdentity)
      secrets.push(witness.identitySecret)
    }
    if (operation === 'submit' || operation === 'reveal') {
      const commitment = await ensureStoredBid(args.vault, record)
      if (record.commitment && record.commitment !== commitment) throw new Error('The stored bid opening does not reproduce the recorded commitment.')
      updated = { ...record, commitment }
      const bid = await args.vault.load({ network: NETWORK, contract: record.contract, tender: record.tender, supplier: record.supplierIdentity })
      if (!bid) throw new Error('The bid opening is not in the vault.')
      Object.assign(witness, { identitySecret: bid.identitySecret, amount: bid.amount, experience: bid.experience, warranty: bid.warranty, nonce: bid.nonce })
      secrets.push(bid.identitySecret, bid.nonce)
      const disclosure = bidDisclosure(operation, { supplierIdentity: record.supplierIdentity, commitment, amount: bid.amount, experience: bid.experience, warranty: bid.warranty })
      values.push(...disclosure.publicValues); privateValues = disclosure.privateValues
    }
    const change = PHASE_CHANGE[operation]
    if (change) values.push(['Phase change', change])
    const constructed = await constructCall({ circuit: operation, address: record.contract, state, parameters, witness, timeSeconds: Math.floor(now.getTime() / 1000), ttl })
    if (operation === 'evaluate' && constructed.expectedLedger) values.push(['Winner computed locally (advisory)', constructed.expectedLedger.winnerPresent ? `${toHex(constructed.expectedLedger.winner)} at ${constructed.expectedLedger.winningAmount} cents` : 'none'])
    return { record: updated, prepared: await finish(operation, constructed, args.prover, parameters, ttl, secrets, latest.txHash, base, values, privateValues) }
  } finally { for (const s of secrets) s.fill(0) }
}

export const stateHexOf = (state: lr.ContractState): string => toHex(state.serialize())

/**
 * Time-to-live of a prepared transaction: 15 minutes, but never later than the contract deadline
 * the step must meet (minus a 30 s margin). The ledger rejects an intent in any block timestamped
 * after its TTL, so a late submit or reveal is dropped unincluded (no fee) instead of failing in
 * the contract after inclusion.
 */
export const DEADLINE_TTL_MARGIN_SECONDS = 30
export function preparedTtl(operation: DemoOperation, config: ContractConfig | null, now: Date): Date {
  let ttl = now.getTime() + PREPARED_TTL_SECONDS * 1000
  if (config && (operation === 'submit' || operation === 'revoke' || operation === 'publish')) ttl = Math.min(ttl, (Number(config.submissionEnd) - DEADLINE_TTL_MARGIN_SECONDS) * 1000)
  if (config && operation === 'reveal') ttl = Math.min(ttl, (Number(config.revealEnd) - DEADLINE_TTL_MARGIN_SECONDS) * 1000)
  return new Date(ttl)
}

/** Null while the prepared transaction is current; otherwise the reason it must be prepared again. */
export async function staleness(args: { chain: ChainClient; record: DemoRecord; prepared: DemoPrepared; now?: Date }): Promise<string | null> {
  const now = args.now ?? new Date()
  if ((args.prepared.ttl.getTime() - now.getTime()) / 1000 < 180) return 'The prepared transaction is about to expire; prepare it again.'
  const timing = timingProblems(args.prepared.operation, args.record.config, now, 'submit')
  if (timing.length) return timing.join(' ')
  try {
    if (args.prepared.operation === 'deploy') {
      if (!args.record.expectedAddress || args.record.expectedAddress !== args.prepared.prepared.address) return 'The prepared deployment does not match the recorded address; prepare it again.'
      if (await args.chain.latest(args.prepared.prepared.address)) return 'A contract already exists at the prepared address; do not deploy again.'
      return null
    }
    const latest = await args.chain.latest(args.prepared.prepared.address)
    if (!latest) return 'The contract is not visible on the indexer.'
    if (latest.txHash !== args.prepared.stateTx) return 'The contract state changed since preparation; verify and prepare again.'
    if (!args.prepared.stateHex || stateHexOf(lr.ContractState.deserialize(fromHex(latest.state))) !== args.prepared.stateHex) return 'The contract state differs from the state this transaction was built on; verify and prepare again.'
    return null
  } catch (error) {
    return `Midnight Preview providers are unavailable (${error instanceof Error ? error.message.slice(0, 120) : 'error'}); not submitting.`
  }
}

/** Context for checking the observed post-state of a submitted step (public values only). */
export function observationContext(record: DemoRecord, operation: DemoOperation): { supplier?: Uint8Array; commitment?: Uint8Array; amount?: bigint } {
  if (operation === 'submit') return record.commitment ? { supplier: fromHex(record.supplierIdentity, 32), commitment: fromHex(record.commitment, 32) } : {}
  if (operation === 'reveal') return { supplier: fromHex(record.supplierIdentity, 32), amount: DEMO_TERMS.bid.amountCents }
  return {}
}

/** The address a step's transaction acts on. */
export const stepAddress = (record: DemoRecord, operation: DemoOperation): string | null => operation === 'deploy' ? record.expectedAddress : record.contract

/** Grant binding inputs once the deployment step is finalized. */
export function deploymentBinding(record: DemoRecord, report: VerificationReport | null): Parameters<typeof import('./grant').bindDeployment>[1] {
  const s = record.steps.deploy
  return { expectedAddress: record.expectedAddress, deployTx: s.txHash, observedFinalizedTx: s.stage === 'finalized' ? s.txHash : null, verification: report ? { status: report.status, level: report.level, address: report.address } : null }
}

export const grantMatchesRecord = (grant: DemonstrationGrant | null, record: DemoRecord | null) => !!grant && !!record && grant.scenario === record.scenario && grant.tender === record.tender
