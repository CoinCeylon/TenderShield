// Presentation-only mapping of the transaction state machine in lib/transaction.ts (unchanged).
// Five sequential stages summarise the detailed states; rejected, uncertain, provider-unavailable
// and failed are alternative outcomes kept apart from the sequence. A stage is marked complete
// only when the detailed state proves it happened; nothing is inferred beyond the state machine.
import { txStageLabel, type TxStage } from '../lib/transaction'
import type { IconName } from './icons'

export const TX_PHASES = [
  { key: 'prepare', label: 'Prepare', icon: 'file' },
  { key: 'prove', label: 'Prove', icon: 'lock' },
  { key: 'approve', label: 'Approve', icon: 'wallet' },
  { key: 'submit', label: 'Submit', icon: 'arrowRight' },
  { key: 'finalize', label: 'Finalize', icon: 'checkCircle' },
] as const satisfies readonly { key: string; label: string; icon: IconName }[]
export type TxPhaseKey = typeof TX_PHASES[number]['key']
export type TxPhaseStatus = 'done' | 'current' | 'todo' | 'unknown'
export type TxAlternate = 'user-rejected' | 'uncertain' | 'provider-unavailable' | 'failed'

/** Which detailed states belong to each presentation stage (the sequential path only). */
export const TX_PHASE_STATES: Record<TxPhaseKey, TxStage[]> = {
  prepare: ['preparing'],
  prove: ['proving', 'prepared'],
  approve: ['balancing', 'awaiting-approval'],
  submit: ['submitted'],
  finalize: ['pending-finalization', 'finalized'],
}
export const TX_ALTERNATES: TxAlternate[] = ['user-rejected', 'uncertain', 'provider-unavailable', 'failed']

export interface TxPhaseView { phases: Record<TxPhaseKey, TxPhaseStatus>; alternate: TxAlternate | null; label: string }

const ALL: TxPhaseKey[] = TX_PHASES.map(p => p.key)
function upTo(done: number, current: number | null, unknownFrom: number | null = null): Record<TxPhaseKey, TxPhaseStatus> {
  return Object.fromEntries(ALL.map((k, i) => [k, i < done ? 'done' : i === current ? 'current' : unknownFrom !== null && i >= unknownFrom ? 'unknown' : 'todo'])) as Record<TxPhaseKey, TxPhaseStatus>
}

/**
 * Maps a detailed state to the five stages. `observing` is the observation stage recorded by the
 * state machine before a provider outage (TxProgress.observing).
 */
export function txPhaseView(stage: TxStage, observing: 'submitted' | 'pending-finalization' | 'uncertain' | null = null): TxPhaseView {
  const label = txStageLabel[stage]
  switch (stage) {
    case 'idle': return { phases: upTo(0, null), alternate: null, label }
    case 'preparing': return { phases: upTo(0, 0), alternate: null, label }
    case 'proving': return { phases: upTo(1, 1), alternate: null, label }
    // Proven locally and stopped there: nothing has been balanced, approved or submitted.
    case 'prepared': return { phases: upTo(2, null), alternate: null, label }
    case 'balancing': case 'awaiting-approval': return { phases: upTo(2, 2), alternate: null, label }
    // Handed to the wallet for submission; inclusion has not been observed.
    case 'submitted': return { phases: upTo(3, 3), alternate: null, label }
    // Observed included in a block; finality not yet observed.
    case 'pending-finalization': return { phases: upTo(4, 4), alternate: null, label }
    case 'finalized': return { phases: upTo(5, null), alternate: null, label }
    // Rejected in the wallet: reachable only after a local proof, so only Prepare and Prove are known.
    case 'user-rejected': return { phases: upTo(2, null), alternate: stage, label }
    // The wallet's submit call errored or was interrupted: whether it reached the network is unknown.
    case 'uncertain': return { phases: upTo(2, null, 2), alternate: stage, label }
    case 'provider-unavailable':
      return observing === 'pending-finalization' ? { phases: upTo(4, null, 4), alternate: stage, label }
        : observing === 'submitted' ? { phases: upTo(3, null, 3), alternate: stage, label }
          : { phases: upTo(2, null, 2), alternate: stage, label }
    // A failure can happen before or after submission; the stage alone does not say which, so nothing is claimed.
    case 'failed': return { phases: upTo(0, null, 0), alternate: stage, label }
  }
}
