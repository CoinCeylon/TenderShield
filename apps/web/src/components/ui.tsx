import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { ApiError } from '../lib/api'
import { abbreviateHash, formatCents } from '../lib/format'
import type { StatusView, Tone } from '../lib/status'

export function Badge({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return <span className={`badge tone-${tone}`} title={title}>{children}</span>
}

/** Status badge: text label always present (never colour alone), with the explanation as a tooltip. */
export function StatusBadge({ view, prefix }: { view: StatusView; prefix?: string }) {
  return <Badge tone={view.tone} title={view.description}>{prefix ? `${prefix}: ` : ''}{view.label}</Badge>
}

export function Money({ cents }: { cents: string | bigint | null }) {
  if (cents === null) return <span className="muted">Not revealed</span>
  return <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{formatCents(cents)}</span>
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setState('copied') } catch { setState('failed') }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 1600)
  }
  return <>
    <button type="button" className="icon-btn" onClick={() => void copy()} aria-label={`Copy ${label}`} title={`Copy ${label}`}>
      {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
    </button>
    <span className="sr-only" role="status">{state === 'copied' ? `${label} copied` : state === 'failed' ? 'Copy failed' : ''}</span>
  </>
}

/** A hash abbreviated visually only; the full value is in the title, the copy control and assistive text. */
export function Hash({ value, label = 'hash', full = false, href }: { value: string; label?: string; full?: boolean; href?: string }) {
  const text = full ? value : abbreviateHash(value)
  const code = <code title={value} aria-label={`${label} ${value}`}>{text}</code>
  return <span className={`hash${full ? ' full' : ''}`} data-full={value}>
    {href ? <a href={href} target="_blank" rel="noopener noreferrer" title={`Open ${label} in explorer (new tab)`}>{code}</a> : code}
    <CopyButton value={value} label={label} />
  </span>
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return <div className="stat"><dt>{label}</dt><dd>{value}</dd>{note && <dd className="note">{note}</dd>}</div>
}

export function Callout({ kind = 'trust', title, children }: { kind?: 'recorded' | 'warning' | 'critical' | 'positive' | 'trust'; title?: string; children: ReactNode }) {
  return <div className={`callout ${kind}`} role={kind === 'critical' ? 'alert' : undefined}>{title && <strong>{title} </strong>}{children}</div>
}

export function RecordedBanner() {
  return <Callout kind="recorded" title="Recorded demonstration evidence.">
    Tenders marked as recorded demonstration were created on 2026-12-07 on Midnight Preview and anchored on Cardano Preprod (test networks) by the project's disposable test identities. They are read from the public index; none was created by this browser or any connected wallet, and none belongs to you.
  </Callout>
}

export interface Crumb { label: string; to?: string }
export function PageHeader({ eyebrow, title, lede, crumbs, actions }: { eyebrow?: string; title: string; lede?: ReactNode; crumbs?: Crumb[]; actions?: ReactNode }) {
  return <>
    {crumbs && crumbs.length > 0 && <nav className="breadcrumbs" aria-label="Breadcrumb"><ol>{crumbs.map((c, i) => <li key={i}>{c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}</li>)}</ol></nav>}
    <div className="page-header">
      <div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{lede && <p className="lede">{lede}</p>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  </>
}

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  return <div className="state" role="status" aria-live="polite"><span className="sr-only">{label}…</span>
    <div style={{ width: 'min(420px, 100%)', display: 'grid', gap: 10 }} aria-hidden="true"><div className="skeleton" /><div className="skeleton" style={{ width: '80%' }} /><div className="skeleton" style={{ width: '60%' }} /></div>
    <p className="small" aria-hidden="true">{label}…</p>
  </div>
}

export function ErrorState({ error, onRetry, what = 'this data' }: { error: ApiError; onRetry?: () => void; what?: string }) {
  const title = error.kind === 'network' ? 'API unavailable'
    : error.kind === 'invalid-response' ? 'Response rejected'
      : error.status === 404 ? 'Not found in the public index'
        : error.status === 503 ? 'Index unavailable'
          : error.status === 400 ? 'Invalid request'
            : `Could not load ${what}`
  return <div className="state" role="alert">
    <h3>{title}</h3>
    <p>{error.message}</p>
    <p className="xsmall">{[error.status && `HTTP ${error.status}`, error.code, error.requestId && `request ${error.requestId}`].filter(Boolean).join(' · ')}</p>
    <p className="xsmall">Nothing is shown in place of the missing data; no result is assumed.</p>
    {onRetry && <button type="button" className="btn small" onClick={onRetry}>Try again</button>}
  </div>
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="state"><h3>{title}</h3>{children && <p>{children}</p>}</div>
}

export function Pagination({ page, onChange, label }: { page: { limit: number; offset: number; total: number }; onChange: (offset: number) => void; label: string }) {
  const from = page.total === 0 ? 0 : page.offset + 1
  const to = Math.min(page.offset + page.limit, page.total)
  if (page.total <= page.limit && page.offset === 0) return <p className="xsmall muted" style={{ padding: '10px 14px' }}>Showing all {page.total} {label}</p>
  return <nav className="form-actions" aria-label={`${label} pages`} style={{ padding: '10px 14px', justifyContent: 'space-between' }}>
    <span className="small muted">Showing {from}–{to} of {page.total} {label}</span>
    <span className="form-actions">
      <button type="button" className="btn small" disabled={page.offset === 0} onClick={() => onChange(Math.max(0, page.offset - page.limit))}>Previous</button>
      <button type="button" className="btn small" disabled={page.offset + page.limit >= page.total} onClick={() => onChange(page.offset + page.limit)}>Next</button>
    </span>
  </nav>
}

export function Tabs<T extends string>({ tabs, active, onChange, label }: { tabs: { id: T; label: string }[]; active: T; onChange: (id: T) => void; label: string }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const next = tabs[(i + d + tabs.length) % tabs.length]!
    onChange(next.id)
    refs.current[next.id]?.focus()
  }
  return <div className="tabs" role="tablist" aria-label={label}>
    {tabs.map((t, i) => <button key={t.id} ref={el => { refs.current[t.id] = el }} type="button" role="tab" id={`tab-${t.id}`} aria-controls={`panel-${t.id}`} aria-selected={active === t.id} tabIndex={active === t.id ? 0 : -1} onClick={() => onChange(t.id)} onKeyDown={e => onKey(e, i)}>{t.label}</button>)}
  </div>
}

function CopyIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
}
function CheckIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
}

/** Original TenderShield mark: a shield outline with a sealed (horizontal) bar and check. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path d="M16 2.5 4.5 6.8v8.4c0 7 4.8 12.4 11.5 14.3 6.7-1.9 11.5-7.3 11.5-14.3V6.8L16 2.5Z" fill="#0d9488" />
    <path d="M16 5.4 7.3 8.6v6.6c0 5.4 3.6 9.6 8.7 11.3V5.4Z" fill="#0f766e" />
    <path d="M10.5 15.6l3.7 3.7 7.3-7.6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}
