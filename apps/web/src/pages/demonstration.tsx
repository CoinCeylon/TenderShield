// Live demonstration page (M06-B1): one synthetic tender on Midnight Preview, driven step by step.
// Submission needs ALL of: a build with demonstration grants enabled, an owner-approved grant for
// this scenario and wallet account, the previous steps independently finalized and verified, a
// fresh wallet/DUST preflight, the owner's confirmation of the inspected balanced transaction,
// and (in the wallet) the owner's own approval. Default builds show everything disabled.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Callout, Badge, Hash, PageHeader, SecuritySummary } from '../components/ui'
import { TxProgressDots, TxProgressIndicator } from '../components/txprogress'
import { Icon } from '../components/icons'
import { useWallet } from '../components/WalletProvider'
import { VaultGate } from '../components/workflow'
import { approvalStatement, DEMO_OPERATIONS, GRANTS_DISABLED, grantProblems, grantsEnabledInBuild, issueGrant, loadGrant, MAX_GRANT_SECONDS, saveGrant, type DemoOperation, type DemonstrationGrant, type GrantDecision } from '../lib/midnight/grant'
import { CIRCUIT_NAMES } from '../lib/midnight/artifacts'
import { checkLocalProver, loadMidnight } from '../lib/midnight/loader'
import type { DemoPrepared, DemoRecord } from '../lib/midnight/demonstration'
import { PRIVACY_NOTE, SEALED_BID_SUMMARY } from '../lib/midnight/privacy'
import type { VerificationReport } from '../lib/midnight/publication'
import type { BalancedSummary } from '../lib/midnight/runner'
import { formatDust } from '../lib/midnight/units'
import { isInFlight, txStageLabel } from '../lib/transaction'
import { vault } from '../lib/vault/instance'
import { readWalletAccount } from '../lib/wallet'

const LABEL: Record<DemoOperation, string> = { deploy: 'Deploy contract', revoke: 'Revoke maintenance', publish: 'Publish tender', submit: 'Submit sealed bid', advance: 'Advance to reveal', reveal: 'Reveal bid', evaluate: 'Evaluate', award: 'Award' }
const ACTOR: Record<DemoOperation, string> = { deploy: 'Buyer', revoke: 'Buyer', publish: 'Buyer', submit: 'Supplier', advance: 'Anyone', reveal: 'Supplier', evaluate: 'Anyone', award: 'Buyer' }
const ZK: Record<DemoOperation, string> = { deploy: 'none', revoke: 'none', publish: '1', submit: '1', advance: '1', reveal: '1', evaluate: '1', award: '1' }
const errText = (err: unknown) => err instanceof Error ? err.message.slice(0, 300) : 'Unexpected failure.'
const when = (s: string | null | undefined) => s ? new Date(Number(s) * 1000).toLocaleString() : '—'

