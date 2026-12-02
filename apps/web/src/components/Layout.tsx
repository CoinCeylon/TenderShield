import { useEffect, useRef } from 'react'
import { ServiceStatus } from './ServiceStatus'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

export function Layout() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.focus()
    const role = pathname.slice(1)
    document.title = role ? `TenderShield | ${role.charAt(0).toUpperCase()}${role.slice(1)}` : 'TenderShield | Private bids. Verifiable trust.'
  }, [pathname])
  return (
    <div className="site-shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header wrap">
        <Link className="brand" to="/" aria-label="TenderShield home"><span className="brand-mark" aria-hidden="true">T</span>TenderShield<span className="brand-period">.</span></Link>
        <nav aria-label="Main navigation">
          <NavLink to="/" end>Overview</NavLink>
          <NavLink to="/buyer">Buyer</NavLink>
          <NavLink to="/supplier">Supplier</NavLink>
          <NavLink to="/auditor">Auditor</NavLink>
        </nav>
      </header>
      <main id="main" tabIndex={-1} ref={main}><Outlet /></main>
      <footer className="wrap site-footer"><p>TenderShield · Private bids. Transparent decisions. Verifiable trust.</p><div><p>UniHack 2026 · Frontend preview</p><ServiceStatus /></div></footer>
    </div>
  )
}
