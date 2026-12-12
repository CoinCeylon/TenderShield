// M06-B1 demonstration flow: joins the scoped grant, the guarded wallet runner and independent
// observation for one scenario step. No React and no globals, so it is driven by unit tests with
// a mock wallet and a mock chain; the page only supplies the wallet, storage and confirmation UI.
import { advanceTx, isInFlight, type TxProgress } from '../transaction'
import type { ChainClient } from './chain'
import { bindDeployment, checkGrant, DEMO_OPERATIONS, grantProblems, type DemoOperation, type DemonstrationGrant, type GrantDecision } from './grant'
import { deploymentBinding, grantRequest, observationContext, staleness, stepAddress, type DemoPrepared, type DemoRecord } from './demonstration'
import type { VerificationReport } from './publication'
import { balanceAndSubmit, observeOnce, PreflightError, withSubmissionLock, type BalancedInspector, type BalancedSummary, type SubmitWallet } from './runner'
import { stateHexOf } from './demonstration'

export interface FlowWallet {
  api: SubmitWallet
  /** Re-reads the connected account (rdns + public unshielded address) immediately before each check. */
  readAccount(): Promise<{ rdns: string; address: string } | null>
}

/** Grant decision for a step using a fresh wallet status and account read (never cached values). */
export async function decide(args: { wallet: FlowWallet | null; record: DemoRecord; operation: DemoOperation; grant: unknown; report: VerificationReport | null; now: Date; buildEnabled?: boolean }): Promise<GrantDecision> {
  let network: string | null = null, account: { rdns: string; address: string } | null = null
  if (args.wallet) {
    try { const s = await args.wallet.api.getConnectionStatus(); network = s.status === 'connected' ? s.networkId : null } catch { network = null }
    try { account = await args.wallet.readAccount() } catch { account = null }
  }
  return checkGrant(args.grant, grantRequest(args.record, args.operation, { network, wallet: account, report: args.report, now: args.now }), args.buildEnabled)
}

/** Marks a step as locally prepared (identifiers recorded) after genuine construction and proving. */
export function markPrepared(record: DemoRecord, prepared: DemoPrepared, now: Date = new Date()): DemoRecord {
  // 'prepare' is only valid from idle, prepared, user-rejected or failed: never while a submission may exist.
  let p: TxProgress = advanceTx(record.steps[prepared.operation], { type: 'prepare' }, now)
  p = advanceTx(advanceTx(p, { type: 'prove' }, now), { type: 'prepared', identifiers: prepared.prepared.identifiers }, now)
  return { ...record, steps: { ...record.steps, [prepared.operation]: p } }
}

/** Same step, byte for byte (stage, hash, identifiers, timestamps). */
const sameStep = (a: TxProgress | undefined, b: TxProgress | undefined) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b)

/**
 * Balance, confirm and submit one prepared step under the grant. Exclusive across tabs (Web
 * Locks) and, inside the lock, re-read from durable storage: the stored record must still show
 * this exact prepared step and no step in flight, so a stale tab, a reload or a replaced scenario
 * cannot start a second attempt. The stored step must again equal this attempt's own persisted
 * state immediately before submitTransaction. The record is saved at every stage change, the
 * transaction hash and time-to-live before submitTransaction.
 */
