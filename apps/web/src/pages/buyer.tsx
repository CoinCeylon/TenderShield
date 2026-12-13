import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { emptyRegistryEntry, loadDrafts, saveDrafts, validateDraft, type DraftInput, type SavedDraft } from '../lib/draft'
import { formatCents, formatUnixSeconds } from '../lib/format'
import { phaseView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { TenderTable } from '../components/tender'
import { Badge, Callout, ErrorState, LoadingState, PageHeader, RecordedBanner, RoleViewChip, Stat } from '../components/ui'
import { Icon } from '../components/icons'
import { BuyerDeploymentPanel, VaultGate } from '../components/workflow'

export function BuyerHome() {
  const tenders = useApi(signal => api.tenders({ limit: 50 }, signal), [])
  const items = tenders.state === 'ready' ? tenders.data.items : []
  const drafts = useMemo(() => loadDrafts(), [])
  return <>
    <PageHeader eyebrow="Buyer portal" title="Buyer workspace" icon="building" meta={<RoleViewChip />} lede="Review tenders, their immutable rules and contract-computed outcomes, and prepare new tender drafts locally." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Buyer' }]}
      actions={<Link className="btn primary" to="/buyer/drafts/new"><Icon name="pencil" size={16} />Prepare a tender draft</Link>} />
    <div className="stack">
      <Callout kind="trust" title="Read-only public view." more={<p>Recorded tenders belong to the 2026-12-07 demonstration buyer identity, not to you. Buyer actions need the buyer's application secret proved in-circuit; connecting a wallet does not grant them.</p>}>Recorded tenders belong to the demonstration buyer, not to you. Connecting a wallet does not grant buyer actions.</Callout>
      <dl className="grid-4" style={{ margin: 0 }}>
        <Stat icon="file" label="Tenders in the index" value={tenders.state === 'ready' ? tenders.data.page.total : '…'} />
        <Stat icon="trophy" label="Awarded" value={tenders.state === 'ready' ? items.filter(t => t.lifecycle.phase === 'AWARDED').length : '…'} note="Buyer acknowledged the contract result" />
        <Stat icon="xCircle" label="No award" value={tenders.state === 'ready' ? items.filter(t => t.lifecycle.phase === 'NO_AWARD').length : '…'} note="No eligible revealed bid" />
        <Stat icon="pencil" label="Local drafts" value={drafts.length} note="Stored only in this browser; not deployed" />
      </dl>
      <RecordedBanner />
      <section className="panel" aria-labelledby="buyer-list-h">
        <div className="panel-head"><h2 id="buyer-list-h">Tenders</h2></div>
        {tenders.state === 'loading' && <LoadingState label="Loading tenders" />}
        {tenders.state === 'error' && <ErrorState error={tenders.error} onRetry={tenders.reload} what="tenders" />}
        {tenders.state === 'ready' && <TenderTable items={items} portal="buyer" caption="Tenders (buyer view)" />}
      </section>
      <DraftList />
    </div>
  </>
}

function DraftList() {
  const [drafts, setDrafts] = useState<SavedDraft[]>(() => loadDrafts())
  if (drafts.length === 0) return null
  const discard = (id: string) => { const next = drafts.filter(d => d.id !== id); saveDrafts(next); setDrafts(next) }
  return <section className="panel" aria-labelledby="drafts-h">
    <div className="panel-head"><div><h2 id="drafts-h">Local drafts</h2><p>Public configuration saved in this browser's local storage. Nothing here is deployed.</p></div></div>
    <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Local tender drafts</caption>
      <thead><tr><th scope="col">Title</th><th scope="col">Budget</th><th scope="col">Saved</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{drafts.map(d => <tr key={d.id}><td data-label="Title" className="cell-title">{d.input.title}</td><td data-label="Budget">{d.input.budget ? `LKR ${d.input.budget}` : '—'}</td><td data-label="Saved">{new Date(d.savedAt).toUTCString()}</td><td data-label="Status"><Badge tone="neutral">Local draft · not deployed</Badge></td>
        <td data-label="Actions"><button type="button" className="btn small danger" onClick={() => discard(d.id)}>Discard local draft</button></td></tr>)}</tbody></table></div>
  </section>
}

function toUnix(local: string): string { const t = new Date(local).getTime(); return Number.isNaN(t) ? '' : String(Math.floor(t / 1000)) }

export function DraftTender() {
  const [input, setInput] = useState<DraftInput>({ title: '', description: '', budget: '', submissionEnd: '', revealEnd: '', minExperience: '', minWarranty: '', registry: [emptyRegistryEntry()] })
  const [local, setLocal] = useState({ s: '', r: '' })
  const [submitted, setSubmitted] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const result = validateDraft(input, Math.floor(Date.now() / 1000))
  const err = (k: string) => (submitted ? result.errors[k] : undefined)
  const set = <K extends keyof DraftInput>(k: K, v: DraftInput[K]) => { setInput(p => ({ ...p, [k]: v })); setSaved(null) }
  const setEntry = (i: number, k: keyof DraftInput['registry'][number], v: string) => set('registry', input.registry.map((e, j) => j === i ? { ...e, [k]: v } : e))
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (!result.config) return
    const id = crypto.randomUUID()
    saveDrafts([...loadDrafts(), { id, savedAt: new Date().toISOString(), input }])
    setSaved(id)
  }
  const field = (id: string, label: string, scope: 'contract' | 'local', control: React.ReactNode, hint?: string) => <div className="field">
    <label htmlFor={id}>{label}<span className={`enforced ${scope === 'contract' ? 'chain' : 'local'}`}>{scope === 'contract' ? 'Contract-enforced' : 'Off-chain label'}</span></label>
    {control}{hint && <span className="hint" id={`${id}-hint`}>{hint}</span>}{err(id) && <span className="error" id={`${id}-err`}>{err(id)}</span>}
  </div>
  const aria = (id: string) => ({ id, 'aria-invalid': err(id) ? true : undefined, 'aria-describedby': [`${id}-hint`, err(id) ? `${id}-err` : ''].filter(Boolean).join(' ') })
  return <>
    <PageHeader eyebrow="Buyer portal" title="Prepare a tender draft" lede="Local draft preparation only. Saving stores public configuration in this browser; it does not deploy or publish a contract." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Buyer', to: '/buyer' }, { label: 'New draft' }]} />
    <form className="split" onSubmit={save} noValidate>
      <div className="stack">
        <Callout kind="warning" title="Local draft preparation.">Deployment can be prepared and checked locally below; submitting it to Midnight Preview is not authorized in this build. Contract-enforced fields become immutable at deployment.</Callout>
        <fieldset className="stack"><legend>Description</legend>
          {field('title', 'Tender title', 'local', <input {...aria('title')} value={input.title} onChange={e => set('title', e.target.value)} />, 'Shown in this application only; not stored on-chain.')}
          {field('description', 'Description', 'local', <textarea {...aria('description')} value={input.description} onChange={e => set('description', e.target.value)} />, 'Optional notes for suppliers; off-chain.')}
        </fieldset>
        <fieldset className="form-grid"><legend>Budget and deadlines</legend>
          {field('budget', 'Budget ceiling (LKR)', 'contract', <input {...aria('budget')} inputMode="decimal" value={input.budget} onChange={e => set('budget', e.target.value)} placeholder="20,000,000.00" />, 'Converted to integer cents without floating point; bids above it are rejected.')}
          <div />
          {field('submissionEnd', 'Submission deadline', 'contract', <input {...aria('submissionEnd')} type="datetime-local" value={local.s} onChange={e => { setLocal(l => ({ ...l, s: e.target.value })); set('submissionEnd', toUnix(e.target.value)) }} />, input.submissionEnd ? `${formatUnixSeconds(input.submissionEnd)} · Unix ${input.submissionEnd}` : 'Your local time; stored as Unix seconds.')}
          {field('revealEnd', 'Reveal deadline', 'contract', <input {...aria('revealEnd')} type="datetime-local" value={local.r} onChange={e => { setLocal(l => ({ ...l, r: e.target.value })); set('revealEnd', toUnix(e.target.value)) }} />, input.revealEnd ? `${formatUnixSeconds(input.revealEnd)} · Unix ${input.revealEnd}` : 'Must be after the submission deadline.')}
          {field('minExperience', 'Minimum experience (years)', 'contract', <input {...aria('minExperience')} inputMode="numeric" value={input.minExperience} onChange={e => set('minExperience', e.target.value)} />)}
          {field('minWarranty', 'Minimum warranty (years)', 'contract', <input {...aria('minWarranty')} inputMode="numeric" value={input.minWarranty} onChange={e => set('minWarranty', e.target.value)} />)}
        </fieldset>
        <fieldset className="stack"><legend>Approved supplier registry ({input.registry.length}/16)</legend>
          <p className="small muted">Frozen with the tender. Identities come from supplier enrollment (each supplier derives it from their own secret). Ceilings are the approved maxima for the supplier's private claims.</p>
          {err('registry') && <p className="error small" role="alert">{err('registry')}</p>}
          {input.registry.map((entry, i) => <div key={i} className="panel panel-body stack" style={{ background: '#f8fafc' }}>
            <div className="form-actions" style={{ justifyContent: 'space-between' }}><strong className="small">Supplier {i + 1}</strong>{input.registry.length > 1 && <button type="button" className="btn small danger" onClick={() => set('registry', input.registry.filter((_, j) => j !== i))}>Remove supplier {i + 1}</button>}</div>
            <div className="form-grid">
              {field(`registry.${i}.identity`, 'Supplier identity', 'contract', <input {...aria(`registry.${i}.identity`)} className="mono" value={entry.identity} onChange={e => setEntry(i, 'identity', e.target.value)} spellCheck={false} autoComplete="off" />)}
              {field(`registry.${i}.organization`, 'Organisation identifier (test)', 'contract', <input {...aria(`registry.${i}.organization`)} value={entry.organization} onChange={e => setEntry(i, 'organization', e.target.value)} />, 'Up to 32 bytes; stored zero-padded.')}
              {field(`registry.${i}.experienceCeiling`, 'Experience ceiling (years)', 'contract', <input {...aria(`registry.${i}.experienceCeiling`)} inputMode="numeric" value={entry.experienceCeiling} onChange={e => setEntry(i, 'experienceCeiling', e.target.value)} />)}
              {field(`registry.${i}.warrantyCeiling`, 'Warranty ceiling (years)', 'contract', <input {...aria(`registry.${i}.warrantyCeiling`)} inputMode="numeric" value={entry.warrantyCeiling} onChange={e => setEntry(i, 'warrantyCeiling', e.target.value)} />)}
              {field(`registry.${i}.attestation`, 'Test attestation reference', 'contract', <input {...aria(`registry.${i}.attestation`)} value={entry.attestation} onChange={e => setEntry(i, 'attestation', e.target.value)} />, 'Public reference to the registrar\'s test evidence; up to 32 bytes.')}
            </div>
          </div>)}
          <div><button type="button" className="btn small" disabled={input.registry.length >= 16} onClick={() => set('registry', [...input.registry, emptyRegistryEntry()])}>Add supplier</button></div>
        </fieldset>
        <div className="form-actions">
          <button type="submit" className="btn primary">Validate and save local draft</button>
        </div>
        {submitted && !result.config && <p className="error small" role="alert">Fix the highlighted fields to save the draft.</p>}
        {saved && <Callout kind="positive" title="Local draft saved.">Stored in this browser only. No contract was deployed and nothing was sent to the API or any network.</Callout>}
      </div>
      <aside className="panel" aria-labelledby="preview-h" style={{ position: 'sticky', top: 76 }}>
        <div className="panel-head"><h2 id="preview-h">Contract configuration preview</h2></div>
        <div className="panel-body stack small">
          {result.config ? <>
            <dl className="kv"><dt>Budget</dt><dd>{formatCents(result.config.budgetCents)}<div className="xsmall muted">{result.config.budgetCents} cents</div></dd><dt>Submission ends</dt><dd>{formatUnixSeconds(result.config.submissionEnd)}</dd><dt>Reveal ends</dt><dd>{formatUnixSeconds(result.config.revealEnd)}</dd><dt>Minima</dt><dd>{result.config.minExperience} yrs experience · {result.config.minWarranty} yrs warranty</dd><dt>Registry</dt><dd>{result.config.registry.length} supplier{result.config.registry.length === 1 ? '' : 's'}</dd></dl>
            <details className="payload"><summary>Constructor fields (public)</summary><pre>{JSON.stringify(result.config, null, 2)}</pre></details>
          </> : <p className="muted">Complete the form to preview the contract-enforced configuration.</p>}
          <p className="xsmall muted">The buyer identity is derived from the buyer's application secret at deployment. This draft never contains that secret. Once deployed, rules cannot be edited; a change requires a new deployment. There is no winner override.</p>
          <p className="xsmall muted">Lifecycle after deployment: {(['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED'] as const).map(p => phaseView[p].label).join(' → ')} (or no award / cancelled draft).</p>
        </div>
      </aside>
    </form>
    <section className="stack" aria-label="Deployment preparation" style={{ marginTop: 24 }}>
      <VaultGate purpose="Deployment preparation stores the buyer identity and the maintenance signing key in the encrypted vault first. Create or unlock it to continue.">
        {() => <BuyerDeploymentPanel config={saved ? result.config : null} title={input.title} />}
      </VaultGate>
    </section>
  </>
}
