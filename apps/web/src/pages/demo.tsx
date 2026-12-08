import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { MidnightTxEvidence, TenderDetail, TenderSummary } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatUnixSeconds, formatUtc } from '../lib/format'
import { compareWithReference, phaseView, verdictView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { supplierLabel, tenderPath } from '../lib/tender'
import { Badge, Callout, ErrorState, Hash, LoadingState, Money, PageHeader, StatusBadge } from '../components/ui'

const STEPS = ['Tender publication', 'Private bid commitments', 'Submission deadline', 'Reveal', 'Eligibility validation', 'Deterministic evaluation', 'Award', 'Cardano audit anchoring'] as const

export function DemoPage() {
  const list = useApi(signal => api.tenders({ limit: 50 }, signal), [])
  const [scenario, setScenario] = useState('primary')
  const [step, setStep] = useState(0)
  const items: TenderSummary[] = list.state === 'ready' ? list.data.items.filter(t => t.evidenceClass === 'RECORDED_DEMONSTRATION') : []
  const chosen = items.find(t => t.scenario === scenario) ?? items[0]
  return <>
    <PageHeader eyebrow="Recorded demonstration" title="Guided demonstration" lede="A step-by-step walk through a real tender recorded on Midnight Preview and anchored on Cardano Preprod. Every value is read from the public index; nothing is simulated or re-executed." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Guided demonstration' }]} />
    <div className="stack">
      <Callout kind="recorded" title="Recorded evidence, not a live run.">These transactions were created on 2026-12-07 by the project's disposable test identities. They were not initiated by this browser or any connected wallet. Live transaction preparation is a separate, currently disabled capability (see Wallet).</Callout>
      {list.state === 'loading' && <div className="panel"><LoadingState label="Loading recorded tenders" /></div>}
      {list.state === 'error' && <div className="panel"><ErrorState error={list.error} onRetry={list.reload} what="recorded tenders" /></div>}
      {list.state === 'ready' && !chosen && <div className="panel state"><h3>No recorded tenders indexed</h3><p>Run <code>pnpm index:setup</code> to import the recorded evidence.</p></div>}
      {chosen && <div className="demo-layout">
        <aside className="stack">
          <div className="field"><label htmlFor="scenario">Scenario</label><select id="scenario" value={chosen.scenario} onChange={e => { setScenario(e.target.value); setStep(0) }}>{items.map(t => <option key={t.contract} value={t.scenario}>{t.scenario} — {phaseView[t.lifecycle.phase].label}, {t.lifecycle.acceptedBids} bids</option>)}</select></div>
          <nav aria-label="Demonstration steps"><ol className="demo-steps">{STEPS.map((s, i) => <li key={s}><button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}><span className="n">{i + 1}.</span>{s}</button></li>)}</ol></nav>
        </aside>
        <DemoStep contract={chosen.contract} step={step} setStep={setStep} />
      </div>}
    </div>
  </>
}