export async function submitStep(args: {
  wallet: FlowWallet; record: DemoRecord; prepared: DemoPrepared; grant: unknown; report: VerificationReport | null; chain: ChainClient
  save: (record: DemoRecord) => void; load: () => DemoRecord | null; confirm: (summary: BalancedSummary) => Promise<boolean>
  buildEnabled?: boolean; now?: () => Date; inspect?: BalancedInspector; locks?: LockManager
}): Promise<{ record: DemoRecord; summary: BalancedSummary | null }> {
  const op = args.prepared.operation
  const now = args.now ?? (() => new Date())
  return withSubmissionLock(async () => {
    const start = args.load()
    if (!start || start.scenario !== args.record.scenario) throw new PreflightError('The stored demonstration scenario differs from this page (changed in another tab?); reload. Nothing was sent.')
    if (!sameStep(start.steps[op], args.record.steps[op])) throw new PreflightError('This step changed in storage (another tab or a reload); reload the page and prepare again. Nothing was sent.')
    const busy = DEMO_OPERATIONS.filter(o => isInFlight(start.steps[o]))
    if (busy.length) throw new PreflightError(`Unresolved attempt for ${busy.join(', ')}; resolve it by observation first. Nothing was sent.`)
    if (JSON.stringify(start.steps[op].identifiers) !== JSON.stringify(args.prepared.prepared.identifiers)) throw new PreflightError('The prepared transaction is not the one recorded for this step; prepare again. Nothing was sent.')
    if (op !== 'deploy' && (!args.report?.snapshot || stateHexOf(args.report.snapshot.state) !== args.prepared.stateHex)) throw new PreflightError('The verification report does not describe the state this transaction was built on; verify and prepare again. Nothing was sent.')
    let current = start
    const { progress, summary } = await balanceAndSubmit({
      wallet: args.wallet.api, prepared: args.prepared.prepared, progress: current.steps[op], inspect: args.inspect,
      persist: p => { current = { ...current, steps: { ...current.steps, [op]: p } }; args.save(current) },
      limits: { params: args.prepared.params, feeLimit: args.prepared.feeLimit, minDustBalance: args.prepared.minDustBalance, now },
      guards: {
        // Evaluated against the durable record as it was when this attempt began (this attempt's own
        // awaiting-approval stage is not an earlier attempt), with wallet status, account, grant
        // expiry and the phase of the exact state the transaction was built on re-read each time.
        authorize: () => decide({ wallet: args.wallet, record: start, operation: op, grant: args.grant, report: args.report, now: now(), buildEnabled: args.buildEnabled }),
        staleness: async () => {
          if (!sameStep(args.load()?.steps[op], current.steps[op])) return 'This step was changed in storage by another tab or a reload.'
          return staleness({ chain: args.chain, record: current, prepared: args.prepared, now: now() })
        },
        confirm: args.confirm,
      },
    })
    current = { ...current, steps: { ...current.steps, [op]: progress } }
    args.save(current)
    return { record: current, summary }
  }, args.locks)
}

/**
 * One observation pass for a submitted step. Only an observation of the exact transaction,
 * finalized in a canonical block with the expected state transition, finalizes it. After the
 * deployment is finalized, the record (and the grant, when present) are bound to the contract
 * only once independent verification confirms the deployment.
 */
export async function observeStep(args: { record: DemoRecord; operation: DemoOperation; chain: ChainClient; grant: DemonstrationGrant | null; verify: (record: DemoRecord) => Promise<VerificationReport>; save: (record: DemoRecord) => void; saveGrant: (grant: DemonstrationGrant) => void; now?: Date }): Promise<{ record: DemoRecord; grant: DemonstrationGrant | null; note: string }> {
  const now = args.now ?? new Date()
  let record = args.record
  let p = record.steps[args.operation]
  const address = stepAddress(record, args.operation)
  if (!address || !p.txHash) return { record, grant: args.grant, note: 'Nothing has been submitted for this step.' }
  if (p.stage === 'provider-unavailable') p = advanceTx(p, { type: 'resume-observation' }, now)
  if (p.stage !== 'submitted' && p.stage !== 'pending-finalization' && p.stage !== 'uncertain' && p.stage !== 'finalized') return { record, grant: args.grant, note: `The step is "${p.stage}"; there is nothing to observe.` }
  let note = 'Already finalized.'
  if (p.stage !== 'finalized') {
    const event = await observeOnce({ client: args.chain, progress: p, address, operation: args.operation, ttl: p.ttl ? new Date(p.ttl) : null, context: observationContext(record, args.operation), now })
    if (event) p = advanceTx(p, event, now)
    note = event ? `Observation: ${event.type}.` : 'Not yet visible on the indexer.'
    record = { ...record, steps: { ...record.steps, [args.operation]: p } }
    args.save(record)
  }
  let grant = args.grant
  if (args.operation === 'deploy' && p.stage === 'finalized' && !record.contract) {
    const report = await args.verify(record)
    const binding = deploymentBinding(record, report)
    if (binding.verification && binding.verification.status !== 'unavailable' && binding.verification.address === record.expectedAddress && report.level !== 'none') {
      record = { ...record, contract: record.expectedAddress }
      args.save(record)
      note += ' Deployment independently verified; the scenario is bound to its contract.'
    } else note += ' The deployment is finalized but not yet verified; verify again.'
    if (grant && grantProblems(grant).length === 0 && grant.contract === null && record.contract) {
      grant = bindDeployment(grant, binding)
      args.saveGrant(grant)
      note += ' The grant is bound to the verified contract.'
    }
  }
  return { record, grant, note }
}

/** Binds a grant issued after the deployment was already finalized and verified (same checks as observeStep). */
export function bindGrantToRecord(grant: DemonstrationGrant, record: DemoRecord, report: VerificationReport): DemonstrationGrant {
  if (grant.contract !== null) return grant
  if (!record.contract) throw new Error('The scenario has no verified deployment yet.')
  return bindDeployment(grant, deploymentBinding(record, report))
}
