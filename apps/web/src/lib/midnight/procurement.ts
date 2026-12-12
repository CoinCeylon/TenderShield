// Browser-side procurement computation and transaction construction for the M02 contract.
//
// Every cryptographic value comes from the generated Compact module (pureCircuits.identity,
// pureCircuits.encodeCommitment, the impure circuits) or from @midnightntwrk/ledger-v9; nothing
// here re-implements a hash, commitment or signature. The construction mirrors the M02 validated
// Node pattern (packages/contracts/midnight/src/procurement/ledger-tests.mjs and preview.mjs).
//
// Stages are kept distinct and explicit: construct (unproven transaction) -> prove (genuine proof
// via a ProvingProvider) -> wallet preparation (serialization for balanceUnsealedTransaction). This
// module never balances, signs for fees, or submits; those belong to the wallet, and public
// submission happens only through the M06-B1 demonstration grant flow (demo-flow.ts).
//
// This module statically imports WASM packages; the UI loads it lazily with import().
import * as rt from '@midnight-ntwrk/compact-runtime'
import * as lr from '@midnightntwrk/ledger-v9'
import { Contract, ledger, pureCircuits, type Ledger, type Rules, type Supplier, type Witnesses } from '../../contract/procurement/index.js'
import { MAX_AMOUNT, newApplicationSecret } from '@tendershield/shared'
import { CIRCUIT_NAMES, type CircuitName, type ProvingKeyMaterial, type VerifiedArtifactProvider } from './artifacts'

export const LEDGER_NETWORK_ID = 'preview'
export const BID_DOMAIN = 'TenderShield.bid.v2'
export const BID_NETWORK = 'midnight-preview'
export const BID_VERSION = 2n
export const REGISTRY_CAPACITY = 16
/** The validated M02 local construction used a zero coin public key; the procurement circuits use no shielded coins. */
const ZERO_COIN_PUBLIC_KEY = '0'.repeat(64)

export type Phase = 0 | 1 | 2 | 3 | 4 | 5 | 6
export const PHASE_NAMES = ['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED', 'NO_AWARD', 'CANCELLED'] as const

// ---------------------------------------------------------------------------------------------
// Encoding helpers (byte plumbing only)

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}
export function fromHex(hex: string, length?: number): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex
  if (!/^([0-9a-fA-F]{2})*$/.test(clean)) throw new Error('Invalid hexadecimal value.')
  if (length !== undefined && clean.length !== length * 2) throw new Error(`Expected ${length} bytes of hexadecimal data.`)
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(2 * i, 2 * i + 2), 16)
  return out
}
/** Zero-padded 32-byte ASCII, the encoding Compact's pad(32, "...") produces. */
export function padText(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > 32 || !/^[\x20-\x7e]*$/.test(text)) throw new Error('Padded text must be at most 32 printable ASCII characters.')
  const out = new Uint8Array(32)
  out.set(bytes)
  return out
}
const bytes32 = (value: Uint8Array, label: string): Uint8Array<ArrayBuffer> => {
  if (!(value instanceof Uint8Array) || value.length !== 32) throw new Error(`${label} must be 32 bytes.`)
  return Uint8Array.from(value)
}
const uint = (value: bigint, max: bigint, label: string) => {
  if (typeof value !== 'bigint' || value < 0n || value > max) throw new Error(`${label} is out of range.`)
  return value
}

// ---------------------------------------------------------------------------------------------
// Identity and commitment (generated Compact primitives only)

export interface ApplicationIdentity { secret: Uint8Array; identity: Uint8Array }

/** identity = persistentHash([pad(32, "TenderShield.identity.v1"), secret]) via the generated circuit. */
export function deriveIdentity(secret: Uint8Array): Uint8Array {
  return pureCircuits.identity(bytes32(secret, 'Identity secret'))
}
/** Fresh application identity from the Web Crypto CSPRNG (shared newApplicationSecret). */
export function createIdentity(): ApplicationIdentity {
  const secret = newApplicationSecret()
  return { secret, identity: deriveIdentity(secret) }
}

export interface BidContext { address: Uint8Array; tender: Uint8Array; supplier: Uint8Array }
export interface BidTerms { amount: bigint; experience: bigint; warranty: bigint }

