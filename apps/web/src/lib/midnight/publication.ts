// Full browser publication and maintenance verification (replaces the M05 preliminary order check).
//
// Mirrors the M02 Node gate (publication.mjs verifyDraft/verifyPublication) and the M03 raw/state
// checks (audit-source.mjs verifyRaw/verifyChain), extended to post-publication phases. Every
// fact comes from the public Midnight Preview indexer and node RPC, never from the M04 index: the
// index may supply transaction hashes to look up, but each is re-verified here. Any missing,
// unfinalized, noncanonical, failed or inconsistent evidence fails closed.
//
// Trust notes: finality and canonicity come from node RPC; transaction bytes are decoded locally and
// their hash recomputed; contract states are the indexer's (deployment state is bound to the raw
// deploy transaction). This is client-side verification, not an on-chain authorization token.
import { ChainDataError, PREVIEW_CHAIN_NAME, ProviderUnavailableError, type ChainClient, type ChainTransaction, type ActionKind } from './chain'
import { CIRCUIT_NAMES } from './artifacts'
import { decodeLedger, fromHex, lr, toHex } from './procurement'
import type { Ledger, Rules, Supplier } from '../../contract/procurement/index.js'
import type { TenderDetail } from '@tendershield/shared'

export type VerificationLevel = 'none' | 'deployment' | 'revoked' | 'published'
export interface VerificationCheck { id: string; label: string; ok: boolean; detail: string }
export interface ExpectedContract { address: string; rules: Rules; registry: Supplier[] }
export interface PublicationEvidence { deployTx: string; revocationTx?: string | null; publishTx?: string | null }
export interface VerificationReport {
  address: string
  status: 'verified' | 'failed' | 'unavailable'
  /** Highest stage whose every check passed. */
  level: VerificationLevel
  phase: number | null
  checks: VerificationCheck[]
  facts: { finalizedHeight?: number; deployHeight?: number; revocationHeight?: number; publishHeight?: number; counter?: string; committee?: number; threshold?: number }
  /** Public snapshot used for transaction construction (present only when the report is not unavailable). */
  snapshot: { state: lr.ContractState; ledger: Ledger; parameters: lr.LedgerParameters; height: number } | null
  observedAt: string
  scope: string
}

class CheckFailure extends Error {}

function sameRules(a: Rules, b: Rules): boolean {
  return toHex(a.buyer) === toHex(b.buyer) && toHex(a.tender) === toHex(b.tender) && a.budget === b.budget && a.submissionEnd === b.submissionEnd && a.revealEnd === b.revealEnd && a.minExperience === b.minExperience && a.minWarranty === b.minWarranty
}
function sameSupplier(a: Supplier, b: Supplier): boolean {
  return toHex(a.identity) === toHex(b.identity) && toHex(a.organization) === toHex(b.organization) && a.experienceCeiling === b.experienceCeiling && a.warrantyCeiling === b.warrantyCeiling && toHex(a.attestation) === toHex(b.attestation)
}

/** Sealed configuration: tender id, budget, deadlines, rules and full registry. */
export function configMismatches(value: Ledger, expected: ExpectedContract): string[] {
  const problems: string[] = []
  if (!sameRules(value.rules, expected.rules)) problems.push('sealed rules (buyer, tender id, budget, deadlines or eligibility minima) differ')
  if (value.registryCount !== BigInt(expected.registry.length) || value.registry.size() !== BigInt(expected.registry.length)) problems.push('registry size differs')
  for (const s of expected.registry) {
    if (!value.registry.member(s.identity) || !sameSupplier(value.registry.lookup(s.identity), s)) { problems.push(`registry entry ${toHex(s.identity).slice(0, 12)}… differs`); break }
  }
  return problems
}

