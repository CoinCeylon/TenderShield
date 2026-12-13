import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { MidnightTxEvidence, TenderSummary } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatUnixSeconds, formatUtc } from '../lib/format'
import { freshnessView, notYetVerifiedView, phaseView, verdictDisplay } from '../lib/status'
import { useApi } from '../lib/useApi'
import { supplierLabel, tenderPath } from '../lib/tender'
import { Icon, type IconName } from '../components/icons'
import { ContractOutcomeCard, ReferenceCheckCard } from '../components/tender'
import { Badge, Callout, Disclosure, ErrorState, Hash, LoadingState, Money, PageHeader, StatusBadge } from '../components/ui'

const STEPS = ['Tender publication', 'Private bid commitments', 'Submission deadline', 'Reveal', 'Eligibility validation', 'Deterministic evaluation', 'Award', 'Cardano audit anchoring'] as const
const ICONS: IconName[] = ['file', 'lock', 'clock', 'eye', 'checkCircle', 'scale', 'trophy', 'anchor']

export function DemoPage() {
  const list = useApi(signal => api.tenders({ limit: 50 }, signal), [])
  const [scenario, setScenario] = useState('primary')
  const [step, setStep] = useState(0)
  const items: TenderSummary[] = list.state === 'ready' ? list.data.items.filter(t => t.evidenceClass === 'RECORDED_DEMONSTRATION') : []
  const chosen = items.find(t => t.scenario === scenario) ?? items[0]
  return <>
    <PageHeader eyebrow="Recorded demonstration" title="Guided demonstration" icon="play" crumbs={[{ label: 'Overview', to: '/' }, { label: 'Guided demonstration' }]}
      lede="Follow one tender from publication to audit. It was executed on the Midnight Preview test network by the project's synthetic test identities and anchored on Cardano Preprod. Every value is read from the public index; nothing is simulated or re-executed here." />
    <div className="stack">
      <Callout kind="recorded" title="Recorded testnet demonstration." moreLabel="Details" more={<p>Recorded evidence, not a live run. These transactions were created on 2026-12-07 by the project's disposable test identities. They were not initiated by this browser or any connected wallet. Live transaction preparation is a separate, currently disabled capability (see Wallet).</p>}>
        Historical evidence · 7 Dec 2026 · Not a live run.
      </Callout>
      {list.state === 'loading' && <div className="panel"><LoadingState label="Loading recorded tenders" /></div>}
      {list.state === 'error' && <div className="panel"><ErrorState error={list.error} onRetry={list.reload} what="recorded tenders" /></div>}
      {list.state === 'ready' && !chosen && <div className="panel state"><h3>No recorded tenders indexed</h3><p>Run <code>pnpm index:setup</code> to import the recorded evidence.</p></div>}
      {chosen && <>
        <div className="demo-toolbar">
          <div className="field"><label htmlFor="scenario">Scenario</label><select id="scenario" value={chosen.scenario} onChange={e => { setScenario(e.target.value); setStep(0) }}>{items.map(t => <option key={t.contract} value={t.scenario}>{t.scenario} — {phaseView[t.lifecycle.phase].label}, {t.lifecycle.acceptedBids} bids</option>)}</select></div>
          <div style={{ flex: '1 1 260px', display: 'grid', gap: 6 }}>
            <p className="small muted" aria-hidden="true">Step {step + 1} of {STEPS.length}</p>
            <div className="demo-progress" aria-hidden="true"><span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
          </div>
        </div>
        <nav aria-label="Demonstration steps"><ol className="demo-steps">{STEPS.map((s, i) => <li key={s} className={i < step ? 'seen' : undefined}><button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}><span className="n" aria-hidden="true">{i < step ? <Icon name="check" size={14} /> : i + 1}</span><span><span className="sr-only">{i + 1}. </span>{s}</span></button></li>)}</ol></nav>
        <DemoStep contract={chosen.contract} step={step} setStep={setStep} />
      </>}
    </div>
  </>
}

