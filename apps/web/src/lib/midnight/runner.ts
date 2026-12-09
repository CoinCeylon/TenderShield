// Wallet balancing, submission and independent observation for prepared procurement transactions.
//
// Submission is gated by explicit authorization (PUBLIC_SUBMISSION_AUTHORIZED is false in M06-A),
// so in this build the functions below are exercised only by tests with a mock wallet. They exist
// so the M06-B demonstration reuses reviewed code rather than new ad-hoc paths.
import type { ConnectedAPI } from '@midnightntwrk/dapp-connector-api'
import { advanceTx, type TxProgress } from '../transaction'
import { classifyWalletError } from '../wallet'
import { PUBLIC_SUBMISSION_AUTHORIZED, type Operation } from './authorization'
import type { ChainClient } from './chain'
import { decodeLedger, fromHex, lr, toHex, type WalletPreparedTransaction } from './procurement'
import type { Ledger } from '../../contract/procurement/index.js'

export class SubmissionNotAuthorizedError extends Error { override name = 'SubmissionNotAuthorizedError'; constructor() { super('Public transaction submission is not authorized in this build.') } }
export class DifferentTransactionError extends Error { override name = 'DifferentTransactionError' }

const ACTION_KIND: Record<Operation, 'ContractDeploy' | 'ContractUpdate' | 'ContractCall'> = {
  deploy: 'ContractDeploy', revoke: 'ContractUpdate', publish: 'ContractCall', cancel: 'ContractCall', advance: 'ContractCall', submit: 'ContractCall', reveal: 'ContractCall', evaluate: 'ContractCall', award: 'ContractCall', noAward: 'ContractCall',
}

/** The balanced transaction must still be ours: same contract action and all our identifiers. */
export function checkBalancedTransaction(balancedHex: string, prepared: WalletPreparedTransaction): string {
  let tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.Binding>
  try { tx = lr.Transaction.deserialize('signature', 'proof', 'binding', fromHex(balancedHex)) } catch { throw new DifferentTransactionError('The wallet returned a transaction that cannot be decoded as sealed.') }
  const ids = new Set(tx.identifiers())
  if (!prepared.identifiers.every(id => ids.has(id))) throw new DifferentTransactionError('The wallet returned a different transaction (identifiers missing).')
  const mine = [...(tx.intents?.values() ?? [])].flatMap(i => i.actions).filter(a => a.address === prepared.address)
  const kind = ACTION_KIND[prepared.kind]
  const ok = mine.length === 1 && (kind === 'ContractDeploy' ? mine[0] instanceof lr.ContractDeploy : kind === 'ContractUpdate' ? mine[0] instanceof lr.MaintenanceUpdate : mine[0] instanceof lr.ContractCall && (mine[0] as lr.ContractCall<lr.Proof>).entryPoint === prepared.kind)
  if (!ok) throw new DifferentTransactionError('The wallet returned a transaction without exactly our contract action.')
  return tx.transactionHash()
}

/**
 * balance -> approval -> submit. Calls `persist` with the exact transaction hash BEFORE
 * submitTransaction, so a crash or error cannot lose track of a possibly broadcast transaction.
 */
export async function balanceAndSubmit(args: {
  wallet: Pick<ConnectedAPI, 'balanceUnsealedTransaction' | 'submitTransaction'>
  prepared: WalletPreparedTransaction
  progress: TxProgress
  persist: (p: TxProgress) => void | Promise<void>
  authorized?: boolean
}): Promise<TxProgress> {
  if (!(args.authorized ?? PUBLIC_SUBMISSION_AUTHORIZED)) throw new SubmissionNotAuthorizedError()
  let p = advanceTx(args.progress, { type: 'balance' })
  await args.persist(p)
  let balanced: string
  try { balanced = (await args.wallet.balanceUnsealedTransaction(args.prepared.serialized)).tx }
  catch (error) {
    const c = classifyWalletError(error)
    p = c.kind === 'rejected' || c.kind === 'permission-rejected' ? advanceTx(p, { type: 'rejected' }) : advanceTx(p, { type: 'fail', reason: c.message })
    await args.persist(p); return p
  }
  let hash: string
  try { hash = checkBalancedTransaction(balanced, args.prepared) }
  catch (error) { p = advanceTx(p, { type: 'fail', reason: (error as Error).message }); await args.persist(p); return p }
  p = advanceTx(p, { type: 'request-approval', txHash: hash })
  await args.persist(p)
  try { await args.wallet.submitTransaction(balanced); p = advanceTx(p, { type: 'submitted' }) }
  catch (error) {
    const c = classifyWalletError(error)
    // A rejection before broadcast is safe to report; anything else may have reached the network.
    p = c.kind === 'rejected' ? advanceTx(p, { type: 'rejected' }) : advanceTx(p, { type: 'submit-error', reason: c.message })
  }
  await args.persist(p)
  return p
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

/** One observation pass. Returns the event to apply, or null when nothing new is known yet. */
export async function observeOnce(args: { client: ChainClient; progress: TxProgress; address: string; operation: Operation; ttl: Date; context?: Parameters<typeof expectedTransition>[2]; now?: Date }) {
  const { client, progress } = args
  if (!progress.txHash) return null
  try {
    const tx = await client.transaction(progress.txHash)
    if (!tx) return (args.now ?? new Date()) > new Date(args.ttl.getTime() + 120_000) ? { type: 'observed-expired' } as const : null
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