export function LiveDemonstrationPage() {
  const buildEnabled = grantsEnabledInBuild()
  return <div className="stack">
    <PageHeader eyebrow="Advanced · Midnight Preview" title="Live demonstration" icon="zap" lede="Take one synthetic tender through eight steps on the Midnight Preview test network: proved locally, approved in your wallet, finalized only when observed on chain." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Live demonstration' }]} />
    {buildEnabled && <Callout kind="warning" title="Demonstration grants are enabled in this build.">Public Midnight Preview transactions can be submitted here, only for the scenario and wallet account the owner approves below, only in order, and only until the grant expires. Every other page stays submission-disabled.</Callout>}
    <SecuritySummary items={[
      { icon: 'lock', title: 'Proofs are generated locally.', text: 'Identity secrets and the bid opening stay in your encrypted vault.' },
      buildEnabled
        ? { icon: 'alert', tone: 'warning', title: 'Submission needs an approved grant.', text: 'Each step is submitted only after your confirmation and your approval in the wallet.' }
        : { icon: 'lock', title: 'Submission is disabled in this build.', text: 'You can still prove steps locally and verify on chain.' },
      { icon: 'key', title: 'Wallet connection does not grant procurement rights.', text: 'The wallet pays fees; buyer and supplier rights come from secrets proved in-circuit.' },
    ]} details={<>
      <p><strong>About this demonstration.</strong> One synthetic tender, one buyer identity, one supplier identity and one sealed bid, taken through deploy, revoke, publish, submit, advance, reveal, evaluate and award. Each step is proved locally, balanced by the wallet, confirmed by you, and finalized only when this page independently observes it on chain.</p>
      {!buildEnabled && <p><strong>Submission.</strong> {GRANTS_DISABLED.replace(/^Public submission is disabled in this build\. /, '')} You can still create the synthetic scenario, prepare and prove steps locally, and verify on chain.</p>}
      <p><strong>What submission requires.</strong> All of: a build with demonstration grants enabled, an owner-approved grant for this scenario and wallet account, the previous steps independently finalized and verified, a fresh wallet and DUST preflight, your confirmation of the inspected balanced transaction, and your own approval in the wallet.</p>
    </>} />
    <VaultGate purpose="The demonstration keeps both synthetic identities, the maintenance key and the bid opening in your encrypted vault. Unlock or create it to continue.">{() => <Demonstration buildEnabled={buildEnabled} />}</VaultGate>
  </div>
}

