import { Link } from 'react-router'
import { api } from '../lib/api'
import { formatUtc } from '../lib/format'
import { freshnessView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { Icon, type IconName } from '../components/icons'
import { Callout, StatusBadge } from '../components/ui'

const portals: { to: string; title: string; icon: IconName; lead: string; points: string[]; action: string }[] = [
  { to: '/buyer', title: 'Buyer', icon: 'building', lead: 'Define rules once; let the contract decide.', points: ['Immutable rules, deadlines and supplier registry', 'Lifecycle and contract-computed outcome', 'Local draft preparation with validation'], action: 'Open buyer workspace' },
  { to: '/supplier', title: 'Supplier', icon: 'briefcase', lead: 'Compete privately; reveal on your terms.', points: ['Eligibility and deadline windows', 'Encrypted in-browser bid vault with backup', 'Reveal preparation from your own vault'], action: 'Open supplier workspace' },
  { to: '/auditor', title: 'Auditor', icon: 'search', lead: 'Trace every decision to its evidence.', points: ['Contract outcomes beside a browser re-check', 'Audit timeline with Cardano anchors', 'In-browser evidence digest recomputation'], action: 'Open auditor portal' },
]

const flow: { icon: IconName; title: string; text: string; where: string }[] = [
  { icon: 'lock', title: 'Seal', text: 'Suppliers commit a salted hash of their bid. The amount, claims and secrets stay on their device.', where: 'Midnight' },
  { icon: 'eye', title: 'Reveal', text: 'Between the deadlines, each supplier opens their commitment; the contract checks it and the eligibility rules.', where: 'Midnight' },
  { icon: 'scale', title: 'Decide', text: 'The contract selects the lowest eligible revealed amount, earliest submission on ties. No override.', where: 'Midnight smart contract' },
  { icon: 'anchor', title: 'Audit', text: 'Digests of the public evidence are anchored on Cardano so anyone can check what was published.', where: 'Cardano Preprod' },
]

export function Home() {
  const summary = useApi(signal => api.auditSummary(signal), [])
  const s = summary.state === 'ready' ? summary.data : null
  const allRecorded = s !== null && (s.tenders.byEvidenceClass.LIVE ?? 0) === 0
  return <div className="stack" style={{ gap: 32 }}>
    <section className="hero" aria-labelledby="hero-h">
      <div className="stack" style={{ gap: 18 }}>
        <p className="tagline"><Icon name="shield" size={16} />Private bids. Transparent decisions.</p>
        <h1 id="hero-h">Procurement where bids stay private and every decision can be checked.</h1>
        <p className="lead">TenderShield runs sealed-bid procurement on Midnight, which decides the outcome in a smart contract, and anchors public evidence digests on Cardano for independent audit.</p>
        <ul className="hero-points">
          <li><Icon name="lock" size={18} />Bid amounts stay sealed until each supplier reveals</li>
          <li><Icon name="scale" size={18} />The contract picks the winner by fixed rules, with no override</li>
          <li><Icon name="anchor" size={18} />Every step leaves public evidence anyone can re-check</li>
        </ul>
        <div className="form-actions" style={{ marginTop: 4 }}>
          <Link className="btn primary large" to="/demo"><Icon name="play" size={18} />Guided demonstration</Link>
          <Link className="btn large" to="/auditor">Inspect the evidence<Icon name="arrowRight" size={16} /></Link>
        </div>
      </div>
      <div className="hero-panel">
        <h2 className="hero-panel-title">Public index at a glance <span className="badge tone-neutral" style={{ textTransform: 'none', letterSpacing: 0 }}>Test networks</span></h2>
        <dl className="hero-facts" aria-busy={summary.state === 'loading'}>
          {summary.state === 'error' && <div className="wide"><dt>Public index</dt><dd>Unavailable</dd></div>}
          {summary.state === 'loading' && <div className="wide"><dt>Public index</dt><dd>Loading…</dd></div>}
          {s && <>
            <div><dt>Recorded demonstration tenders</dt><dd>{s.tenders.byEvidenceClass.RECORDED_DEMONSTRATION ?? 0}</dd></div>
            <div><dt>Live tenders</dt><dd>{s.tenders.byEvidenceClass.LIVE ?? 0}</dd></div>
            <div><dt>Audit events</dt><dd>{s.events.total}</dd></div>
            <div><dt>Verified at last completed run</dt><dd>{s.verification.counts.VERIFIED ?? 0} of {s.events.total}</dd></div>
            <div className="wide"><dt>Evidence freshness</dt><dd><StatusBadge view={freshnessView[s.freshness.status]} /></dd></div>
            <div className="wide"><dt>Last completed verification</dt><dd>{s.freshness.lastSuccessfulAt === null ? 'None completed' : formatUtc(s.freshness.lastSuccessfulAt)}</dd></div>
            {s.freshness.lastAttemptStatus !== null && s.freshness.lastAttemptStatus !== 'COMPLETED' && <div className="wide"><dt>Latest verification attempt</dt><dd>{formatUtc(s.freshness.lastAttemptAt)} ({s.freshness.lastAttemptStatus.toLowerCase()})</dd></div>}
          </>}
        </dl>
      </div>
    </section>

    <Callout kind="recorded" title={allRecorded ? 'Recorded testnet demonstration.' : 'Recorded and live testnet evidence.'} moreLabel="Details" more={<p>{allRecorded ? 'Every tender currently indexed is recorded demonstration evidence' : 'Tenders marked as recorded demonstration are evidence'} created on 2026-12-07 on public test networks (Midnight Preview, Cardano Preprod). This application cannot create tenders or submit transactions yet, and none of the recorded transactions was initiated by a wallet connected here.</p>}>
      {allRecorded ? 'Historical evidence · 7 Dec 2026 · Not a live run.' : 'Recorded scenarios are historical evidence from 7 Dec 2026; the tender marked Live is a separate wallet-executed synthetic run.'} This build cannot create tenders or submit transactions.
    </Callout>

    <section aria-labelledby="flow-h" className="stack">
      <div className="section-title"><div><h2 id="flow-h">How a tender works</h2><p>Rules are fixed when the tender is deployed. Four steps, each enforced on-chain.</p></div></div>
      <ol className="flow">{flow.map((f, i) => <li key={f.title}>
        <span className="flow-icon"><Icon name={f.icon} size={22} /></span>
        <span className="num">Step {i + 1}</span>
        <h3>{f.title}</h3>
        <p>{f.text}</p>
        <span className="where"><Icon name={f.where.startsWith('Cardano') ? 'anchor' : 'shield'} size={14} />{f.where}</span>
      </li>)}</ol>
      <div className="trust-strip" aria-label="Trust model">
        <span><Icon name="shield" size={16} />Midnight decides outcomes</span>
        <span><Icon name="anchor" size={16} />Cardano anchors evidence digests, not proofs</span>
        <span><Icon name="database" size={16} />The database only indexes public data and never decides</span>
      </div>
    </section>

    <section className="cta-band" aria-labelledby="cta-h">
      <div><h2 id="cta-h">See a complete tender in eight steps</h2><p>Walk through a demonstration tender executed on the Midnight Preview test network, from publication to Cardano audit anchoring.</p></div>
      <Link className="btn primary large" to="/demo">Start the guided demo<Icon name="arrowRight" size={16} /></Link>
    </section>

    <section aria-labelledby="portals-h" className="stack">
      <div className="section-title"><div><h2 id="portals-h">Choose a view</h2><p>Views organise public data by role. Choosing one does not sign you in.</p></div></div>
      <div className="grid-3">{portals.map(p => <article key={p.to} className="panel panel-body portal-card">
        <span className="portal-icon"><Icon name={p.icon} size={22} /></span>
        <h3>{p.title}</h3><p className="small muted">{p.lead}</p>
        <ul>{p.points.map(x => <li key={x}><Icon name="check" size={14} />{x}</li>)}</ul>
        <Link className="btn" to={p.to}>{p.action}<Icon name="arrowRight" size={16} /></Link>
      </article>)}</div>
    </section>
  </div>
}