/** Exactly the BidV2 value the contract's currentCommitment() builds, bound to network, contract address and tender. */
export function bidStruct(context: BidContext, terms: BidTerms) {
  return {
    domain: padText(BID_DOMAIN), version: BID_VERSION, network: padText(BID_NETWORK),
    address: bytes32(context.address, 'Contract address'), tender: bytes32(context.tender, 'Tender id'), supplier: bytes32(context.supplier, 'Supplier identity'),
    amount: uint(terms.amount, MAX_AMOUNT, 'Amount'), experience: uint(terms.experience, 65535n, 'Experience'), warranty: uint(terms.warranty, 65535n, 'Warranty'),
  }
}
export function bidCommitment(context: BidContext, terms: BidTerms, nonce: Uint8Array): Uint8Array {
  return pureCircuits.encodeCommitment(bidStruct(context, terms), bytes32(nonce, 'Nonce'))
}

/** Contract address (64 hex characters as reported by the ledger/indexer) to the 32 bytes kernel.self() yields. */
export function addressBytes(address: string): Uint8Array {
  return fromHex(address, 32)
}

// ---------------------------------------------------------------------------------------------
// Constructor configuration

export interface DeploymentConfig {
  buyerIdentity: Uint8Array
  tender: Uint8Array
  budget: bigint
  submissionEnd: bigint
  revealEnd: bigint
  minExperience: bigint
  minWarranty: bigint
  registry: Supplier[]
}
export interface ConstructorArgs { rules: Rules; count: bigint; suppliers: Supplier[] }

const ZERO32 = new Uint8Array(32)
const EMPTY_SUPPLIER: Supplier = { identity: ZERO32, organization: ZERO32, experienceCeiling: 0n, warrantyCeiling: 0n, attestation: ZERO32 }

/** Maps validated public configuration to the constructor's (Rules, count, Vector<16, Supplier>). */
export function constructorArgs(config: DeploymentConfig): ConstructorArgs {
  if (config.registry.length === 0 || config.registry.length > REGISTRY_CAPACITY) throw new Error('Registry must hold 1 to 16 suppliers.')
  if (config.budget <= 0n) throw new Error('Budget must be positive.')
  if (config.submissionEnd >= config.revealEnd) throw new Error('The reveal deadline must follow the submission deadline.')
  const rules: Rules = {
    buyer: bytes32(config.buyerIdentity, 'Buyer identity'), tender: bytes32(config.tender, 'Tender id'),
    budget: uint(config.budget, MAX_AMOUNT, 'Budget'), submissionEnd: uint(config.submissionEnd, MAX_AMOUNT, 'Submission deadline'), revealEnd: uint(config.revealEnd, MAX_AMOUNT, 'Reveal deadline'),
    minExperience: uint(config.minExperience, 65535n, 'Minimum experience'), minWarranty: uint(config.minWarranty, 65535n, 'Minimum warranty'),
  }
  const suppliers: Supplier[] = config.registry.map(s => ({
    identity: bytes32(s.identity, 'Supplier identity'), organization: bytes32(s.organization, 'Organisation'),
    experienceCeiling: uint(s.experienceCeiling, 65535n, 'Experience ceiling'), warrantyCeiling: uint(s.warrantyCeiling, 65535n, 'Warranty ceiling'),
    attestation: bytes32(s.attestation, 'Attestation'),
  }))
  while (suppliers.length < REGISTRY_CAPACITY) suppliers.push(EMPTY_SUPPLIER)
  return { rules, count: BigInt(config.registry.length), suppliers }
}

// ---------------------------------------------------------------------------------------------
// Witnesses

export interface WitnessInput { identitySecret?: Uint8Array; amount?: bigint; experience?: bigint; warranty?: bigint; nonce?: Uint8Array }
export class MissingWitnessError extends Error { override name = 'MissingWitnessError' }

