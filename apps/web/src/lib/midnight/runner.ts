// Wallet balancing, submission and independent observation for prepared procurement transactions.
//
// Submission requires a matching scoped demonstration grant (grant.ts), re-checked immediately
// before balancing and again immediately before submitTransaction. Default builds have no grant,
// so the indexed-tender pages never reach this code; tests drive it with a mock wallet.
import type { ConnectedAPI } from '@midnightntwrk/dapp-connector-api'
import { advanceTx, type TxProgress } from '../transaction'
import { classifyWalletError, EXPECTED_NETWORK_ID } from '../wallet'
import type { Operation } from './authorization'
import type { ChainClient } from './chain'
import type { GrantDecision } from './grant'
import { formatDust } from './units'
import { decodeLedger, fromHex, lr, toHex, type WalletPreparedTransaction } from './procurement'
import type { Ledger } from '../../contract/procurement/index.js'

export class SubmissionNotAuthorizedError extends Error {
  override name = 'SubmissionNotAuthorizedError'
  readonly reasons: string[]
  constructor(reasons: string[] = []) { super(`Public submission is not authorized: ${reasons.join(' ') || 'no demonstration grant applies.'}`); this.reasons = reasons }
}
export class DifferentTransactionError extends Error { override name = 'DifferentTransactionError' }
/** A check before balancing failed; nothing was sent to the wallet. */
export class PreflightError extends Error { override name = 'PreflightError' }
export class ConcurrentOperationError extends Error { override name = 'ConcurrentOperationError'; constructor() { super('Another TenderShield operation is already running (in this or another tab).') } }

export { formatDust, SPECK_PER_DUST } from './units'

const ACTION_KIND: Record<Operation, 'ContractDeploy' | 'ContractUpdate' | 'ContractCall'> = {
  deploy: 'ContractDeploy', revoke: 'ContractUpdate', publish: 'ContractCall', cancel: 'ContractCall', advance: 'ContractCall', submit: 'ContractCall', reveal: 'ContractCall', evaluate: 'ContractCall', award: 'ContractCall', noAward: 'ContractCall',
}

/**
 * Canonical, exact encoding of public values for equality checks: bytes as hex, bigints tagged,
 * maps and sets sorted, plain objects key-sorted, ledger objects by their own serialization.
 * Anything else (an unknown class instance) throws, so an equivalence that cannot be established
 * blocks submission instead of being guessed (toString() is abbreviated and is never used).
 */
