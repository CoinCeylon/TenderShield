// Transaction state model for wallet-backed procurement actions (M06-A).
//
// Stages stay distinct: local construction and proving, wallet balancing, user approval,
// submission, and independent chain observation. A wallet response never finalizes anything:
// "finalized" needs an observation of the exact transaction (same hash) in a canonical finalized
// block, with SUCCESS status and the expected contract state transition. An error after the
// wallet may have broadcast is "uncertain", never "failed", and is resolved only by observation;
// there is no automatic or blind retry, and a new attempt is blocked while one is in flight.

export type TxStage =
  | 'idle' | 'preparing' | 'proving' | 'prepared'
  | 'balancing' | 'awaiting-approval' | 'user-rejected'
  | 'submitted' | 'pending-finalization' | 'finalized'
  | 'failed' | 'uncertain' | 'provider-unavailable'

export type TxEvent =
  | { type: 'prepare' }
  | { type: 'prove' }
  | { type: 'prepared'; identifiers: string[] }
  | { type: 'balance' }
  | { type: 'request-approval'; txHash: string; ttl?: string }
  | { type: 'rejected' }
  | { type: 'submitted' }
  | { type: 'submit-error'; reason: string }
  | { type: 'observed-pending'; txHash: string; blockHeight: number }
  | { type: 'observed-finalized'; txHash: string; blockHeight: number; stateTransitionVerified: boolean }
  | { type: 'observed-failed'; txHash: string; reason: string }
  | { type: 'observed-expired'; evidence?: { finalizedHeight: number; blockTimestamp: number } }
  | { type: 'provider-unavailable'; reason: string }
  | { type: 'resume-observation' }
  /** The page was reloaded or closed while the wallet may have been submitting: unknown outcome. */
  | { type: 'interrupted' }
  | { type: 'fail'; reason: string }

export interface TxProgress {
  stage: TxStage
  /** Ledger identifiers of the locally proven transaction. */
  identifiers: string[]
  /** Hash of the exact balanced, sealed transaction handed to the wallet; set before submission. */
  txHash: string | null
  blockHeight: number | null
  /** Latest intent time-to-live of the balanced transaction (ISO); no block timestamped after it can include the transaction. */
  ttl?: string | null
  error: string | null
  /** Observation stage to return to after a provider outage. */
  observing: 'submitted' | 'pending-finalization' | 'uncertain' | null
  updatedAt: string
}
export const initialTx: TxProgress = { stage: 'idle', identifiers: [], txHash: null, blockHeight: null, ttl: null, error: null, observing: null, updatedAt: new Date(0).toISOString() }

const OBSERVING = new Set<TxStage>(['submitted', 'pending-finalization', 'uncertain'])
const next: Record<TxStage, Partial<Record<TxEvent['type'], TxStage>>> = {
  idle: { prepare: 'preparing' },
  preparing: { prove: 'proving', fail: 'failed' },
  proving: { prepared: 'prepared', fail: 'failed' },
  prepared: { balance: 'balancing', prepare: 'preparing', fail: 'failed' },
  balancing: { 'request-approval': 'awaiting-approval', rejected: 'user-rejected', fail: 'failed' },
  // 'fail' here means a pre-submission check stopped the attempt; submitTransaction was never called.
  'awaiting-approval': { submitted: 'submitted', rejected: 'user-rejected', 'submit-error': 'uncertain', fail: 'failed', interrupted: 'uncertain' },
  'user-rejected': { prepare: 'preparing', balance: 'balancing', fail: 'failed' },
  submitted: { 'observed-pending': 'pending-finalization', 'observed-finalized': 'finalized', 'observed-failed': 'failed', 'observed-expired': 'failed', 'provider-unavailable': 'provider-unavailable' },
  'pending-finalization': { 'observed-pending': 'pending-finalization', 'observed-finalized': 'finalized', 'observed-failed': 'failed', 'provider-unavailable': 'provider-unavailable' },
  uncertain: { 'observed-pending': 'pending-finalization', 'observed-finalized': 'finalized', 'observed-failed': 'failed', 'observed-expired': 'failed', 'provider-unavailable': 'provider-unavailable' },
  'provider-unavailable': { 'resume-observation': 'submitted' },
  finalized: {},
  failed: { prepare: 'preparing' },
}

export class TxTransitionError extends Error { override name = 'TxTransitionError' }