function DemoStep({ contract, step, setStep }: { contract: string; step: number; setStep: (n: number) => void }) {
  const detail = useApi(signal => api.tender(contract, signal), [contract])
  const verification = useApi(signal => api.verification(contract, { limit: 100 }, signal), [contract])
  const card = useRef<HTMLElement>(null)
  // After Previous/Next from the bottom of a long step, bring the new step's heading back into view.
  useEffect(() => {
    const top = card.current?.getBoundingClientRect().top
    if (top !== undefined && top < 0) card.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [step])
  if (detail.state === 'loading') return <div className="panel"><LoadingState label="Loading tender evidence" /></div>
  if (detail.state === 'error') return <div className="panel"><ErrorState error={detail.error} onRetry={detail.reload} what="the tender" /></div>
  const d = detail.data
  const ops = (...names: MidnightTxEvidence['operation'][]) => d.actions.filter(a => names.includes(a.operation)).sort((a, b) => a.sequence - b.sequence)
  const revealed = d.slots.filter(s => s.revealed).length
  const phase = d.lifecycle.phase
  const steps: { summary: ReactNode; body: ReactNode }[] = [
    {
      summary: 'The buyer deployed the contract with immutable rules and a frozen supplier registry, revoked its maintenance authority, then published (opened) the tender.',
      body: <>
        <dl className="facts">
          <Fact icon="scale" label="Budget ceiling"><Money cents={d.rules.budgetCents} /></Fact>
          <Fact icon="clock" label="Minimum experience / warranty">{d.rules.minExperience} / {d.rules.minWarranty} years</Fact>
          <Fact icon="users" label="Approved suppliers">{d.registry.length}</Fact>
          <Fact icon="lock" label="Rules after publication">Immutable</Fact>
        </dl>
        <Evidence actions={ops('ContractDeploy', 'ContractUpdate', 'publish')}><dl className="kv small"><dt>Rules digest</dt><dd><Hash value={d.rules.rulesDigest} label="rules digest" /></dd></dl></Evidence>
      </>,
    },
    {
      summary: 'Each supplier committed a salted hash of its bid (amount, experience and warranty claims, nonce) to Midnight. Only the commitment and the authoritative submission index became public.',
      body: <>
        {d.slots.length === 0 ? <p className="muted">No supplier committed a bid in this scenario.</p> : <div className="table-wrap"><table className="data"><caption className="sr-only">Commitments</caption><thead><tr><th scope="col" className="num">Index</th><th scope="col">Supplier (registry label)</th><th scope="col">Commitment</th></tr></thead><tbody>{d.slots.map(s => <tr key={s.index}><td className="num">#{s.index}</td><td>{supplierLabel(d.registry, s.supplier) ?? <Hash value={s.supplier} label="supplier" />}</td><td><Badge tone="neutral">Sealed</Badge> <Hash value={s.commitment} label="commitment" /></td></tr>)}</tbody></table></div>}
        <Evidence actions={ops('submit')} />
      </>,
    },
    {
      summary: <>Bids were accepted only while ledger time was before the submission deadline ({formatUnixSeconds(d.rules.submissionEnd)}). After it, the tender moves to reveal.</>,
      body: <>
        <dl className="facts">
          <Fact icon="clock" label="Submission deadline">{formatUnixSeconds(d.rules.submissionEnd)}</Fact>
          <Fact icon="hash" label="Unix time">{d.rules.submissionEnd}</Fact>
          <Fact icon="lock" label="Sealed bids received">{d.slots.length}</Fact>
        </dl>
        <p className="small muted">Deadline enforcement is by approximate ledger time; exact UTC-boundary behaviour is not advertised (EX-02).</p>
        <Disclosure summary="Technical note" icon="info"><p className="small">No separate advance transaction was recorded here: per the contract rules, the first reveal (or evaluation) at or after the deadline moves OPEN → REVEAL atomically. Deadline enforcement is by approximate ledger time; exact UTC-boundary behaviour is not advertised (EX-02).</p></Disclosure>
      </>,
    },
    {
      summary: 'Between the deadlines, suppliers opened their original commitments. The approved MVP rule makes a valid amount public as soon as its reveal is accepted.',
      body: <>
        {d.slots.length === 0 ? <p className="muted">Nothing to reveal.</p> : <div className="table-wrap"><table className="data"><caption className="sr-only">Reveals</caption><thead><tr><th scope="col" className="num">Index</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr></thead><tbody>{d.slots.map(s => <tr key={s.index}><td className="num">#{s.index}</td><td>{s.revealed ? <Badge tone="info">Revealed</Badge> : <Badge tone="neutral">Not revealed</Badge>}</td><td className="num">{s.revealed ? <Money cents={s.amountCents} /> : <span className="muted">Private</span>}</td></tr>)}</tbody></table></div>}
        <Evidence actions={ops('reveal')} />
      </>,
    },
    {
      summary: 'At reveal, the contract recomputed each commitment and checked the private claims in-circuit. An invalid opening changes no state.',
      body: <>
        <ul className="trust-list">
          <li><span className="ti"><Icon name="check" size={16} /></span><span><strong>Commitment matches</strong>The opening reproduces the sealed commitment exactly.</span></li>
          <li><span className="ti"><Icon name="scale" size={16} /></span><span><strong>Amount within the budget</strong>Checked against the immutable budget ceiling.</span></li>
          <li><span className="ti"><Icon name="shield" size={16} /></span><span><strong>Experience and warranty qualify</strong>At or above the minima and within the supplier's approved ceilings.</span></li>
        </ul>
        <dl className="facts">
          <Fact icon="eye" label="Revealed and accepted">{revealed} of {d.slots.length}</Fact>
          <Fact icon="lock" label="Unrevealed (excluded, stay private)">{d.slots.length - revealed}</Fact>
        </dl>
        {d.slots.some(s => !s.revealed) && <p className="small">Unrevealed bids are excluded from evaluation; their amounts and claims stay private.</p>}
        <p className="small muted">Registry ceilings are public approved maxima, not the suppliers' actual claims, which remain private.</p>
      </>,
    },
    {
      summary: 'The contract scanned all 16 slots and stored the lowest eligible revealed amount, with the earliest submission index breaking ties. This browser re-ran the shared reference evaluator over the public revealed amounts.',
      body: <>
        <div className="outcome-grid"><ContractOutcomeCard detail={d} /><ReferenceCheckCard detail={d} /></div>
        <Evidence actions={ops('evaluate')} />
      </>,
    },
    {
      summary: phase === 'AWARDED' ? 'The buyer acknowledged the contract-selected winner. The award must match the stored result exactly; there is no override.' : phase === 'NO_AWARD' ? 'With no eligible revealed bid, the tender closed with no award (a permissionless action).' : `Current phase: ${phaseView[phase].label}.`,
      body: <>
        <ContractOutcomeCard detail={d} />
        <Evidence actions={ops('award', 'noAward')} />
      </>,
    },
    {
      summary: "Each public event's canonical payload digest was anchored in Cardano Preprod transaction metadata (label 65536).",
      body: <>
        <Callout kind="trust" title="What an anchor proves.">Anchors prove publication of the digests, not Midnight proof verification (EX-01).</Callout>
        {verification.state === 'loading' && <LoadingState label="Loading anchors" />}
        {verification.state === 'error' && <ErrorState error={verification.error} onRetry={verification.reload} what="verification" />}
        {verification.state === 'ready' && <>
          <dl className="facts">
            <Fact icon="anchor" label="Audit events">{verification.data.items.length}</Fact>
            <Fact icon="activity" label="Evidence freshness"><StatusBadge view={freshnessView[verification.data.freshness.status]} /></Fact>
            <Fact icon="clock" label="Last completed verification">{formatUtc(verification.data.freshness.lastSuccessfulAt)} ({verification.data.freshness.lastSuccessfulKind?.toLowerCase() ?? 'none'})</Fact>
          </dl>
          <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Audit anchors</caption><thead><tr><th scope="col">Event</th><th scope="col">Verdict</th><th scope="col">Cardano anchor</th><th scope="col" className="num">Observed depth</th></tr></thead>
            <tbody>{verification.data.items.map(v => <tr key={v.key}><td data-label="Event">{v.event}</td><td data-label="Verdict">{v.covered === false ? <StatusBadge view={notYetVerifiedView} /> : <StatusBadge {...verdictDisplay(v.verdict, verification.data.freshness.status)} />}</td><td data-label="Cardano anchor">{v.anchors[0] ? <Hash value={v.anchors[0].tx} label="anchor transaction" href={v.anchors[0].explorerUrl} /> : <span className="muted">None</span>}</td><td data-label="Observed depth" className="num">{v.anchors[0]?.observedDepth ?? '—'}</td></tr>)}</tbody></table></div>
          <p className="small muted">Depth is observed through a provider at a point in time, not absolute finality.</p>
        </>}
        <p><Link className="btn" to={tenderPath('auditor', d.contract)}><Icon name="search" size={16} />Inspect the full audit evidence in the Auditor portal</Link></p>
      </>,
    },
  ]
  const current = steps[step]!
  return <section ref={card} className="panel step-card" aria-labelledby="step-h">
    <div className="step-head" key={`h${step}`}>
      <span className="step-icon"><Icon name={ICONS[step]!} size={24} /></span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <p className="step-kicker">Step {step + 1} of {STEPS.length} · {d.label}</p>
        <h2 id="step-h">{STEPS[step]}</h2>
        <p className="step-summary">{current.summary}</p>
      </div>
      <Badge tone="info">Recorded</Badge>
    </div>
    <div className="step-body" aria-live="polite" key={`b${step}`}>{current.body}</div>
    <div className="step-nav">
      <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}><Icon name="arrowLeft" size={16} />Previous step</button>
      <button type="button" className="btn primary" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>Next step<Icon name="arrowRight" size={16} /></button>
    </div>
  </section>
}

function Fact({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return <div className="fact"><dt><Icon name={icon} size={14} />{label}</dt><dd>{children}</dd></div>
}

/** Recorded Midnight transactions for a step, kept one click away. */
function Evidence({ actions, children }: { actions: MidnightTxEvidence[]; children?: ReactNode }) {
  return <details className="disclosure inline">
    <summary><Icon name="activity" size={16} className="disclosure-icon" /><span className="disclosure-title">On-chain evidence</span><span className="disclosure-hint">{actions.length === 0 ? 'No matching Midnight action' : `${actions.length} Midnight Preview transaction${actions.length === 1 ? '' : 's'}`}</span><Icon name="chevronDown" size={16} className="disclosure-chevron" /></summary>
    <div className="disclosure-body">
      {children}
      {actions.length === 0 ? <p className="small muted">No matching Midnight action in this scenario.</p>
        : <div><p className="xsmall muted">Recorded Midnight Preview transactions ({actions.length}):</p><ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{actions.map(a => <li key={`${a.tx}-${a.actionPosition}`}><code>{a.operation}</code> · <Hash value={a.tx} label={`${a.operation} transaction`} /> · block {a.blockHeight}</li>)}</ul></div>}
    </div>
  </details>
}
