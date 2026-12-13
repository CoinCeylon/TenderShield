import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { AuditSummary, CardanoAnchorEvidence, EventVerification, PublicAuditEvent, SourceFreshness, TenderDetail, TenderSummary } from '@tendershield/shared'
import { api } from '../lib/api'
import { checkDigest, type DigestCheck } from '../lib/digest'
import { decodePaddedAscii, formatAge, formatUnixSeconds, formatUtc } from '../lib/format'
import { compareWithReference, coordinationView, coverageSummary, evidenceClassView, freshnessView, notYetVerifiedView, observationKindView, phaseView, providerView, verdictDisplay, verdictView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { supplierLabel, tenderPath, type Portal } from '../lib/tender'
import { Badge, Callout, EmptyState, ErrorState, Hash, LoadingState, Money, Pagination, StatusBadge } from './ui'
import { Icon } from './icons'

export function OutcomeText({ outcome }: { outcome: TenderSummary['outcome'] }) {
  if (!outcome.evaluated || !outcome.outcome) return <span className="muted">Not evaluated</span>
  if (!outcome.outcome.present) return <span>No eligible revealed bid</span>
  return <span>Bid #{outcome.outcome.index} · <Money cents={outcome.outcome.amountCents} /></span>
}

/**
 * Verdicts of the last completed run for a tender's events. Zero events, events without any result and
 * partial coverage are distinct states; an unsuccessful verdict is a result and is always shown as such.
 */
export function VerdictCounts({ counts, events, freshness }: { counts: TenderSummary['audit']['counts']; events: number; freshness: SourceFreshness['status'] }) {
  const coverage = coverageSummary(counts, events)
  if (coverage.kind === 'no-events') return <span className="muted small">No audit events</span>
  if (coverage.kind === 'not-verified') return <StatusBadge view={notYetVerifiedView} />
  const entries = (Object.entries(counts) as [keyof typeof verdictView, number][]).filter(([, n]) => n > 0)
  return <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>{entries.map(([v, n]) => { const { view } = verdictDisplay(v, freshness); return <Badge key={v} tone={view.tone} title={view.description}>{n} {view.label.toLowerCase()}</Badge> })}</span>
}

/** Filterable tender table over already-retrieved public data (no extra requests). */
export function TenderTable({ items, portal, caption }: { items: TenderSummary[]; portal: Portal; caption: string }) {
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<'ALL' | TenderSummary['lifecycle']['phase']>('ALL')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(t => (phase === 'ALL' || t.lifecycle.phase === phase) && (!q || t.label.toLowerCase().includes(q) || t.scenario.includes(q) || t.contract.includes(q)))
  }, [items, query, phase])
  const phases = [...new Set(items.map(t => t.lifecycle.phase))]
  return <>
    <div className="form-actions" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
      <div className="field" style={{ flex: '1 1 220px' }}><label htmlFor={`${portal}-search`}>Search retrieved tenders</label><input id={`${portal}-search`} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Label, scenario or contract address" /></div>
      <div className="field" style={{ flex: '0 1 200px' }}><label htmlFor={`${portal}-phase`}>Lifecycle</label><select id={`${portal}-phase`} value={phase} onChange={e => setPhase(e.target.value as typeof phase)}><option value="ALL">All phases</option>{phases.map(p => <option key={p} value={p}>{phaseView[p].label}</option>)}</select></div>
    </div>
    {filtered.length === 0 ? <EmptyState title="No matching tenders">Adjust the search or lifecycle filter.</EmptyState> :
      <div className="table-wrap"><table className="data responsive"><caption className="sr-only">{caption}</caption>
        <thead><tr><th scope="col">Tender</th><th scope="col">Lifecycle</th><th scope="col" className="num">Bids</th><th scope="col">Contract outcome</th><th scope="col">Audit verification</th><th scope="col">Evidence</th></tr></thead>
        <tbody>{filtered.map(t => <tr key={t.contract}>
          <td data-label="Tender"><Link className="cell-title" to={tenderPath(portal, t.contract)}>{t.label}</Link><div className="cell-sub"><Hash value={t.contract} label="contract address" /></div></td>
          <td data-label="Lifecycle"><StatusBadge view={phaseView[t.lifecycle.phase]} /></td>
          <td data-label="Bids" className="num">{t.lifecycle.acceptedBids}</td>
          <td data-label="Contract outcome"><OutcomeText outcome={t.outcome} /></td>
          <td data-label="Audit verification"><VerdictCounts counts={t.audit.counts} events={t.audit.events} freshness={t.audit.freshness.status} /><div className="cell-sub"><CoverageText counts={t.audit.counts} events={t.audit.events} /> · <StatusBadge view={freshnessView[t.audit.freshness.status]} prefix="Freshness" /></div></td>
          <td data-label="Evidence"><StatusBadge view={evidenceClassView[t.evidenceClass]} /><div className="cell-sub">Index source: {observationKindView[t.observation.kind].label.toLowerCase()} · {formatUtc(t.observation.observedAt)}</div></td>
        </tr>)}</tbody></table></div>}
  </>
}