export function advanceTx(state: TxProgress, event: TxEvent, now: Date = new Date()): TxProgress {
  const stage = next[state.stage][event.type]
  if (!stage) throw new TxTransitionError(`invalid transaction transition: ${state.stage} -> ${event.type}`)
  const at = now.toISOString()
  const sameTx = (hash: string) => { if (state.txHash === null || hash !== state.txHash) throw new TxTransitionError('observation is for a different transaction') }
  switch (event.type) {
    case 'prepare': return { ...initialTx, stage, updatedAt: at }
    case 'prepared':
      if (event.identifiers.length === 0) throw new TxTransitionError('a prepared transaction must have identifiers')
      return { ...state, stage, identifiers: [...event.identifiers], updatedAt: at }
    case 'request-approval':
      if (!/^[0-9a-f]{64}$/.test(event.txHash)) throw new TxTransitionError('malformed transaction hash')
      if (event.ttl !== undefined && Number.isNaN(Date.parse(event.ttl))) throw new TxTransitionError('malformed time-to-live')
      return { ...state, stage, txHash: event.txHash, ttl: event.ttl ?? null, updatedAt: at }
    case 'submitted': return { ...state, stage, observing: 'submitted', updatedAt: at }
    case 'submit-error': return { ...state, stage, error: event.reason, observing: 'uncertain', updatedAt: at }
    case 'interrupted': return { ...state, stage, error: 'The page closed while the wallet could have been submitting; the outcome is unknown until observed on chain.', observing: 'uncertain', updatedAt: at }
    case 'observed-pending': sameTx(event.txHash); return { ...state, stage, blockHeight: event.blockHeight, observing: 'pending-finalization', updatedAt: at }
    case 'observed-finalized':
      sameTx(event.txHash)
      if (!event.stateTransitionVerified) throw new TxTransitionError('finalization requires the expected state transition to be observed')
      return { ...state, stage, blockHeight: event.blockHeight, observing: null, error: null, updatedAt: at }
    case 'observed-failed': sameTx(event.txHash); return { ...state, stage, error: event.reason, observing: null, updatedAt: at }
    case 'observed-expired': return { ...state, stage, error: event.evidence
      ? `Expired: finalized block ${event.evidence.finalizedHeight} (time ${new Date(event.evidence.blockTimestamp).toISOString()}) is past the time-to-live and the transaction is not on chain by hash or identifier.`
      : 'The transaction was not observed before its time-to-live expired.', observing: null, updatedAt: at }
    case 'provider-unavailable': return { ...state, stage, error: event.reason, observing: OBSERVING.has(state.stage) ? state.stage as TxProgress['observing'] : state.observing, updatedAt: at }
    case 'resume-observation': return { ...state, stage: state.observing ?? 'submitted', error: null, updatedAt: at }
    case 'fail': return { ...state, stage, error: event.reason, updatedAt: at }
    default: return { ...state, stage, updatedAt: at }
  }
}

/**
 * After a reload nothing held in memory survives (prepared and balanced transactions are never
 * persisted). Local-only stages are failed so they are prepared again; an attempt that reached the
 * wallet's submit step becomes uncertain and is resolved only by observing its exact hash.
 */
export function recoverAfterReload(p: TxProgress, now: Date = new Date()): TxProgress {
  switch (p.stage) {
    case 'preparing': case 'proving': case 'prepared': case 'balancing':
      return advanceTx(p, { type: 'fail', reason: 'Interrupted before submission; nothing was broadcast. Prepare again.' }, now)
    case 'awaiting-approval': return advanceTx(p, { type: 'interrupted' }, now)
    default: return p
  }
}

/** True while a submission may exist on chain: no new attempt may start for the same action. */
export function isInFlight(p: TxProgress): boolean {
  return p.stage === 'submitted' || p.stage === 'pending-finalization' || p.stage === 'uncertain' || p.stage === 'provider-unavailable' || p.stage === 'awaiting-approval'
}

export const txStageLabel: Record<TxStage, string> = {
  idle: 'Not started', preparing: 'Preparing', proving: 'Proving locally', prepared: 'Proven locally (not submitted)',
  balancing: 'Wallet balancing', 'awaiting-approval': 'Awaiting wallet approval', 'user-rejected': 'Rejected in wallet',
  submitted: 'Submitted (not final)', 'pending-finalization': 'Included, pending finalization', finalized: 'Finalized',
  failed: 'Failed', uncertain: 'Submission uncertain', 'provider-unavailable': 'Provider unavailable',
}

// Public-only journal (transaction identifiers and stages), so a reload cannot start a duplicate.
const JOURNAL_KEY = 'tendershield.tx-journal.v1'
export type Journal = Record<string, TxProgress>
export const journalKey = (contract: string, operation: string) => `${contract}:${operation}`
export function loadJournal(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Journal {
  try { const raw = storage?.getItem(JOURNAL_KEY); const parsed = raw ? JSON.parse(raw) as unknown : {}; return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Journal : {} } catch { return {} }
}
export function saveJournalEntry(key: string, progress: TxProgress, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): void {
  if (!storage) return
  const journal = loadJournal(storage)
  journal[key] = progress
  storage.setItem(JOURNAL_KEY, JSON.stringify(journal))
}
