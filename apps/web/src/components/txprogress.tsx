// Presentation-only view of the transaction state machine in lib/transaction.ts (unchanged).
// Five sequential stages summarise the detailed states; rejected, uncertain, provider-unavailable
// and failed are alternative outcomes shown apart from the sequence. A stage is marked complete
// only when the detailed state proves it happened; nothing is inferred beyond the state machine.
import type { ReactNode } from 'react'
import { txStageLabel, type TxStage } from '../lib/transaction'
import { Icon, type IconName } from './icons'
import { TX_ALTERNATES, TX_PHASE_STATES, TX_PHASES, txPhaseView, type TxAlternate, type TxPhaseStatus } from './txprogress-model'

const phaseWord: Record<TxPhaseStatus, string> = { done: 'Completed', current: 'In progress', todo: 'Not reached', unknown: 'Unknown' }
const alternateIcon: Record<TxAlternate, IconName> = { 'user-rejected': 'xCircle', uncertain: 'alert', 'provider-unavailable': 'server', failed: 'xCircle' }

/** Full five-stage indicator. With `disabled`, no stage is shown as reachable beyond local proving. */
export function TxProgressIndicator({ stage = 'idle', observing = null, disabled, label = 'Transaction progress', showStatus = true }: { stage?: TxStage; observing?: 'submitted' | 'pending-finalization' | 'uncertain' | null; disabled?: ReactNode; label?: string; showStatus?: boolean }) {
  const view = txPhaseView(stage, observing)
  return <div className="txp">
    <ol className={`txp-steps${disabled ? ' is-disabled' : ''}`} aria-label={label}>
      {TX_PHASES.map((p, i) => {
        const s = view.phases[p.key]
        const blocked = !!disabled && i >= 2 && s === 'todo'
        return <li key={p.key} className={`txp-${s}${blocked ? ' txp-blocked' : ''}`}>
          <span className="txp-node" aria-hidden="true">{s === 'done' ? <Icon name="check" size={16} /> : blocked ? <Icon name="lock" size={14} /> : <Icon name={p.icon} size={16} />}</span>
          <span className="txp-label">{p.label}</span>
          <span className="sr-only">: {blocked ? 'Disabled in this build' : phaseWord[s]}</span>
        </li>
      })}
    </ol>
    <p className="txp-status" role={showStatus ? 'status' : undefined}>
      {!showStatus ? null : view.alternate ? <span className="txp-alt"><Icon name={alternateIcon[view.alternate]} size={16} />Outcome: {view.label}</span> : <span>Current state: <strong>{view.label}</strong></span>}
      {disabled && <span className="txp-disabled"><Icon name="lock" size={14} />{disabled}</span>}
    </p>
  </div>
}

/** Compact five-dot indicator for table cells; the detailed state label stays as text. */
export function TxProgressDots({ stage, observing = null }: { stage: TxStage; observing?: 'submitted' | 'pending-finalization' | 'uncertain' | null }) {
  const view = txPhaseView(stage, observing)
  return <span className="txp-dots" aria-hidden="true" title={TX_PHASES.map(p => `${p.label}: ${phaseWord[view.phases[p.key]]}`).join(' · ')}>
    {TX_PHASES.map(p => <span key={p.key} className={`txp-dot txp-${view.phases[p.key]}`} />)}
    {view.alternate && <span className="txp-dot txp-alt-dot" />}
  </span>
}

const stateNote: Record<TxStage, string> = {
  idle: 'Nothing has been prepared.',
  preparing: 'Building the transaction locally.',
  proving: 'The local proof server is generating the zero-knowledge proof.',
  prepared: 'Proven on this machine; not balanced, signed or submitted.',
  balancing: 'The wallet is adding fees (DUST) to the proven transaction.',
  'awaiting-approval': 'The balanced transaction is waiting for your approval in the wallet.',
  submitted: 'Handed to the wallet for submission; inclusion not yet observed.',
  'pending-finalization': 'Observed in a block; finality not yet observed.',
  finalized: 'Observed finalized with the expected state change, by this page independently.',
  'user-rejected': 'You declined in the wallet. Nothing was submitted.',
  uncertain: 'The submit call failed or was interrupted; it may or may not have reached the network. Never resubmitted automatically.',
  'provider-unavailable': 'The network provider did not answer; observation resumes later.',
  failed: 'Stopped by a check, a proof or wallet error, or observed failing or expiring on chain.',
}

/** The complete detailed state model, for an expandable section. */
export function TxStateTable() {
  const rows: [string, TxStage][] = [['—', 'idle'], ...TX_PHASES.flatMap(p => TX_PHASE_STATES[p.key].map(s => [p.label, s] as [string, TxStage])), ...TX_ALTERNATES.map(s => ['Alternative outcome', s] as [string, TxStage])]
  return <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Detailed transaction states</caption>
    <thead><tr><th scope="col">Stage</th><th scope="col">Detailed state</th><th scope="col">Meaning</th></tr></thead>
    <tbody>{rows.map(([phase, s]) => <tr key={s}><td data-label="Stage">{phase}</td><td data-label="Detailed state"><strong>{txStageLabel[s]}</strong></td><td data-label="Meaning" className="small">{stateNote[s]}</td></tr>)}</tbody>
  </table></div>
}