function witnesses(input: WitnessInput): Witnesses<Record<string, never>> {
  const need = <T>(value: T | undefined, label: string): T => { if (value === undefined) throw new MissingWitnessError(`${label} is required for this operation.`); return value }
  return {
    identitySecret: ({ privateState }) => [privateState, need(input.identitySecret, 'Application identity secret')],
    bidAmount: ({ privateState }) => [privateState, need(input.amount, 'Bid amount')],
    bidExperience: ({ privateState }) => [privateState, need(input.experience, 'Experience')],
    bidWarranty: ({ privateState }) => [privateState, need(input.warranty, 'Warranty')],
    bidNonce: ({ privateState }) => [privateState, need(input.nonce, 'Bid nonce')],
  }
}

/** Which application secrets each generated circuit needs (from procurement.compact). */
export const CIRCUIT_ACTORS: Record<CircuitName, 'buyer' | 'supplier' | 'anyone'> = {
  publish: 'buyer', cancel: 'buyer', award: 'buyer', submit: 'supplier', reveal: 'supplier', advance: 'anyone', evaluate: 'anyone', noAward: 'anyone',
}

// ---------------------------------------------------------------------------------------------
// Public state decoding

export function decodeLedger(state: lr.ContractState): Ledger {
  return ledger(rt.ContractState.deserialize(state.serialize()).data)
}

// ---------------------------------------------------------------------------------------------
// Construction

export interface ConstructedTransaction {
  stage: 'constructed'
  kind: 'deploy' | 'revoke' | CircuitName
  address: string
  unproven: lr.UnprovenTransaction
  /** Proof key location per contract call; empty for deploy/maintenance. */
  keyLocations: string[]
  /** Ledger ContractState this transaction deploys (deploy only). */
  localState: lr.ContractState | null
  /** Advisory public ledger the generated circuit computed against the supplied snapshot (calls only). */
  expectedLedger?: Ledger
  /** Advisory contract state after local execution (calls only); the chain's post-state is authoritative. */
  postState?: lr.ContractState
}

export function verifierOperations(verifierKeys: ReadonlyMap<string, Uint8Array>): Map<CircuitName, lr.ContractOperation> {
  const operations = new Map<CircuitName, lr.ContractOperation>()
  for (const name of CIRCUIT_NAMES) {
    const key = verifierKeys.get(name)
    if (!key) throw new Error(`Missing verified verifier key for ${name}.`)
    const op = new lr.ContractOperation()
    op.verifierKey = key
    operations.set(name, op)
  }
  return operations
}

/** Fresh contract maintenance signing key (held only in the encrypted vault; needed once, for revocation). */
export function createMaintenanceKey(): lr.SigningKey {
  return lr.sampleSigningKey()
}

/**
 * Deployment: generated constructor -> ledger ContractState with the verified verifier keys and a
 * single-key maintenance authority (threshold 1, counter 0) -> ContractDeploy in a fresh intent.
 */
export async function constructDeployment(args: { config: DeploymentConfig; verifierKeys: ReadonlyMap<string, Uint8Array>; maintenanceKey: lr.SigningKey; ttl: Date }): Promise<ConstructedTransaction> {
  const { rules, count, suppliers } = constructorArgs(args.config)
  const contract = new Contract(witnesses({}))
  const init = await contract.initialState(rt.createConstructorContext({}, ZERO_COIN_PUBLIC_KEY), rules, count, suppliers)
  const state = lr.ContractState.deserialize(init.currentContractState.serialize())
  for (const [name, op] of verifierOperations(args.verifierKeys)) state.setOperation(name, op)
  state.maintenanceAuthority = new lr.ContractMaintenanceAuthority([lr.signatureVerifyingKey(args.maintenanceKey)], 1, 0n)
  const deploy = new lr.ContractDeploy(state)
  const unproven = lr.Transaction.fromParts(LEDGER_NETWORK_ID, undefined, undefined, lr.Intent.new(args.ttl).addDeploy(deploy))
  return { stage: 'constructed', kind: 'deploy', address: deploy.address, unproven, keyLocations: [], localState: state }
}

