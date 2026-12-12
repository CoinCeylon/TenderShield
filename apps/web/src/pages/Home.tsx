import { Link } from 'react-router'
import { api } from '../lib/api'
import { formatUtc } from '../lib/format'
import { freshnessView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { Callout, StatusBadge } from '../components/ui'

const portals = [
  { to: '/auditor', title: 'Auditor', lead: 'Trace every decision to its evidence.', points: ['Contract outcomes beside a browser reference evaluation', 'Audit timeline with Cardano anchors and depth', 'In-browser evidence digest recomputation'], action: 'Open auditor portal' },
  { to: '/buyer', title: 'Buyer', lead: 'Define rules once; let the contract decide.', points: ['Immutable rules, deadlines and registry', 'Lifecycle and contract-computed outcome', 'Local draft preparation with validation'], action: 'Open buyer portal' },
  { to: '/supplier', title: 'Supplier', lead: 'Compete privately; reveal on your terms.', points: ['Eligibility and deadline windows', 'Encrypted in-browser bid vault with backup', 'Reveal preparation from your own vault'], action: 'Open supplier portal' },
]

const flow = [
  ['Private commitment', 'Suppliers commit a salted hash of their bid on Midnight. The amount, claims and secrets stay on their device.'],
  ['Reveal', 'Between the deadlines, each supplier may open their original commitment; the contract checks it and the eligibility rules.'],
  ['Deterministic evaluation', 'The Midnight contract scans all slots and selects the lowest eligible revealed amount, earliest index on ties.'],
  ['Cardano audit evidence', 'Digests of the public evidence are anchored on Cardano Preprod so anyone can check what was published.'],
]

export function Home() {
  const summary = useApi(signal => api.auditSummary(signal), [])
  const s = summary.state === 'ready' ? summary.data : null
  return <div className="stack" style={{ gap: 24 }}>
    <section className="hero" aria-labelledby="hero-h">
      <div className="stack" style={{ gap: 14 }}>
        <p className="tagline">Private bids. Transparent decisions.</p>
        <h1 id="hero-h">Procurement where bids stay private and every decision can be checked.</h1>
        <p>TenderShield runs sealed-bid procurement on Midnight, which decides the outcome in a smart contract, and anchors public evidence digests on Cardano for independent audit.</p>
        <div className="form-actions"><Link className="btn primary" to="/auditor">Inspect the evidence</Link><Link className="btn" to="/demo">Guided demonstration</Link></div>
      </div>
      <div>
        <h2 className="sr-only">Public index at a glance</h2>
        <dl className="hero-facts" aria-busy={summary.state === 'loading'}>
          {summary.state === 'error' && <div><dt>Public index</dt><dd>Unavailable</dd></div>}
          {summary.state === 'loading' && <div><dt>Public index</dt><dd>Loading…</dd></div>}
          {s && <>
            <div><dt>Recorded demonstration tenders</dt><dd>{s.tenders.byEvidenceClass.RECORDED_DEMONSTRATION ?? 0}</dd></div>
            <div><dt>Live tenders</dt><dd>{s.tenders.byEvidenceClass.LIVE ?? 0}</dd></div>
            <div><dt>Audit events</dt><dd>{s.events.total}</dd></div>
            <div><dt>Verified at last completed run</dt><dd>{s.verification.counts.VERIFIED ?? 0} of {s.events.total}</dd></div>
            <div><dt>Evidence freshness</dt><dd><StatusBadge view={freshnessView[s.freshness.status]} /></dd></div>
            <div><dt>Last completed verification</dt><dd>{s.freshness.lastSuccessfulAt === null ? 'None completed' : formatUtc(s.freshness.lastSuccessfulAt)}</dd></div>
            {s.freshness.lastAttemptStatus !== null && s.freshness.lastAttemptStatus !== 'COMPLETED' && <div><dt>Latest verification attempt</dt><dd>{formatUtc(s.freshness.lastAttemptAt)} ({s.freshness.lastAttemptStatus.toLowerCase()})</dd></div>}
          </>}
        </dl>
      </div>
    </section>

    <Callout kind="recorded" title="What you are looking at.">{s && (s.tenders.byEvidenceClass.LIVE ?? 0) === 0 ? 'Every tender currently indexed is recorded demonstration evidence' : 'Tenders marked as recorded demonstration are evidence'} created on 2026-12-07 on public test networks (Midnight Preview, Cardano Preprod). This application cannot create tenders or submit transactions yet, and none of the recorded transactions was initiated by a wallet connected here.</Callout>

    <section aria-labelledby="flow-h" className="stack">
      <div><h2 id="flow-h">How a tender works</h2><p className="muted small">Rules are fixed at deployment. Midnight is authoritative; the database only indexes public data and never decides.</p></div>
      <ol className="flow">{flow.map(([t, d], i) => <li key={t}><span className="num">Step {i + 1}</span><h3>{t}</h3><p>{d}</p></li>)}</ol>
    </section>

    <section aria-labelledby="portals-h" className="stack">
      <div><h2 id="portals-h">Three portals</h2><p className="muted small">Portals organise public data by responsibility. Choosing one does not sign you in.</p></div>
      <div className="grid-3">{portals.map(p => <article key={p.to} className="panel panel-body portal-card"><h3>{p.title}</h3><p className="small">{p.lead}</p><ul>{p.points.map(x => <li key={x}>{x}</li>)}</ul><Link className="btn" to={p.to}>{p.action}</Link></article>)}</div>
    </section>
  </div>
}