/** Exactly the eight procurement operations with the trusted verifier keys (contract version check). */
export function operationMismatches(state: lr.ContractState, expected: ReadonlyMap<string, lr.ContractOperation>): string[] {
  const names = state.operations().map(String).sort()
  if (names.join() !== [...CIRCUIT_NAMES].sort().join()) return [`operation set is [${names.join(', ')}]`]
  return CIRCUIT_NAMES.filter(name => {
    const op = state.operation(name), want = expected.get(name)
    return !op || !want || toHex(op.serialize()) !== toHex(want.serialize())
  }).map(name => `${name} verifier key differs from the trusted manifest`)
}

type RawAction = lr.ContractAction<lr.Proofish>
function decodeRaw(tx: ChainTransaction, address: string, kind: ActionKind, entryPoint?: string): RawAction {
  const raw = lr.Transaction.deserialize('signature', 'proof', 'binding', fromHex(tx.raw))
  if (raw.transactionHash() !== tx.hash) throw new CheckFailure('raw transaction bytes do not hash to the transaction id')
  const mine = [...(raw.intents?.values() ?? [])].flatMap(i => i.actions).filter(a => a.address === address)
  if (mine.length !== 1) throw new CheckFailure('transaction must carry exactly one action for this contract')
  const a = mine[0]!
  const actual: ActionKind | 'unknown' = a instanceof lr.ContractDeploy ? 'ContractDeploy' : a instanceof lr.MaintenanceUpdate ? 'ContractUpdate' : a instanceof lr.ContractCall ? 'ContractCall' : 'unknown'
  if (actual !== kind) throw new CheckFailure(`raw action is ${actual}, expected ${kind}`)
  if (entryPoint !== undefined && (a as lr.ContractCall<lr.Proofish>).entryPoint !== entryPoint) throw new CheckFailure(`raw entry point is not ${entryPoint}`)
  const indexed = tx.actions.filter(x => x.address === address)
  if (indexed.length !== 1 || indexed[0]!.kind !== kind || (entryPoint !== undefined && indexed[0]!.entryPoint !== entryPoint)) throw new CheckFailure('indexer action differs from the raw transaction')
  return a
}