/** Revocation: replace the maintenance authority with an empty committee (threshold 1, counter + 1), signed by the deployment key. */
export function constructRevocation(args: { address: string; state: lr.ContractState; maintenanceKey: lr.SigningKey; ttl: Date }): ConstructedTransaction {
  const authority = args.state.maintenanceAuthority
  if (authority.committee.length === 0) throw new Error('Maintenance authority is already revoked.')
  if (authority.committee.length !== 1 || authority.threshold !== 1) throw new Error('Unexpected maintenance authority shape; refusing to revoke.')
  if (authority.committee[0]?.value !== lr.signatureVerifyingKey(args.maintenanceKey).value) throw new Error('The stored maintenance key is not the contract maintenance authority.')
  const counter = authority.counter
  const update = new lr.MaintenanceUpdate(args.address, [new lr.ReplaceAuthority(new lr.ContractMaintenanceAuthority([], 1, counter + 1n))], counter)
  const signed = update.addSignature(0n, lr.signData(args.maintenanceKey, update.dataToSign))
  const unproven = lr.Transaction.fromParts(LEDGER_NETWORK_ID, undefined, undefined, lr.Intent.new(args.ttl).addMaintenanceUpdate(signed))
  return { stage: 'constructed', kind: 'revoke', address: args.address, unproven, keyLocations: [], localState: null }
}

/**
 * Contract call: run the generated circuit locally against the supplied public snapshot, then
 * assemble the PrePartitionContractCall exactly as the M02 ledger tests did. Local execution is a
 * preflight; the ledger re-executes at inclusion with the real block time.
 */
export async function constructCall(args: { circuit: CircuitName; address: string; state: lr.ContractState; parameters: lr.LedgerParameters; witness: WitnessInput; timeSeconds: number; ttl: Date }): Promise<ConstructedTransaction> {
  const { circuit, address, state } = args
  const contract = new Contract(witnesses(args.witness))
  const rtState = rt.ContractState.deserialize(state.serialize())
  const result = await contract.impureCircuits[circuit](rt.createCircuitContext({ circuitId: circuit, contractAddress: address, coinPublicKeyOrZswapState: ZERO_COIN_PUBLIC_KEY, contractState: rtState, privateState: {}, time: args.timeSeconds }))
  const trace = result.context.callProofDataTrace
  if (trace.length !== 1) throw new Error('Unexpected cross-contract call trace.')
  const d = trace[0] as unknown as { input: lr.AlignedValue; output: lr.AlignedValue; publicTranscript: lr.Op<lr.AlignedValue>[]; privateTranscriptOutputs: lr.AlignedValue[] }
  const rand = lr.communicationCommitmentRandomness()
  const query = new lr.QueryContext(state.data, address)
  query.block = { ...query.block, secondsSinceEpoch: BigInt(args.timeSeconds), secondsSinceEpochErr: 0 }
  const operation = state.operation(circuit)
  if (!operation) throw new Error(`The contract has no ${circuit} operation.`)
  const pre = new lr.PrePartitionContractCall(address, circuit, operation, new lr.PreTranscript(query, d.publicTranscript, lr.communicationCommitment(d.input, d.output, rand)), d.privateTranscriptOutputs, d.input, d.output, rand, circuit)
  const unproven = lr.Transaction.fromParts(LEDGER_NETWORK_ID).addCalls({ tag: 'first' }, [pre], args.parameters, args.ttl)
  const after = result.context.queryContexts[address]
  if (!after) throw new Error('Local execution did not produce the contract state.')
  const expectedLedger = ledger(after.state)
  const post = rt.ContractState.deserialize(state.serialize())
  post.data = after.state
  const postState = lr.ContractState.deserialize(post.serialize())
  return { stage: 'constructed', kind: circuit, address, unproven, keyLocations: [circuit], localState: null, expectedLedger, postState }
}

// ---------------------------------------------------------------------------------------------
// Proving

export interface ProvenTransaction {
  stage: 'proven'
  kind: ConstructedTransaction['kind']
  address: string
  proven: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.PreBinding>
  /** Ledger transaction identifiers; used to recognise this exact transaction on chain. */
  identifiers: string[]
  bytes: number
  provingMs: number
}

export async function proveTransaction(constructed: ConstructedTransaction, provider: lr.ProvingProvider): Promise<ProvenTransaction> {
  const start = performance.now()
  const proven = await constructed.unproven.prove(provider, lr.CostModel.initialCostModel())
  const provingMs = Math.round(performance.now() - start)
  return { stage: 'proven', kind: constructed.kind, address: constructed.address, proven, identifiers: proven.identifiers(), bytes: proven.serialize().length, provingMs }
}

