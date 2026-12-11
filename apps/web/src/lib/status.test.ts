import { describe, expect, it } from 'vitest'
import { freshnessStatusSchema, providerStatusSchema, tenderDetailSchema, verificationVerdictSchema, type TenderDetail } from '@tendershield/shared'
import { compareWithReference, coordinationView, coverageSummary, freshnessView, notYetVerifiedView, providerView, verdictDisplay, verdictView } from './status'
import primaryExample from '../../../../docs/api-examples/tender-primary.json'
import withheldExample from '../../../../docs/api-examples/tender-withheld.json'

const primary = (): TenderDetail => tenderDetailSchema.parse(structuredClone(primaryExample.response.data))
const withheld = (): TenderDetail => tenderDetailSchema.parse(structuredClone(withheldExample.response.data))

describe('status rendering semantics', () => {
  it('covers every freshness, verdict and provider value with a text label', () => {
    for (const s of freshnessStatusSchema.options) expect(freshnessView[s].label.length).toBeGreaterThan(0)
    for (const v of verificationVerdictSchema.options) expect(verdictView[v].label.length).toBeGreaterThan(0)
    for (const p of providerStatusSchema.options) expect(providerView[p].label.length).toBeGreaterThan(0)
    for (const c of ['PENDING', 'SIGNED', 'SUBMITTED', 'INCLUDED', 'CONFIRMED', 'EXPIRED', 'FAILED', 'NONE']) expect(coordinationView[c]).toBeDefined()
  })
  it('never presents recorded or unavailable evidence as live success', () => {
    expect(freshnessView.RECORDED.tone).not.toBe('positive')
    expect(freshnessView.RECORDED.description).toMatch(/not a live observation/)
    expect(freshnessView.UNAVAILABLE.tone).toBe('critical')
    expect(freshnessView.UNAVAILABLE.description).toMatch(/not current confirmation/)
    expect(verdictView.UNAVAILABLE.description).toMatch(/not "not found"/)
    expect(verdictView.VERIFIED.description).toMatch(/not absolute finality/)
    expect(providerView.UNAVAILABLE.description).toMatch(/not assumed to be rate limiting/)
  })
})

describe('browser reference evaluation (informational)', () => {
  it('agrees with the recorded primary contract outcome', () => {
    const r = compareWithReference(primary())
    expect(r.agreement).toBe('agree')
    expect(r.reference).toEqual({ present: true, supplier: '003d983add406f5fafc51baff07db0011df70ed7eba852683c1162ab19ace135', index: 1, amountCents: '1650000000' })
  })
  it('agrees on no winner when the only bid was withheld, without inferring its amount', () => {
    const d = withheld()
    expect(d.slots[0]!.amountCents).toBeNull()
    expect(compareWithReference(d)).toMatchObject({ agreement: 'agree', reference: { present: false } })
  })
  it('reports a mismatch but never replaces the contract outcome', () => {
    const d = primary()
    d.outcome = { evaluated: true, outcome: { present: true, supplier: d.slots[0]!.supplier, index: 0, amountCents: '1800000000' } }
    const r = compareWithReference(d)
    expect(r.agreement).toBe('mismatch')
    expect(d.outcome.outcome).toMatchObject({ index: 0 })
  })
  it('uses the earliest index on ties and reports not-evaluated', () => {
    const d = primary()
    d.slots[3]!.amountCents = '1650000000'
    expect(compareWithReference(d).reference).toMatchObject({ index: 1 })
    d.outcome = { evaluated: false, outcome: null }
    expect(compareWithReference(d).agreement).toBe('not-evaluated')
  })
})

describe('historical verdict display', () => {
  it('shows VERIFIED as current only when the run is FRESH', () => {
    expect(verdictDisplay('VERIFIED', 'FRESH')).toEqual({ view: verdictView.VERIFIED })
    for (const f of ['UNAVAILABLE', 'STALE'] as const) {
      const d = verdictDisplay('VERIFIED', f)
      expect(d.view.tone).toBe('neutral')
      expect(d.prefix).toMatch(/Last/)
      expect(d.view.description).toMatch(/not current confirmation/)
    }
    expect(verdictDisplay('VERIFIED', 'RECORDED').prefix).toBe('Recorded run')
    expect(verdictDisplay('MISMATCH', 'UNAVAILABLE').view.tone).toBe('critical')
  })
})

describe('verification coverage wording (M06-C Step 7A, F2)', () => {
  const zero = { VERIFIED: 0, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 }
  it('separates zero events, not verified, partial and complete coverage', () => {
    expect(coverageSummary(zero, 0)).toEqual({ kind: 'no-events', events: 0, covered: 0, uncovered: 0, text: 'No audit events' })
    expect(coverageSummary(zero, 4)).toEqual({ kind: 'not-verified', events: 4, covered: 0, uncovered: 4, text: 'Not yet verified' })
    expect(coverageSummary({ ...zero, VERIFIED: 7 }, 11)).toEqual({ kind: 'partial', events: 11, covered: 7, uncovered: 4, text: '7 of 11 events covered by the last completed run' })
    expect(coverageSummary({ ...zero, VERIFIED: 37 }, 37)).toEqual({ kind: 'complete', events: 37, covered: 37, uncovered: 0, text: '37 events covered by the last completed run' })
    expect(coverageSummary({ ...zero, VERIFIED: 1 }, 1).text).toBe('1 event covered by the last completed run')
  })
  it('counts unsuccessful verdicts as coverage, never as missing results', () => {
    expect(coverageSummary({ ...zero, MISMATCH: 2, UNAVAILABLE: 1, PENDING_ANCHOR: 1 }, 4)).toMatchObject({ kind: 'complete', covered: 4, uncovered: 0 })
    expect(coverageSummary({ ...zero, VERIFIED: 2, DUPLICATE: 1 }, 5)).toMatchObject({ kind: 'partial', covered: 3, uncovered: 2 })
  })
  it('never reports more coverage than indexed events', () => {
    expect(coverageSummary({ ...zero, VERIFIED: 9 }, 4)).toMatchObject({ kind: 'complete', covered: 4, uncovered: 0 })
  })
  it('labels uncovered events neutrally, not as a failure', () => {
    expect(notYetVerifiedView.label).toBe('Not yet verified')
    expect(notYetVerifiedView.tone).toBe('neutral')
    expect(notYetVerifiedView.description).toMatch(/not a failed verification/)
  })
})
