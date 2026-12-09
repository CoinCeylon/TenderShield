// Shared procurement-operation UI: on-chain publication verification, per-operation authorization
// decisions, and local construction + genuine local proving. Submission controls stay disabled
// (M06-A); nothing here simulates success.
import { useCallback, useEffect, useState } from 'react'
import type { TenderDetail } from '@tendershield/shared'
import type { CircuitName } from '../lib/midnight/artifacts'
import { authorize, SUBMISSION_NOT_AUTHORIZED, type AuthorizationContext, type Decision, type Operation } from '../lib/midnight/authorization'
import { checkLocalProver, loadMidnight } from '../lib/midnight/loader'
import type { VerificationReport } from '../lib/midnight/publication'
import { txStageLabel, type TxStage } from '../lib/transaction'
import { vault } from '../lib/vault/instance'
import { useWallet } from './WalletProvider'
import { hasCommitment, OPERATION_LABEL, roleContext } from './operations-model'
import { Badge } from './ui'

const LEVEL_LABEL: Record<VerificationReport['level'], string> = { none: 'Not verified', deployment: 'Deployment verified', revoked: 'Revocation verified (publication allowed)', published: 'Full configuration verified (participation allowed)' }

export function VerificationPanel({ report, running, error, onRun }: { report: VerificationReport | null; running: boolean; error: string | null; onRun: () => void }) {
  const tone = !report ? 'neutral' : report.status === 'verified' ? 'positive' : report.status === 'unavailable' ? 'warning' : 'critical'
  return <section className="panel" aria-labelledby="verify-h">
    <div className="panel-head"><div><h2 id="verify-h">Publication verification</h2><p>Independent check against Midnight Preview (indexer and node RPC). The public index only supplies transaction hashes to look up.</p></div>
      <Badge tone={tone}>{report ? `${report.status === 'verified' ? 'Verified' : report.status === 'unavailable' ? 'Provider unavailable' : 'Failed'} · ${LEVEL_LABEL[report.level]}` : 'Not run'}</Badge></div>
    <div className="panel-body stack small">
      <div><button type="button" className="btn" onClick={onRun} disabled={running}>{running ? 'Verifying on Midnight Preview…' : report ? 'Verify again' : 'Verify on Midnight Preview'}</button></div>
      {error && <p className="error" role="alert">{error}</p>}
      {report && <>
        <ul className="checklist" aria-label="Verification checks" style={{ margin: 0, paddingLeft: 18 }}>
          {report.checks.map(c => <li key={c.id}><strong>{c.ok ? 'Pass' : 'Fail'}</strong> — {c.label}: <span className="muted">{c.detail}</span></li>)}
        </ul>
        <p className="xsmall muted">Phase {report.phase ?? 'unknown'} · finalized height {report.facts.finalizedHeight ?? '—'} · authority committee {report.facts.committee ?? '—'}, threshold {report.facts.threshold ?? '—'}, counter {report.facts.counter ?? '—'} · observed {report.observedAt}. {report.scope}</p>
      </>}
    </div>
  </section>
}

export interface PreparedResult { operation: Operation; stage: TxStage; provingMs?: number; bytes?: number; identifiers?: string[]; error?: string }

export function OperationCard({ operation, decision, result, busy, onPrepare }: { operation: Operation; decision: Decision; result?: PreparedResult; busy: boolean; onPrepare?: () => void }) {
  const id = `op-${operation}`
  return <div className="panel panel-body stack small" style={{ background: '#f8fafc' }} data-operation={operation}>
    <div className="form-actions" style={{ justifyContent: 'space-between' }}>
      <strong>{OPERATION_LABEL[operation]}</strong>
      <Badge tone={decision.canPrepare ? 'info' : 'neutral'}>{decision.canPrepare ? 'Can prepare locally' : 'Blocked'}</Badge>
    </div>
    {!decision.canPrepare && <ul id={`${id}-why`} className="disabled-reason" style={{ margin: 0, paddingLeft: 18 }}>{decision.prepareBlockers.map(b => <li key={b}>{b}</li>)}</ul>}
    {decision.advisories.length > 0 && <ul className="xsmall muted" style={{ margin: 0, paddingLeft: 18 }}>{decision.advisories.map(a => <li key={a}>Advisory: {a}</li>)}</ul>}
    <div className="form-actions">
      <button type="button" className="btn small" disabled={!decision.canPrepare || busy || !onPrepare} aria-describedby={decision.canPrepare ? undefined : `${id}-why`} onClick={onPrepare}>{busy ? 'Preparing and proving…' : 'Prepare and prove locally'}</button>
      <button type="button" className="btn small" disabled aria-describedby={`${id}-submit`}>Balance and submit with wallet</button>
    </div>
    <ul id={`${id}-submit`} className="disabled-reason" style={{ margin: 0, paddingLeft: 18 }}>{(decision.submitBlockers.length ? decision.submitBlockers : [SUBMISSION_NOT_AUTHORIZED]).map(b => <li key={b}>{b}</li>)}</ul>
    {result && <p role="status" className={result.error ? 'error' : ''}>{txStageLabel[result.stage]}{result.error ? `: ${result.error}` : ''}{result.provingMs !== undefined ? ` · proof ${result.provingMs} ms · ${result.bytes} bytes · ${result.identifiers?.length ?? 0} identifier(s)` : ''}</p>}
  </div>
}

