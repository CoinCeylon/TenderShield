import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { ServiceStatus } from './ServiceStatus'
import { BrandMark } from './ui'

const nav = [
  { to: '/', label: 'Overview', end: true },
  { to: '/auditor', label: 'Auditor' },
  { to: '/buyer', label: 'Buyer' },
  { to: '/supplier', label: 'Supplier' },
  { to: '/demo', label: 'Guided demo' },
  { to: '/demonstration', label: 'Live demo' },
  { to: '/wallet', label: 'Wallet' },
]

const titles: [RegExp, string][] = [
  [/^\/auditor\/tenders\/[0-9a-f]+/, 'Auditor · Tender'], [/^\/auditor\/tenders/, 'Auditor · Tenders'], [/^\/auditor/, 'Auditor'],
  [/^\/buyer\/drafts/, 'Buyer · Draft tender'], [/^\/buyer\/tenders/, 'Buyer · Tender'], [/^\/buyer/, 'Buyer'],
  [/^\/supplier\/vault/, 'Supplier · Private vault'], [/^\/supplier\/tenders/, 'Supplier · Tender'], [/^\/supplier/, 'Supplier'],
  [/^\/demonstration/, 'Live demonstration'], [/^\/demo/, 'Guided demonstration'], [/^\/wallet/, 'Wallet'],
]

export function Layout() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
    setMenuOpen(false)
    const match = titles.find(([re]) => re.test(pathname))
    document.title = match ? `${match[1]} | TenderShield` : pathname === '/' ? 'TenderShield | Private bids. Transparent decisions.' : 'TenderShield'
  }, [pathname])
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to="/"><BrandMark /><span>TenderShield<small>Private bids. Transparent decisions.</small></span><span className="sr-only"> (home)</span></Link>
          <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuOpen(o => !o)}>{menuOpen ? 'Close menu' : 'Menu'}</button>
          <nav id="main-navigation" className={`mainnav${menuOpen ? ' open' : ''}`} aria-label="Main navigation">
            {nav.map(item => <NavLink key={item.to} to={item.to} end={item.end}>{item.label}</NavLink>)}
          </nav>
          <div className="topbar-status">
            <span className="badge tone-info" title="Authoritative procurement network (test network)">Midnight Preview</span>
            <span className="badge tone-info" title="Audit anchor network (test network)">Cardano Preprod</span>
            <ServiceStatus />
          </div>
        </div>
      </header>
      <div className="contextbar" role="note" aria-label="Data context">
        <div className="contextbar-inner">
          <span><strong>Public read-only data.</strong> There is no sign-in: choosing a portal does not authenticate you, and connecting a wallet does not grant procurement rights.</span>
          <span>Test networks only. Midnight decides outcomes; Cardano anchors evidence digests.</span>
        </div>
      </div>
      <main id="main" tabIndex={-1} ref={main} className="page"><Outlet /></main>
      <footer className="footer">
        <div className="footer-inner">
          <span>TenderShield · Private bids. Transparent decisions.</span>
          <span>Competition MVP on test networks. Not production software; no security certification is claimed.</span>
        </div>
      </footer>
    </>
  )
}