/** Coverage line under the verdicts: complete, partial (with the uncovered count) or the plain event count. */
export function CoverageText({ counts, events }: { counts: TenderSummary['audit']['counts']; events: number }) {
  const c = coverageSummary(counts, events)
  if (c.kind === 'partial') return <>{c.text} ({c.uncovered} not covered)</>
  if (c.kind === 'complete') return <>{c.text}</>
  return <>{events} event{events === 1 ? '' : 's'}</>
}

const steps = [
  { phase: 'DRAFT', label: 'Draft' }, { phase: 'OPEN', label: 'Open' }, { phase: 'REVEAL', label: 'Reveal' }, { phase: 'EVALUATED', label: 'Evaluated' }, { phase: 'FINAL', label: 'Award / no award' },
] as const
export function LifecycleStepper({ phase }: { phase: TenderSummary['lifecycle']['phase'] }) {
  if (phase === 'CANCELLED') return <Callout kind="warning" title="Cancelled draft.">The buyer cancelled this draft before opening; it is terminal.</Callout>
  const position = { DRAFT: 0, OPEN: 1, REVEAL: 2, EVALUATED: 3, AWARDED: 4, NO_AWARD: 4 }[phase]
  const final = phase === 'AWARDED' || phase === 'NO_AWARD'
  // Progress through the contract phases as indexed from finalized Midnight state; provenance (recorded or
  // live) is shown separately by the evidence class badge.
  return <ol className="stepper" aria-label="Contract lifecycle">
    {steps.map((s, i) => {
      const done = i < position || (final && i === 4)
      const current = i === position && !final
      const label = i === 4 && final ? phaseView[phase].label : s.label
      return <li key={s.phase} className={done ? 'done' : current ? 'current' : ''} aria-current={current || (final && i === 4) ? 'step' : undefined}><div className="bar" /><span className="node" aria-hidden="true">{done ? <Icon name="check" size={16} /> : i + 1}</span><strong>{label}</strong><span>{done ? 'Completed' : current ? 'Current' : 'Not reached'}</span></li>
    })}
  </ol>
}

export function RulesPanel({ detail }: { detail: TenderDetail }) {
  const r = detail.rules
  return <section className="panel" aria-labelledby="rules-h">
    <div className="panel-head"><h2 id="rules-h">Immutable procurement rules</h2><Badge tone="neutral" title="Fixed in the constructor; never editable after deployment">Fixed at deployment</Badge></div>
    <div className="panel-body stack">
      <dl className="facts">
        <div className="fact"><dt><Icon name="scale" size={14} />Budget ceiling</dt><dd><Money cents={r.budgetCents} /></dd><dd className="xsmall muted" style={{ fontWeight: 400 }}>{r.budgetCents} cents</dd></div>
        <div className="fact"><dt><Icon name="lock" size={14} />Submission deadline</dt><dd>{formatUnixSeconds(r.submissionEnd)}</dd><dd className="xsmall muted" style={{ fontWeight: 400 }}>Unix {r.submissionEnd}; bids accepted before it</dd></div>
        <div className="fact"><dt><Icon name="eye" size={14} />Reveal deadline</dt><dd>{formatUnixSeconds(r.revealEnd)}</dd><dd className="xsmall muted" style={{ fontWeight: 400 }}>Unix {r.revealEnd}; reveals from the submission deadline until before it</dd></div>
        <div className="fact"><dt><Icon name="clock" size={14} />Minimum experience</dt><dd>{r.minExperience} years</dd></div>
        <div className="fact"><dt><Icon name="shield" size={14} />Minimum warranty</dt><dd>{r.minWarranty} years</dd></div>
      </dl>
      <h3 className="small muted" style={{ fontWeight: 650 }}>Technical identifiers</h3>
      <dl className="kv">
        <dt>Tender ID</dt><dd><Hash value={r.tender} label="tender ID" /></dd>
        <dt>Buyer identity</dt><dd><Hash value={r.buyer} label="buyer identity" /></dd>
        <dt>Rules digest</dt><dd><Hash value={r.rulesDigest} label="rules digest" /></dd>
        <dt>Deployment transaction</dt><dd><Hash value={detail.deployTx} label="deployment transaction" /></dd>
      </dl>
      <p className="xsmall muted">Deadlines are enforced by the contract against approximate Midnight ledger time, not by a backend clock.</p>
    </div>
  </section>
}

