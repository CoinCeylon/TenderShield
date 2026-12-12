// Display semantics for every public status value. Each status carries text (never colour alone),
// a tone for styling and an explanation. The wording follows the M04/M05 trust rules: recorded is
// never live, UNAVAILABLE is never "not found", and depth is never finality.
import type { PublicOutcome, SourceFreshness, TenderDetail, VerificationVerdict } from '@tendershield/shared'
import { evaluateReference } from '@tendershield/shared'

export type Tone = 'positive' | 'info' | 'neutral' | 'warning' | 'critical'
export interface StatusView { label: string; tone: Tone; description: string }

export const freshnessView: Record<SourceFreshness['status'], StatusView> = {
  FRESH: { label: 'Fresh', tone: 'positive', description: 'The last completed verification was a live or verified-cache chain observation within the freshness window.' },
  RECORDED: { label: 'Recorded', tone: 'info', description: 'The last completed verification is recorded evidence imported from the committed snapshot. It is not a live observation.' },
  STALE: { label: 'Stale', tone: 'warning', description: 'The last live verification is older than the freshness window. Results are shown with their original timestamp.' },
  UNAVAILABLE: { label: 'Unavailable', tone: 'critical', description: 'The most recent verification attempt failed. Earlier results remain visible with their own timestamps; they are not current confirmation.' },
  NEVER_VERIFIED: { label: 'Never verified', tone: 'neutral', description: 'No verification run has completed for this data.' },
}

export const verdictView: Record<VerificationVerdict, StatusView> = {
  VERIFIED: { label: 'Verified', tone: 'positive', description: 'The anchored digest and metadata match the rebuilt public evidence at or beyond the required depth (depth is not absolute finality).' },
  PENDING_ANCHOR: { label: 'Pending anchor', tone: 'warning', description: 'No anchor at the required depth yet, or its inclusion block is not canonical.' },
  MISMATCH: { label: 'Mismatch', tone: 'critical', description: 'The anchored or indexed evidence does not match the rebuilt public evidence.' },
  UNAVAILABLE: { label: 'Unavailable', tone: 'critical', description: 'The evidence could not be checked. This is not "not found" and not "not anchored".' },
  DUPLICATE: { label: 'Duplicate', tone: 'warning', description: 'More than one anchor carries this evidence digest.' },
}

/**
 * How to show a per-event verdict given the freshness of the run it came from. A VERIFIED result
 * from a run that is not current (stale, or followed by a failed attempt) is shown as historical in
 * a neutral tone, so it can never read as a successful current verification.
 */
export function verdictDisplay(verdict: VerificationVerdict, freshness: SourceFreshness['status']): { view: StatusView; prefix?: string } {
  const base = verdictView[verdict]
  if (freshness === 'FRESH') return { view: base }
  if (freshness === 'RECORDED') return { view: base, prefix: 'Recorded run' }
  if (freshness === 'NEVER_VERIFIED') return { view: base }
  const historical = verdict === 'VERIFIED' ? { ...base, tone: 'neutral' as const, description: `${base.description} This result is from the last completed run and is not current confirmation.` } : base
  return { view: historical, prefix: freshness === 'STALE' ? 'Last run (stale)' : 'Last completed run' }
}

/** Shown for an event the last completed run has no result for. Neutral: it is not a failed check. */
export const notYetVerifiedView: StatusView = { label: 'Not yet verified', tone: 'neutral', description: 'The last completed verification run has no result for this event (for example, it was indexed after that run). This is not a failed verification.' }

export type CoverageKind = 'no-events' | 'not-verified' | 'partial' | 'complete'
export interface CoverageSummary { kind: CoverageKind; events: number; covered: number; uncovered: number; text: string }
/**
 * Coverage of a tender's indexed audit events by the last completed run. `counts` are that run's verdicts for
 * the tender's events (one result per covered event), so their sum is the number of covered events. Every
 * verdict counts as coverage, including unsuccessful ones: a MISMATCH is a result, not missing coverage.
 */
export function coverageSummary(counts: Partial<Record<VerificationVerdict, number>>, events: number): CoverageSummary {
  const covered = Math.min(events, Object.values(counts).reduce<number>((a, n) => a + (n ?? 0), 0))
  const uncovered = events - covered
  const plural = (n: number) => `${n} event${n === 1 ? '' : 's'}`
  if (events === 0) return { kind: 'no-events', events, covered: 0, uncovered: 0, text: 'No audit events' }
  if (covered === 0) return { kind: 'not-verified', events, covered, uncovered, text: 'Not yet verified' }
  if (uncovered > 0) return { kind: 'partial', events, covered, uncovered, text: `${covered} of ${plural(events)} covered by the last completed run` }
  return { kind: 'complete', events, covered, uncovered, text: `${plural(events)} covered by the last completed run` }
}

