// Presentation mapping of the transaction state machine (M07-UX): five sequential stages, with
// rejected/uncertain/provider-unavailable/failed kept apart, and no stage claimed beyond the state.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { TxStage } from '../lib/transaction'
import { TxProgressIndicator, TxStateTable } from './txprogress'
import { TX_ALTERNATES, TX_PHASE_STATES, TX_PHASES, txPhaseView } from './txprogress-model'

const done = (stage: TxStage, observing: 'submitted' | 'pending-finalization' | 'uncertain' | null = null) => TX_PHASES.filter(p => txPhaseView(stage, observing).phases[p.key] === 'done').map(p => p.label)
const current = (stage: TxStage) => TX_PHASES.filter(p => txPhaseView(stage).phases[p.key] === 'current').map(p => p.label)

describe('txPhaseView', () => {
  it('maps the sequential states to the five stages in order', () => {
    expect(TX_PHASES.map(p => p.label)).toEqual(['Prepare', 'Prove', 'Approve', 'Submit', 'Finalize'])
    expect(done('idle')).toEqual([]); expect(current('idle')).toEqual([])
    expect(current('preparing')).toEqual(['Prepare'])
    expect(done('proving')).toEqual(['Prepare']); expect(current('proving')).toEqual(['Prove'])
    expect(done('balancing')).toEqual(['Prepare', 'Prove']); expect(current('balancing')).toEqual(['Approve'])
    expect(current('awaiting-approval')).toEqual(['Approve'])
    expect(done('submitted')).toEqual(['Prepare', 'Prove', 'Approve']); expect(current('submitted')).toEqual(['Submit'])
    expect(done('pending-finalization')).toEqual(['Prepare', 'Prove', 'Approve', 'Submit']); expect(current('pending-finalization')).toEqual(['Finalize'])
    expect(done('finalized')).toEqual(['Prepare', 'Prove', 'Approve', 'Submit', 'Finalize'])
  })
  it('a locally proven transaction claims nothing beyond proving', () => {
    expect(done('prepared')).toEqual(['Prepare', 'Prove'])
    expect(current('prepared')).toEqual([])
    expect(txPhaseView('prepared').label).toBe('Proven locally (not submitted)')
  })
  it('alternative outcomes are separate and never shown as progress', () => {
    for (const s of TX_ALTERNATES) { expect(txPhaseView(s).alternate).toBe(s); expect(current(s)).toEqual([]) }
    expect(done('user-rejected')).toEqual(['Prepare', 'Prove'])
    expect(done('uncertain')).toEqual(['Prepare', 'Prove'])
    expect(txPhaseView('uncertain').phases.submit).toBe('unknown')
    expect(done('failed')).toEqual([])
    expect(done('provider-unavailable', 'uncertain')).toEqual(['Prepare', 'Prove'])
    expect(done('provider-unavailable', 'submitted')).toEqual(['Prepare', 'Prove', 'Approve'])
    expect(done('provider-unavailable', 'pending-finalization')).toEqual(['Prepare', 'Prove', 'Approve', 'Submit'])
    expect(txPhaseView('provider-unavailable', 'pending-finalization').phases.finalize).toBe('unknown')
  })
  it('every detailed state appears in the detailed model exactly once', () => {
    const listed = [...Object.values(TX_PHASE_STATES).flat(), ...TX_ALTERNATES, 'idle']
    expect(new Set(listed).size).toBe(listed.length)
    expect(listed.sort()).toEqual(['awaiting-approval', 'balancing', 'failed', 'finalized', 'idle', 'pending-finalization', 'prepared', 'preparing', 'proving', 'provider-unavailable', 'submitted', 'uncertain', 'user-rejected'].sort())
    const t = renderToStaticMarkup(createElement(TxStateTable))
    for (const label of ['Proven locally (not submitted)', 'Wallet balancing', 'Awaiting wallet approval', 'Submitted (not final)', 'Included, pending finalization', 'Finalized', 'Rejected in wallet', 'Submission uncertain', 'Provider unavailable', 'Failed']) expect(t).toContain(label)
  })
  it('a disabled build shows the disabled status and locks the stages after proving', () => {
    const html = renderToStaticMarkup(createElement(TxProgressIndicator, { disabled: 'Submission is disabled in this build.' }))
    expect(html).toContain('Submission is disabled in this build.')
    expect((html.match(/txp-blocked/g) ?? []).length).toBe(3)
    expect(html).not.toContain('txp-done')
  })
})