export function RegistryPanel({ detail }: { detail: TenderDetail }) {
  return <section className="panel" aria-labelledby="registry-h">
    <div className="panel-head"><div><h2 id="registry-h">Approved supplier registry ({detail.registry.length})</h2><p>Frozen before publication. Ceilings are the approved maxima, not any supplier's private bid claims.</p></div></div>
    {detail.registry.length === 0 ? <EmptyState title="Empty registry" /> :
      <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Approved supplier registry</caption>
        <thead><tr><th scope="col">Supplier identity</th><th scope="col">Organisation (test)</th><th scope="col" className="num">Experience ceiling</th><th scope="col" className="num">Warranty ceiling</th><th scope="col">Test attestation</th></tr></thead>
        <tbody>{detail.registry.map(e => <tr key={e.identity}>
          <td data-label="Supplier identity"><Hash value={e.identity} label="supplier identity" /></td>
          <td data-label="Organisation (test)">{decodePaddedAscii(e.organization) ?? <Hash value={e.organization} label="organisation identifier" />}</td>
          <td data-label="Experience ceiling" className="num">{e.experienceCeiling} yrs</td>
          <td data-label="Warranty ceiling" className="num">{e.warrantyCeiling} yrs</td>
          <td data-label="Test attestation">{decodePaddedAscii(e.attestation) ?? <Hash value={e.attestation} label="attestation" />}</td>
        </tr>)}</tbody></table></div>}
  </section>
}

export function BidsPanel({ detail }: { detail: TenderDetail }) {
  const winner = detail.outcome.evaluated && detail.outcome.outcome?.present ? detail.outcome.outcome.index : null
  return <section className="panel" aria-labelledby="bids-h">
    <div className="panel-head"><div><h2 id="bids-h">Public bid commitments ({detail.slots.length})</h2><p>Submission index is the authoritative ledger order. Unrevealed amounts stay private and are never inferred.</p></div></div>
    {detail.slots.length === 0 ? <EmptyState title="No bids were committed">No supplier submitted a commitment before the deadline.</EmptyState> :
      <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Public bid slots in submission order</caption>
        <thead><tr><th scope="col" className="num">Index</th><th scope="col">Supplier</th><th scope="col">Commitment</th><th scope="col">Reveal status</th><th scope="col" className="num">Revealed amount</th></tr></thead>
        <tbody>{detail.slots.map(s => <tr key={s.index} className={winner === s.index ? 'highlight' : ''}>
          <td data-label="Index" className="num">#{s.index}{winner === s.index && <div><Badge tone="positive">Contract-selected</Badge></div>}</td>
          <td data-label="Supplier"><Hash value={s.supplier} label="supplier identity" />{supplierLabel(detail.registry, s.supplier) && <div className="cell-sub">{supplierLabel(detail.registry, s.supplier)} (registry label)</div>}</td>
          <td data-label="Commitment"><Hash value={s.commitment} label="commitment" /></td>
          <td data-label="Reveal status">{s.revealed ? <Badge tone="info">Revealed</Badge> : <Badge tone="neutral">Not revealed</Badge>}</td>
          <td data-label="Revealed amount" className="num">{s.revealed ? <Money cents={s.amountCents} /> : <span className="muted">Private (not revealed)</span>}</td>
        </tr>)}</tbody></table></div>}
  </section>
}

