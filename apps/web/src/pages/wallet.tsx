import { useState } from 'react'
import { useWallet } from '../components/WalletProvider'
import { Badge, Disclosure, PageHeader, SecuritySummary } from '../components/ui'
import { TxProgressIndicator, TxStateTable } from '../components/txprogress'
import { TX_ALTERNATES } from '../components/txprogress-model'
import { grantsEnabledInBuild } from '../lib/midnight/grant'
import { CIRCUIT_NAMES } from '../lib/midnight/artifacts'
import { checkLocalProver, loadMidnight, type ProverStatus } from '../lib/midnight/loader'
import type { RehearsalResult, RehearsalStep } from '../lib/midnight/rehearsal'
import type { SelfTestResult } from '../lib/midnight/selftest'
import { txStageLabel } from '../lib/transaction'
import { TRANSACTION_BUILDER_VALIDATED, USED_METHODS, walletCapability } from '../lib/wallet'

const errText = (err: unknown) => err instanceof Error ? `${err.name}: ${err.message.slice(0, 240)}` : 'Unexpected failure.'

export function WalletPage() {
  const { wallets, session, busy, error, connect, disconnect, refresh, rediscover } = useWallet()
  const [prover, setProver] = useState<ProverStatus | null>(null)
  const [artifacts, setArtifacts] = useState<{ ok: boolean; count: number; detail: string } | null>(null)
  const [selfTest, setSelfTest] = useState<SelfTestResult | { error: string } | null>(null)
  const [rehearsal, setRehearsal] = useState<{ steps: RehearsalStep[]; result?: RehearsalResult; error?: string } | null>(null)
  const [running, setRunning] = useState<string | null>(null)

  const view = walletCapability({ wallets, connection: session?.status ?? null, provingProviderExposed: !!session?.provingProvider, transactionBuilderValidated: TRANSACTION_BUILDER_VALIDATED })
  const tone = view.state === 'ready' ? 'positive' : view.state === 'wallet-unavailable' || view.state === 'disconnected' ? 'neutral' : view.state === 'connected' ? 'info' : 'critical'

  const task = async (name: string, fn: () => Promise<void>) => { setRunning(name); try { await fn() } finally { setRunning(null) } }
  const verifyArtifacts = () => task('artifacts', async () => {
    try {
      const rt = await loadMidnight()
      for (const c of CIRCUIT_NAMES) { await rt.artifacts.getVerifierKey(c); await rt.artifacts.getZKIR(c) }
      setArtifacts({ ok: true, count: rt.artifacts.verifiedPaths().length, detail: `Every file matched the pinned manifest (${rt.artifacts.manifest.contractVersion}, compiler ${rt.artifacts.manifest.compilerVersion}).` })
    } catch (err) { setArtifacts({ ok: false, count: 0, detail: errText(err) }) }
  })
  const runSelfTest = () => task('selftest', async () => {
    try { setSelfTest((await loadMidnight()).selftest.goldenVectorSelfTest()) } catch (err) { setSelfTest({ error: errText(err) }) }
  })
  const runRehearsal = () => task('rehearsal', async () => {
    const steps: RehearsalStep[] = []
    setRehearsal({ steps })
    try {
      const rt = await loadMidnight()
      const status = await checkLocalProver(); setProver(status)
      if (status.state !== 'available') throw new Error(`Local proof server unavailable (${status.reason}).`)
      const result = await rt.rehearsal.runLocalRehearsal({ artifacts: rt.artifacts, prover: rt.procurement.createLocalProvingProvider(rt.artifacts), onStep: s => { steps.push(s); setRehearsal({ steps: [...steps] }) } })
      setRehearsal({ steps: [...steps], result })
    } catch (err) { setRehearsal({ steps: [...steps], error: errText(err) }) }
  })

  const buildEnabled = grantsEnabledInBuild()
  return <>
    <PageHeader eyebrow="Advanced · Midnight Preview" title="Wallet and local proving" icon="wallet" lede="Connect a Midnight wallet, check local proving and rehearse the procurement flow on this machine." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Wallet' }]} />
    <div className="stack">
      <SecuritySummary items={[
        { icon: 'lock', title: 'Proofs are generated locally.', text: "Private inputs go only to the proof server on this machine, through this page's own origin." },
        buildEnabled
          ? { icon: 'alert', tone: 'warning', title: 'Submission needs an approved grant.', text: 'Only on the Live demo page, for the one owner-approved demonstration tender. Never from this page.' }
          : { icon: 'lock', title: 'Transaction submission is disabled in this build.', text: 'Prepared transactions are never balanced, signed or submitted.' },
        { icon: 'key', title: 'Wallet connection does not grant procurement rights.', text: 'A wallet pays fees; it does not identify you as a buyer or supplier.' },
      ]} details={<>
        <p><strong>What the browser does.</strong> Identity derivation, v2 commitments and every procurement circuit run here through the generated Compact module and ledger WASM, using artifacts checked against a pinned SHA-256 manifest. Proofs come from the local proof server only.</p>
        <p><strong>When submission is possible.</strong> Only on the demonstration page, for the one owner-approved demonstration tender, under a scoped and expiring grant, in a build made with demonstration grants enabled. Everywhere else prepared transactions are never balanced, signed or submitted, and there is no simulated success.</p>
        <p><strong>Authorization is separate.</strong> Buyer and supplier rights come from application secrets proved in-circuit. A connected wallet pays fees and balances transactions.</p>
      </>} />
      <div className="grid-2 align-start">
        <section className="panel" aria-labelledby="cap-h">
          <div className="panel-head"><h2 id="cap-h">Wallet capability</h2><Badge tone={tone}>{view.label}</Badge></div>
          <div className="panel-body stack">
            <p>{view.detail}</p>
            {view.blockers.length > 0 && <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{view.blockers.map(b => <li key={b}>{b}</li>)}</ul>}
            {error && <p className="error small" role="alert">{error}</p>}
            {session && <dl className="kv small">
              <dt>Wallet</dt><dd>{session.name} <span className="muted">({session.rdns}, connector {session.apiVersion})</span></dd>
              <dt>Status</dt><dd>{session.status.status === 'connected' ? `Connected · network "${session.status.networkId}"` : 'Disconnected'}</dd>
              <dt>Services</dt><dd>{session.configuration ? `indexer ${new URL(session.configuration.indexerUri).host} · node ${new URL(session.configuration.substrateNodeUri).host} · prover ${session.configuration.proverServerUri ? new URL(session.configuration.proverServerUri).host : 'not reported'}` : 'Not reported'}</dd>
              <dt>Methods</dt><dd>{session.missingMethods.length === 0 ? `All used methods present (${USED_METHODS.length})` : `Missing: ${session.missingMethods.join(', ')}`}</dd>
              <dt>Connected at</dt><dd>{session.connectedAt}</dd>
            </dl>}
            {session && session.configIssues.length > 0 && <ul className="small warning-list" style={{ margin: 0, paddingLeft: 18 }}>{session.configIssues.map(i => <li key={i}>{i}</li>)}</ul>}
            {session && <div className="form-actions"><button type="button" className="btn small" onClick={() => void refresh()}>Refresh status</button><button type="button" className="btn small" onClick={disconnect}>Forget connection</button></div>}
          </div>
        </section>
        <section className="panel" aria-labelledby="det-h">
          <div className="panel-head"><h2 id="det-h">Detected connectors</h2><button type="button" className="btn small" onClick={rediscover}>Detect again</button></div>
          {wallets.length === 0 ? <div className="state"><h3>No Midnight wallet detected</h3><p>Install a Midnight wallet extension (DApp connector API 4.x) in this browser profile, then reload.</p><p className="xsmall muted">window.midnight is not present.</p></div> :
            <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Detected DApp connectors</caption><thead><tr><th scope="col">Wallet</th><th scope="col">Connector API</th><th scope="col">Support</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>{wallets.map(w => <tr key={w.key}><td data-label="Wallet"><span className="cell-title">{w.name}</span><div className="cell-sub">{w.rdns}</div></td><td data-label="Connector API">{w.apiVersion || 'unknown'}</td><td data-label="Support">{w.supported ? <Badge tone="positive">Supported version</Badge> : <Badge tone="critical">{w.reason}</Badge>}</td>
                <td data-label="Action"><button type="button" className="btn small" disabled={!w.supported || busy} onClick={() => void connect(w.key)}>{busy ? 'Waiting for wallet…' : session?.key === w.key ? 'Reconnect' : 'Connect on Preview'}</button></td></tr>)}</tbody></table></div>}
        </section>
      </div>
        <section className="panel" aria-labelledby="local-h">
          <div className="panel-head"><div><h2 id="local-h">Local proving readiness</h2><p>Check the proof server, the pinned artifacts and the reference vectors. Private witnesses stay on this machine.</p></div></div>
          <div className="panel-body stack small">
            <div className="form-actions">
              <button type="button" className="btn small" disabled={!!running} onClick={() => void task('prover', async () => setProver(await checkLocalProver()))}>Check local proof server</button>
              <button type="button" className="btn small" disabled={!!running} onClick={() => void verifyArtifacts()}>{running === 'artifacts' ? 'Verifying artifacts…' : 'Verify proving artifacts'}</button>
              <button type="button" className="btn small" disabled={!!running} onClick={() => void runSelfTest()}>Run golden-vector self-test</button>
            </div>
            {prover && <p role="status">Proof server: {prover.state === 'available' ? <Badge tone="positive">{`Available · ${prover.version}`}</Badge> : <Badge tone="critical">{`Unavailable · ${prover.reason}`}</Badge>}</p>}
            {artifacts && <p role="status" className={artifacts.ok ? '' : 'error'}>Artifacts: {artifacts.ok ? `${artifacts.count} files verified. ` : 'Verification failed (fail closed). '}{artifacts.detail}</p>}
            {selfTest && <p role="status" className={'error' in selfTest || selfTest.mismatches.length ? 'error' : ''}>{'error' in selfTest ? `Self-test could not run: ${selfTest.error}` : selfTest.mismatches.length === 0 ? `Golden vectors: ${selfTest.identities} identities and ${selfTest.commitments} commitments match the Node reference exactly (synthetic inputs).` : `Golden vector mismatch: ${selfTest.mismatches.join('; ')}`}</p>}
          </div>
        </section>
        <section className="panel" aria-labelledby="reh-h">
          <div className="panel-head"><div><h2 id="reh-h">Local procurement rehearsal</h2><p>Runs the full procurement flow against a local ledger with local zero-knowledge proofs. Synthetic identities; nothing is submitted.</p></div>
            <button type="button" className="btn small" disabled={!!running} onClick={() => void runRehearsal()}>{running === 'rehearsal' ? 'Proving…' : 'Run local rehearsal'}</button></div>
          <div className="panel-body stack small">
            <details className="callout-more"><summary>About the rehearsal</summary><div className="callout-more-body">Deploy, revoke, publish, submit, advance, reveal, evaluate and award against a local ledger. The six circuit calls carry genuine zero-knowledge proofs; deploy and the maintenance revocation carry none. Synthetic identities; nothing is balanced or submitted.</div></details>
          {rehearsal && <>
            {rehearsal.steps.length > 0 && <div className="table-wrap"><table className="data"><caption className="sr-only">Rehearsal steps</caption><thead><tr><th scope="col">Operation</th><th scope="col">Actor</th><th scope="col">Stage</th><th scope="col">Zero-knowledge proof</th><th scope="col">Stage time</th><th scope="col">Size</th></tr></thead>
              <tbody>{rehearsal.steps.map((s, i) => <tr key={i}><td>{s.operation}</td><td>{s.actor}</td><td>{s.stage}</td><td>{s.zkProof ? 'Yes (local prover)' : 'None (no circuit)'}</td><td>{s.stageMs} ms</td><td>{s.bytes} bytes</td></tr>)}</tbody></table></div>}
            {rehearsal.result && <p role="status">Finished: final phase {rehearsal.result.finalPhase}, winner {rehearsal.result.winnerMatches ? 'matches the expected lowest valid bid' : 'does NOT match'}, {rehearsal.result.verifiedArtifacts} verified artifacts, fee balancing {rehearsal.result.feeBalancing}.</p>}
            {rehearsal.error && <p className="error" role="alert">Rehearsal stopped: {rehearsal.error}</p>}
          </>}
          </div>
        </section>
        <section className="panel" aria-labelledby="tx-h">
          <div className="panel-head"><div><h2 id="tx-h">How a transaction progresses</h2><p>A step is finalized only after this page independently observes it on chain with the expected state change.</p></div>
            <Badge tone="neutral">{buildEnabled ? 'Live demo only, with a grant' : 'Submission disabled in this build'}</Badge></div>
          <div className="panel-body stack">
            <TxProgressIndicator label="Transaction stages" showStatus={false} disabled={buildEnabled ? 'From this page, transactions stop after local proving. Submission happens only on the Live demo page under an approved grant.' : 'Submission is disabled in this build: stages after Prove cannot start.'} />
            <p className="small txp-alts"><span className="muted">Shown separately if they occur:</span> {TX_ALTERNATES.map(a => <Badge key={a} tone="neutral">{txStageLabel[a]}</Badge>)}</p>
            <Disclosure summary="Detailed state model" icon="list" hint="Every state and its stage"><TxStateTable /></Disclosure>
          </div>
        </section>
    </div>
  </>
}
