import { Link } from 'react-router'

const roles = [
  { slug: 'buyer', title: 'For buyers', text: 'Set clear requirements. Give every supplier the same rules.', action: 'Explore buyer portal' },
  { slug: 'supplier', title: 'For suppliers', text: 'Compete on merit, with bids designed to stay private until reveal.', action: 'Explore supplier portal' },
  { slug: 'auditor', title: 'For auditors', text: 'Follow the evidence from the original commitment to the final decision.', action: 'Explore auditor portal' },
]
export function Home() {
  return <>
    <section className="hero wrap">
      <div className="hero-copy">
        <p className="eyebrow">Procurement, with accountability built in</p>
        <h1>Private bids.<br />Transparent decisions.<br /><span>Verifiable trust.</span></h1>
        <p className="hero-description">A clearer path from tender to award. TenderShield is being built to protect confidential bids and make procurement decisions independently verifiable.</p>
        <div className="flex flex-wrap gap-3"><a className="button primary" href="#portals">Find your workspace</a><a className="button secondary" href="#approach">Explore the approach</a></div>
        <p className="preview-note">Foundation preview · Wallets and blockchain features are not connected.</p>
      </div>
      <aside className="tender-preview" aria-label="Illustrative procurement scenario">
        <div className="preview-top"><span>THE PROCUREMENT RECORD</span><span className="pill">Illustration</span></div>
        <div className="preview-body"><p className="eyebrow">University procurement</p><h2>100 laptops.<br />One fair process.</h2><p className="muted">A shared set of requirements, established before bidding begins.</p>
          <dl className="requirements"><div><dt>Maximum budget</dt><dd>LKR 20,000,000</dd></div><div><dt>Minimum experience</dt><dd>3 years</dd></div><div><dt>Minimum warranty</dt><dd>2 years</dd></div></dl>
          <div className="record-note"><span className="seal" aria-hidden="true">◇</span><p><strong>Designed for evidence</strong><br />Private validation. Public audit records.</p></div>
        </div>
        <div className="preview-bottom">Example tender · No bids or transactions submitted</div>
      </aside>
    </section>
    <section className="approach-section" id="approach"><div className="wrap">
      <div className="section-heading"><p className="eyebrow">The proposed approach</p><h2>Privacy where it matters.<br />Evidence where it counts.</h2><p>Two complementary blockchain layers, with a clear purpose for each.</p></div>
      <div className="network-grid"><article><span className="network-label">MIDNIGHT / PRIVATE VALIDATION</span><h3>Keep bids sealed until reveal.</h3><p>The planned procurement contract validates private bid inputs, records commitments and determines the lowest eligible revealed bid.</p></article><article><span className="network-label">CARDANO / PUBLIC AUDIT</span><h3>Make decisions traceable.</h3><p>Independent testnet anchors will link tender rules, bid commitments and outcomes to the corresponding Midnight records.</p></article></div>
      <p className="architecture-note">Planned architecture, pending feasibility validation. Cardano anchors do not independently verify Midnight proofs; auditors must inspect both networks.</p>
    </div></section>
    <section className="wrap lifecycle-section"><div className="section-heading"><p className="eyebrow">From requirements to result</p><h2>A process everyone can follow.</h2></div><ol className="lifecycle">{[
      ['Publish', 'Set the rules before bids open.'], ['Commit', 'Submit a sealed, eligible bid.'], ['Reveal', 'Open the original commitment.'], ['Evaluate', 'Apply the same selection rule.'], ['Award', 'Finalize a verifiable outcome.'],
    ].map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ol><p className="muted">Target workflow. If no eligible revealed bid exists, the result is no award.</p></section>
    <section className="wrap portals-section" id="portals"><div className="section-heading"><p className="eyebrow">Your role in a fairer process</p><h2>One platform. Three perspectives.</h2><p>Explore the planned workspaces. Procurement actions are not available in this preview.</p></div><div className="portal-grid">{roles.map(role => <article key={role.slug}><h3>{role.title}</h3><p>{role.text}</p><Link to={`/${role.slug}`}>{role.action}</Link></article>)}</div></section>
  </>
}