function Demonstration({ buildEnabled }: { buildEnabled: boolean }) {
  const { session } = useWallet()
  const [record, setRecord] = useState<DemoRecord | null>(null)
  const [loadProblems, setLoadProblems] = useState<string[]>([])
  const [grant, setGrant] = useState<DemonstrationGrant | null>(null)
  const [grantIssue, setGrantIssue] = useState<string[]>([])
  const [report, setReport] = useState<VerificationReport | null>(null)
  const [prepared, setPrepared] = useState<DemoPrepared | null>(null)
  const [account, setAccount] = useState<{ rdns: string; address: string } | null>(null)
  const [dust, setDust] = useState<{ balance: bigint; cap: bigint } | null>(null)
  const [prover, setProver] = useState<string | null>(null)
  const [decision, setDecision] = useState<GrantDecision | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [pending, setPending] = useState<{ summary: BalancedSummary; resolve: (ok: boolean) => void } | null>(null)
  const recordRef = useRef<DemoRecord | null>(null)
  recordRef.current = record

  const save = useCallback(async (r: DemoRecord) => { const rt = await loadMidnight(); rt.demonstration.saveRecord(r); setRecord(r) }, [])
  useEffect(() => {
    void (async () => {
      const rt = await loadMidnight()
      const recover = async () => {
        const { record: r, problems } = rt.demonstration.loadRecord()
        setLoadProblems(problems)
        if (r) { rt.demonstration.saveRecord(r); setRecord(r) }
      }
      // Reload recovery rewrites interrupted stages; never while another tab holds the submission lock.
      const locks = globalThis.navigator?.locks
      if (!locks) await recover()
      else await locks.request('tendershield-submission', { ifAvailable: true }, async lock => {
        if (lock) return recover()
        const r = rt.demonstration.readStoredRecord()
        if (r) setRecord(r)
        setMessage({ kind: 'info', text: 'Another tab is submitting a step. This view is read-only; reload it after that tab finishes.' })
      })
      const g = loadGrant()
      if (g !== null) { const p = grantProblems(g); setGrantIssue(p); if (!p.length) setGrant(g as DemonstrationGrant) }
    })()
  }, [])

  const next = record ? DEMO_OPERATIONS.find(op => record.steps[op].stage !== 'finalized') ?? null : null
  const flowWallet = useCallback(() => session ? { api: session.api, readAccount: () => readWalletAccount(session) } : null, [session])

  // Live grant decision for the next step (re-read wallet status and account each time).
  useEffect(() => {
    if (!record || !next) { setDecision(null); return }
    let cancelled = false
    void (async () => {
      const rt = await loadMidnight()
      const d = await rt.demoFlow.decide({ wallet: flowWallet(), record, operation: next, grant, report, now: new Date(), buildEnabled })
      if (!cancelled) setDecision(d)
    })()
    return () => { cancelled = true }
  }, [record, next, grant, report, flowWallet, buildEnabled, account])

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setMessage(null)
    try { await fn() } catch (err) { setMessage({ kind: 'error', text: `${label}: ${errText(err)}` }) } finally { setBusy(null) }
  }

  const verify = useCallback(async (r: DemoRecord): Promise<VerificationReport> => {
    const rt = await loadMidnight()
    const keys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await rt.artifacts.getVerifierKey(n)] as const)))
    const out = await rt.publication.verifyPublication({ client: rt.chain, expected: rt.demonstration.expectedContract(r), evidence: rt.demonstration.evidence(r), operations: rt.procurement.verifierOperations(keys) })
    setReport(out)
    return out
  }, [])

  const createScenario = () => run('Create scenario', async () => {
    const rt = await loadMidnight()
    if (recordRef.current) throw new Error('A scenario already exists in this browser.')
    await save(await rt.demonstration.createScenario(vault))
  })

  const readAccount = () => run('Read wallet account', async () => {
    if (!session) throw new Error('Connect the wallet on the Wallet page first.')
    setAccount(await readWalletAccount(session))
    if (typeof session.api.getDustBalance === 'function') setDust(await session.api.getDustBalance())
  })

  const checkProver = () => run('Check prover', async () => { const s = await checkLocalProver(); setProver(s.state === 'available' ? `available (${s.version})` : `unavailable: ${s.reason}`) })

  const prepare = (op: DemoOperation) => run(`Prepare ${LABEL[op]}`, async () => {
    if (!record) return
    const rt = await loadMidnight()
    const p = rt.procurement.createLocalProvingProvider(rt.artifacts)
    let out: { record: DemoRecord; prepared: DemoPrepared }
    if (op === 'deploy') out = await rt.demonstration.prepareDeploy({ vault, record, artifacts: rt.artifacts, prover: p, chain: rt.chain })
    else {
      const fresh = await verify(record)
      out = await rt.demonstration.prepareCall({ vault, record, operation: op, report: fresh, artifacts: rt.artifacts, prover: p, chain: rt.chain })
    }
    await save(rt.demoFlow.markPrepared(out.record, out.prepared))
    setPrepared(out.prepared)
    setMessage({ kind: 'info', text: `${LABEL[op]} prepared and ${out.prepared.zkProofs ? 'proved' : 'serialized (no proof needed)'} locally. Nothing has been sent.` })
  })

  const submit = () => run('Balance and submit', async () => {
    if (!record || !prepared) return
    const wallet = flowWallet()
    if (!wallet) throw new Error('Connect the wallet on the Wallet page first.')
    const rt = await loadMidnight()
    const { record: r, summary } = await rt.demoFlow.submitStep({
      wallet, record, prepared, grant, report, chain: rt.chain, buildEnabled,
      save: rec => { rt.demonstration.saveRecord(rec); setRecord(rec) },
      load: () => rt.demonstration.readStoredRecord(),
      confirm: s => new Promise<boolean>(resolve => setPending({ summary: s, resolve })),
    })
    setPending(null)
    const stage = r.steps[prepared.operation].stage
    if (stage !== 'prepared') setPrepared(null)
    setMessage({ kind: stage === 'failed' ? 'error' : 'info', text: `${LABEL[prepared.operation]}: ${txStageLabel[stage]}${r.steps[prepared.operation].error ? ` — ${r.steps[prepared.operation].error}` : ''}${summary ? ` · wallet fee ${formatDust(summary.dustFeePaid)}` : ''}` })
  })

  const observe = useCallback(async (op: DemoOperation) => {
    const r = recordRef.current
    if (!r) return
    const rt = await loadMidnight()
    const out = await rt.demoFlow.observeStep({ record: r, operation: op, chain: rt.chain, grant, verify, save: rec => { rt.demonstration.saveRecord(rec); setRecord(rec) }, saveGrant: g => { saveGrant(g); setGrant(g) } })
    setMessage({ kind: 'info', text: `${LABEL[op]}: ${out.note}` })
  }, [grant, verify])

  // Poll in-flight steps every 20 s; never resubmits, only observes.
  useEffect(() => {
    if (!record) return
    const flying = DEMO_OPERATIONS.filter(op => isInFlight(record.steps[op]) && record.steps[op].stage !== 'awaiting-approval')
    if (!flying.length || busy) return
    const t = window.setTimeout(() => { void observe(flying[0]!).catch(err => setMessage({ kind: 'error', text: errText(err) })) }, 20_000)
    return () => window.clearTimeout(t)
  }, [record, busy, observe])

  const approve = (statement: string, hours: number) => run('Approve grant', async () => {
    if (!record || !account) throw new Error('Read the wallet account first.')
    let g = issueGrant({ scenario: record.scenario, tender: record.tender, wallet: account, statement, hours, now: new Date() })
    if (record.contract) {
      const rt = await loadMidnight()
      g = rt.demoFlow.bindGrantToRecord(g, record, await verify(record))
    }
    saveGrant(g); setGrant(g); setGrantIssue([])
  })

  if (loadProblems.length) return <Callout kind="critical" title="The stored demonstration record was refused.">{loadProblems.join(' ')} Nothing was changed; inspect browser storage before continuing.</Callout>

  return <div className="stack">
    <section className="panel" aria-labelledby="ready-h">
      <div className="panel-head"><div><h2 id="ready-h">Readiness</h2><p>All reads are public information. The wallet funding account is separate from the buyer and supplier identities.</p></div></div>
      <div className="panel-body stack small">
        <p>Wallet: {session ? <><strong>{session.name}</strong> ({session.rdns}) · {session.status.status === 'connected' ? `network ${session.status.networkId}` : 'disconnected'}</> : 'not connected (use the Wallet page)'}</p>
        <p>Account: {account ? <Hash value={account.address} label="unshielded address" full /> : 'not read'} · DUST: {dust ? `${formatDust(dust.balance)} of cap ${formatDust(dust.cap)}` : 'not read'} · Local prover: {prover ?? 'not checked'}</p>
        <div className="form-actions"><button type="button" className="btn small" disabled={!session || !!busy} onClick={() => void readAccount()}>Read wallet account and DUST balance</button><button type="button" className="btn small" disabled={!!busy} onClick={() => void checkProver()}>Check local prover</button></div>
      </div>
    </section>

    <section className="panel" aria-labelledby="scen-h">
      <div className="panel-head"><div><h2 id="scen-h">Synthetic scenario</h2><p>Illustrative values only. Identity secrets are generated in this browser and stored encrypted before use; only public identities are shown.</p></div><Badge tone={record ? 'positive' : 'neutral'}>{record ? record.scenario : 'Not created'}</Badge></div>
      <div className="panel-body stack small">
        {!record && <div><button type="button" className="btn" disabled={!!busy} onClick={() => void createScenario()}>Create synthetic scenario</button></div>}
        {record && <dl className="kv">
          <dt>Title</dt><dd>{record.title}</dd>
          <dt>Tender id</dt><dd><Hash value={record.tender} label="tender" /></dd>
          <dt>Buyer identity</dt><dd><Hash value={record.buyerIdentity} label="buyer" /></dd>
          <dt>Supplier identity</dt><dd><Hash value={record.supplierIdentity} label="supplier" /></dd>
          <dt>Rules</dt><dd>Budget LKR 20,000,000.00; minimum experience 3 years, warranty 2 years; one approved supplier (synthetic, ceilings 10 / 5)</dd>
          <dt>Sealed bid</dt><dd>{SEALED_BID_SUMMARY}</dd>
          <dt>Privacy</dt><dd>{PRIVACY_NOTE}</dd>
          <dt>Windows</dt><dd>{record.config ? <>submission closes {when(record.config.submissionEnd)}, reveal closes {when(record.config.revealEnd)}</> : `submission closes ${record.schedule.submissionMinutes} min after deployment is prepared (T0), reveal ${record.schedule.revealMinutes} min later; not started`}</dd>
          <dt>Contract</dt><dd>{record.contract ? <Hash value={record.contract} label="contract" full /> : record.expectedAddress ? <>prepared address <Hash value={record.expectedAddress} label="address" /> (not bound)</> : '—'}</dd>
        </dl>}
      </div>
    </section>

    {record && <GrantPanel buildEnabled={buildEnabled} record={record} grant={grant} issues={grantIssue} account={account} busy={!!busy} onApprove={approve} onWithdraw={() => { saveGrant(null); setGrant(null) }} />}

    {record && <section className="panel" aria-labelledby="life-h">
      <div className="panel-head"><div><h2 id="life-h">Lifecycle</h2><p>Steps run strictly in order. A wallet response never finalizes a step; an uncertain step is never resubmitted and blocks the next one until observed.</p></div>
        <button type="button" className="btn small" disabled={!record.expectedAddress || record.steps.deploy.stage !== 'finalized' || !!busy} onClick={() => void run('Verify', async () => { await verify(record) })}>Verify on Midnight Preview</button></div>
      <div className="panel-body stack small">
        {next && <div className="txp-panel"><p className="small"><span className="muted">Current step:</span> <strong>{LABEL[next]}</strong> · {ACTOR[next]}</p>
          <TxProgressIndicator label={`${LABEL[next]} progress`} stage={record.steps[next].stage} observing={record.steps[next].observing} disabled={buildEnabled ? undefined : 'Submission is disabled in this build: steps can be proved locally but not submitted.'} /></div>}
        {!next && <p className="small" role="status"><Icon name="checkCircle" size={16} /> All eight steps are finalized and observed on chain.</p>}
        {report && <p className="xsmall muted">Verification: {report.status}, level {report.level}, phase {report.phase ?? '—'}, observed {report.observedAt}.</p>}
        <div className="table-wrap"><table className="table"><caption className="sr-only">Demonstration steps</caption><thead><tr><th>Step</th><th>Actor</th><th>ZK proof</th><th>Stage</th><th>Transaction</th><th /></tr></thead><tbody>
          {DEMO_OPERATIONS.map(op => {
            const s = record.steps[op]
            const isNext = op === next
            return <tr key={op} data-step={op}>
              <td>{LABEL[op]}</td><td>{ACTOR[op]}</td><td>{ZK[op]}</td>
              <td><span className="txp-cell"><TxProgressDots stage={s.stage} observing={s.observing} />{txStageLabel[s.stage]}</span>{s.error ? <div className="xsmall error">{s.error}</div> : null}</td>
              <td>{s.txHash ? <Hash value={s.txHash} label="tx" /> : '—'}{s.blockHeight ? <div className="xsmall muted">block {s.blockHeight}</div> : null}</td>
              <td>
                {isNext && !isInFlight(s) && <button type="button" className="btn small" disabled={!!busy} onClick={() => void prepare(op)}>Prepare and prove locally</button>}
                {isInFlight(s) && s.stage !== 'awaiting-approval' && <button type="button" className="btn small" disabled={!!busy} onClick={() => void run('Observe', () => observe(op))}>Observe on chain</button>}
              </td>
            </tr>
          })}
        </tbody></table></div>
        {prepared && next === prepared.operation && <PreparedPanel prepared={prepared} decision={decision} busy={!!busy} onSubmit={() => void submit()} />}
        {decision && !decision.ok && next && <ul className="disabled-reason" aria-label="Why submission is blocked" style={{ margin: 0, paddingLeft: 18 }}>{decision.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
        {busy && <p role="status" className="small muted">{busy}…</p>}
        {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'error small' : 'small'}>{message.text}</p>}
      </div>
    </section>}

    {pending && <ConfirmPanel summary={pending.summary} prepared={prepared} record={record} onAnswer={ok => { pending.resolve(ok); setPending(null) }} />}
  </div>
}

