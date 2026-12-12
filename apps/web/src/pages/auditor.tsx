import { useState } from 'react'
import { Link } from 'react-router'
import type { AuditSummary } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatUtc } from '../lib/format'
import { coverageSummary, freshnessView, verdictDisplay, verdictView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { FreshnessCallout, ProvidersTable, TenderTable } from '../components/tender'
import { Callout, ErrorState, Hash, LoadingState, PageHeader, Pagination, RecordedBanner, Stat, StatusBadge } from '../components/ui'

export function TrustPanel({ trust }: { trust: AuditSummary['trust'] }) {
  return <section className="panel" aria-labelledby="trust-h">
    <div className="panel-head"><h2 id="trust-h">Trust model</h2></div>
    <div className="panel-body prose small">
      <p><strong>Midnight Preview is authoritative</strong> ({trust.authoritative}). Lifecycle, eligibility and the winner come from the contract; the index and this page never decide them.</p>
      <p><strong>Cardano Preprod anchors evidence digests</strong> ({trust.cardano}). An anchor proves a digest was published; it is not Midnight proof verification and not a trustless bridge.</p>
      <p><strong>Depth is not finality.</strong> Observed confirmation depth is measured through a provider at a point in time.</p>
      <p><strong>Approved exceptions remain:</strong> {trust.exceptions.join(', ')}.</p>
      <p>EX-01: standalone verification of a completed Midnight proof is not available for the pinned toolchain (a mutated proof was not rejected locally), so no offline proof verification is claimed; outcomes rely on observed canonical network execution.</p>
      <p>EX-02: deadline predicates are demonstrated locally and by timely public transactions, but the exact reason a delayed public submission was rejected is unattributed; exact UTC-boundary enforcement is not advertised.</p>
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
    <PageHeader eyebrow="Auditor portal" title="Audit overview" lede="Totals, verification results, provider status and evidence freshness from the public index. Every value below comes from the API with its own timestamp." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Auditor' }]}
      actions={<Link className="btn primary" to="/auditor/tenders">Browse tenders</Link>} />
    <div className="stack">
      <RecordedBanner />
      {summary.state === 'loading' && <LoadingState label="Loading audit summary" />}
      {summary.state === 'error' && <div className="panel"><ErrorState error={summary.error} onRetry={summary.reload} what="the audit summary" /></div>}
      {summary.state === 'ready' && <SummaryBody s={summary.data} contracts={tenders.state === 'ready' ? tenders.data.items.map(t => t.contract) : null} />}
      <section className="panel" aria-labelledby="list-h">
        <div className="panel-head"><h2 id="list-h">Indexed tenders</h2><Link to="/auditor/tenders" className="small">Open tender list</Link></div>
        {tenders.state === 'loading' && <LoadingState label="Loading tenders" />}
        {tenders.state === 'error' && <ErrorState error={tenders.error} onRetry={tenders.reload} what="tenders" />}
        {tenders.state === 'ready' && <TenderTable items={tenders.data.items} portal="auditor" caption="Indexed tenders" />}
      </section>
    </div>
  </>
}

function SummaryBody({ s, contracts }: { s: AuditSummary; contracts: string[] | null }) {
  const verdicts = Object.entries(s.verification.counts) as [keyof typeof verdictView, number][]
  const coverage = coverageSummary(s.verification.counts, s.events.total)
  return <>
    <dl className="grid-4" style={{ margin: 0 }}>
      <Stat label="Tenders indexed" value={s.tenders.total} note={`${s.tenders.byEvidenceClass.RECORDED_DEMONSTRATION ?? 0} recorded demonstration · ${s.tenders.byEvidenceClass.LIVE ?? 0} live`} />
      <Stat label="Audit events" value={s.events.total} note={Object.entries(s.events.byType).map(([k, n]) => `${n} ${k.replace('TENDER_', '').replace('_', ' ').toLowerCase()}`).join(' · ')} />
      <Stat label="Indexed Midnight actions" value={contracts ? <ActionCount contracts={contracts} /> : '…'} note="Summed from each tender's detail view" />
      <Stat label="Cardano anchors indexed" value={s.anchors.total} note={`${s.anchors.m01Feasibility.length} M01 feasibility · ${s.anchors.unexpected.length} unexpected · ${s.anchors.malformed.length} malformed`} />
    </dl>
    <FreshnessCallout freshness={s.freshness} scope="the audit index" />
    <div className="grid-2">
      <section className="panel" aria-labelledby="verdict-h">
        <div className="panel-head"><h2 id="verdict-h">Verification breakdown (last completed run)</h2><StatusBadge view={freshnessView[s.freshness.status]} prefix="Freshness" /></div>
        <div className="panel-body stack">
          <table className="data"><caption className="sr-only">Verdict counts from the last completed verification run</caption><thead><tr><th scope="col">Verdict</th><th scope="col" className="num">Events</th></tr></thead>
            <tbody>{verdicts.map(([v, n]) => <tr key={v}><td><StatusBadge {...verdictDisplay(v, s.freshness.status)} /></td><td className="num">{n}</td></tr>)}</tbody></table>
          <dl className="kv small">
            <dt>Event coverage</dt><dd>{coverage.kind === 'complete' ? `All ${coverage.text}` : coverage.kind === 'partial' ? `${coverage.text} (${coverage.uncovered} not covered)` : coverage.text}</dd>
            <dt>Required Cardano depth</dt><dd>{s.verification.requiredDepth} blocks (not absolute finality)</dd>
            <dt>Reference outcomes</dt><dd>{s.verification.outcomesAgree === null ? 'Not evaluated' : s.verification.outcomesAgree ? 'Agree with every contract outcome' : 'At least one disagreement — investigate'}</dd>
            <dt>Last completed run</dt><dd>{formatUtc(s.freshness.lastSuccessfulAt)} ({s.freshness.lastSuccessfulKind?.toLowerCase() ?? 'none'})</dd>
            <dt>Last attempt</dt><dd>{formatUtc(s.freshness.lastAttemptAt)} ({s.freshness.lastAttemptStatus?.toLowerCase() ?? 'none'})</dd>
          </dl>
        </div>
      </section>
      <section className="panel" aria-labelledby="providers-h">
        <div className="panel-head"><div><h2 id="providers-h">Provider status</h2><p>As recorded at the last verification attempt; this page does not contact providers.</p></div></div>
        <ProvidersTable providers={s.providers} />
      </section>
    </div>
    <div className="grid-2">
      <section className="panel" aria-labelledby="m01-h">
        <div className="panel-head"><div><h2 id="m01-h">M01 feasibility anchor</h2><p>Separate from the {s.events.total} procurement audit events: metadata anchors from the M01 feasibility run.</p></div></div>
        <div className="panel-body stack">
          {s.anchors.m01Feasibility.length === 0 ? <p className="muted">None indexed.</p> : s.anchors.m01Feasibility.map(tx => <div key={tx}><Hash value={tx} label="M01 feasibility anchor transaction" /></div>)}
          {s.anchors.anchoringAddress && <dl className="kv small"><dt>Anchoring address</dt><dd><Hash value={s.anchors.anchoringAddress} label="Preprod anchoring address" /></dd></dl>}
          {(s.anchors.unexpected.length > 0 || s.anchors.malformed.length > 0) && <Callout kind="warning" title="Unclassified anchors present.">{s.anchors.unexpected.length} unexpected and {s.anchors.malformed.length} malformed label-65536 transactions were seen at the anchoring address.</Callout>}
        </div>
      </section>
      <TrustPanel trust={s.trust} />
    </div>
  </>
}

export function AuditorTenders() {
  const [offset, setOffset] = useState(0)
  const tenders = useApi(signal => api.tenders({ limit: 20, offset }, signal), [offset])
  return <>
    <PageHeader eyebrow="Auditor portal" title="Tenders" lede="Every tender in the public index with its lifecycle, contract-computed outcome and audit verification summary." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Auditor', to: '/auditor' }, { label: 'Tenders' }]} />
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
