// Local procurement rehearsal: the complete buyer -> supplier -> permissionless flow built by the
// browser module, genuinely proved by a trusted local prover, and applied to an in-memory local
// reference ledger (LedgerState) with synthetic deadlines. Nothing is balanced, signed for fees or
// submitted: there is no wallet and no network in this path. Synthetic secrets only, generated
// fresh per run and discarded afterwards.
import { newPrivateBid } from '@tendershield/shared'
import { CIRCUIT_NAMES, type CircuitName, type VerifiedArtifactProvider } from './artifacts'
import { constructCall, constructDeployment, constructRevocation, createMaintenanceKey, decodeLedger, deriveIdentity, lr, padText, prepareForWallet, proveTransaction, toHex, type ConstructedTransaction, type WitnessInput } from './procurement'

/** `zkProof`: whether the transaction carries a zero-knowledge proof (circuit calls do; deploy and maintenance updates do not). `stageMs` is proving time for circuit calls and only serialization time otherwise. */
export interface RehearsalStep { operation: string; actor: 'buyer' | 'supplier' | 'anyone'; stage: 'constructed' | 'proven' | 'applied'; zkProof: boolean; stageMs: number; bytes: number; identifiers: string[] }
export interface RehearsalResult { steps: RehearsalStep[]; winnerMatches: boolean; finalPhase: number; verifiedArtifacts: number; feeBalancing: 'disabled' }

export async function runLocalRehearsal(args: { artifacts: VerifiedArtifactProvider; prover: lr.ProvingProvider; onStep?: (step: RehearsalStep) => void }): Promise<RehearsalResult> {
  const { artifacts, prover } = args
  const verifierKeys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await artifacts.getVerifierKey(n)] as const)))
  const random = () => globalThis.crypto.getRandomValues(new Uint8Array(32))
  const buyerSecret = random(), supplierSecret = random()
  const bid = newPrivateBid(supplierSecret, 1_650_000_000n, 4n, 2n)
  const t0 = Math.floor(Date.now() / 1000), S = t0 + 600, R = t0 + 1200
  const ttl = new Date((t0 + 3600) * 1000)
  const strict = new lr.WellFormedStrictness(); strict.enforceBalancing = false
  const steps: RehearsalStep[] = []
  const secrets = [buyerSecret, supplierSecret, bid.nonce, bid.identitySecret]
  try {
    const apply = (ref: lr.LedgerState, tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.PreBinding>, time: number) => {
      const [after, result] = ref.apply(tx.bind().wellFormed(ref, strict, new Date(time * 1000)), new lr.TransactionContext(ref, { secondsSinceEpoch: BigInt(time), secondsSinceEpochErr: 0, parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(time - 6) }))
      if (result.type !== 'success') throw new Error(`Local reference ledger rejected the transaction (${result.type}).`)
      return after
    }
    const run = async (ref: lr.LedgerState, c: ConstructedTransaction, time: number, actor: RehearsalStep['actor']) => {
      const proven = await proveTransaction(c, prover)
      prepareForWallet(proven, secrets)
      const after = apply(ref, proven.proven, time)
      const step: RehearsalStep = { operation: c.kind, actor, stage: 'applied', zkProof: c.keyLocations.length > 0, stageMs: proven.provingMs, bytes: proven.bytes, identifiers: proven.identifiers }
      steps.push(step); args.onStep?.(step)
      return after
    }
    const key = createMaintenanceKey()
    const deploy = await constructDeployment({
      ttl, maintenanceKey: key, verifierKeys,
      config: { buyerIdentity: deriveIdentity(buyerSecret), tender: random(), budget: 2_000_000_000n, submissionEnd: BigInt(S), revealEnd: BigInt(R), minExperience: 3n, minWarranty: 2n, registry: [{ identity: deriveIdentity(supplierSecret), organization: padText('rehearsal-org-a'), experienceCeiling: 10n, warrantyCeiling: 5n, attestation: padText('rehearsal-evidence-a') }] },
    })
    const address = deploy.address
    const call = (ref: lr.LedgerState, circuit: CircuitName, time: number, witness: WitnessInput = {}) => constructCall({ circuit, address, state: ref.index(address)!, parameters: ref.parameters, witness, timeSeconds: time, ttl })
    const supplier: WitnessInput = { identitySecret: supplierSecret, amount: bid.amount, experience: bid.experience, warranty: bid.warranty, nonce: bid.nonce }
    let ref = await run(lr.LedgerState.blank('preview'), deploy, t0, 'buyer')
    ref = await run(ref, constructRevocation({ address, state: ref.index(address)!, maintenanceKey: key, ttl }), t0, 'buyer')
    ref = await run(ref, await call(ref, 'publish', t0, { identitySecret: buyerSecret }), t0, 'buyer')
    ref = await run(ref, await call(ref, 'submit', S - 1, supplier), S - 1, 'supplier')
    ref = await run(ref, await call(ref, 'advance', S), S, 'anyone')
    ref = await run(ref, await call(ref, 'reveal', S + 1, supplier), S + 1, 'supplier')
    ref = await run(ref, await call(ref, 'evaluate', R), R, 'anyone')
    const evaluated = decodeLedger(ref.index(address)!)
    const winnerMatches = evaluated.winnerPresent && evaluated.winningAmount === bid.amount && toHex(evaluated.winner) === toHex(deriveIdentity(supplierSecret))
    ref = await run(ref, await call(ref, 'award', R + 1, { identitySecret: buyerSecret }), R + 1, 'buyer')
    return { steps, winnerMatches, finalPhase: Number(decodeLedger(ref.index(address)!).phase), verifiedArtifacts: artifacts.verifiedPaths().length, feeBalancing: 'disabled' }
  } finally {
    for (const s of secrets) s.fill(0)
  }
}
