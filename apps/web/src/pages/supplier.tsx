import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { newApplicationSecret, newPrivateBid, type PrivateBidV2, type TenderDetail } from '@tendershield/shared'
import { api } from '../lib/api'
import { formatCents, formatUnixSeconds, parseLkrInput, parseYears } from '../lib/format'
import { phaseView } from '../lib/status'
import { useApi } from '../lib/useApi'
import { defaultVaultStorage } from '../lib/vault/storage'
import { BrowserBidVault, MAX_BACKUP_BYTES, MIN_PASSPHRASE_LENGTH, type VaultEntry } from '../lib/vault/vault'
import { TenderTable } from '../components/tender'
import { Badge, Callout, ErrorState, Hash, LoadingState, Money, PageHeader, RecordedBanner, Stat } from '../components/ui'

// One vault per page load. The derived key lives only inside this object while unlocked.
const vault = new BrowserBidVault(defaultVaultStorage())
const toHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16))

export function SupplierHome() {
  const tenders = useApi(signal => api.tenders({ limit: 50 }, signal), [])
  const items = tenders.state === 'ready' ? tenders.data.items : []
  const open = items.filter(t => t.lifecycle.phase === 'OPEN' || t.lifecycle.phase === 'REVEAL').length
  return <>
    <PageHeader eyebrow="Supplier portal" title="Supplier workspace" lede="Discover tenders, check eligibility and deadlines, and prepare bids privately in an encrypted vault in this browser." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Supplier' }]}
      actions={<Link className="btn primary" to="/supplier/vault">Open private vault</Link>} />
    <div className="stack">
      <Callout kind="trust" title="Your identity is not shown here.">Suppliers in recorded tenders are demonstration identities. This application never links them to you or to a connected wallet; participation is proved with your own application secret.</Callout>
      <dl className="grid-4" style={{ margin: 0 }}>
        <Stat label="Tenders in the index" value={tenders.state === 'ready' ? tenders.data.page.total : '…'} />
        <Stat label="Open or in reveal" value={tenders.state === 'ready' ? open : '…'} note="Accepting commitments or reveals" />
        <Stat label="Closed" value={tenders.state === 'ready' ? items.length - open : '…'} note="Awarded, no award or cancelled" />
        <Stat label="Private vault" value={vault.unlocked ? 'Unlocked' : 'Locked'} note="Encrypted in this browser only" />
      </dl>
      <section className="panel panel-body grid-3 small">
        <div><h3>1. Prepare privately</h3><p className="muted">Enter your amount and claims. A fresh random nonce is generated and the bid is encrypted into this browser's vault.</p></div>
        <div><h3>2. Commit before the deadline</h3><p className="muted">A wallet-backed commitment transaction is required. It is not enabled in this build, so preparing a bid creates no blockchain commitment.</p></div>
        <div><h3>3. Reveal in the window</h3><p className="muted">Between the deadlines, a reveal transaction opens your commitment (not enabled in this build). Without your secret and nonce the bid can never be revealed, so keep an encrypted backup.</p></div>
      </section>
      <RecordedBanner />
      <section className="panel" aria-labelledby="sup-list-h">
        <div className="panel-head"><h2 id="sup-list-h">Tender discovery</h2></div>
        {tenders.state === 'loading' && <LoadingState label="Loading tenders" />}
        {tenders.state === 'error' && <ErrorState error={tenders.error} onRetry={tenders.reload} what="tenders" />}
        {tenders.state === 'ready' && <TenderTable items={items} portal="supplier" caption="Tenders (supplier view)" />}
      </section>
    </div>
  </>
}

type VaultStatus = 'checking' | 'none' | 'locked' | 'unlocked'

