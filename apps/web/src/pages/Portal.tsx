import { Link } from 'react-router'

export function NotFound() {
  return <section className="panel panel-body stack" style={{ maxWidth: 640 }}>
    <p className="xsmall muted">404 · Page not found</p>
    <h1>This page isn’t here.</h1>
    <p className="muted">The address may be mistyped, or the record may not be in the public index.</p>
    <div><Link className="btn primary" to="/">Back to overview</Link></div>
  </section>
}