const agreementViews = {
  agree: { label: 'Agreement', tone: 'positive' as const }, mismatch: { label: 'Mismatch', tone: 'critical' as const },
  'not-evaluated': { label: 'Not evaluated', tone: 'neutral' as const }, error: { label: 'Reference error', tone: 'warning' as const },
}

/**
 * The authoritative on-chain result, shown prominently. Only a contract-stored winner gets the highlighted
 * treatment; "not evaluated" and "no eligible bid" are shown plainly, never as success.
 */
export function ContractOutcomeCard({ detail }: { detail: TenderDetail }) {
  const o = detail.outcome
  const head = <div className="oc-label"><Icon name="trophy" size={18} />On-chain contract outcome <Badge tone="info" title="Computed and stored by the Midnight contract">Authoritative</Badge></div>
  const foot = <p className="oc-foot">Computed by the Midnight contract's fixed 16-slot scan: lowest eligible revealed amount, earliest submission index on ties.</p>
  if (!o.evaluated || !o.outcome) return <div className="outcome-card no-result">{head}<p className="oc-value subdued">Not evaluated</p><p className="small muted">The contract has not evaluated this tender.</p>{foot}</div>
  if (!o.outcome.present) return <div className="outcome-card no-result">{head}<p className="oc-value subdued">No eligible revealed bid</p><p className="small">The contract stored no winner{detail.lifecycle.phase === 'NO_AWARD' ? ' and the tender closed with no award' : ''}.</p><p className="oc-meta"><StatusBadge view={phaseView[detail.lifecycle.phase]} /></p>{foot}</div>
  const label = supplierLabel(detail.registry, o.outcome.supplier)
  return <div className="outcome-card primary-result">
    {head}
    <p className="oc-value"><Money cents={o.outcome.amountCents} /></p>
    <div className="oc-meta"><strong>Winning bid #{o.outcome.index}</strong>{label && <span>{label}</span>}<StatusBadge view={phaseView[detail.lifecycle.phase]} /></div>
    <dl className="kv"><dt>Supplier identity</dt><dd><Hash value={o.outcome.supplier} label="winning supplier identity" /></dd></dl>
    {foot}
  </div>
}