export const providerView: Record<'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN', StatusView> = {
  AVAILABLE: { label: 'Available', tone: 'positive', description: 'The last attempt reached the provider.' },
  UNAVAILABLE: { label: 'Provider unavailable', tone: 'critical', description: 'The last attempt did not get a usable answer. Providers rarely say why; an HTTP 403 is not assumed to be rate limiting.' },
  UNKNOWN: { label: 'Unknown', tone: 'neutral', description: 'No live attempt yet (recorded import only).' },
}

export const phaseView: Record<TenderDetail['lifecycle']['phase'], StatusView> = {
  DRAFT: { label: 'Draft', tone: 'neutral', description: 'Deployed with immutable configuration; not yet open for bids.' },
  OPEN: { label: 'Open', tone: 'info', description: 'Accepting sealed commitments until the submission deadline.' },
  REVEAL: { label: 'Reveal', tone: 'info', description: 'Suppliers may reveal their original commitments until the reveal deadline.' },
  EVALUATED: { label: 'Evaluated', tone: 'info', description: 'The contract has stored its deterministic result.' },
  AWARDED: { label: 'Awarded', tone: 'positive', description: 'The buyer acknowledged the contract-selected winner.' },
  NO_AWARD: { label: 'No award', tone: 'neutral', description: 'No eligible revealed bid existed, so no supplier was selected.' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', description: 'The draft was cancelled before opening.' },
}

export const evidenceClassView: Record<'RECORDED_DEMONSTRATION' | 'LIVE', StatusView> = {
  RECORDED_DEMONSTRATION: { label: 'Recorded demonstration', tone: 'info', description: 'Created 2026-12-07 on Midnight Preview and anchored on Cardano Preprod; read from the public index. Not a live tender.' },
  LIVE: { label: 'Live', tone: 'positive', description: 'Observed from a tender created after the recorded demonstration.' },
}

export const observationKindView: Record<'RECORDED' | 'LIVE' | 'CACHED', StatusView> = {
  RECORDED: { label: 'Recorded observation', tone: 'info', description: 'From the committed public evidence snapshot.' },
  LIVE: { label: 'Live observation', tone: 'positive', description: 'Read from public providers at the stated time.' },
  CACHED: { label: 'Verified cache', tone: 'info', description: 'From the verified finalized-block cache.' },
}

export const coordinationView: Record<string, StatusView> = {
  CONFIRMED: { label: 'Confirmed', tone: 'positive', description: 'Coordinator recorded the anchor at the required depth.' },
  INCLUDED: { label: 'Included', tone: 'info', description: 'Anchor included; depth below the requirement.' },
  SUBMITTED: { label: 'Submitted', tone: 'info', description: 'Submitted by the operator; inclusion not yet observed.' },
  SIGNED: { label: 'Signed', tone: 'neutral', description: 'Prepared by the operator; not submitted.' },
  PENDING: { label: 'Pending', tone: 'neutral', description: 'Recorded for anchoring; no transaction yet.' },
  EXPIRED: { label: 'Expired', tone: 'warning', description: 'An attempt expired before inclusion.' },
  FAILED: { label: 'Failed', tone: 'critical', description: 'The coordinator recorded a failure.' },
  NONE: { label: 'No record', tone: 'neutral', description: 'No coordination record for this event.' },
}

export type Agreement = 'agree' | 'mismatch' | 'not-evaluated' | 'error'
export interface ReferenceComparison { agreement: Agreement; reference: PublicOutcome | null; detail: string }

/**
 * Re-runs the shared bigint reference evaluator over the public revealed slots, in the browser.
 * Informational only: the contract outcome stays authoritative and is never replaced.
 */
export function compareWithReference(detail: Pick<TenderDetail, 'slots' | 'outcome'>): ReferenceComparison {
  let reference: PublicOutcome
  try {
    const result = evaluateReference(detail.slots.map(s => ({ supplier: s.supplier, index: BigInt(s.index), revealed: s.revealed, amount: s.amountCents === null ? 0n : BigInt(s.amountCents) })))
    reference = result.present ? { present: true, supplier: result.supplier, index: Number(result.index), amountCents: result.amount.toString() } : { present: false }
  } catch (error) {
    return { agreement: 'error', reference: null, detail: `Reference evaluation rejected the public slots: ${error instanceof Error ? error.message : 'error'}` }
  }
  if (!detail.outcome.evaluated || detail.outcome.outcome === null) return { agreement: 'not-evaluated', reference, detail: 'The contract has not stored an outcome yet.' }
  const chain = detail.outcome.outcome
  const same = chain.present === reference.present && (!chain.present || (reference.present && chain.supplier === reference.supplier && chain.index === reference.index && chain.amountCents === reference.amountCents))
  return same
    ? { agreement: 'agree', reference, detail: 'The browser reference evaluation reproduces the contract outcome.' }
    : { agreement: 'mismatch', reference, detail: 'The browser reference evaluation differs from the contract outcome. The contract outcome remains authoritative; investigate the evidence.' }
}