export async function verifyPublication(args: { client: ChainClient; expected: ExpectedContract; evidence: PublicationEvidence; operations: ReadonlyMap<string, lr.ContractOperation>; now?: () => Date }): Promise<VerificationReport> {
  const { client, expected, evidence, operations } = args
  const address = expected.address
  const checks: VerificationCheck[] = []
  const facts: VerificationReport['facts'] = {}
  let level: VerificationLevel = 'none'
  let phase: number | null = null
  let snapshot: VerificationReport['snapshot'] = null
  const pass = (id: string, label: string, detail: string) => checks.push({ id, label, ok: true, detail })
  const finish = (status: VerificationReport['status']): VerificationReport => ({ address, status, level, phase, checks, facts, snapshot, observedAt: (args.now?.() ?? new Date()).toISOString(), scope: 'Client-side verification from public Midnight Preview data; not an on-chain authorization token.' })
  let current = { id: 'network', label: 'Midnight Preview network' }
  const step = (id: string, label: string) => { current = { id, label } }

  try {
    step('network', 'Midnight Preview network')
    const chain = await client.systemChain()
    if (chain !== PREVIEW_CHAIN_NAME) throw new CheckFailure(`node reports "${chain.slice(0, 40)}"`)
    const finalized = await client.finalizedHeight()
    facts.finalizedHeight = finalized
    pass('network', current.label, `${PREVIEW_CHAIN_NAME}; finalized height ${finalized}`)

    const settled = async (tx: ChainTransaction | null, label: string) => {
      if (!tx) throw new CheckFailure(`${label} transaction not found`)
      if (tx.status !== 'SUCCESS') throw new CheckFailure(`${label} transaction status is ${tx.status ?? 'unknown'}`)
      if (tx.height > finalized) throw new CheckFailure(`${label} block ${tx.height} is not finalized (finalized ${finalized})`)
      if (await client.canonicalHash(tx.height) !== tx.blockHash) throw new CheckFailure(`${label} block is not canonical`)
      return tx
    }

    // 1. Deployment
    step('deployment', 'Canonical finalized deployment')
    const deployTx = await settled(await client.transaction(evidence.deployTx), 'deployment')
    const deploy = decodeRaw(deployTx, address, 'ContractDeploy') as lr.ContractDeploy
    const deployedState = deploy.initialState
    if (toHex(deployedState.serialize()) !== tx0State(deployTx, address)) throw new CheckFailure('indexed deployment state differs from the raw deployment')
    facts.deployHeight = deployTx.height
    pass('deployment', current.label, `transaction ${deployTx.hash.slice(0, 12)}… at block ${deployTx.height}`)

    step('deployment-config', 'Deployed configuration (tender id, budget, deadlines, rules, registry)')
    const deployed = decodeLedger(deployedState)
    const configProblems = configMismatches(deployed, expected)
    if (Number(deployed.phase) !== 0 || deployed.nextIndex !== 0n || deployed.commitments.size() !== 0n || deployed.slots.size() !== 0n || deployed.winnerPresent) configProblems.push('deployment is not an empty DRAFT')
    if (configProblems.length) throw new CheckFailure(configProblems.join('; '))
    pass('deployment-config', current.label, `${expected.registry.length} approved supplier(s); DRAFT`)

    step('verifier-keys', 'Contract version: circuits and verifier keys')
    const opProblems = operationMismatches(deployedState, operations)
    if (opProblems.length) throw new CheckFailure(opProblems.join('; '))
    pass('verifier-keys', current.label, 'eight procurement circuits; keys match the trusted manifest')

    step('initial-authority', 'Initial maintenance authority')
    const initial = deployedState.maintenanceAuthority
    if (initial.committee.length !== 1 || initial.threshold !== 1 || initial.counter !== 0n) throw new CheckFailure(`committee ${initial.committee.length}, threshold ${initial.threshold}, counter ${initial.counter}`)
    pass('initial-authority', current.label, 'one key, threshold 1, counter 0 (revocable)')

    step('current-state', 'Current public state')
    const latest = await client.latest(address)
    if (!latest) throw new CheckFailure('the indexer has no state for this contract')
    const currentState = lr.ContractState.deserialize(fromHex(latest.state))
    const currentValue = decodeLedger(currentState)
    const parameters = lr.LedgerParameters.deserialize(fromHex(latest.ledgerParameters))
    phase = Number(currentValue.phase)
    snapshot = { state: currentState, ledger: currentValue, parameters, height: latest.height }
    const sealedProblems = [...configMismatches(currentValue, expected), ...operationMismatches(currentState, operations)]
    if (sealedProblems.length) throw new CheckFailure(sealedProblems.join('; '))
    const authority = currentState.maintenanceAuthority
    facts.counter = authority.counter.toString(); facts.committee = authority.committee.length; facts.threshold = authority.threshold
    pass('current-state', current.label, `phase ${phase}; sealed configuration and keys unchanged`)

    if (authority.committee.length === 1 && authority.counter === 0n) {
      // Deployed, not yet revoked: deployment is verified; publication/participation are not.
      if (phase !== 0) throw new CheckFailure('the contract left DRAFT while its maintenance authority is still active')
      if (evidence.revocationTx) throw new CheckFailure('a revocation was claimed but the current authority is unrevoked')
      level = 'deployment'
      return finish('verified')
    }

    // 2. Revocation
    step('revocation', 'Canonical finalized maintenance revocation')
    if (!evidence.revocationTx) throw new CheckFailure('no revocation transaction was supplied')
    const revocationTx = await settled(await client.transaction(evidence.revocationTx), 'revocation')
    const update = decodeRaw(revocationTx, address, 'ContractUpdate') as lr.MaintenanceUpdate
    if (revocationTx.height < deployTx.height) throw new CheckFailure('revocation precedes deployment')
    if (update.counter !== 0n || update.updates.length !== 1) throw new CheckFailure('revocation must be the first and only update in its action')
    const replacement = update.updates[0]
    if (!(replacement instanceof lr.ReplaceAuthority) || replacement.authority.committee.length !== 0 || replacement.authority.threshold !== 1) throw new CheckFailure('the update does not replace the authority with an empty committee')
    facts.revocationHeight = revocationTx.height
    pass('revocation', current.label, `transaction ${revocationTx.hash.slice(0, 12)}… at block ${revocationTx.height}`)

    step('no-later-maintenance', 'Authority revoked; no later maintenance')
    if (authority.committee.length !== 0 || authority.threshold !== 1 || authority.counter !== 1n) throw new CheckFailure(`current committee ${authority.committee.length}, threshold ${authority.threshold}, counter ${authority.counter}`)
    pass('no-later-maintenance', current.label, 'zero committee, threshold 1, counter 1: exactly one maintenance update (the revocation) has occurred and none is possible')
    level = 'revoked'
    if (phase === 0) return finish('verified')

    // 3. Publication after revocation
    step('publication', 'Publication after revocation')
    if (!evidence.publishTx) throw new CheckFailure('no publish transaction was supplied')
    const publishTx = await settled(await client.transaction(evidence.publishTx), 'publish')
    decodeRaw(publishTx, address, 'ContractCall', 'publish')
    if (publishTx.height <= revocationTx.height) throw new CheckFailure('publication is not in a later block than the revocation')
    facts.publishHeight = publishTx.height
    pass('publication', current.label, `transaction ${publishTx.hash.slice(0, 12)}… at block ${publishTx.height}`)
    level = 'published'
    return finish('verified')
  } catch (error) {
    if (error instanceof ProviderUnavailableError) {
      checks.push({ id: current.id, label: current.label, ok: false, detail: `provider unavailable: ${error.message}` })
      return finish('unavailable')
    }
    const detail = error instanceof CheckFailure || error instanceof ChainDataError ? error.message : `verification error (${error instanceof Error ? error.name : 'unknown'})`
    checks.push({ id: current.id, label: current.label, ok: false, detail })
    return finish('failed')
  }
}