/** Informational browser re-run of the shared evaluator over the public revealed slots; never overrides the contract. */
export function ReferenceCheckCard({ detail }: { detail: TenderDetail }) {
  const cmp = compareWithReference(detail)
  const agreement = agreementViews[cmp.agreement]
  return <div className="outcome-card check-card">
    <div className="oc-label"><Icon name="checkCircle" size={18} />Reference evaluation in this browser <Badge tone="neutral" title="Never overrides the contract outcome">Informational</Badge></div>
    <p className="oc-value">{cmp.reference === null ? <span className="muted">—</span> : cmp.reference.present ? <>Bid #{cmp.reference.index} · <Money cents={cmp.reference.amountCents} /></> : 'No winner'}</p>
    <div className="oc-meta">Result <Badge tone={agreement.tone}>{agreement.label}</Badge></div>
    <p className="small">{cmp.reference === null ? cmp.detail : cmp.reference.present ? cmp.detail : <>No revealed bid, so the reference result is no winner. {cmp.detail}</>}</p>
    {cmp.reference?.present && <dl className="kv"><dt>Supplier identity</dt><dd><Hash value={cmp.reference.supplier} label="reference supplier identity" /></dd></dl>}
    <p className="oc-foot">Uses the shared bigint evaluator over the public revealed slots. It never overrides the contract outcome. The API's own reference flag reads: {detail.reference.agreesWithContract === null ? 'not evaluated' : detail.reference.agreesWithContract ? 'agrees' : 'disagrees'}.</p>
  </div>
}

export function OutcomePanel({ detail }: { detail: TenderDetail }) {
  return <section className="panel" aria-labelledby="outcome-h">
    <div className="panel-head"><div><h2 id="outcome-h">Outcome verification</h2><p>The contract decides; this browser independently re-checks the public revealed amounts.</p></div></div>
    <div className="panel-body outcome-grid">
      <ContractOutcomeCard detail={detail} />
      <ReferenceCheckCard detail={detail} />
    </div>
  </section>
}

export function ActionsPanel({ detail }: { detail: TenderDetail }) {
  const actions = [...detail.actions].sort((a, b) => a.sequence - b.sequence)
  return <section className="panel" aria-labelledby="actions-h">
    <div className="panel-head"><div><h2 id="actions-h">Midnight contract actions ({actions.length})</h2><p>Finalized Midnight Preview actions in chain order.</p><p className="xsmall muted">Finalized height observed: {detail.midnightFinalizedHeight}. No Midnight explorer link is shown because none is verified.</p></div></div>
    <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Midnight contract actions</caption>
      <thead><tr><th scope="col" className="num">#</th><th scope="col">Operation</th><th scope="col">Transaction</th><th scope="col" className="num">Block</th><th scope="col">Block hash</th><th scope="col">State SHA-256</th></tr></thead>
      <tbody>{actions.map(a => <tr key={`${a.tx}-${a.actionPosition}`}>
        <td data-label="#" className="num">{a.sequence}</td><td data-label="Operation"><code>{a.operation}</code></td>
        <td data-label="Transaction"><Hash value={a.tx} label="Midnight transaction" /></td><td data-label="Block" className="num">{a.blockHeight}</td>
        <td data-label="Block hash"><Hash value={a.blockHash} label="Midnight block hash" /></td><td data-label="State SHA-256"><Hash value={a.stateSha256} label="state digest" /></td>
      </tr>)}</tbody></table></div>
  </section>
}

export function FreshnessCallout({ freshness, scope }: { freshness: SourceFreshness; scope: string }) {
  const view = freshnessView[freshness.status]
  if (freshness.status === 'UNAVAILABLE') return <Callout kind="critical" title={`Verification unavailable for ${scope}.`}>
    The latest attempt at {formatUtc(freshness.lastAttemptAt)} ended {freshness.lastAttemptStatus?.toLowerCase() ?? 'without a result'}. {freshness.lastSuccessfulAt === null
      ? 'No verification run has completed, so no verification result is shown.'
      : <>Results below are from the last completed run at {formatUtc(freshness.lastSuccessfulAt)} ({freshness.lastSuccessfulKind?.toLowerCase() ?? 'unknown'} observation) and are not current confirmation.</>}
  </Callout>
  if (freshness.status === 'NEVER_VERIFIED') return <Callout kind="warning" title="Never verified.">{view.description}</Callout>
  const kind = freshness.status === 'FRESH' ? 'positive' : freshness.status === 'STALE' ? 'warning' : 'recorded'
  const hours = Math.round(freshness.staleAfterSeconds / 3600)
  // Short visible statement; the full description, timestamps and block heights stay one click away.
  const short = freshness.status === 'STALE' ? `Verification is older than the configured ${hours}-hour freshness window. Results are from ${formatUtc(freshness.lastSuccessfulAt)} and are not current confirmation.`
    : freshness.status === 'FRESH' ? `Verified ${formatUtc(freshness.lastSuccessfulAt)}, within the ${hours}-hour freshness window.`
      : view.description
  return <Callout kind={kind} title={`${view.label}.`} more={<p>
    {view.description} Last completed verification: {formatUtc(freshness.lastSuccessfulAt)} ({formatAge(freshness.lastSuccessfulAt)}, {freshness.lastSuccessfulKind?.toLowerCase()} observation; freshness window {hours} h).
    {freshness.midnightFinalizedHeight !== null && <> Midnight finalized height {freshness.midnightFinalizedHeight}.</>}
    {freshness.cardanoTipHeight !== null && <> Cardano tip {freshness.cardanoTipHeight}.</>}
  </p>}>{short}</Callout>
}

export function ProvidersTable({ providers }: { providers: AuditSummary['providers'] }) {
  const names: Record<string, string> = { 'midnight-indexer': 'Midnight Preview indexer', 'midnight-node': 'Midnight Preview node', 'cardano-koios': 'Cardano Preprod (Koios)' }
  return <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Provider status at the last verification attempt</caption>
    <thead><tr><th scope="col">Provider</th><th scope="col">Status</th><th scope="col">Checked</th><th scope="col">Detail</th></tr></thead>
    <tbody>{providers.map(p => <tr key={p.provider}><td data-label="Provider">{names[p.provider] ?? p.provider}</td><td data-label="Status"><StatusBadge view={providerView[p.status]} /></td><td data-label="Checked">{formatUtc(p.checkedAt)}</td><td data-label="Detail" className="small">{p.detail ?? <span className="muted">None</span>}</td></tr>)}</tbody>
  </table></div>
}

const EVIDENCE_PAGE = 10
type Joined = { event: PublicAuditEvent; verification: EventVerification | undefined }

/** Audit evidence timeline: events and their latest verification, joined by event key. */
export function EvidenceTimeline({ contract }: { contract: string }) {
  const [offset, setOffset] = useState(0)
  const events = useApi(signal => api.events(contract, { limit: EVIDENCE_PAGE, offset }, signal), [contract, offset])
  const verification = useApi(signal => api.verification(contract, { limit: EVIDENCE_PAGE, offset }, signal), [contract, offset])
  const [checks, setChecks] = useState<Record<string, DigestCheck> | null>(null)
  const [checking, setChecking] = useState(false)
  if (events.state === 'loading' || verification.state === 'loading') return <LoadingState label="Loading audit evidence" />
  if (events.state === 'error') return <ErrorState error={events.error} onRetry={events.reload} what="audit events" />
  if (verification.state === 'error') return <ErrorState error={verification.error} onRetry={verification.reload} what="verification results" />
  const v = verification.data
  const byKey = new Map(v.items.map(i => [i.key, i]))
  const rows: Joined[] = events.data.items.map(event => ({ event, verification: byKey.get(event.key) }))
  const recompute = async () => {
    setChecking(true)
    const out: Record<string, DigestCheck> = {}
    for (const { event, verification: ver } of rows) out[event.key] = await checkDigest(event.payload, event.digest, ver?.expectedDigest, ...(ver?.anchors.map(a => typeof a.metadata.digest === 'string' ? a.metadata.digest : undefined) ?? []))
    setChecks(out)
    setChecking(false)
  }
  const matched = checks ? Object.values(checks).filter(c => c.status === 'match').length : 0
  return <div className="stack">
    <FreshnessCallout freshness={v.freshness} scope="this tender" />
    {!events.data.chainComplete && <Callout kind="warning" title="Incomplete event chain.">The index reports this tender's audit event chain as incomplete.</Callout>}
    <section className="panel" aria-labelledby="digest-h">
      <div className="panel-head"><div><h2 id="digest-h">Independent digest recomputation</h2><p>Check every evidence digest yourself, in this browser. This is digest matching, not zero-knowledge proof verification (EX-01).</p></div>
        <button type="button" className="btn primary" onClick={() => void recompute()} disabled={checking}>{checking ? 'Recomputing…' : 'Recompute digests in this browser'}</button></div>
      <div className="panel-body small"><details className="callout-more"><summary>How it works</summary><div className="callout-more-body">Recomputes SHA-256 over the canonical TenderShield.audit.v1 payload in this browser and compares it with the recorded digest, the verifier's expected digest and the Cardano anchor metadata.</div></details></div>
      {checks && <div className="panel-body" role="status"><strong>{matched} of {rows.length}</strong> events on this page: recomputed digest {matched === rows.length ? 'matches every recorded digest' : 'does not match for some events (see below)'}.</div>}
    </section>
    <section className="panel" aria-labelledby="timeline-h">
      <div className="panel-head"><div><h2 id="timeline-h">Audit evidence timeline</h2><p>Chain-ordered events. Cardano depth is observed through a provider at the stated time and is not absolute finality.</p></div></div>
      {rows.length === 0 ? <EmptyState title="No audit events indexed" /> : <ol className="timeline" style={{ padding: '0 18px' }}>
        {rows.map(({ event, verification: ver }) => {
          const check = checks?.[event.key]
          const coord = v.coordination[event.key]
          // `covered === false`: the last completed run has no result for this event; its placeholder verdict is not shown.
          const uncovered = ver?.covered === false
          const ok = !uncovered && ver?.verdict === 'VERIFIED'
          return <li key={event.key}>
            <span className={`dot ${ok ? 'ok' : ver && !uncovered && ['MISMATCH', 'UNAVAILABLE'].includes(ver.verdict) ? 'bad' : ''}`} aria-hidden="true">{event.sequence}</span>
            <div className="stack" style={{ gap: 8, minWidth: 0 }}>
              <div className="timeline-head"><h3>{event.event.replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase())}</h3>
                {ver ? (uncovered ? <StatusBadge view={notYetVerifiedView} /> : <StatusBadge {...verdictDisplay(ver.verdict, v.freshness.status)} />) : <Badge tone="warning" title="The verification response has no result for this event">No verification result</Badge>}
                {coord && <StatusBadge view={coordinationView[coord.status] ?? coordinationView.NONE!} prefix="Coordination" />}
                {check && <Badge tone={check.status === 'match' ? 'positive' : 'critical'}>{check.status === 'match' ? 'Digest recomputed: match' : check.status === 'mismatch' ? 'Digest recomputed: mismatch' : `Digest check error: ${check.message}`}</Badge>}
              </div>
              <p className="small muted timeline-sum">{event.midnight.operation} on Midnight · block {event.midnight.blockHeight}{ver && ver.anchors[0] ? ` · anchored on Cardano · block ${ver.anchors[0].blockHeight}` : ''}</p>
              <details className="callout-more"><summary>Evidence details</summary>
              <dl className="kv small" style={{ marginTop: 8 }}>
                <dt>Midnight source</dt><dd><code>{event.midnight.operation}</code> · <Hash value={event.midnight.tx} label="Midnight source transaction" /> · block {event.midnight.blockHeight}</dd>
                <dt>Evidence digest</dt><dd><Hash value={event.digest} label="evidence digest" /></dd>
                {ver && <VerificationRows verification={ver} />}
                {coord && <><dt>Coordination</dt><dd>{coord.attempts} attempt{coord.attempts === 1 ? '' : 's'}{coord.updatedAt && <>, updated {formatUtc(coord.updatedAt)}</>}</dd></>}
              </dl>
              <details className="payload"><summary>Canonical payload</summary><pre>{JSON.stringify(event.payload, null, 2)}</pre></details>
              </details>
            </div>
          </li>
        })}
      </ol>}
      <Pagination page={events.data.page} onChange={o => { setChecks(null); setOffset(o) }} label="audit events" />
    </section>
  </div>
}

/**
 * Event-level verification rows. A covered event shows its own verdict detail with the time of the run that
 * produced it. An uncovered event (`covered === false`) never shows that run's time or a "no anchor in the
 * last run" claim; indexed anchors are labelled as not checked. Responses without `covered` (captured before
 * the field existed) are shown as before.
 */
export function VerificationRows({ verification: ver }: { verification: EventVerification }) {
  if (ver.covered === false) return <>
    {ver.anchors.map(a => <AnchorRows key={a.tx} anchor={a} required={ver.requiredDepth} indexedOnly />)}
    <dt>Verification</dt><dd>Not yet verified: the last completed verification run has no result for this event.</dd>
  </>
  return <>
    {ver.anchors.map(a => <AnchorRows key={a.tx} anchor={a} required={ver.requiredDepth} />)}
    {ver.anchors.length === 0 && <><dt>Cardano anchor</dt><dd className="muted">No anchor recorded in the last completed run.</dd></>}
    <dt>Verification</dt><dd>{ver.detail} <span className="xsmall muted">(Result of the run completed {formatUtc(ver.observation.observedAt)}; {observationKindView[ver.observation.kind].label.toLowerCase()})</span></dd>
  </>
}

function AnchorRows({ anchor, required, indexedOnly = false }: { anchor: CardanoAnchorEvidence; required: number; indexedOnly?: boolean }) {
  return <>
    <dt>{indexedOnly ? 'Cardano anchor (indexed, not checked by a completed run)' : 'Cardano anchor'}</dt><dd><Hash value={anchor.tx} label="Cardano anchor transaction" href={anchor.explorerUrl} /> · block {anchor.blockHeight} · label {anchor.label}</dd>
    {indexedOnly ? <><dt>Observed depth</dt><dd className="muted">Not checked for this event by a completed run.</dd></> : <><dt>Observed depth</dt><dd>{anchor.observedDepth === null ? 'Not observed' : `${anchor.observedDepth} blocks`} (required {required}; observed {formatUtc(anchor.observedAt)}; not absolute finality)</dd></>}
  </>
}