export function VaultPage() {
  const [status, setStatus] = useState<VaultStatus>('checking')
  const [entries, setEntries] = useState<VaultEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    if (vault.unlocked) { setEntries(await vault.list()); setStatus('unlocked') }
    else setStatus((await vault.initialized()) ? 'locked' : 'none')
  }, [])
  useEffect(() => { void refresh().catch(() => setError('This browser could not open the vault storage (IndexedDB).')) }, [refresh])
  const lock = () => { vault.lock(); setEntries([]); void refresh() }
  return <>
    <PageHeader eyebrow="Supplier portal" title="Private bid vault" lede="Prepared bids are encrypted with a key derived from your passphrase and stored in this browser (IndexedDB). Nothing here is sent to the API or any server." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Supplier', to: '/supplier' }, { label: 'Private vault' }]}
      actions={status === 'unlocked' ? <button type="button" className="btn" onClick={lock}>Lock vault</button> : undefined} />
    <div className="stack">
      {error && <Callout kind="critical" title="Vault unavailable.">{error}</Callout>}
      <div className="split">
        <div className="stack">
          {status === 'checking' && <div className="panel"><LoadingState label="Opening vault" /></div>}
          {status === 'none' && <PassphraseForm mode="create" onDone={refresh} />}
          {status === 'locked' && <PassphraseForm mode="unlock" onDone={refresh} />}
          {status === 'unlocked' && <><BidForm onSaved={refresh} /><PreparedBids entries={entries} onChange={refresh} /></>}
        </div>
        <div className="stack">
          <section className="panel" aria-labelledby="vault-state-h"><div className="panel-head"><h2 id="vault-state-h">Vault state</h2><Badge tone={status === 'unlocked' ? 'positive' : 'neutral'}>{status === 'unlocked' ? 'Unlocked (key in memory)' : status === 'locked' ? 'Locked' : status === 'none' ? 'Not created' : 'Checking'}</Badge></div>
            <div className="panel-body small stack">
              <p><strong>Persisted:</strong> encrypted records (AES-GCM-256) and the public key-derivation parameters (PBKDF2-SHA-256, random salt). Your passphrase is never stored.</p>
              <p><strong>In memory while unlocked:</strong> the derived key, and any bid you choose to display. Locking or closing the tab drops them; JavaScript cannot guarantee memory is erased.</p>
              <p className="muted">Encryption does not protect against a malicious browser extension, compromised application code, or an untrusted prover. Use a local proof server.</p>
            </div></section>
          <BackupPanel status={status} onChange={refresh} />
        </div>
      </div>
    </div>
  </>
}

function PassphraseForm({ mode, onDone }: { mode: 'create' | 'unlock'; onDone: () => Promise<void> }) {
  const [pass, setPass] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (mode === 'create' && pass.length < MIN_PASSPHRASE_LENGTH) return setError(`Use at least ${MIN_PASSPHRASE_LENGTH} characters.`)
    if (mode === 'create' && pass !== confirm) return setError('The passphrases do not match.')
    setBusy(true)
    try { if (mode === 'create') await vault.initialize(pass); else await vault.unlock(pass); setPass(''); setConfirm(''); await onDone() } catch (err) { setError(err instanceof Error ? err.message : 'Failed.') } finally { setBusy(false) }
  }
  return <form className="panel" onSubmit={submit} aria-labelledby="pass-h" noValidate>
    <div className="panel-head"><h2 id="pass-h">{mode === 'create' ? 'Create your private vault' : 'Unlock your private vault'}</h2></div>
    <div className="panel-body stack">
      {mode === 'create' && <p className="small muted">Choose a strong passphrase. There is no recovery: if you forget it, prepared bids cannot be decrypted or revealed.</p>}
      <div className="field"><label htmlFor="vault-pass">Passphrase</label><input id="vault-pass" type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} value={pass} onChange={e => setPass(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? 'pass-err' : undefined} /></div>
      {mode === 'create' && <div className="field"><label htmlFor="vault-pass2">Confirm passphrase</label><input id="vault-pass2" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></div>}
      {error && <p id="pass-err" className="error small" role="alert">{error}</p>}
      <div><button type="submit" className="btn primary" disabled={busy}>{busy ? 'Deriving key…' : mode === 'create' ? 'Create vault' : 'Unlock'}</button></div>
    </div>
  </form>
}

function BidForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const [params] = useSearchParams()
  const tenders = useApi(signal => api.tenders({ limit: 50 }, signal), [])
  const [contract, setContract] = useState(params.get('contract') ?? '')
  const detail = useApi(signal => contract ? api.tender(contract, signal) : Promise.resolve(null), [contract])
  const [identity, setIdentity] = useState('')
  const [secret, setSecret] = useState('')
  const [amount, setAmount] = useState('')
  const [experience, setExperience] = useState('')
  const [warranty, setWarranty] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const d = detail.state === 'ready' ? detail.data : null
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)
    const errs: Record<string, string> = {}
    if (!d) errs.contract = 'Choose a tender.'
    if (!/^[0-9a-f]{64}$/.test(identity.trim())) errs.identity = 'Your supplier identity is 64 lowercase hexadecimal characters (from enrollment).'
    if (!/^[0-9a-f]{64}$/.test(secret.trim())) errs.secret = 'The application secret is 64 hexadecimal characters (32 bytes). Generate one or paste yours.'
    const amt = parseLkrInput(amount); if (!amt.ok) errs.amount = amt.error
    const exp = parseYears(experience); if (!exp.ok) errs.experience = exp.error
    const war = parseYears(warranty); if (!war.ok) errs.warranty = war.error
    if (d && amt.ok && amt.cents > BigInt(d.rules.budgetCents)) errs.amount = `Above the budget ceiling (${formatCents(d.rules.budgetCents)}); the contract would reject the reveal.`
    if (d && exp.ok && exp.value < BigInt(d.rules.minExperience)) errs.experience = `Below the minimum of ${d.rules.minExperience} years.`
    if (d && war.ok && war.value < BigInt(d.rules.minWarranty)) errs.warranty = `Below the minimum of ${d.rules.minWarranty} years.`
    const entry = d?.registry.find(r => r.identity === identity.trim())
    if (d && !errs.identity && !entry) errs.identity = 'This identity is not in the tender\'s approved registry, so the contract would reject its commitment.'
    if (entry && exp.ok && exp.value > BigInt(entry.experienceCeiling)) errs.experience = `Above your approved ceiling of ${entry.experienceCeiling} years.`
    if (entry && war.ok && war.value > BigInt(entry.warrantyCeiling)) errs.warranty = `Above your approved ceiling of ${entry.warrantyCeiling} years.`
    setErrors(errs)
    if (Object.keys(errs).length > 0 || !d || !amt.ok || !exp.ok || !war.ok) return
    try {
      const bid: PrivateBidV2 = newPrivateBid(fromHex(secret.trim()), amt.cents, exp.value, war.value)
      await vault.save({ network: 'midnight-preview', contract: d.contract, tender: d.rules.tender, supplier: identity.trim() }, bid)
      bid.identitySecret.fill(0); bid.nonce.fill(0)
      setSecret(''); setAmount(''); setExperience(''); setWarranty('')
      setMessage('Bid prepared and encrypted in this browser. It is not submitted and no blockchain commitment exists. Export an encrypted backup now.')
      await onSaved()
    } catch (err) { setErrors({ form: err instanceof Error ? err.message : 'Could not save.' }) }
  }
  const terminal = d && ['AWARDED', 'NO_AWARD', 'CANCELLED', 'EVALUATED'].includes(d.lifecycle.phase)
  const fieldErr = (k: string) => errors[k] ? <span className="error" id={`${k}-err`}>{errors[k]}</span> : null
  const inv = (k: string) => ({ 'aria-invalid': errors[k] ? true : undefined, 'aria-describedby': errors[k] ? `${k}-err` : undefined })
  return <form className="panel" onSubmit={save} aria-labelledby="bid-h" noValidate autoComplete="off">
    <div className="panel-head"><div><h2 id="bid-h">Prepare a bid</h2><p>All values stay in this browser. The API is never called with them.</p></div></div>
    <div className="panel-body stack">
      <div className="field"><label htmlFor="contract">Tender</label>
        <select id="contract" value={contract} onChange={e => setContract(e.target.value)} {...inv('contract')}>
          <option value="">Choose a tender…</option>
          {tenders.state === 'ready' && tenders.data.items.map(t => <option key={t.contract} value={t.contract}>{t.label} ({phaseView[t.lifecycle.phase].label})</option>)}
        </select>{fieldErr('contract')}</div>
      {d && <TenderRequirements d={d} />}
      {terminal && <Callout kind="warning" title="Practice only.">This tender is closed. You can prepare and back up a bid against its public rules to rehearse the workflow, but it can never be committed.</Callout>}
      <div className="form-grid">
        <div className="field"><label htmlFor="identity">Your supplier identity</label><input id="identity" className="mono" spellCheck={false} value={identity} onChange={e => setIdentity(e.target.value)} {...inv('identity')} /><span className="hint">Public value from enrollment. It must be in the tender's registry.</span>{fieldErr('identity')}</div>
        <div className="field"><label htmlFor="secret">Application secret</label><input id="secret" type="password" className="mono" spellCheck={false} autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} {...inv('secret')} />
          <span className="hint"><button type="button" className="btn small" onClick={() => setSecret(toHex(newApplicationSecret()))}>Generate new secret</button> 32 random bytes from this browser. Proving later checks it matches your identity.</span>{fieldErr('secret')}</div>
        <div className="field"><label htmlFor="amount">Bid amount (LKR)</label><input id="amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} {...inv('amount')} placeholder="1,000,000.00" /><span className="hint">Converted to integer cents without floating point.</span>{fieldErr('amount')}</div>
        <div className="field"><label htmlFor="experience">Experience claim (years)</label><input id="experience" inputMode="numeric" value={experience} onChange={e => setExperience(e.target.value)} {...inv('experience')} />{fieldErr('experience')}</div>
        <div className="field"><label htmlFor="warranty">Warranty promise (years)</label><input id="warranty" inputMode="numeric" value={warranty} onChange={e => setWarranty(e.target.value)} {...inv('warranty')} />{fieldErr('warranty')}</div>
      </div>
      <Callout kind="warning" title="Keep your opening material.">The nonce and secret are needed to reveal. If they are lost before the reveal deadline your bid stays unrevealed and cannot win; there is no central recovery.</Callout>
      {errors.form && <p className="error small" role="alert">{errors.form}</p>}
      <div className="form-actions"><button type="submit" className="btn primary">Encrypt and save to vault</button><button type="button" className="btn" disabled aria-describedby="commit-reason">Submit commitment</button></div>
      <p id="commit-reason" className="disabled-reason">Commitment submission is disabled: the v2 commitment is computed by the compiled contract runtime, which is not validated in the browser, and new Preview transactions are not authorized.</p>
      {message && <Callout kind="positive" title="Saved.">{message}</Callout>}
    </div>
  </form>
}