function tx0State(tx: ChainTransaction, address: string): string {
  const a = tx.actions.find(x => x.address === address)
  if (!a) throw new CheckFailure('indexer transaction lacks this contract')
  return a.state.toLowerCase()
}

// ---------------------------------------------------------------------------------------------
// Expected configuration from public (M04 index) claims. These are claims to be verified, never facts.

export type PublicTenderClaims = Pick<TenderDetail, 'contract' | 'deployTx' | 'rules' | 'registry' | 'actions'>
const int = (s: string) => { if (!/^(0|[1-9][0-9]*)$/.test(s)) throw new Error('Non-canonical integer in public claims.'); return BigInt(s) }

export function expectedFromClaims(claims: Pick<TenderDetail, 'contract' | 'rules' | 'registry'>): ExpectedContract {
  const r = claims.rules
  return {
    address: claims.contract,
    rules: { buyer: fromHex(r.buyer, 32), tender: fromHex(r.tender, 32), budget: int(r.budgetCents), submissionEnd: int(r.submissionEnd), revealEnd: int(r.revealEnd), minExperience: int(r.minExperience), minWarranty: int(r.minWarranty) },
    registry: claims.registry.map(e => ({ identity: fromHex(e.identity, 32), organization: fromHex(e.organization, 32), experienceCeiling: int(e.experienceCeiling), warrantyCeiling: int(e.warrantyCeiling), attestation: fromHex(e.attestation, 32) })),
  }
}
/** Transaction hashes to look up; the verifier re-checks each one on chain. */
export function evidenceFromClaims(claims: Pick<TenderDetail, 'deployTx' | 'actions'>): PublicationEvidence {
  const sorted = [...claims.actions].sort((a, b) => a.sequence - b.sequence)
  return { deployTx: claims.deployTx, revocationTx: sorted.find(a => a.operation === 'ContractUpdate')?.tx ?? null, publishTx: sorted.find(a => a.operation === 'publish')?.tx ?? null }
}