export function canonical(value: unknown): string {
  if (value === null || value === undefined) return String(value)
  if (typeof value === 'bigint') return `n${value}`
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Uint8Array) return `x${toHex(value)}`
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value instanceof Map) return `M{${[...value.entries()].map(([k, v]) => `${canonical(k)}:${canonical(v)}`).sort().join(',')}}`
  if (value instanceof Set) return `S{${[...value].map(canonical).sort().join(',')}}`
  if (value instanceof Date) return `d${value.getTime()}`
  if (typeof value === 'object') {
    const serialize = (value as { serialize?: unknown }).serialize
    if (typeof serialize === 'function') return `b${toHex((serialize as () => Uint8Array).call(value))}`
    const proto = Object.getPrototypeOf(value)
    if (proto === Object.prototype || proto === null) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`
  }
  throw new DifferentTransactionError('A contract action field cannot be compared exactly with the pinned ledger API; refusing to submit.')
}

/**
 * Exact fingerprint of one contract action. Deploy: address and the complete initial state
 * (rules, deadlines, registry, verifier keys, maintenance authority). Maintenance update: the
 * signed data (address, updates, counter) and the signatures. Call: address, entry point,
 * communication commitment, guaranteed and fallible public transcripts and the proof bytes.
 */
export function actionFingerprint(action: lr.ContractAction<lr.Proofish>): string {
  if (action instanceof lr.ContractDeploy) return `deploy|${action.address}|${toHex(action.initialState.serialize())}`
  if (action instanceof lr.MaintenanceUpdate) return `update|${action.address}|${action.counter}|${toHex(action.dataToSign)}|${canonical(action.signatures)}`
  if (action instanceof lr.ContractCall) {
    const ep = typeof action.entryPoint === 'string' ? action.entryPoint : `x${toHex(action.entryPoint)}`
    return `call|${action.address}|${ep}|${action.communicationCommitment}|${canonical(action.guaranteedTranscript)}|${canonical(action.fallibleTranscript)}|${canonical(action.proof)}`
  }
  throw new DifferentTransactionError('Unknown contract action type.')
}

type AnyTx = lr.Transaction<lr.Signaturish, lr.Proofish, lr.Bindingish>

/**
 * Procurement-intent integrity: what the wallet returned must contain our intent unchanged.
 *
 * Permitted wallet changes (fee balancing, as the official Midnight wallet SDK performs it: a
 * separate intent at a free segment carrying only DUST spends, merged in) are:
 *   - additional intents with no contract action, no unshielded offer and no DUST registration,
 *     carrying at least one DUST spend;
 *   - binding (PreBinding -> Binding) and the transaction-level binding randomness.
 * Everything else is a change to the procurement intent and is refused: our segment missing; its
 * contract actions not byte-identical in content and order; its TTL changed; DUST actions,
 * registrations or unshielded offers added to it; any contract action anywhere else; any shielded
 * (Zswap) offer; any unshielded input or output; any of our identifiers missing.
 */
export interface ProcurementIntent { segment: number; intent: lr.Intent<lr.Signaturish, lr.Proofish, lr.Bindingish>; identifiers: string[] }
/** The single intent TenderShield prepared, with its segment and the transaction's identifiers. */
export function procurementIntent(prepared: AnyTx): ProcurementIntent {
  const mine = [...(prepared.intents?.entries() ?? [])]
  if (mine.length !== 1 || prepared.guaranteedOffer || prepared.fallibleOffer?.size) throw new DifferentTransactionError('The prepared transaction must carry exactly one intent and no shielded offer.')
  return { segment: mine[0]![0], intent: mine[0]![1], identifiers: prepared.identifiers() }
}
export function intentIntegrityProblems(prepared: ProcurementIntent, balanced: AnyTx): string[] {
  const p: string[] = []
  const { segment, intent: ours } = prepared
  const theirs = balanced.intents?.get(segment)
  if (!theirs) return ['The procurement intent is missing from the balanced transaction.']
  const expected = ours.actions.map(actionFingerprint)
  const actual = theirs.actions.map(actionFingerprint)
  if (expected.length !== actual.length || expected.some((f, i) => f !== actual[i])) p.push('The procurement intent\'s contract action was changed (address, operation, deployment, maintenance update, public inputs or proof).')
  if (theirs.ttl.getTime() !== ours.ttl.getTime()) p.push('The procurement intent\'s time-to-live was changed.')
  if (theirs.dustActions && (!ours.dustActions || canonical(theirs.dustActions) !== canonical(ours.dustActions))) p.push('DUST actions were added to the procurement intent itself; fee payment must be a separate intent.')
  for (const [seg, intent] of balanced.intents ?? new Map()) {
    const offers = [intent.guaranteedUnshieldedOffer, intent.fallibleUnshieldedOffer].filter(Boolean) as lr.UnshieldedOffer<lr.Signaturish>[]
    if (offers.some(o => o.inputs.length || o.outputs.length)) p.push(`Intent ${seg} moves unshielded tokens.`)
    if (intent.dustActions?.registrations.length) p.push(`Intent ${seg} registers NIGHT for DUST generation.`)
    if (seg === segment) continue
    if (intent.actions.length) p.push(`Intent ${seg} adds a contract action not prepared by TenderShield.`)
    if (!intent.dustActions?.spends.length) p.push(`Intent ${seg} is not a DUST fee payment.`)
  }
  if (balanced.guaranteedOffer || balanced.fallibleOffer?.size) p.push('The balanced transaction carries a shielded (Zswap) offer.')
  const ids = new Set(balanced.identifiers())
  if (!prepared.identifiers.length || !prepared.identifiers.every(id => ids.has(id))) p.push('The balanced transaction does not carry the prepared transaction\'s identifiers.')
  return [...new Set(p)]
}

/** The balanced transaction must still be ours: same contract action and all our identifiers. */
export function checkBalancedTransaction(balancedHex: string, prepared: WalletPreparedTransaction): string {
  let tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.Binding>
  try { tx = lr.Transaction.deserialize('signature', 'proof', 'binding', fromHex(balancedHex)) } catch { throw new DifferentTransactionError('The wallet returned a transaction that cannot be decoded as sealed.') }
  const ids = new Set(tx.identifiers())
  if (!prepared.identifiers.every(id => ids.has(id))) throw new DifferentTransactionError('The wallet returned a different transaction (identifiers missing).')
  const all = [...(tx.intents?.values() ?? [])].flatMap(i => i.actions)
  const mine = all.filter(a => a.address === prepared.address)
  const kind = ACTION_KIND[prepared.kind]
  const ok = all.length === 1 && mine.length === 1 && (kind === 'ContractDeploy' ? mine[0] instanceof lr.ContractDeploy : kind === 'ContractUpdate' ? mine[0] instanceof lr.MaintenanceUpdate : mine[0] instanceof lr.ContractCall && (mine[0] as lr.ContractCall<lr.Proof>).entryPoint === prepared.kind)
  if (!ok) throw new DifferentTransactionError('The wallet returned a transaction without exactly our contract action.')
  let preparedTx: AnyTx
  try { preparedTx = lr.Transaction.deserialize('signature', 'proof', 'pre-binding', fromHex(prepared.serialized)) } catch { throw new DifferentTransactionError('The prepared transaction cannot be decoded for comparison.') }
  const problems = intentIntegrityProblems(procurementIntent(preparedTx), tx)
  if (problems.length) throw new DifferentTransactionError(problems.join(' '))
  return tx.transactionHash()
}

/** What the balanced transaction contains, read from its bytes (never from the wallet's description). */
export interface BalancedSummary {
  txHash: string
  operation: Operation
  address: string
  /**
   * DUST paid as fees: the sum of the declared fee value (vFee) of every DUST spend, in SPECK.
   * This is neither the value of the DUST inputs nor the change: each spend nullifies a DUST
   * output and creates a new commitment for the remainder, both hidden; only vFee is public.
   */
  dustFeePaid: bigint
  dustSpends: number
  /** Ledger-computed fee of the balanced transaction under the current parameters, in SPECK. */
  ledgerFee: bigint
  intents: number
  /** Earliest intent time-to-live (used for the "too soon" checks). */
  ttl: Date
  /** Latest intent time-to-live: no block with a later timestamp can include the transaction (used for expiry). */
  latestTtl: Date
  unshieldedInputs: number
  unshieldedOutputs: number
  shieldedOffers: number
}

type Sealed = lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.Binding>
export function inspectBalancedTransaction(tx: Sealed, prepared: WalletPreparedTransaction, params: lr.LedgerParameters, txHash: string): BalancedSummary {
  const intents = [...(tx.intents?.values() ?? [])]
  const spends = intents.flatMap(i => i.dustActions?.spends ?? [])
  const offers = intents.flatMap(i => [i.guaranteedUnshieldedOffer, i.fallibleUnshieldedOffer]).filter((o): o is lr.UnshieldedOffer<lr.SignatureEnabled> => !!o)
  const ttl = intents.reduce<Date | null>((min, i) => !min || i.ttl < min ? i.ttl : min, null)
  const latestTtl = intents.reduce<Date | null>((max, i) => !max || i.ttl > max ? i.ttl : max, null)
  if (!ttl || !latestTtl) throw new DifferentTransactionError('The balanced transaction has no intent.')
  return {
    txHash, operation: prepared.kind, address: prepared.address,
    dustFeePaid: spends.reduce((sum, d) => sum + d.vFee, 0n), dustSpends: spends.length, ledgerFee: tx.fees(params), intents: intents.length, ttl, latestTtl,
    unshieldedInputs: offers.reduce((n, o) => n + o.inputs.length, 0), unshieldedOutputs: offers.reduce((n, o) => n + o.outputs.length, 0),
    shieldedOffers: (tx.guaranteedOffer ? 1 : 0) + (tx.fallibleOffer?.size ?? 0),
  }
}

/** Fail-closed limits on what the wallet may add. Procurement transactions move no tokens. */
export function balancedProblems(s: BalancedSummary, limits: { feeLimit: bigint; now: Date; minTtlSeconds?: number }): string[] {
  const p: string[] = []
  if (s.dustSpends === 0) p.push('The wallet did not add a DUST fee payment.')
  if (s.dustFeePaid > limits.feeLimit) p.push(`The wallet would pay ${formatDust(s.dustFeePaid)}, above the limit of ${formatDust(limits.feeLimit)} for this step.`)
  if (s.ledgerFee > limits.feeLimit) p.push(`The ledger fee ${formatDust(s.ledgerFee)} exceeds the limit of ${formatDust(limits.feeLimit)}.`)
  if (s.dustFeePaid < s.ledgerFee) p.push('The DUST paid is below the ledger-computed fee; the network would reject the transaction.')
  if (s.unshieldedInputs || s.unshieldedOutputs || s.shieldedOffers) p.push('The wallet added token transfers to a procurement transaction; refusing (procurement steps move no tokens).')
  if ((s.ttl.getTime() - limits.now.getTime()) / 1000 < (limits.minTtlSeconds ?? 120)) p.push('The transaction expires too soon to be included safely; prepare it again.')
  return p
}

export interface SubmissionGuards {
  /** checkGrant for this exact request, re-evaluated immediately before balancing and before submission. */
  authorize(): Promise<GrantDecision>
  /** Null while the prepared transaction is still current (contract state unchanged, not expired); otherwise the reason. */
  staleness(): Promise<string | null>
  /** Owner confirmation after balancing, shown the inspected summary; false is a rejection. */
  confirm(summary: BalancedSummary): Promise<boolean>
}
export interface SubmissionLimits { params: lr.LedgerParameters; feeLimit: bigint; minDustBalance: bigint; now?: () => Date }
export type SubmitWallet = Pick<ConnectedAPI, 'balanceUnsealedTransaction' | 'submitTransaction' | 'getConnectionStatus' | 'getDustBalance'>

/** Wallet checks before anything is sent to it. Throws PreflightError; never changes transaction state. */
export async function preflightWallet(wallet: SubmitWallet, minDustBalance: bigint): Promise<{ dustBalance: bigint }> {
  let status
  try { status = await wallet.getConnectionStatus() } catch (error) { throw new PreflightError(classifyWalletError(error).message) }
  if (status.status !== 'connected') throw new PreflightError('The wallet is disconnected; reconnect it on Midnight Preview.')
  if (status.networkId !== EXPECTED_NETWORK_ID) throw new PreflightError(`The wallet is on "${String(status.networkId).slice(0, 40)}", not Midnight Preview.`)
  if (typeof wallet.getDustBalance !== 'function') throw new PreflightError('The wallet does not report its DUST balance; refusing to submit without a balance check.')
  let dust: { balance: bigint; cap: bigint }
  try { dust = await wallet.getDustBalance() } catch (error) { throw new PreflightError(`The DUST balance could not be read: ${classifyWalletError(error).message}`) }
  if (typeof dust?.balance !== 'bigint') throw new PreflightError('The wallet returned an unreadable DUST balance.')
  if (dust.balance < minDustBalance) throw new PreflightError(`Insufficient tDUST: the wallet holds ${formatDust(dust.balance)}, this step requires at least ${formatDust(minDustBalance)}. Wait for DUST generation; do not request more faucet funds without owner approval.`)
  return { dustBalance: dust.balance }
}

/**
 * Grant -> preflight -> balance -> inspect -> persist hash -> owner confirmation -> grant and
 * staleness re-check -> submit. The exact transaction hash is persisted BEFORE submitTransaction,
 * so a crash or error cannot lose track of a possibly broadcast transaction. Nothing here marks a
 * step finalized: only observeOnce can, from independent chain data.
 */
export type BalancedInspector = (balancedHex: string, prepared: WalletPreparedTransaction, params: lr.LedgerParameters) => BalancedSummary
/** Production inspection: decode the sealed bytes, require our exact action and identifiers, read fees and offers. */
export const inspectBalancedHex: BalancedInspector = (balancedHex, prepared, params) =>
  inspectBalancedTransaction(lr.Transaction.deserialize('signature', 'proof', 'binding', fromHex(balancedHex)), prepared, params, checkBalancedTransaction(balancedHex, prepared))

export async function balanceAndSubmit(args: { wallet: SubmitWallet; prepared: WalletPreparedTransaction; progress: TxProgress; persist: (p: TxProgress) => void | Promise<void>; guards: SubmissionGuards; limits: SubmissionLimits
  /** Tests only: a mock wallet cannot produce a genuine DUST spend. The application never passes this. */
  inspect?: BalancedInspector }): Promise<{ progress: TxProgress; summary: BalancedSummary | null }> {
  const now = args.limits.now ?? (() => new Date())
  const first = await args.guards.authorize()
  if (!first.ok) throw new SubmissionNotAuthorizedError(first.reasons)
  if (args.progress.stage !== 'prepared' && args.progress.stage !== 'user-rejected') throw new PreflightError(`This step is "${args.progress.stage}"; only a freshly prepared transaction can be balanced.`)
  const stale = await args.guards.staleness()
  if (stale) throw new PreflightError(stale)
  await preflightWallet(args.wallet, args.limits.minDustBalance)

  let p = advanceTx(args.progress, { type: 'balance' }, now())
  await args.persist(p)
  let balanced: string
  try { balanced = (await args.wallet.balanceUnsealedTransaction(args.prepared.serialized)).tx }
  catch (error) {
    const c = classifyWalletError(error)
    p = c.kind === 'rejected' || c.kind === 'permission-rejected' ? advanceTx(p, { type: 'rejected' }, now()) : advanceTx(p, { type: 'fail', reason: c.kind === 'insufficient-funds' ? `Insufficient tDUST reported by the wallet. ${c.message}` : `Balancing failed: ${c.message}` }, now())
    await args.persist(p); return { progress: p, summary: null }
  }
  let summary: BalancedSummary
  try { summary = (args.inspect ?? inspectBalancedHex)(balanced, args.prepared, args.limits.params) } catch (error) { p = advanceTx(p, { type: 'fail', reason: (error as Error).message.slice(0, 240) }, now()); await args.persist(p); return { progress: p, summary: null } }
  const problems = balancedProblems(summary, { feeLimit: args.limits.feeLimit, now: now() })
  if (problems.length) { p = advanceTx(p, { type: 'fail', reason: problems.join(' ') }, now()); await args.persist(p); return { progress: p, summary } }

  p = advanceTx(p, { type: 'request-approval', txHash: summary.txHash, ttl: summary.latestTtl.toISOString() }, now())
  await args.persist(p)
  if (!(await args.guards.confirm(summary))) { p = advanceTx(p, { type: 'rejected' }, now()); await args.persist(p); return { progress: p, summary } }
  const second = await args.guards.authorize()
  const staleNow = await args.guards.staleness()
  const late = balancedProblems(summary, { feeLimit: args.limits.feeLimit, now: now() })
  if (!second.ok || staleNow || late.length) {
    p = advanceTx(p, { type: 'fail', reason: `Stopped before submission (nothing broadcast): ${[...(second.ok ? [] : second.reasons), ...(staleNow ? [staleNow] : []), ...late].join(' ')}` }, now())
    await args.persist(p); return { progress: p, summary }
  }
  try { await args.wallet.submitTransaction(balanced); p = advanceTx(p, { type: 'submitted' }, now()) }
  catch (error) {
    const c = classifyWalletError(error)
    // A rejection before broadcast is safe to report; anything else may have reached the network.
    p = c.kind === 'rejected' ? advanceTx(p, { type: 'rejected' }, now()) : advanceTx(p, { type: 'submit-error', reason: c.message }, now())
  }
  await args.persist(p)
  return { progress: p, summary }
}

/**
 * One operation at a time across tabs (Web Locks API) and within the page. Duplicate clicks and a
 * second tab get ConcurrentOperationError instead of a second wallet request.
 */
let localBusy = false
export async function withSubmissionLock<T>(fn: () => Promise<T>, locks: LockManager | undefined = globalThis.navigator?.locks): Promise<T> {
  if (localBusy) throw new ConcurrentOperationError()
  localBusy = true
  try {
    if (!locks) return await fn()
    return await locks.request('tendershield-submission', { ifAvailable: true }, async lock => { if (!lock) throw new ConcurrentOperationError(); return fn() })
  } finally { localBusy = false }
}

/** Expected public effect of each operation, checked on the post-state recorded with the observed action. */
export function expectedTransition(operation: Operation, after: { ledger: Ledger; authority: lr.ContractMaintenanceAuthority }, ctx: { supplier?: Uint8Array; commitment?: Uint8Array; amount?: bigint } = {}): boolean {
  const l = after.ledger, phase = Number(l.phase)
  switch (operation) {
    case 'deploy': return phase === 0 && after.authority.committee.length === 1
    case 'revoke': return after.authority.committee.length === 0 && after.authority.threshold === 1
    case 'publish': return phase === 1
    case 'cancel': return phase === 6
    case 'advance': return phase === 2
    case 'evaluate': return phase === 3
    case 'award': return phase === 4
    case 'noAward': return phase === 5
    case 'submit': return !!ctx.supplier && !!ctx.commitment && l.commitments.member(ctx.supplier) && toHex(l.commitments.lookup(ctx.supplier)) === toHex(ctx.commitment)
    case 'reveal': {
      if (!ctx.supplier || ctx.amount === undefined || !l.indices.member(ctx.supplier)) return false
      const slot = l.slots.lookup(l.indices.lookup(ctx.supplier))
      return slot.revealed && slot.amount === ctx.amount
    }
  }
}

/**
 * One observation pass. Returns the event to apply, or null when nothing new is known yet.
 *
 * Expiry ("can never be included") is concluded only from chain evidence, never from elapsed
 * time: the ledger rejects an intent in any block whose timestamp is past its TTL ("Intent TTL
 * has expired", reproduced against the pinned ledger), and block timestamps do not decrease. So
 * the transaction is expired only when ALL of these hold in one pass:
 *   1. the finalized head (node RPC) is indexed, with the same block hash as the node reports;
 *   2. that finalized block's timestamp is later than the latest intent TTL plus a margin;
 *   3. AFTER (1)-(2), the indexer finds the transaction neither by its hash nor by any of its
 *      ledger identifiers (the indexer has processed every block up to the finalized head).
 * Any provider error, missing capability or unknown TTL leaves the step uncertain.
 */
export const EXPIRY_MARGIN_MS = 60_000
export async function observeOnce(args: { client: ChainClient; progress: TxProgress; address: string; operation: Operation; ttl: Date | null; context?: Parameters<typeof expectedTransition>[2]; now?: Date }) {
  const { client, progress } = args
  if (!progress.txHash) return null
  const hash = progress.txHash
  try {
    const find = async () => {
      const byHash = await client.transaction(hash)
      if (byHash) return { tx: byHash, foreign: false }
      for (const id of progress.identifiers) {
        const found = await client.transactionsByIdentifier?.(id) ?? []
        if (found.length) return { tx: found[0]!, foreign: found.some(t => t.hash !== hash) }
      }
      return null
    }
    let found = await find()
    if (!found) {
      if (!args.ttl || !client.indexedBlock || !client.transactionsByIdentifier || progress.identifiers.length === 0) return null
      const head = await client.finalizedHeight()
      const block = await client.indexedBlock(head)
      if (!block || block.hash !== await client.canonicalHash(head) || block.timestamp <= args.ttl.getTime() + EXPIRY_MARGIN_MS) return null
      found = await find()
      if (!found) return { type: 'observed-expired', evidence: { finalizedHeight: head, blockTimestamp: block.timestamp } } as const
    }
    if (found.foreign) return { type: 'provider-unavailable', reason: 'A transaction carrying this step\'s identifier has a different hash; not resolved automatically (manual review).' } as const
    const tx = found.tx
    if (tx.status !== 'SUCCESS') return { type: 'observed-failed', txHash: tx.hash, reason: `Transaction status ${tx.status ?? 'unknown'}.` } as const
    const action = tx.actions.find(a => a.address === args.address)
    if (!action || action.kind !== ACTION_KIND[args.operation] || (action.kind === 'ContractCall' && action.entryPoint !== args.operation)) return { type: 'observed-failed', txHash: tx.hash, reason: 'The included transaction does not carry the expected contract action.' } as const
    const finalized = await client.finalizedHeight()
    if (tx.height > finalized) return { type: 'observed-pending', txHash: tx.hash, blockHeight: tx.height } as const
    if (await client.canonicalHash(tx.height) !== tx.blockHash) return { type: 'observed-pending', txHash: tx.hash, blockHeight: tx.height } as const
    const state = lr.ContractState.deserialize(fromHex(action.state))
    const ok = expectedTransition(args.operation, { ledger: decodeLedger(state), authority: state.maintenanceAuthority }, args.context)
    if (!ok) return { type: 'observed-failed', txHash: tx.hash, reason: 'The finalized transaction did not produce the expected state transition.' } as const
    return { type: 'observed-finalized', txHash: tx.hash, blockHeight: tx.height, stateTransitionVerified: true } as const
  } catch (error) {
    return { type: 'provider-unavailable', reason: error instanceof Error ? error.message.slice(0, 200) : 'Provider error.' } as const
  }
}