/** Operations panel for an indexed tender (buyer, supplier and permissionless operations). */
export function TenderOperations({ detail, portal, report }: { detail: TenderDetail; portal: 'buyer' | 'supplier'; report: VerificationReport | null }) {
  const { session } = useWallet()
  const [ctx, setCtx] = useState<Awaited<ReturnType<typeof roleContext>> | null>(null)
  const [prover, setProver] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<Operation | null>(null)
  const [results, setResults] = useState<Partial<Record<Operation, PreparedResult>>>({})
  const [loadError, setLoadError] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    setLoadError(null)
    try { setCtx(await roleContext(detail, report)); setProver((await checkLocalProver()).state === 'available') } catch (err) { setLoadError(err instanceof Error ? err.message : 'Could not read the vault.') }
  }, [detail, report])
  // Re-read vault identities and prover health whenever a new verification report arrives.
  useEffect(() => { if (report) void refresh() }, [report, refresh])
  const l = report?.snapshot?.ledger
  const supplierBytes = ctx?.supplierHandle
  const base: AuthorizationContext = {
    wallet: { connected: session?.status.status === 'connected', networkId: session?.status.status === 'connected' ? session.status.networkId : null },
    // Only the local prover is used for private witnesses; artifacts count as verified once verification loaded the pinned verifier keys.
    provingAvailable: !!prover, artifactsVerified: !!report?.snapshot,
    verification: report ? { status: report.status, level: report.level, phase: report.phase } : null,
    buyer: { identityMatches: !!ctx?.buyerSecretHandle, maintenanceKeyStored: false, maintenanceKeyMatches: false, draftValid: false },
    supplier: { enrolled: !!supplierBytes, hasCommitment: !!(l && supplierBytes && report?.snapshot && hasCommitment(report, supplierBytes)), openingStored: !!ctx?.openingStored, openingMatchesCommitment: !!ctx?.openingMatches, revealed: false },
    state: { nextIndex: l ? Number(l.nextIndex) : 0, winnerPresent: !!l?.winnerPresent, submissionEnd: Number(detail.rules.submissionEnd), revealEnd: Number(detail.rules.revealEnd) },
    nowSeconds: Math.floor(Date.now() / 1000), inFlight: false,
  }
  const ops: Operation[] = portal === 'buyer' ? ['publish', 'cancel', 'advance', 'evaluate', 'award', 'noAward'] : ['submit', 'reveal', 'advance', 'evaluate', 'noAward']
  const prepare = async (op: Operation) => {
    if (!report?.snapshot) return
    setBusy(op)
    setResults(r => ({ ...r, [op]: { operation: op, stage: 'preparing' } }))
    const secrets: Uint8Array[] = []
    try {
      const rt = await loadMidnight()
      const p = rt.procurement
      const witness: Parameters<typeof p.constructCall>[0]['witness'] = {}
      if (['publish', 'cancel', 'award'].includes(op) && ctx?.buyerSecretHandle) {
        const s = await vault.loadSecret({ network: 'midnight-preview', kind: 'buyer-identity', handle: ctx.buyerSecretHandle })
        if (s) { witness.identitySecret = p.fromHex(s.secret, 32); secrets.push(witness.identitySecret) }
      }
      if ((op === 'submit' || op === 'reveal') && ctx?.supplierHandle) {
        const bid = await vault.load({ network: 'midnight-preview', contract: detail.contract, tender: detail.rules.tender, supplier: ctx.supplierHandle })
        if (bid) { Object.assign(witness, { identitySecret: bid.identitySecret, amount: bid.amount, experience: bid.experience, warranty: bid.warranty, nonce: bid.nonce }); secrets.push(bid.identitySecret, bid.nonce) }
      }
      const now = Math.floor(Date.now() / 1000)
      const constructed = await p.constructCall({ circuit: op as CircuitName, address: detail.contract, state: report.snapshot.state, parameters: report.snapshot.parameters, witness, timeSeconds: now, ttl: new Date((now + 600) * 1000) })
      setResults(r => ({ ...r, [op]: { operation: op, stage: 'proving' } }))
      const proven = await p.proveTransaction(constructed, p.createLocalProvingProvider(rt.artifacts))
      p.prepareForWallet(proven, secrets)
      setResults(r => ({ ...r, [op]: { operation: op, stage: 'prepared', provingMs: proven.provingMs, bytes: proven.bytes, identifiers: proven.identifiers } }))
    } catch (err) {
      setResults(r => ({ ...r, [op]: { operation: op, stage: 'failed', error: err instanceof Error ? err.message.slice(0, 240) : 'Preparation failed.' } }))
    } finally { for (const s of secrets) s.fill(0); setBusy(null) }
  }
  return <section className="panel" aria-labelledby="ops-h">
    <div className="panel-head"><div><h2 id="ops-h">{portal === 'buyer' ? 'Buyer operations' : 'Supplier operations'}</h2><p>Each operation has its own prerequisites; deadlines shown are advisory (block time decides). A connected wallet does not grant buyer or supplier rights.</p></div>
      <button type="button" className="btn small" onClick={() => void refresh()}>{ctx ? 'Re-check vault and prover' : 'Check vault and prover'}</button></div>
    <div className="panel-body stack">
      {loadError && <p className="error small" role="alert">{loadError}</p>}
      {!report && <p className="small muted">Run publication verification first: every operation depends on it.</p>}
      {ctx === null && <p className="small muted">Vault identities and the local prover have not been checked yet{vault.unlocked ? '' : ' (the vault is locked; unlock it from the private vault page)'}.</p>}
      <div className="grid-2">{ops.map(op => <OperationCard key={op} operation={op} decision={authorize(op, base)} result={results[op]} busy={busy === op} onPrepare={() => void prepare(op)} />)}</div>
    </div>
  </section>
}