/** Wallet-compatible preparation: the hex `Transaction<SignatureEnabled, Proof, PreBinding>` that balanceUnsealedTransaction expects. */
export interface WalletPreparedTransaction { stage: 'wallet-prepared'; kind: ConstructedTransaction['kind']; address: string; serialized: string; identifiers: string[] }
export function prepareForWallet(proven: ProvenTransaction, privateValues: Uint8Array[]): WalletPreparedTransaction {
  const bytes = proven.proven.serialize()
  assertNoPrivateEncoding(bytes, privateValues)
  return { stage: 'wallet-prepared', kind: proven.kind, address: proven.address, serialized: toHex(bytes), identifiers: proven.identifiers }
}

/** Defence in depth (as in M02): no private secret/nonce may appear raw or hex-encoded in public bytes. */
export function assertNoPrivateEncoding(publicBytes: Uint8Array, privateValues: Uint8Array[]): void {
  const text = new TextDecoder('latin1').decode(publicBytes)
  for (const secret of privateValues) {
    if (secret.length < 16) continue
    const raw = new TextDecoder('latin1').decode(secret)
    if (text.includes(raw) || text.includes(toHex(secret))) throw new Error('A private value appeared in the public transaction bytes; refusing to continue.')
  }
}

// ---------------------------------------------------------------------------------------------
// Proving providers

/**
 * Local proof server (127.0.0.1:6300) reached same-origin through the Vite proxy. The proof
 * preimage carries private witnesses, so only a local or wallet-provided prover is acceptable;
 * the URL is restricted to same-origin paths or loopback hosts.
 */
export function createLocalProvingProvider(artifacts: VerifiedArtifactProvider, baseUrl = '/proof-server', fetchImpl: typeof fetch = (i, init) => globalThis.fetch(i, init)): lr.ProvingProvider {
  assertTrustedProverUrl(baseUrl)
  const post = async (path: string, payload: Uint8Array) => {
    let response: Response
    try { response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${path}`, { method: 'POST', body: payload as Uint8Array<ArrayBuffer>, headers: { 'Content-Type': 'application/octet-stream' }, credentials: 'omit', signal: AbortSignal.timeout(300000) }) }
    catch { throw new ProverUnavailableError('The local proof server is not reachable.') }
    if (!response.ok) throw new ProverUnavailableError(`The local proof server answered HTTP ${response.status}.`)
    return new Uint8Array(await response.arrayBuffer())
  }
  return {
    async check(preimage, keyLocation) {
      const material = await artifacts.lookupKey(keyLocation)
      return lr.parseCheckResult(await post('/check', lr.createCheckPayload(preimage, material?.ir)))
    },
    async prove(preimage, keyLocation, overwriteBindingInput) {
      const material = await artifacts.lookupKey(keyLocation)
      return post('/prove', lr.createProvingPayload(preimage, overwriteBindingInput, material as ProvingKeyMaterial | undefined))
    },
    lookupKey: keyLocation => artifacts.lookupKey(keyLocation),
  }
}
export class ProverUnavailableError extends Error { override name = 'ProverUnavailableError' }

export function assertTrustedProverUrl(url: string): void {
  if (url.startsWith('/') && !url.startsWith('//')) return
  let parsed: URL
  try { parsed = new URL(url) } catch { throw new Error('Invalid prover URL.') }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) || !['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Proving inputs include private witnesses; only a same-origin, loopback or wallet-provided prover is allowed.')
  }
}

/** Wallet-delegated proving (ConnectedAPI.getProvingProvider) fed with verified key material. */
export function walletProvingProvider(walletProvider: { check(p: Uint8Array, k: string): Promise<(bigint | undefined)[]>; prove(p: Uint8Array, k: string, o?: bigint): Promise<Uint8Array> }, artifacts: VerifiedArtifactProvider): lr.ProvingProvider {
  return { check: (p, k) => walletProvider.check(p, k), prove: (p, k, o) => walletProvider.prove(p, k, o), lookupKey: k => artifacts.lookupKey(k) }
}

export { lr, rt }