function DemoStep({ contract, step, setStep }: { contract: string; step: number; setStep: (n: number) => void }) {
  const detail = useApi(signal => api.tender(contract, signal), [contract])
  const verification = useApi(signal => api.verification(contract, { limit: 100 }, signal), [contract])
  if (detail.state === 'loading') return <div className="panel"><LoadingState label="Loading tender evidence" /></div>
  if (detail.state === 'error') return <div className="panel"><ErrorState error={detail.error} onRetry={detail.reload} what="the tender" /></div>
  const d = detail.data
  const ops = (...names: MidnightTxEvidence['operation'][]) => d.actions.filter(a => names.includes(a.operation)).sort((a, b) => a.sequence - b.sequence)
  const body: ReactNode[] = [
    <>
      <p>The buyer deployed the contract with immutable rules and a frozen supplier registry, revoked its maintenance authority, then published (opened) the tender.</p>
      <dl className="kv small"><dt>Budget ceiling</dt><dd><Money cents={d.rules.budgetCents} /></dd><dt>Minimum experience / warranty</dt><dd>{d.rules.minExperience} / {d.rules.minWarranty} years</dd><dt>Approved suppliers</dt><dd>{d.registry.length}</dd><dt>Rules digest</dt><dd><Hash value={d.rules.rulesDigest} label="rules digest" /></dd></dl>
      <ActionList actions={ops('ContractDeploy', 'ContractUpdate', 'publish')} />
    </>,
    <>
      <p>Each supplier committed a salted hash of its bid (amount, experience and warranty claims, nonce) to Midnight. Only the commitment and the authoritative submission index became public.</p>
      {d.slots.length === 0 ? <p className="muted">No supplier committed a bid in this scenario.</p> : <div className="table-wrap"><table className="data"><caption className="sr-only">Commitments</caption><thead><tr><th scope="col" className="num">Index</th><th scope="col">Supplier (registry label)</th><th scope="col">Commitment</th></tr></thead><tbody>{d.slots.map(s => <tr key={s.index}><td className="num">#{s.index}</td><td>{supplierLabel(d.registry, s.supplier) ?? <Hash value={s.supplier} label="supplier" />}</td><td><Hash value={s.commitment} label="commitment" /></td></tr>)}</tbody></table></div>}
      <ActionList actions={ops('submit')} />
    </>,
    <>
      <p>Submissions are accepted only while ledger time is before the submission deadline (Unix {d.rules.submissionEnd}, {formatUnixSeconds(d.rules.submissionEnd)}). After it, the tender moves to reveal.</p>
      <p className="small muted">No separate advance transaction was recorded here: per the contract rules, the first reveal (or evaluation) at or after the deadline moves OPEN → REVEAL atomically. Deadline enforcement is by approximate ledger time; exact UTC-boundary behaviour is not advertised (EX-02).</p>
    </>,
    <>
      <p>Between the deadlines, suppliers opened their original commitments. The approved MVP rule makes a valid amount public as soon as its reveal is accepted.</p>
      {d.slots.length === 0 ? <p className="muted">Nothing to reveal.</p> : <div className="table-wrap"><table className="data"><caption className="sr-only">Reveals</caption><thead><tr><th scope="col" className="num">Index</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr></thead><tbody>{d.slots.map(s => <tr key={s.index}><td className="num">#{s.index}</td><td>{s.revealed ? <Badge tone="info">Revealed</Badge> : <Badge tone="neutral">Not revealed</Badge>}</td><td className="num">{s.revealed ? <Money cents={s.amountCents} /> : <span className="muted">Private</span>}</td></tr>)}</tbody></table></div>}
      <ActionList actions={ops('reveal')} />
    </>,
    <>
      <p>At reveal, the contract recomputed each commitment and checked the private claims in-circuit: the amount within the budget, experience and warranty at or above the minima and within the supplier's approved ceilings. An invalid opening changes no state.</p>
      <p>{d.slots.filter(s => s.revealed).length} of {d.slots.length} committed bids were revealed and accepted. {d.slots.some(s => !s.revealed) ? 'Unrevealed bids are excluded from evaluation; their amounts and claims stay private.' : ''}</p>
      <p className="small muted">Registry ceilings are public approved maxima, not the suppliers' actual claims, which remain private.</p>
    </>,
    <EvaluationStep d={d} actions={ops('evaluate')} />,
    <>
      <p>{d.lifecycle.phase === 'AWARDED' ? 'The buyer acknowledged the contract-selected winner. The award must match the stored result exactly; there is no override.' : d.lifecycle.phase === 'NO_AWARD' ? 'With no eligible revealed bid, the tender closed with no award (a permissionless action).' : `Current phase: ${phaseView[d.lifecycle.phase].label}.`}</p>
      <p><StatusBadge view={phaseView[d.lifecycle.phase]} /></p>
      <ActionList actions={ops('award', 'noAward')} />
    </>,
    <>
      <p>Each public event's canonical payload digest was anchored in Cardano Preprod transaction metadata (label 65536). Anchors prove publication of the digests, not Midnight proof verification (EX-01).</p>
      {verification.state === 'loading' && <LoadingState label="Loading anchors" />}
      {verification.state === 'error' && <ErrorState error={verification.error} onRetry={verification.reload} what="verification" />}
      {verification.state === 'ready' && <>
        <p className="small muted">Last completed verification: {formatUtc(verification.data.freshness.lastSuccessfulAt)} ({verification.data.freshness.lastSuccessfulKind?.toLowerCase() ?? 'none'}). Depth is observed, not absolute finality.</p>
        <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Audit anchors</caption><thead><tr><th scope="col">Event</th><th scope="col">Verdict</th><th scope="col">Cardano anchor</th><th scope="col" className="num">Observed depth</th></tr></thead>
          <tbody>{verification.data.items.map(v => <tr key={v.key}><td data-label="Event">{v.event}</td><td data-label="Verdict"><StatusBadge view={verdictView[v.verdict]} /></td><td data-label="Cardano anchor">{v.anchors[0] ? <Hash value={v.anchors[0].tx} label="anchor transaction" href={v.anchors[0].explorerUrl} /> : <span className="muted">None</span>}</td><td data-label="Observed depth" className="num">{v.anchors[0]?.observedDepth ?? '—'}</td></tr>)}</tbody></table></div>
      </>}
      <p><Link to={tenderPath('auditor', d.contract)}>Inspect the full audit evidence in the Auditor portal</Link></p>
    </>,
  ]
  return <section className="panel" aria-labelledby="step-h">
    <div className="panel-head"><div><p className="xsmall muted">Step {step + 1} of {STEPS.length} · {d.label}</p><h2 id="step-h">{STEPS[step]}</h2></div><Badge tone="info">Recorded</Badge></div>
    <div className="panel-body stack" aria-live="polite">{body[step]}</div>
    <div className="panel-body form-actions" style={{ borderTop: '1px solid var(--line)', justifyContent: 'space-between' }}>
      <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Previous step</button>
      <button type="button" className="btn primary" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>Next step</button>
    </div>
  </section>
}

function EvaluationStep({ d, actions }: { d: TenderDetail; actions: MidnightTxEvidence[] }) {
  const cmp = compareWithReference(d)
  const o = d.outcome.outcome
  return <>
    <p>The contract scanned all 16 slots and stored the lowest eligible revealed amount, with the earliest submission index breaking ties. This browser re-ran the shared reference evaluator over the public revealed amounts.</p>
    <div className="grid-2">
      <div className="stat"><dt>Contract outcome (authoritative)</dt><dd style={{ fontSize: '1.1rem' }}>{!o ? 'Not evaluated' : o.present ? <>Bid #{o.index} · <Money cents={o.amountCents} /></> : 'No eligible revealed bid'}</dd>{o?.present && <div className="note">{supplierLabel(d.registry, o.supplier) ?? ''}</div>}</div>
      <div className="stat"><dt>Browser reference (informational)</dt><dd style={{ fontSize: '1.1rem' }}>{!cmp.reference ? '—' : cmp.reference.present ? <>Bid #{cmp.reference.index} · <Money cents={cmp.reference.amountCents} /></> : 'No winner'}</dd><div className="note"><Badge tone={cmp.agreement === 'agree' ? 'positive' : cmp.agreement === 'mismatch' ? 'critical' : 'neutral'}>{cmp.agreement === 'agree' ? 'Agreement' : cmp.agreement === 'mismatch' ? 'Mismatch' : 'Not evaluated'}</Badge></div></div>
    </div>
    <ActionList actions={actions} />
  </>
}

function ActionList({ actions }: { actions: MidnightTxEvidence[] }) {
  if (actions.length === 0) return <p className="small muted">No matching Midnight action in this scenario.</p>
  return <div><p className="xsmall muted">Recorded Midnight Preview transactions ({actions.length}):</p><ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{actions.map(a => <li key={`${a.tx}-${a.actionPosition}`}><code>{a.operation}</code> · <Hash value={a.tx} label={`${a.operation} transaction`} /> · block {a.blockHeight}</li>)}</ul></div>
}
