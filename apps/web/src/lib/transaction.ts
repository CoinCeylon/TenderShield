// Transaction progress model for future wallet-backed procurement actions. A submission response
// never marks a transaction finalized: finalization must come from an independent chain
// observation (finalized block containing the transaction).

export type TxStage = 'idle' | 'preparing' | 'proving' | 'awaiting-approval' | 'submitted' | 'pending-finalization' | 'finalized' | 'failed'
export type TxEvent =
  | { type: 'prepare' }
  | { type: 'prove' }
  | { type: 'request-approval' }
  | { type: 'submitted'; txHash: string }
  | { type: 'observed-pending' }
  | { type: 'observed-finalized'; txHash: string; blockHeight: number }
  | { type: 'fail'; reason: string }

export interface TxProgress { stage: TxStage; txHash: string | null; blockHeight: number | null; error: string | null }
export const initialTx: TxProgress = { stage: 'idle', txHash: null, blockHeight: null, error: null }

const next: Record<TxStage, Partial<Record<TxEvent['type'], TxStage>>> = {
  idle: { prepare: 'preparing' },
  preparing: { prove: 'proving', fail: 'failed' },
  proving: { 'request-approval': 'awaiting-approval', fail: 'failed' },
  'awaiting-approval': { submitted: 'submitted', fail: 'failed' },
  submitted: { 'observed-pending': 'pending-finalization', 'observed-finalized': 'finalized', fail: 'failed' },
  'pending-finalization': { 'observed-finalized': 'finalized', fail: 'failed' },
  finalized: {},
  failed: { prepare: 'preparing' },
}

export function advanceTx(state: TxProgress, event: TxEvent): TxProgress {
  const stage = next[state.stage][event.type]
  if (!stage) throw new Error(`invalid transaction transition: ${state.stage} -> ${event.type}`)
  switch (event.type) {
    case 'prepare': return { ...initialTx, stage }
    case 'submitted': return { ...state, stage, txHash: event.txHash }
    case 'observed-finalized':
      if (state.txHash !== event.txHash) throw new Error('finalized observation is for a different transaction')
      return { ...state, stage, blockHeight: event.blockHeight }
    case 'fail': return { ...state, stage, error: event.reason }
    default: return { ...state, stage }
  }
}

export const txStageLabel: Record<TxStage, string> = {
  idle: 'Not started', preparing: 'Preparing', proving: 'Proving locally', 'awaiting-approval': 'Awaiting wallet approval',
  submitted: 'Submitted (not final)', 'pending-finalization': 'Pending finalization', finalized: 'Finalized', failed: 'Failed',
}
