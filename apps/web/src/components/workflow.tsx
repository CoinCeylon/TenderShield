// Buyer and supplier workflow components: vault access, application identities, buyer
// deployment preparation and step checklists. Preparation is genuine (vault-first, local
// construction and proving); balancing and submission are only possible on the demonstration
// page under a scoped grant (M06-B1), never from these portal workflows.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { ContractConfig } from '../lib/draft'
import { SUBMISSION_NOT_AUTHORIZED } from '../lib/midnight/authorization'
import { checkLocalProver, loadMidnight } from '../lib/midnight/loader'
import type { PreparedDeployment } from '../lib/midnight/buyer'
import { vault } from '../lib/vault/instance'
import { MIN_PASSPHRASE_LENGTH, type SecretEntry } from '../lib/vault/vault'
import { Badge, Callout, Hash } from './ui'

const errText = (err: unknown) => err instanceof Error ? err.message.slice(0, 240) : 'Unexpected failure.'

export function PassphraseForm({ mode, onDone }: { mode: 'create' | 'unlock'; onDone: () => Promise<void> }) {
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

/** Shows the vault create/unlock form until the vault is unlocked, then renders children. */
export function VaultGate({ children, purpose }: { children: (refresh: () => Promise<void>) => React.ReactNode; purpose: string }) {
  const [state, setState] = useState<'checking' | 'none' | 'locked' | 'unlocked' | 'error'>('checking')
  const refresh = useCallback(async () => {
    try { setState(vault.unlocked ? 'unlocked' : (await vault.initialized()) ? 'locked' : 'none') } catch { setState('error') }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  if (state === 'checking') return <p className="small muted">Opening the encrypted vault…</p>
  if (state === 'error') return <Callout kind="critical" title="Vault unavailable.">This browser could not open the vault storage (IndexedDB).</Callout>
  if (state !== 'unlocked') return <div className="stack"><p className="small muted">{purpose}</p><PassphraseForm mode={state === 'none' ? 'create' : 'unlock'} onDone={refresh} /></div>
  return <>{children(refresh)}</>
}

/** Application identities of one kind: generate (stored before display) and share the public value. */
export function IdentityPanel({ kind, selected, onSelect, onCreated }: { kind: 'buyer-identity' | 'supplier-identity'; selected?: string | null; onSelect?: (handle: string) => void; onCreated?: (handle: string) => void }) {
  const [entries, setEntries] = useState<SecretEntry[]>([])
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const role = kind === 'buyer-identity' ? 'buyer' : 'supplier'
  const load = useCallback(async () => { try { setEntries(await vault.listSecrets(kind)) } catch (err) { setError(errText(err)) } }, [kind])
  useEffect(() => { void load() }, [load])
  const create = async () => {
    setBusy(true); setError(null)
    try {
      const { createStoredIdentity } = await import('../lib/midnight/buyer')
      const handle = await createStoredIdentity(vault, kind, label.trim() || `${role} identity`)
      setLabel(''); await load(); onSelect?.(handle); onCreated?.(handle)
    } catch (err) { setError(errText(err)) } finally { setBusy(false) }
  }
  return <section className="panel" aria-labelledby={`${kind}-h`}>
    <div className="panel-head"><div><h2 id={`${kind}-h`}>{role === 'buyer' ? 'Buyer identity' : 'Supplier identity'}</h2><p>The secret is generated in this browser, encrypted into the vault, and never displayed. Only the derived public identity is shown.</p></div><Badge tone={entries.length ? 'positive' : 'neutral'}>{entries.length ? `${entries.length} stored` : 'None stored'}</Badge></div>
    <div className="panel-body stack small">
      {entries.length > 0 && <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }} className="stack">{entries.map(e => <li key={e.id} className="form-actions" style={{ justifyContent: 'space-between' }}>
        <span><Hash value={e.context.handle} label={`${role} identity`} full /> <span className="xsmall muted">stored {new Date(e.createdAt).toUTCString()}</span></span>
        {onSelect && <button type="button" className="btn small" aria-pressed={selected === e.context.handle} onClick={() => onSelect(e.context.handle)}>{selected === e.context.handle ? 'Selected' : 'Use this identity'}</button>}
      </li>)}</ul>}
      <div className="form-actions"><div className="field" style={{ minWidth: 220 }}><label htmlFor={`${kind}-label`}>Private label (optional)</label><input id={`${kind}-label`} maxLength={80} value={label} onChange={e => setLabel(e.target.value)} /></div>
        <button type="button" className="btn" disabled={busy} onClick={() => void create()}>{busy ? 'Generating…' : `Generate and store ${role} identity`}</button></div>
      {role === 'supplier' && <p className="xsmall muted">Enrollment: share only the public identity with the buyer's registrar. Keep an encrypted vault backup; without the secret your bid can never be revealed.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </section>
}

/** Buyer steps 1–9 for a validated local draft. Only local steps run; on-chain steps show their prerequisites. */
export function BuyerDeploymentPanel({ config, title }: { config: ContractConfig | null; title: string }) {
  const [buyer, setBuyer] = useState<string | null>(null)
  const [result, setResult] = useState<PreparedDeployment | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [keys, setKeys] = useState<SecretEntry[]>([])
  const loadKeys = useCallback(async () => { try { setKeys(await vault.listSecrets('maintenance-key')) } catch { setKeys([]) } }, [])
  useEffect(() => { void loadKeys() }, [loadKeys])
  const prepare = async () => {
    if (!config || !buyer) return
    setBusy(true); setError(null); setResult(null)
    try {
      const prover = await checkLocalProver()
      if (prover.state !== 'available') throw new Error(`Local proof server unavailable (${prover.reason}).`)
      const rt = await loadMidnight()
      const { prepareDeployment } = await import('../lib/midnight/buyer')
      setResult(await prepareDeployment({ vault, config, buyerIdentity: buyer, title: title || 'Tender draft', artifacts: rt.artifacts, prover: rt.procurement.createLocalProvingProvider(rt.artifacts) }))
    } catch (err) { setError(errText(err)) } finally { setBusy(false); void loadKeys() }
  }
  const step = (n: number, name: string, state: 'done' | 'ready' | 'blocked', detail: React.ReactNode) => <li key={n} style={{ marginBottom: 8 }}>
    <strong>{n}. {name}</strong> <Badge tone={state === 'done' ? 'positive' : state === 'ready' ? 'info' : 'neutral'}>{state === 'done' ? 'Done' : state === 'ready' ? 'Ready' : 'Blocked'}</Badge><div className="xsmall muted">{detail}</div></li>
  return <div className="stack">
    <IdentityPanel kind="buyer-identity" selected={buyer} onSelect={setBuyer} />
    <section className="panel" aria-labelledby="buyer-steps-h">
      <div className="panel-head"><div><h2 id="buyer-steps-h">Buyer workflow</h2><p>Each step has its own prerequisites. Nothing is balanced or submitted in this build.</p></div></div>
      <div className="panel-body small">
        <ol style={{ margin: 0, paddingLeft: 18, listStyle: 'none' }}>
          {step(1, 'Unlock vault and choose buyer identity', buyer ? 'done' : 'ready', buyer ? <>Using <Hash value={buyer} label="buyer identity" /></> : 'Generate or select a buyer identity above.')}
          {step(2, 'Validate the draft', config ? 'done' : 'ready', config ? 'Contract-enforced fields are valid.' : 'Complete and validate the draft form.')}
          {step(3, 'Approved registry from supplier enrollment', config ? 'done' : 'blocked', config ? `${config.registry.length} supplier identit${config.registry.length === 1 ? 'y' : 'ies'} frozen into the constructor.` : 'Add enrolled supplier identities to the draft.')}
          {step(4, 'Prepare deployment', result ? 'done' : config && buyer ? 'ready' : 'blocked', <>The maintenance key and public configuration are stored in the vault before construction. {result && <>Prepared contract address <Hash value={result.address} label="prepared contract address" />, {result.bytes} bytes; tender id <Hash value={result.tender} label="tender id" />.</>}</>)}
          {step(5, 'Verify the finalized deployment', 'blocked', 'Needs the deployment submitted and finalized on Midnight Preview, then independent verification of address, configuration, verifier keys and initial authority.')}
          {step(6, 'Prepare maintenance revocation', 'blocked', 'Allowed only after step 5 verifies the deployment; signed with the stored maintenance key.')}
          {step(7, 'Verify the finalized revocation', 'blocked', 'Zero committee, threshold 1, counter 1, with no later maintenance.')}
          {step(8, 'Prepare publication', 'blocked', 'Allowed only after step 7; the buyer secret is proved in-circuit.')}
          {step(9, 'Advance, evaluate, award or no-award; cancel a draft', 'blocked', <>Run from the tender page once it is indexed and verified. Recorded tenders show these operations with their live prerequisites.</>)}
        </ol>
        <div className="form-actions" style={{ marginTop: 8 }}>
          <button type="button" className="btn primary" disabled={!config || !buyer || busy} onClick={() => void prepare()}>{busy ? 'Storing key and preparing…' : 'Prepare deployment locally'}</button>
          <button type="button" className="btn" disabled aria-describedby="deploy-reason">Deploy draft contract</button>
          <button type="button" className="btn" disabled aria-describedby="deploy-reason">Publish tender</button>
        </div>
        <p id="deploy-reason" className="disabled-reason">{SUBMISSION_NOT_AUTHORIZED} Publication also requires the verified, finalized maintenance revocation.</p>
        {error && <p className="error" role="alert">Preparation failed: {error}</p>}
        {result && <p role="status">Deployment prepared locally (not submitted): {result.prepared.identifiers.length} transaction identifier(s), maintenance verifying key <Hash value={result.maintenanceVerifyingKey} label="maintenance verifying key" />. Submitting it is part of M06-B.</p>}
        {keys.length > 0 && <p className="xsmall muted">Maintenance keys stored in this vault: {keys.length}. They are write-once and kept even if a later step fails.</p>}
      </div>
    </section>
  </div>
}

/** Supplier steps 1–10 with live status for this browser. */
export function SupplierSteps({ identities, bids }: { identities: number; bids: number }) {
  const rows: [string, boolean | null, React.ReactNode][] = [
    ['Create or unlock the encrypted vault', vault.unlocked, 'Passphrase-derived key; nothing leaves this browser.'],
    ['Generate and store a supplier identity', identities > 0, 'The secret is stored before the public identity is shown.'],
    ['Share the public identity for enrollment', identities > 0 ? null : false, 'The buyer adds it to a tender registry before deployment.'],
    ['Discover tenders', null, <><Link to="/supplier">Tender discovery</Link> lists indexed tenders.</>],
    ['Verify publication on Midnight Preview', null, 'On the tender page: deployment, configuration, keys, revocation and publication are checked independently.'],
    ['Prepare the bid (opening stored first)', bids > 0, 'Amount and claims are validated against the public rules; the opening is encrypted into the vault before any proof.'],
    ['Prepare and prove the sealed commitment locally', null, 'On the tender page, once verification allows participation (OPEN, registry member, opening stored).'],
    ['Submit with the wallet', false, SUBMISSION_NOT_AUTHORIZED],
    ['Reveal in the window', null, 'Allowed only when the stored opening reproduces the on-chain commitment.'],
    ['See the contract-computed outcome', null, 'The tender page shows the winner the contract selected; there is no override.'],
  ]
  // Compact checklist; every step's explanation stays one click away. Submission is marked as not authorized, never as pending.
  return <section className="panel" aria-labelledby="sup-steps-h"><div className="panel-head"><div><h2 id="sup-steps-h">Supplier workflow</h2><p>Ten steps from vault to outcome. Bids are prepared and proved in this browser.</p></div></div>
    <div className="panel-body stack">
      <ol className="wf-steps">{rows.map(([name, ok], i) => {
        const blocked = name === 'Submit with the wallet'
        return <li key={name} className={ok === true ? 'is-done' : blocked ? 'is-blocked' : undefined}>
          <span className="wf-num" aria-hidden="true">{ok === true ? '✓' : i + 1}</span>
          <span className="wf-name">{name}</span>
          {ok === true ? <Badge tone="positive">Done</Badge> : blocked ? <Badge tone="neutral">Not authorized</Badge> : ok === false ? <Badge tone="neutral">Not yet</Badge> : null}
        </li>
      })}</ol>
      <details className="callout-more"><summary>What each step involves</summary>
        <ol className="callout-more-body small" style={{ margin: '6px 0 0', paddingLeft: 22 }}>{rows.map(([name, , detail]) => <li key={name} style={{ marginBottom: 4 }}><strong>{name}.</strong> {detail}</li>)}</ol>
      </details>
    </div>
  </section>
}
