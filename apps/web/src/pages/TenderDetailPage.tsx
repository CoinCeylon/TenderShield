import { useState } from 'react'
import { Link, useParams } from 'react-router'
import type { TenderDetail } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatUnixSeconds } from '../lib/format'
import { evidenceClassView, freshnessView, phaseView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { ActionsPanel, BidsPanel, EvidenceTimeline, LifecycleStepper, OutcomePanel, OutcomeText, RegistryPanel, RulesPanel } from '../components/tender'
import type { Portal } from '../lib/tender'
import { TenderOperations, VerificationPanel } from '../components/operations'
import { useVerification } from '../components/operations-model'
import { Callout, ErrorState, Hash, LoadingState, PageHeader, RecordedBanner, RoleViewChip, StatusBadge, Tabs } from '../components/ui'
import { Icon, type IconName } from '../components/icons'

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
  const tabs: { id: Tab; label: string; icon: IconName }[] = [
    { id: 'overview', label: 'Rules & registry', icon: 'file' }, { id: 'bids', label: `Bids (${d.slots.length})`, icon: 'lock' }, { id: 'outcome', label: 'Outcome', icon: 'trophy' },
    { id: 'evidence', label: `Audit evidence (${d.audit.events})`, icon: 'anchor' }, { id: 'actions', label: `Midnight actions (${d.actions.length})`, icon: 'activity' },
  ]
  return <>
    <PageHeader eyebrow={`${portalName[portal]} portal · ${phaseView[d.lifecycle.phase].label}`} title={d.label} crumbs={crumbs} icon="file"
      meta={<><StatusBadge view={evidenceClassView[d.evidenceClass]} /><StatusBadge view={freshnessView[d.audit.freshness.status]} prefix="Verification" />{portal !== 'auditor' && <RoleViewChip />}<span className="small muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>Contract <Hash value={d.contract} label="contract address" /></span></>} />
    <div className="stack">
      {d.evidenceClass === 'RECORDED_DEMONSTRATION' && <RecordedBanner scope="tender" />}
      <section className="panel" aria-label="Tender at a glance"><div className="panel-body stack">
        <dl className="facts">
          <div className="fact"><dt><Icon name="flag" size={14} />Lifecycle</dt><dd><StatusBadge view={phaseView[d.lifecycle.phase]} /></dd></div>
          <div className="fact"><dt><Icon name="lock" size={14} />Sealed bids committed</dt><dd>{d.slots.length}</dd></div>
          <div className="fact"><dt><Icon name="trophy" size={14} />Contract outcome</dt><dd><OutcomeText outcome={d.outcome} /></dd></div>
          <div className="fact"><dt><Icon name="anchor" size={14} />Audit events</dt><dd>{d.audit.events}</dd></div>
        </dl>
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

/** Role-specific operations: full on-chain publication verification, then per-operation decisions. */
function PortalActions({ portal, detail }: { portal: 'buyer' | 'supplier'; detail: TenderDetail }) {
  const verification = useVerification(detail)
  const terminal = ['AWARDED', 'NO_AWARD', 'CANCELLED'].includes(detail.lifecycle.phase)
  return <>
    <VerificationPanel report={verification.report} running={verification.running} error={verification.error} onRun={() => void verification.run()} />
    {terminal && <Callout kind="recorded">This tender is {phaseView[detail.lifecycle.phase].label.toLowerCase()} (terminal) in the public index; on-chain verification above decides which operations remain. There is no winner override.</Callout>}
    <TenderOperations detail={detail} portal={portal} report={verification.report} />
    {portal === 'supplier' && <Callout kind="trust">Prepare a bid for this tender in the <Link to={`/supplier/vault?contract=${detail.contract}`}>private vault</Link>. The opening is stored encrypted in this browser before any proof is generated; nothing private leaves the browser except to the local proof server.</Callout>}
  </>
}
