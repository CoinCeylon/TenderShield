// Component regression tests for the M06-C Step 7A corrections (F2, F4, F5), rendered to static markup in
// node (no DOM library, no network). Inputs are the sanitized public captures in docs/api-examples.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { tenderVerificationSchema, type EventVerification, type SourceFreshness } from '@tendershield/shared'
import verificationExample from '../../../../docs/api-examples/verification-primary.json'
import { CoverageText, FreshnessCallout, LifecycleStepper, VerdictCounts, VerificationRows } from './tender'

const text = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const verification = () => tenderVerificationSchema.parse(structuredClone(verificationExample.response.data))
const zero = { VERIFIED: 0, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 }
const RUN_TEXT = '8 Dec 2026, 11:53 UTC'

describe('VerdictCounts and CoverageText (F2)', () => {
  const both = (counts: typeof zero, events: number) => `${text(createElement(VerdictCounts, { counts, events, freshness: 'FRESH' }))} | ${text(createElement(CoverageText, { counts, events }))}`
  it('genuinely zero events', () => { expect(both(zero, 0)).toBe('No audit events | 0 events') })
  it('events without a completed result are not yet verified, never "No events"', () => {
    expect(both(zero, 4)).toBe('Not yet verified | 4 events')
    expect(both(zero, 4)).not.toMatch(/No events/)
  })
  it('partial coverage names the uncovered count', () => { expect(both({ ...zero, VERIFIED: 7 }, 11)).toBe('7 verified | 7 of 11 events covered by the last completed run (4 not covered)') })
  it('unsuccessful verdicts are shown as results', () => { expect(both({ ...zero, VERIFIED: 3, MISMATCH: 1 }, 4)).toBe('3 verified 1 mismatch | 4 events covered by the last completed run') })
  it('full successful coverage', () => { expect(both({ ...zero, VERIFIED: 37 }, 37)).toBe('37 verified | 37 events covered by the last completed run') })
})

describe('LifecycleStepper (F4)', () => {
  it('labels reached phases Completed under a contract-lifecycle name, never Recorded', () => {
    const html = renderToStaticMarkup(createElement(LifecycleStepper, { phase: 'AWARDED' }))
    expect(html).toContain('aria-label="Contract lifecycle"')
    expect(html.match(/Completed/g)).toHaveLength(5)
    expect(html).not.toMatch(/Recorded/)
  })
  it('does not mark unreached phases as completed', () => {
    const t = text(createElement(LifecycleStepper, { phase: 'OPEN' }))
    expect(t.match(/Completed/g)).toHaveLength(1)
    expect(t).toContain('Open Current')
    expect(t.match(/Not reached/g)).toHaveLength(3)
  })
})

describe('VerificationRows (F5)', () => {
  const item = (patch: Partial<EventVerification>): EventVerification => ({ ...verification().items[0]!, ...patch })
  it('a covered event shows its own verdict detail and the time of the run that produced it', () => {
    const t = text(createElement(VerificationRows, { verification: item({ covered: true }) }))
    expect(t).toContain('digest and metadata match')
    expect(t).toContain(`Result of the run completed ${RUN_TEXT}`)
  })
  it('an uncovered event shows no run time, no run verdict and no "no anchor" claim', () => {
    const t = text(createElement(VerificationRows, { verification: item({ covered: false, verdict: 'UNAVAILABLE', detail: 'not covered by the last completed verification run', observation: { kind: 'LIVE', observedAt: '2026-12-10T17:36:00.000Z', sourceMode: 'fresh' } }) }))
    expect(t).toContain('Not yet verified: the last completed verification run has no result for this event.')
    expect(t).toContain('Cardano anchor (indexed, not checked by a completed run)')
    expect(t).toContain('Not checked for this event by a completed run.')
    expect(t).not.toContain(RUN_TEXT)
    expect(t).not.toContain('10 Dec 2026')
    expect(t).not.toContain('No anchor recorded in the last completed run')
  })
  it('a covered event without an anchor keeps its unsuccessful result', () => {
    const t = text(createElement(VerificationRows, { verification: item({ covered: true, verdict: 'PENDING_ANCHOR', detail: 'no anchor at the required depth', anchors: [] }) }))
    expect(t).toContain('No anchor recorded in the last completed run.')
    expect(t).toContain('no anchor at the required depth')
    expect(t).not.toContain('Not yet verified')
  })
  it('responses captured before the coverage field are shown as before', () => {
    const legacy = verification().items[0]!
    expect(legacy.covered).toBeUndefined()
    expect(text(createElement(VerificationRows, { verification: legacy }))).toContain(`Result of the run completed ${RUN_TEXT}`)
  })
})

describe('FreshnessCallout: latest attempt vs last completed run (F5)', () => {
  const base = (): SourceFreshness => verification().freshness
  it('a failed attempt after a completed run names both, with their own times', () => {
    const t = text(createElement(FreshnessCallout, { freshness: { ...base(), status: 'UNAVAILABLE', lastAttemptAt: '2026-12-10T21:43:43.882Z', lastAttemptStatus: 'FAILED' }, scope: 'this tender' }))
    expect(t).toContain('The latest attempt at 10 Dec 2026, 21:43 UTC ended failed.')
    expect(t).toContain(`Results below are from the last completed run at ${RUN_TEXT}`)
    expect(t).toContain('not current confirmation')
  })
  it('without any completed run no completed time is claimed', () => {
    const t = text(createElement(FreshnessCallout, { freshness: { ...base(), status: 'UNAVAILABLE', lastSuccessfulAt: null, lastSuccessfulKind: null, lastAttemptAt: '2026-12-10T21:43:43.882Z', lastAttemptStatus: 'UNAVAILABLE', midnightFinalizedHeight: null, cardanoTipHeight: null }, scope: 'this tender' }))
    expect(t).toContain('No verification run has completed, so no verification result is shown.')
    expect(t).not.toContain('Results below')
    expect(t).not.toContain('Not recorded')
  })
})
