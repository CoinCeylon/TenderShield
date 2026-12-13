import { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { ServiceStatus } from './ServiceStatus'
import { Icon, type IconName } from './icons'
import { BrandMark } from './ui'

interface NavItem { to: string; label: string; icon: IconName; end?: boolean }
interface NavGroupDef { id: string; label: string; icon: IconName; match: RegExp; note?: string; items: NavItem[] }
type Entry = NavItem | NavGroupDef

// Every route is unchanged; the navigation only groups them. Workspaces are role views of public data,
// never a sign-in, so the group says so wherever it is opened.
const nav: Entry[] = [
  { to: '/', label: 'Overview', icon: 'grid', end: true },
  { id: 'workspace', label: 'Workspace', icon: 'briefcase', match: /^\/(buyer|supplier)(\/|$)/, note: 'Role views of public data · no sign-in', items: [
    { to: '/buyer', label: 'Buyer', icon: 'building' },
    { to: '/supplier', label: 'Supplier', icon: 'briefcase' },
  ] },
  { to: '/auditor/tenders', label: 'Tenders', icon: 'list' },
  { to: '/auditor', label: 'Auditor', icon: 'search', end: true },
  { to: '/demo', label: 'Guided demo', icon: 'play' },
  { id: 'more', label: 'More', icon: 'layers', match: /^\/(demonstration|wallet)(\/|$)/, note: 'Advanced: local tooling on test networks', items: [
    { to: '/demonstration', label: 'Live demo', icon: 'zap' },
    { to: '/wallet', label: 'Wallet', icon: 'wallet' },
  ] },
]

const titles: [RegExp, string][] = [
  [/^\/auditor\/tenders\/[0-9a-f]+/, 'Auditor · Tender'], [/^\/auditor\/tenders/, 'Auditor · Tenders'], [/^\/auditor/, 'Auditor'],
  [/^\/buyer\/drafts/, 'Buyer · Draft tender'], [/^\/buyer\/tenders/, 'Buyer · Tender'], [/^\/buyer/, 'Buyer'],
  [/^\/supplier\/vault/, 'Supplier · Private vault'], [/^\/supplier\/tenders/, 'Supplier · Tender'], [/^\/supplier/, 'Supplier'],
  [/^\/demonstration/, 'Live demonstration'], [/^\/demo/, 'Guided demonstration'], [/^\/wallet/, 'Wallet'],
]

/** Closes a popover on outside pointer-down or Escape (focus returns to its toggle). */
function useDismiss(open: boolean, close: () => void, root: React.RefObject<HTMLElement | null>, toggle: React.RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); toggle.current?.focus() } }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey) }
  }, [open, close, root, toggle])
}

function NavGroup({ group, pathname }: { group: NavGroupDef; pathname: string }) {
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === pathname // closes itself on navigation
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const panel = useId()
  useDismiss(open, () => setOpenAt(null), root, toggle)
  const active = group.match.test(pathname)
  return <div ref={root} className={`navgroup${open ? ' open' : ''}${active ? ' active' : ''}`}>
    <button ref={toggle} type="button" className="navgroup-toggle" aria-expanded={open} aria-controls={panel} onClick={() => setOpenAt(open ? null : pathname)}>
      <Icon name={group.icon} size={16} />{group.label}<Icon name="chevronDown" size={14} className="chev" />
    </button>
    <span className="navgroup-label" aria-hidden="true">{group.label}</span>
    <div id={panel} className="navgroup-panel">
      {group.note && <p className="navgroup-note">{group.note}</p>}
      {group.items.map(item => <NavLink key={item.to} to={item.to} end={item.end}><Icon name={item.icon} size={16} />{item.label}</NavLink>)}
    </div>
  </div>
}

function NetworkStatus() {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  useDismiss(open, () => setOpen(false), root, toggle)
  return <div ref={root} className="netstatus">
    <button ref={toggle} type="button" className="net-pill" aria-expanded={open} aria-controls="network-panel" onClick={() => setOpen(o => !o)} title="Midnight Preview and Cardano Preprod test networks">
      <Icon name="flask" size={14} />Testnet only<Icon name="chevronDown" size={14} className="chev" />
    </button>
    <div id="network-panel" className="net-panel" hidden={!open}>
      <p className="net-panel-title">Test networks only</p>
      <ul>
        <li><Icon name="shield" size={16} /><span><strong>Midnight Preview</strong>Authoritative procurement network: decides outcomes</span></li>
        <li><Icon name="anchor" size={16} /><span><strong>Cardano Preprod</strong>Audit anchor network: publishes evidence digests</span></li>
        <li><Icon name="database" size={16} /><span><strong>Public index (API)</strong>Indexes public data; never decides</span></li>
      </ul>
    </div>
  </div>
}

export function Layout() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const [menuAt, setMenuAt] = useState<string | null>(null)
  const menuOpen = menuAt === pathname // the mobile menu closes itself on navigation
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
    const match = titles.find(([re]) => re.test(pathname))
    document.title = match ? `${match[1]} | TenderShield` : pathname === '/' ? 'TenderShield | Private bids. Transparent decisions.' : 'TenderShield'
  }, [pathname])
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to="/"><BrandMark /><span>TenderShield<small>Private bids. Transparent decisions.</small></span><span className="sr-only"> (home)</span></Link>
          <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuAt(menuOpen ? null : pathname)}><Icon name={menuOpen ? 'xCircle' : 'list'} size={16} />{menuOpen ? 'Close menu' : 'Menu'}</button>
          <nav id="main-navigation" className={`mainnav${menuOpen ? ' open' : ''}`} aria-label="Main navigation">
            {nav.map(entry => 'items' in entry
              ? <NavGroup key={entry.id} group={entry} pathname={pathname} />
              : <NavLink key={entry.to} to={entry.to} end={entry.end}><Icon name={entry.icon} size={16} />{entry.label}</NavLink>)}
          </nav>
          <div className="topbar-status">
            <NetworkStatus />
            <ServiceStatus />
          </div>
        </div>
      </header>
      <div className="contextbar" role="note" aria-label="Data context">
        <div className="contextbar-inner">
          <details className="context-details">
            <summary>
              <span className="ctx-item"><Icon name="eye" size={14} />Public read-only data</span>
              <span className="ctx-item"><Icon name="flask" size={14} />Test networks only</span>
              <span className="ctx-item"><Icon name="key" size={14} />No sign-in</span>
              <span className="ctx-item ctx-wide"><Icon name="shield" size={14} />Midnight decides outcomes</span>
              <span className="ctx-item ctx-wide"><Icon name="anchor" size={14} />Cardano anchors evidence digests</span>
              <span className="ctx-more">Details<Icon name="chevronDown" size={14} className="chev" /></span>
            </summary>
            <div className="context-full">
              <p><strong>Public read-only data.</strong> There is no sign-in: choosing a portal does not authenticate you, and connecting a wallet does not grant procurement rights.</p>
              <p>Test networks only. Midnight decides outcomes; Cardano anchors evidence digests.</p>
            </div>
          </details>
        </div>
      </div>
      <main id="main" tabIndex={-1} ref={main} className="page"><Outlet /></main>
      <footer className="footer">
        <div className="footer-inner">
          <span className="footer-brand"><BrandMark size={20} />TenderShield · Private bids. Transparent decisions.</span>
          <span>Competition MVP on test networks. Not production software; no security certification is claimed.</span>
        </div>
      </footer>
    </>
  )
}
