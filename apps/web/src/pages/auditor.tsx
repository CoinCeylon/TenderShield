import { useState } from 'react'
import { Link } from 'react-router'
import type { AuditSummary } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatAge, formatUtc } from '../lib/format'
import { coverageSummary, freshnessView, verdictDisplay, verdictView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { FreshnessCallout, ProvidersTable, TenderTable } from '../components/tender'
import { Callout, Disclosure, ErrorState, Hash, LoadingState, PageHeader, Pagination, RecordedBanner, Stat, StatusBadge } from '../components/ui'
import { Icon } from '../components/icons'

export function TrustPanel({ trust }: { trust: AuditSummary['trust'] }) {
  return <section className="panel" aria-labelledby="trust-h">
    <div className="panel-head"><div><h2 id="trust-h">Trust model</h2><p>Who decides, who records, and what is not claimed.</p></div></div>
    <div className="panel-body stack">
      <ul className="trust-list cols">
        <li><span className="ti"><Icon name="shield" size={18} /></span><span><strong>Midnight Preview is authoritative</strong>Lifecycle, eligibility and the winner come from the contract; the index and this page never decide them.</span></li>
        <li><span className="ti"><Icon name="anchor" size={18} /></span><span><strong>Cardano Preprod anchors evidence digests</strong>An anchor proves a digest was published; it is not Midnight proof verification and not a trustless bridge.</span></li>
        <li><span className="ti"><Icon name="clock" size={18} /></span><span><strong>Depth is not finality</strong>Observed confirmation depth is measured through a provider at a point in time.</span></li>
      </ul>
      <details className="disclosure inline">
        <summary><Icon name="alert" size={16} className="disclosure-icon" /><span className="disclosure-title">Approved exceptions remain: {trust.exceptions.join(', ')}</span><Icon name="chevronDown" size={16} className="disclosure-chevron" /></summary>
        <div className="disclosure-body prose small">
          <p className="xsmall muted">Trust values reported by the index: authoritative <code>{trust.authoritative}</code>; Cardano <code>{trust.cardano}</code>.</p>
          <p>EX-01: standalone verification of a completed Midnight proof is not available for the pinned toolchain (a mutated proof was not rejected locally), so no offline proof verification is claimed; outcomes rely on observed canonical network execution.</p>
          <p>EX-02: deadline predicates are demonstrated locally and by timely public transactions, but the exact reason a delayed public submission was rejected is unattributed; exact UTC-boundary enforcement is not advertised.</p>
        </div>
      </details>
    </div>
  </section>
}

/** Sum of indexed Midnight actions across the listed tenders' detail views. */
function ActionCount({ contracts }: { contracts: string[] }) {
  const res = useApi(signal => Promise.all(contracts.map(c => api.tender(c, signal))), [contracts.join(',')])
  if (res.state === 'loading') return <>…</>
  if (res.state === 'error') return <span className="muted small">Unavailable</span>
  return <>{res.data.reduce((n, d) => n + d.actions.length, 0)}</>
}

export function AuditorOverview() {
  const summary = useApi(signal => api.auditSummary(signal), [])
  const tenders = useApi(signal => api.tenders({ limit: 50 }, signal), [])
  return <>
    <PageHeader eyebrow="Auditor portal" title="Audit overview" icon="search" lede="Check what was decided and whether the public evidence still matches. Every value comes from the public index with its own timestamp." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Auditor' }]}
      actions={<Link className="btn primary" to="/auditor/tenders"><Icon name="list" size={16} />Browse tenders</Link>} />
    <div className="stack">
      <RecordedBanner />
      {summary.state === 'loading' && <LoadingState label="Loading audit summary" />}
      {summary.state === 'error' && <div className="panel"><ErrorState error={summary.error} onRetry={summary.reload} what="the audit summary" /></div>}
      {summary.state === 'ready' && <SummaryBody s={summary.data} contracts={tenders.state === 'ready' ? tenders.data.items.map(t => t.contract) : null} />}
      <section className="panel" aria-labelledby="list-h">
        <div className="panel-head"><div><h2 id="list-h">Indexed tenders</h2><p>Open a tender to see its outcome, bids and audit timeline.</p></div><Link to="/auditor/tenders" className="small">Open tender list</Link></div>
        {tenders.state === 'loading' && <LoadingState label="Loading tenders" />}
        {tenders.state === 'error' && <ErrorState error={tenders.error} onRetry={tenders.reload} what="tenders" />}
        {tenders.state === 'ready' && <TenderTable items={tenders.data.items} portal="auditor" caption="Indexed tenders" />}
      </section>
      {summary.state === 'ready' && <TechnicalDetails s={summary.data} />}
    </div>
  </>
}

function SummaryBody({ s, contracts }: { s: AuditSummary; contracts: string[] | null }) {
  const verdicts = Object.entries(s.verification.counts) as [keyof typeof verdictView, number][]
  const coverage = coverageSummary(s.verification.counts, s.events.total)
  const pct = (n: number) => s.events.total > 0 ? `${(n / s.events.total) * 100}%` : '0%'
  const c = s.verification.counts
  const bad = (c.MISMATCH ?? 0) + (c.UNAVAILABLE ?? 0) + (c.DUPLICATE ?? 0)
  const f = s.freshness
  const fresh = f.status === 'FRESH'
  const windowH = Math.round(f.staleAfterSeconds / 3600)
  const freshNote: Record<typeof f.status, string> = {
    FRESH: `Within the ${windowH}-hour freshness window`,
    STALE: `Older than the ${windowH}-hour freshness window`,
    RECORDED: 'Recorded evidence, not a live observation',
    UNAVAILABLE: 'The latest attempt did not complete',
    NEVER_VERIFIED: 'No verification run has completed',
  }
  const providerIssue = s.providers.some(p => p.status === 'UNAVAILABLE')
  const providers = <section className="panel" aria-labelledby="providers-h">
    <div className="panel-head"><div><h2 id="providers-h">Provider status</h2><p>As recorded at the last verification attempt; this page does not contact providers.</p></div></div>
    <ProvidersTable providers={s.providers} />
  </section>
  return <>
    <dl className="grid-4" style={{ margin: 0 }}>
      <Stat icon="file" label="Tenders indexed" value={s.tenders.total} note={`${s.tenders.byEvidenceClass.RECORDED_DEMONSTRATION ?? 0} recorded demonstration · ${s.tenders.byEvidenceClass.LIVE ?? 0} live`} />
      <Stat icon="list" label="Audit events" value={s.events.total} note={Object.entries(s.events.byType).map(([k, n]) => `${n} ${k.replace('TENDER_', '').replace('_', ' ').toLowerCase()}`).join(' · ')} />
      <Stat icon="activity" label="Indexed Midnight actions" value={contracts ? <ActionCount contracts={contracts} /> : '…'} note="Summed from each tender's detail view" />
      <Stat icon="anchor" label="Cardano anchors indexed" value={s.anchors.total} note={`${s.anchors.m01Feasibility.length} M01 feasibility · ${s.anchors.unexpected.length} unexpected · ${s.anchors.malformed.length} malformed`} />
    </dl>
    <section className="panel verify-hero" aria-labelledby="verdict-h">
      <div className="panel-head"><div><h2 id="verdict-h">Verification results</h2><p>From the last completed verification run, as recorded in the public index.</p></div></div>
      <div className="panel-body stack">
        {!fresh && <FreshnessCallout freshness={f} scope="the audit index" />}
        <dl className="vh-grid">
          <div className={`vh-tile${fresh ? '' : ' is-historical'}`}><dt><Icon name="checkCircle" size={14} />Verified events</dt>
            <dd><span className="vh-big">{c.VERIFIED ?? 0}</span> <span className="vh-mid">of {s.events.total}</span></dd>
            <dd className="vh-note">{f.lastSuccessfulAt === null ? 'No completed run' : fresh ? 'Verified at the last completed run' : 'At the last completed run (not current confirmation)'}</dd></div>
          <div className="vh-tile"><dt><Icon name="clock" size={14} />Freshness</dt>
            <dd><StatusBadge view={freshnessView[f.status]} /></dd>
            <dd className="vh-note">{freshNote[f.status]}</dd></div>
          <div className="vh-tile"><dt><Icon name="activity" size={14} />Last completed verification</dt>
            <dd className="vh-mid">{f.lastSuccessfulAt === null ? 'None completed' : `${formatUtc(f.lastSuccessfulAt)} (${f.lastSuccessfulKind?.toLowerCase() ?? 'unknown'})`}</dd>
            {f.lastSuccessfulAt !== null && <dd className="vh-note">{formatAge(f.lastSuccessfulAt)}</dd>}</div>
        </dl>
        <div className="vbar" aria-hidden="true"><span className={`v-ok${fresh ? '' : ' historical'}`} style={{ width: pct(c.VERIFIED ?? 0) }} /><span className="v-wait" style={{ width: pct(c.PENDING_ANCHOR ?? 0) }} /><span className="v-bad" style={{ width: pct(bad) }} /></div>
        <div className="grid-2 align-start">
          <table className="data"><caption className="sr-only">Verdict counts from the last completed verification run</caption><thead><tr><th scope="col">Verdict</th><th scope="col" className="num">Events</th></tr></thead>
            <tbody>{verdicts.map(([v, n]) => <tr key={v} className={n === 0 ? 'zero' : undefined}><td><StatusBadge {...verdictDisplay(v, f.status)} /></td><td className="num">{n}</td></tr>)}</tbody></table>
          <dl className="kv small">
            <dt>Event coverage</dt><dd>{coverage.kind === 'complete' ? `All ${coverage.text}` : coverage.kind === 'partial' ? `${coverage.text} (${coverage.uncovered} not covered)` : coverage.text}</dd>
            <dt>Reference outcomes</dt><dd>{s.verification.outcomesAgree === null ? 'Not evaluated' : s.verification.outcomesAgree ? 'Agree with every contract outcome' : 'At least one disagreement — investigate'}</dd>
            <dt>Last attempt</dt><dd>{formatUtc(f.lastAttemptAt)} ({f.lastAttemptStatus?.toLowerCase() ?? 'none'})</dd>
          </dl>
        </div>
        <Disclosure summary="Verification details" icon="layers" hint="Depth, block heights, observation and providers">
          <dl className="kv small">
            <dt>Freshness</dt><dd>{freshnessView[f.status].description}</dd>
            <dt>Freshness window</dt><dd>{windowH} h</dd>
            <dt>Required Cardano depth</dt><dd>{s.verification.requiredDepth} blocks (not absolute finality)</dd>
            <dt>Observation</dt><dd>{f.lastSuccessfulKind ? `${f.lastSuccessfulKind.toLowerCase()} observation` : 'None'}</dd>
            <dt>Midnight finalized height</dt><dd>{f.midnightFinalizedHeight ?? 'Not recorded'}</dd>
            <dt>Cardano tip</dt><dd>{f.cardanoTipHeight ?? 'Not recorded'}</dd>
          </dl>
          {!providerIssue && providers}
        </Disclosure>
      </div>
    </section>
    {providerIssue && providers}
    {(s.anchors.unexpected.length > 0 || s.anchors.malformed.length > 0) && <Callout kind="warning" title="Unclassified anchors present.">{s.anchors.unexpected.length} unexpected and {s.anchors.malformed.length} malformed label-65536 transactions were seen at the anchoring address.</Callout>}
    <TrustPanel trust={s.trust} />
  </>
}

/** Feasibility anchors and the anchoring address: kept complete, one click away. */
function TechnicalDetails({ s }: { s: AuditSummary }) {
  return <Disclosure summary="Technical details" icon="layers" hint="M01 feasibility anchor and anchoring address">
    <section aria-labelledby="m01-h" className="stack tight">
      <div><h2 id="m01-h">M01 feasibility anchor</h2><p className="small muted">Separate from the {s.events.total} procurement audit events: metadata anchors from the M01 feasibility run.</p></div>
      {s.anchors.m01Feasibility.length === 0 ? <p className="muted">None indexed.</p> : s.anchors.m01Feasibility.map(tx => <div key={tx}><Hash value={tx} label="M01 feasibility anchor transaction" /></div>)}
      {s.anchors.anchoringAddress && <dl className="kv small"><dt>Anchoring address</dt><dd><Hash value={s.anchors.anchoringAddress} label="Preprod anchoring address" /></dd></dl>}
    </section>
  </Disclosure>
}

export function AuditorTenders() {
  const [offset, setOffset] = useState(0)
  const tenders = useApi(signal => api.tenders({ limit: 20, offset }, signal), [offset])
  return <>
    <PageHeader eyebrow="Auditor portal" title="Tenders" icon="list" lede="Every tender in the public index with its lifecycle, contract-computed outcome and audit verification summary." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Auditor', to: '/auditor' }, { label: 'Tenders' }]} />
    <div className="stack">
      <RecordedBanner />
      <section className="panel">
        {tenders.state === 'loading' && <LoadingState label="Loading tenders" />}
        {tenders.state === 'error' && <ErrorState error={tenders.error} onRetry={tenders.reload} what="tenders" />}
        {tenders.state === 'ready' && (tenders.data.page.total === 0
          ? <div className="state"><h3>No tenders indexed</h3><p>The public index is empty. An operator can run <code>pnpm index:setup</code> to import the recorded evidence.</p></div>
          : <><TenderTable items={tenders.data.items} portal="auditor" caption="Tenders in the public index" /><Pagination page={tenders.data.page} onChange={setOffset} label="tenders" /></>)}
      </section>
    </div>
  </>
}