function GrantPanel({ buildEnabled, record, grant, issues, account, busy, onApprove, onWithdraw }: { buildEnabled: boolean; record: DemoRecord; grant: DemonstrationGrant | null; issues: string[]; account: { rdns: string; address: string } | null; busy: boolean; onApprove: (statement: string, hours: number) => void; onWithdraw: () => void }) {
  const [statement, setStatement] = useState('')
  const [hours, setHours] = useState(3)
  const expected = approvalStatement(record.scenario)
  const matches = grant && grant.scenario === record.scenario && grant.tender === record.tender
  return <section className="panel" aria-labelledby="grant-h">
    <div className="panel-head"><div><h2 id="grant-h">Owner approval (demonstration grant)</h2><p>A client-side interlock against mistakes, not a security boundary: the contract still enforces identities, deadlines and phases.</p></div>
      <Badge tone={!buildEnabled ? 'neutral' : matches && Date.parse(grant!.expiresAt) > Date.now() ? 'positive' : 'warning'}>{!buildEnabled ? 'Disabled in this build' : matches ? (Date.parse(grant!.expiresAt) > Date.now() ? 'Active' : 'Expired') : 'Not approved'}</Badge></div>
    <div className="panel-body stack small">
      {issues.length > 0 && <p className="error">A stored grant was refused: {issues.join(' ')}</p>}
      {!buildEnabled && <p>{GRANTS_DISABLED}</p>}
      {buildEnabled && matches && <p>Scope: {grant!.scenario}, Midnight Preview, wallet {grant!.wallet.address.slice(0, 24)}…, steps {grant!.operations.join(' → ')}; contract {grant!.contract ?? 'bound after the verified deployment'}; expires {new Date(grant!.expiresAt).toLocaleString()}. <button type="button" className="btn small" onClick={onWithdraw}>Withdraw approval</button></p>}
      {buildEnabled && !matches && <>
        <p>Approve only after reviewing the scenario. The grant binds this scenario, its tender, Midnight Preview and the wallet account read above, for at most {MAX_GRANT_SECONDS / 3600} hours. Type exactly: <code>{expected}</code></p>
        <div className="form-actions"><div className="field" style={{ minWidth: 320 }}><label htmlFor="grant-statement">Approval statement</label><input id="grant-statement" value={statement} onChange={e => setStatement(e.target.value)} autoComplete="off" /></div>
          <div className="field"><label htmlFor="grant-hours">Valid for (hours)</label><select id="grant-hours" value={hours} onChange={e => setHours(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map(h => <option key={h} value={h}>{h}</option>)}</select></div>
          <button type="button" className="btn primary" disabled={busy || !account || statement.trim() !== expected} onClick={() => onApprove(statement, hours)}>Approve demonstration grant</button></div>
        {!account && <p className="xsmall muted">Read the wallet account first (Readiness).</p>}
      </>}
    </div>
  </section>
}

function PreparedPanel({ prepared, decision, busy, onSubmit }: { prepared: DemoPrepared; decision: GrantDecision | null; busy: boolean; onSubmit: () => void }) {
  return <div className="panel panel-body stack small" style={{ background: '#f8fafc' }}>
    <strong>{LABEL[prepared.operation]} — prepared locally, not submitted</strong>
    <p>Zero-knowledge proofs: {prepared.zkProofs || 'none (no circuit)'} · {prepared.bytes.toLocaleString()} bytes · local stage {prepared.provingMs} ms · valid until {prepared.ttl.toLocaleString()}</p>
    <p>Estimated fee (unbalanced, lower bound): {formatDust(prepared.feeEstimate)}; with 3-block margin {formatDust(prepared.feeEstimateMargin)}. Refused above {formatDust(prepared.feeLimit)}. Required DUST balance: {formatDust(prepared.minDustBalance)}.</p>
    <p className="xsmall muted" style={{ margin: 0 }}>Public on-chain once submitted:</p>
    <ul style={{ margin: 0, paddingLeft: 18 }}>{prepared.publicValues.map(([k, v]) => <li key={k}>{k}: <code>{v}</code></li>)}</ul>
    {prepared.privateValues.length > 0 && <><p className="xsmall muted" style={{ margin: 0 }}>Private, shown only to you from your vault (not disclosed on-chain by this transaction):</p>
    <ul style={{ margin: 0, paddingLeft: 18 }} aria-label="Private values">{prepared.privateValues.map(([k, v]) => <li key={k}>{k}: <code>{v}</code></li>)}</ul></>}
    <div><button type="button" className="btn primary small" disabled={busy || !decision?.ok} onClick={onSubmit}>Balance with wallet and review</button></div>
  </div>
}

function ConfirmPanel({ summary, prepared, record, onAnswer }: { summary: BalancedSummary; prepared: DemoPrepared | null; record: DemoRecord | null; onAnswer: (ok: boolean) => void }) {
  return <section className="panel" role="dialog" aria-modal="false" aria-labelledby="confirm-h" style={{ borderColor: '#b45309' }}>
    <div className="panel-head"><div><h2 id="confirm-h">Confirm public submission</h2><p>Read from the balanced transaction bytes, not from the wallet's description. Submitting publishes this transaction on Midnight Preview.</p></div></div>
    <div className="panel-body stack small">
      <dl className="kv">
        <dt>Operation</dt><dd>{LABEL[summary.operation as DemoOperation] ?? summary.operation}</dd>
        <dt>Network</dt><dd>Midnight Preview (testnet)</dd>
        <dt>Contract</dt><dd><Hash value={summary.address} label="contract" full /></dd>
        <dt>Transaction hash</dt><dd><Hash value={summary.txHash} label="tx" full /></dd>
        <dt>Fee the wallet pays</dt><dd>{formatDust(summary.dustFeePaid)} in {summary.dustSpends} DUST spend(s); ledger fee {formatDust(summary.ledgerFee)}{prepared ? `; estimate was ${formatDust(prepared.feeEstimate)}` : ''}</dd>
        <dt>Valid until</dt><dd>{summary.ttl.toLocaleString()}</dd>
        <dt>Token transfers</dt><dd>{summary.unshieldedInputs + summary.unshieldedOutputs + summary.shieldedOffers === 0 ? 'none' : 'present (would have been refused)'}</dd>
        {record?.config && <><dt>Contract windows</dt><dd>submission closes {when(record.config.submissionEnd)}; reveal closes {when(record.config.revealEnd)}</dd></>}
        {prepared?.publicValues.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd><code>{v}</code></dd></Fragment>)}
      </dl>
      {prepared && prepared.privateValues.length > 0 && <div className="small"><p style={{ margin: 0 }}>Private, shown only to you from your vault (not disclosed on-chain by this transaction):</p><ul style={{ margin: 0, paddingLeft: 18 }} aria-label="Private values">{prepared.privateValues.map(([k, v]) => <li key={k}>{k}: <code>{v}</code></li>)}</ul></div>}
      <p className="xsmall muted">Not available from the connector: whether the wallet prompts again on submit, and the wallet's own fee preview. After submission the step stays "submitted" until this page observes it finalized.</p>
      <div className="form-actions"><button type="button" className="btn primary" onClick={() => onAnswer(true)}>Confirm and submit</button><button type="button" className="btn" onClick={() => onAnswer(false)}>Cancel (nothing is submitted)</button></div>
    </div>
  </section>
}
