import { useState } from 'react'
import { Link, useParams } from 'react-router'
import type { TenderDetail } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatUnixSeconds } from '../lib/format'
import { publicationGate } from '../lib/gate'
import { evidenceClassView, freshnessView, phaseView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { ActionsPanel, BidsPanel, EvidenceTimeline, LifecycleStepper, OutcomePanel, RegistryPanel, RulesPanel } from '../components/tender'
import type { Portal } from '../lib/tender'
import { Badge, Callout, ErrorState, Hash, LoadingState, PageHeader, RecordedBanner, StatusBadge, Tabs } from '../components/ui'

const portalName: Record<Portal, string> = { auditor: 'Auditor', buyer: 'Buyer', supplier: 'Supplier' }
type Tab = 'overview' | 'bids' | 'outcome' | 'evidence' | 'actions'

export function TenderDetailPage({ portal }: { portal: Portal }) {
  const { contract = '' } = useParams()
  const detail = useApi(signal => api.tender(contract, signal), [contract])
  const [tab, setTab] = useState<Tab>(portal === 'auditor' ? 'overview' : 'overview')
  const crumbs = [{ label: 'Overview', to: '/' }, { label: portalName[portal], to: `/${portal}` }, { label: 'Tender' }]
  if (detail.state === 'loading') return <><PageHeader title="Tender" crumbs={crumbs} /><div className="panel"><LoadingState label="Loading tender" /></div></>
  if (detail.state === 'error') return <><PageHeader title="Tender" crumbs={crumbs} /><div className="panel"><ErrorState error={detail.error} onRetry={detail.reload} what="the tender" /></div></>
  const d = detail.data
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Rules & registry' }, { id: 'bids', label: `Bids (${d.slots.length})` }, { id: 'outcome', label: 'Outcome' },
    { id: 'evidence', label: `Audit evidence (${d.audit.events})` }, { id: 'actions', label: `Midnight actions (${d.actions.length})` },
  ]
  return <>
    <PageHeader eyebrow={`${portalName[portal]} portal · ${phaseView[d.lifecycle.phase].label}`} title={d.label} crumbs={crumbs}
      lede={<span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}><StatusBadge view={evidenceClassView[d.evidenceClass]} /><StatusBadge view={freshnessView[d.audit.freshness.status]} prefix="Verification" /><span className="small">Contract <Hash value={d.contract} label="contract address" full /></span></span>} />
    <div className="stack">
      {d.evidenceClass === 'RECORDED_DEMONSTRATION' && <RecordedBanner />}
      <section className="panel"><div className="panel-body stack">
        <LifecycleStepper phase={d.lifecycle.phase} />
        <p className="xsmall muted">{phaseView[d.lifecycle.phase].description} Latest action at Midnight block {d.lifecycle.latestActionHeight}. Submission deadline {formatUnixSeconds(d.rules.submissionEnd)}; reveal deadline {formatUnixSeconds(d.rules.revealEnd)}.</p>
      </div></section>
      {portal !== 'auditor' && <PortalActions portal={portal} detail={d} />}
      <Tabs tabs={tabs} active={tab} onChange={setTab} label="Tender sections" />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="stack">
        {tab === 'overview' && <><RulesPanel detail={d} /><RegistryPanel detail={d} /></>}
        {tab === 'bids' && <BidsPanel detail={d} />}
        {tab === 'outcome' && <OutcomePanel detail={d} />}
        {tab === 'evidence' && <EvidenceTimeline contract={d.contract} />}
        {tab === 'actions' && <ActionsPanel detail={d} />}
      </div>
    </div>
  </>
}

/** Role-specific actions. Every write control is disabled with its reason; none is simulated. */
function PortalActions({ portal, detail }: { portal: 'buyer' | 'supplier'; detail: TenderDetail }) {
  const gate = publicationGate(detail)
  const terminal = ['AWARDED', 'NO_AWARD', 'CANCELLED'].includes(detail.lifecycle.phase)
  const reason = terminal
    ? `This tender is ${phaseView[detail.lifecycle.phase].label.toLowerCase()} (terminal); no further actions exist.`
    : 'Wallet-backed transactions are not enabled in this build (see Wallet). New Preview transactions also need separate authorization.'
  const buyerActions = ['Publish (open)', 'Advance to reveal', 'Evaluate', 'Acknowledge award', 'Cancel draft']
  const supplierActions = ['Submit commitment', 'Reveal bid']
  return <section className="panel" aria-labelledby="actions-role-h">
    <div className="panel-head"><div><h2 id="actions-role-h">{portal === 'buyer' ? 'Buyer actions' : 'Supplier actions'}</h2><p>{portal === 'buyer' ? 'Restricted actions require the buyer application secret proved in-circuit; evaluation and advancement are permissionless. There is no winner override.' : 'Participation requires an enrolled supplier identity and its application secret. Recorded suppliers are not you.'}</p></div>
      <Badge tone="neutral">Read-only</Badge></div>
    <div className="panel-body stack">
      <div className="form-actions">{(portal === 'buyer' ? buyerActions : supplierActions).map(a => <button key={a} type="button" className="btn" disabled aria-describedby="action-reason">{a}</button>)}</div>
      <p id="action-reason" className="disabled-reason">{reason}</p>
      <div className="small"><strong>Preliminary publication check (action order only):</strong> <Badge tone={gate.status === 'evidence-present' ? 'neutral' : 'critical'}>{gate.status === 'evidence-present' ? 'Order consistent — not a verification' : 'Missing evidence — refuse'}</Badge>
        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{gate.checks.map(c => <li key={c.label}>{c.ok ? 'Yes' : 'No'} — {c.label}</li>)}</ul>
        <p className="xsmall muted" style={{ marginTop: 4 }}>{gate.summary}</p></div>
      {portal === 'supplier' && <Callout kind="trust">To practise bid preparation against this tender's public rules, use the <Link to={`/supplier/vault?contract=${detail.contract}`}>private vault</Link>. Preparing a bid stores it encrypted in this browser only; it does not create an accepted blockchain commitment.</Callout>}
    </div>
  </section>
}
