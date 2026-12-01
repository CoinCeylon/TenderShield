import { Link } from 'react-router'

const portals = {
  buyer: { title: 'Buyer workspace', description: 'Build a procurement process suppliers can trust.', tasks: ['Create and publish tenders with immutable requirements', 'Monitor sealed submissions and manage tender phases', 'Finalize awards using the deterministic evaluation result'] },
  supplier: { title: 'Supplier workspace', description: 'Put your strongest bid forward, with confidentiality in mind.', tasks: ['Connect a compatible blockchain wallet', 'Browse tenders and prove required eligibility predicates', 'Submit confidential bids and reveal original commitments'] },
  auditor: { title: 'Auditor workspace', description: 'Trace the decision. Verify the evidence.', tasks: ['Inspect public procurement records and commitment openings', 'Verify corresponding Midnight and Cardano transactions', 'Independently check the selected winner'] },
}
export function Portal({ role }: { role: keyof typeof portals }) {
  const portal = portals[role]
  return <section className="wrap portal-page"><p className="eyebrow">{role} portal / planned workspace</p><h1>{portal.title}</h1><p className="hero-description">{portal.description}</p><div className="placeholder-panel"><span className="pill">Not connected</span><h2>The foundation is taking shape.</h2><p>This is a navigation placeholder. Wallet connections, procurement actions and blockchain verification are not implemented yet.</p><h3>Planned capabilities</h3><ul>{portal.tasks.map(task => <li key={task}>{task}</li>)}</ul><Link className="button primary" to="/">Back to overview</Link></div></section>
}
export function NotFound() {
  return <section className="wrap portal-page"><p className="eyebrow">404 / Page not found</p><h1>This page isn’t here.</h1><p className="hero-description">Return to the overview to explore the planned workspaces.</p><Link className="button primary" to="/">Back to overview</Link></section>
}