function TenderRequirements({ d }: { d: TenderDetail }) {
  const now = Math.floor(Date.now() / 1000)
  const S = Number(d.rules.submissionEnd), R = Number(d.rules.revealEnd)
  const window = now < S ? 'Submission window open (by ledger time, approximately)' : now < R ? 'Reveal window (by ledger time, approximately)' : 'Both windows have closed'
  return <dl className="kv small panel panel-body" style={{ background: '#f8fafc' }}>
    <dt>Lifecycle</dt><dd>{phaseView[d.lifecycle.phase].label} · {window}</dd>
    <dt>Budget ceiling</dt><dd><Money cents={d.rules.budgetCents} /></dd>
    <dt>Minimum experience / warranty</dt><dd>{d.rules.minExperience} / {d.rules.minWarranty} years</dd>
    <dt>Submission deadline</dt><dd>{formatUnixSeconds(d.rules.submissionEnd)}</dd>
    <dt>Reveal deadline</dt><dd>{formatUnixSeconds(d.rules.revealEnd)}</dd>
    <dt>Registry</dt><dd>{d.registry.length} approved suppliers · {d.slots.length} public commitments</dd>
  </dl>
}

function PreparedBids({ entries, onChange }: { entries: VaultEntry[]; onChange: () => Promise<void> }) {
  const [shown, setShown] = useState<{ id: string; bid: PrivateBidV2; detail: TenderDetail | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => () => { shown?.bid.identitySecret.fill(0); shown?.bid.nonce.fill(0) }, [shown])
  const reveal = async (entry: VaultEntry) => {
    setError(null)
    try {
      const bid = await vault.load(entry.context)
      if (!bid) return setError('Record not found.')
      let detail: TenderDetail | null = null
      try { detail = await api.tender(entry.context.contract) } catch { detail = null }
      setShown({ id: entry.id, bid, detail })
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not decrypt.') }
  }
  return <section className="panel" aria-labelledby="prepared-h">
    <div className="panel-head"><div><h2 id="prepared-h">Prepared bids ({entries.length})</h2><p>Only the public context is listed. Decrypt one to prepare its reveal.</p></div></div>
    {entries.length === 0 ? <div className="state"><h3>No prepared bids</h3><p>Bids you prepare appear here, encrypted.</p></div> :
      <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Prepared bids in the vault</caption>
        <thead><tr><th scope="col">Tender contract</th><th scope="col">Supplier identity</th><th scope="col">Prepared</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{entries.map(e => <tr key={e.id}><td data-label="Tender contract"><Hash value={e.context.contract} label="contract address" /></td><td data-label="Supplier identity"><Hash value={e.context.supplier} label="supplier identity" /></td><td data-label="Prepared">{new Date(e.createdAt).toUTCString()}</td>
          <td data-label="Actions"><span className="form-actions"><button type="button" className="btn small" onClick={() => void reveal(e)}>Prepare reveal</button><button type="button" className="btn small danger" onClick={() => { if (window.confirm('Delete this prepared bid from this browser? Without a backup it cannot be recovered.')) void vault.remove(e.id).then(onChange) }}>Delete</button></span></td></tr>)}</tbody></table></div>}
    {error && <p className="error small" role="alert" style={{ padding: '0 18px 14px' }}>{error}</p>}
    {shown && <RevealPreparation shown={shown} onHide={() => setShown(null)} />}
  </section>
}

function RevealPreparation({ shown, onHide }: { shown: { bid: PrivateBidV2; detail: TenderDetail | null }; onHide: () => void }) {
  const d = shown.detail
  const now = Math.floor(Date.now() / 1000)
  const inWindow = d ? now >= Number(d.rules.submissionEnd) && now < Number(d.rules.revealEnd) && ['OPEN', 'REVEAL'].includes(d.lifecycle.phase) : false
  return <div className="panel-body stack" style={{ borderTop: '1px solid var(--line)' }} aria-live="polite">
    <h3>Reveal preparation (decrypted in memory)</h3>
    <dl className="kv small"><dt>Amount</dt><dd><Money cents={shown.bid.amount} /></dd><dt>Experience claim</dt><dd>{shown.bid.experience.toString()} years</dd><dt>Warranty promise</dt><dd>{shown.bid.warranty.toString()} years</dd><dt>Nonce</dt><dd>32 random bytes held in the vault (not displayed)</dd>
      <dt>Tender state</dt><dd>{d ? `${phaseView[d.lifecycle.phase].label}; reveal window ${inWindow ? 'open (approximate)' : 'not open'}` : 'Tender could not be loaded; reveal status unknown'}</dd></dl>
    <div className="form-actions"><button type="button" className="btn" disabled aria-describedby="reveal-reason">Reveal bid</button><button type="button" className="btn" onClick={onHide}>Hide and clear</button></div>
    <p id="reveal-reason" className="disabled-reason">Reveal is disabled: wallet-backed transactions are not enabled in this build{d && !inWindow ? ', and this tender is not in its reveal window' : ''}.</p>
  </div>
}

function BackupPanel({ status, onChange }: { status: VaultStatus; onChange: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null)
  const [pass, setPass] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const exportBackup = async () => {
    const bytes = await vault.exportEncryptedBackup()
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = `tendershield-vault-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click()
    URL.revokeObjectURL(url)
    setMessage({ ok: true, text: 'Encrypted backup exported. Store it offline; it needs your passphrase to restore.' })
  }
  const restore = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file) return setMessage({ ok: false, text: 'Choose a backup file.' })
    if (file.size > MAX_BACKUP_BYTES) return setMessage({ ok: false, text: 'This file is too large to be a TenderShield vault backup.' })
    try {
      const r = await vault.restore(new Uint8Array(await file.arrayBuffer()), pass)
      setPass('')
      setMessage({ ok: true, text: `Restored ${r.added} bid${r.added === 1 ? '' : 's'}${r.skipped ? `; ${r.skipped} already present (kept unchanged)` : ''}.` })
      await onChange()
    } catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : 'Restore failed.' }) }
  }
  return <section className="panel" aria-labelledby="backup-h">
    <div className="panel-head"><h2 id="backup-h">Encrypted backup</h2></div>
    <div className="panel-body stack">
      <button type="button" className="btn" onClick={() => void exportBackup()} disabled={status !== 'unlocked'}>Export encrypted backup</button>
      {status !== 'unlocked' && <p className="disabled-reason">Unlock the vault to export.</p>}
      <form className="stack" onSubmit={restore} noValidate>
        <div className="field"><label htmlFor="backup-file">Restore from backup file</label><input id="backup-file" type="file" accept="application/json,.json" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="field"><label htmlFor="backup-pass">Backup passphrase</label><input id="backup-pass" type="password" autoComplete="off" value={pass} onChange={e => setPass(e.target.value)} /></div>
        <div><button type="submit" className="btn" disabled={status === 'locked'}>Restore backup</button></div>
        {status === 'locked' && <p className="disabled-reason">Unlock the vault first, so restored bids are re-encrypted under its key.</p>}
      </form>
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'small' : 'error small'}>{message.text}</p>}
    </div>
  </section>
}
