import { describe, expect, it } from 'vitest'
import { freshnessStatusSchema, providerStatusSchema, tenderDetailSchema, verificationVerdictSchema, type TenderDetail } from '@tendershield/shared'
import { compareWithReference, coordinationView, freshnessView, providerView, verdictDisplay, verdictView } from './status'
import { publicationGate } from './gate'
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

describe('client publication gate', () => {
  it('finds revocation-before-publication evidence in the recorded order, but never claims verification', () => {
    const g = publicationGate(primary())
    expect(g.status).toBe('evidence-present')
    expect(g.authorizesWrites).toBe(false)
    expect(g.summary).toMatch(/Preliminary check only/)
    expect(g.summary).toMatch(/does not show that the contract is immutable/)
    expect(g.summary).toMatch(/never enables publication or participation/)
  })
  it('refuses when the maintenance update is missing or after publication', () => {
    const d = primary()
    expect(publicationGate({ actions: d.actions.filter(a => a.operation !== 'ContractUpdate') }).status).toBe('missing-evidence')
    const swapped = d.actions.map(a => a.operation === 'ContractUpdate' ? { ...a, sequence: 9 } : a)
    expect(publicationGate({ actions: swapped }).status).toBe('missing-evidence')
  })
})
