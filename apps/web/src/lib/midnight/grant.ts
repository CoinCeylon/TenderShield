// Scoped, expiring demonstration grant for public submission (M06-B1).
//
// This replaces the M06-A global "public submission authorized" flag. Public submission is
// possible only when BOTH hold:
//   1. the build enables grants (VITE_TENDERSHIELD_SUBMISSION_GRANTS === GRANTS_BUILD_VALUE;
//      absent by default, so every default build stays submission-disabled), and
//   2. a grant explicitly approved by the owner in this browser matches the exact request:
//      Midnight Preview, one demonstration scenario, one tender, one wallet account, the next
//      operation of the fixed lifecycle, the contract bound from that scenario's own verified
//      deployment, the expected verification level and phase, and an unexpired validity window.
// Everything else fails closed. The grant is a client-side safety interlock against mistakes,
// NOT a security boundary: the contract still enforces buyer/supplier authorization in-circuit,
// deadlines by block time, and phase rules. Nothing here weakens those checks.
import type { VerificationLevel } from './publication'

export const GRANTS_BUILD_VALUE = 'midnight-preview-demonstration'
export const GRANT_NETWORK = 'preview'
/** The only lifecycle a grant can authorize, in order. cancel and noAward are deliberately excluded. */
export const DEMO_OPERATIONS = ['deploy', 'revoke', 'publish', 'submit', 'advance', 'reveal', 'evaluate', 'award'] as const
export type DemoOperation = typeof DEMO_OPERATIONS[number]
export const MAX_GRANT_SECONDS = 6 * 3600
export const MAX_CLOCK_SKEW_SECONDS = 300
export const SCENARIO_PATTERN = /^m06b-[a-z0-9-]{3,40}$/
const HEX64 = /^[0-9a-f]{64}$/

/** Approval statement the owner must type verbatim; binds the approval to the scenario and network. */
export const approvalStatement = (scenario: string) => `I approve TenderShield ${scenario} on Midnight Preview`

/** Required verification level and contract phase before each operation (phase null: no contract yet). */
export const OPERATION_PRECONDITION: Record<DemoOperation, { level: VerificationLevel; phases: number[] | null }> = {
  deploy: { level: 'none', phases: null },
  revoke: { level: 'deployment', phases: [0] },
  publish: { level: 'revoked', phases: [0] },
  submit: { level: 'published', phases: [1] },
  advance: { level: 'published', phases: [1] },
  reveal: { level: 'published', phases: [2] },
  evaluate: { level: 'published', phases: [2] },
  award: { level: 'published', phases: [3] },
}

export interface DemonstrationGrant {
  version: 1
  network: typeof GRANT_NETWORK
  scenario: string
  /** Tender id (hex, 32 bytes) generated for this scenario before deployment. */
  tender: string
  /** The wallet the owner selected: connector rdns plus its public unshielded address. */
  wallet: { rdns: string; address: string }
  operations: DemoOperation[]
  /** Null until the scenario's own deployment is finalized and verified (see bindDeployment). */
  contract: string | null
  deployTx: string | null
  issuedAt: string
  expiresAt: string
  approval: { statement: string; approvedAt: string }
}

export interface GrantRequest {
  network: string | null
  scenario: string
  tender: string
  wallet: { rdns: string; address: string } | null
  operation: string
  /** Contract the transaction targets; null for deploy. */
  contract: string | null
  /** Independent verification of the bound contract (null for deploy). */
  verification: { status: 'verified' | 'failed' | 'unavailable'; level: VerificationLevel; phase: number | null } | null
  /** Lifecycle progress from the scenario journal. */
  finalized: readonly DemoOperation[]
  /** An attempt for this operation is in flight (awaiting approval, submitted, pending or uncertain). */
  inFlight: boolean
  now: Date
}
export type GrantDecision = { ok: true } | { ok: false; reasons: string[] }

export const GRANTS_DISABLED = 'Public submission is disabled in this build. A demonstration grant can only be used in a build made with the explicit demonstration setting.'

/** Build switch. Default builds have no value, so grants (and therefore submission) are unavailable. */
export function grantsEnabledInBuild(value: unknown = import.meta.env?.VITE_TENDERSHIELD_SUBMISSION_GRANTS): boolean {
  return value === GRANTS_BUILD_VALUE
}

const LEVEL_RANK: Record<VerificationLevel, number> = { none: 0, deployment: 1, revoked: 2, published: 3 }
const isIso = (s: unknown): s is string => typeof s === 'string' && !Number.isNaN(Date.parse(s))

/** Structural validation of a stored grant (it comes from browser storage and may be tampered). */
export function grantProblems(value: unknown): string[] {
  const g = value as Partial<DemonstrationGrant> | null
  if (!g || typeof g !== 'object') return ['No grant.']
  const p: string[] = []
  if (g.version !== 1) p.push('Unknown grant version.')
  if (g.network !== GRANT_NETWORK) p.push('The grant is not for Midnight Preview.')
  if (typeof g.scenario !== 'string' || !SCENARIO_PATTERN.test(g.scenario)) p.push('Invalid scenario identifier.')
  if (typeof g.tender !== 'string' || !HEX64.test(g.tender)) p.push('Invalid tender id.')
  if (!g.wallet || typeof g.wallet.rdns !== 'string' || !g.wallet.rdns || typeof g.wallet.address !== 'string' || !/^mn_addr_preview1[0-9a-z]{20,}$/.test(g.wallet.address)) p.push('The grant is not bound to a Preview wallet address.')
  if (!Array.isArray(g.operations) || g.operations.length !== DEMO_OPERATIONS.length || g.operations.some((o, i) => o !== DEMO_OPERATIONS[i])) p.push('The grant does not carry exactly the demonstration lifecycle.')
  if (g.contract !== null && (typeof g.contract !== 'string' || !HEX64.test(g.contract))) p.push('Invalid bound contract.')
  if (g.deployTx !== null && (typeof g.deployTx !== 'string' || !HEX64.test(g.deployTx))) p.push('Invalid bound deployment transaction.')
  if ((g.contract === null) !== (g.deployTx === null)) p.push('Contract and deployment transaction must be bound together.')
  if (!isIso(g.issuedAt) || !isIso(g.expiresAt)) p.push('Invalid validity window.')
  else {
    const span = (Date.parse(g.expiresAt) - Date.parse(g.issuedAt)) / 1000
    if (span <= 0 || span > MAX_GRANT_SECONDS) p.push(`The validity window must be positive and at most ${MAX_GRANT_SECONDS / 3600} hours.`)
  }
  if (!g.approval || typeof g.scenario !== 'string' || g.approval.statement !== approvalStatement(g.scenario) || !isIso(g.approval.approvedAt)) p.push('The grant lacks the owner approval statement.')
  return p
}

/** Creates a grant from an explicit owner approval. Throws on any invalid input. */
export function issueGrant(args: { scenario: string; tender: string; wallet: { rdns: string; address: string }; statement: string; hours: number; now: Date }): DemonstrationGrant {
  if (!Number.isFinite(args.hours) || args.hours <= 0 || args.hours * 3600 > MAX_GRANT_SECONDS) throw new Error(`Choose a validity of at most ${MAX_GRANT_SECONDS / 3600} hours.`)
  if (args.statement.trim() !== approvalStatement(args.scenario)) throw new Error('The approval statement does not match exactly.')
  const grant: DemonstrationGrant = {
    version: 1, network: GRANT_NETWORK, scenario: args.scenario, tender: args.tender, wallet: { ...args.wallet }, operations: [...DEMO_OPERATIONS],
    contract: null, deployTx: null, issuedAt: args.now.toISOString(), expiresAt: new Date(args.now.getTime() + Math.round(args.hours * 3600) * 1000).toISOString(),
    approval: { statement: approvalStatement(args.scenario), approvedAt: args.now.toISOString() },
  }
  const problems = grantProblems(grant)
  if (problems.length) throw new Error(problems.join(' '))
  return grant
}

/**
 * Binds the grant to the scenario's own deployment. Only the address computed locally for the
 * deployment this scenario prepared and submitted (expectedAddress), observed finalized with the
 * expected transaction and verified at level "deployment", can be bound; any other contract
 * (including every recorded or indexed tender) is refused.
 */
export function bindDeployment(grant: DemonstrationGrant, args: { expectedAddress: string | null; deployTx: string | null; observedFinalizedTx: string | null; verification: { status: string; level: VerificationLevel; address: string } | null }): DemonstrationGrant {
  if (grant.contract !== null) throw new Error('The grant is already bound to a contract.')
  if (!args.expectedAddress || !HEX64.test(args.expectedAddress)) throw new Error('No locally prepared deployment address to bind.')
  if (!args.deployTx || args.deployTx !== args.observedFinalizedTx) throw new Error('The deployment transaction has not been observed finalized.')
  const v = args.verification
  if (!v || v.status === 'unavailable' || LEVEL_RANK[v.level] < LEVEL_RANK.deployment) throw new Error('The deployment has not been independently verified.')
  if (v.address !== args.expectedAddress) throw new Error('The verified contract is not the deployment this scenario prepared.')
  return { ...grant, contract: args.expectedAddress, deployTx: args.deployTx }
}

/** The single decision point for public submission. Pure; every missing or mismatched input fails closed. */
export function checkGrant(grant: unknown, request: GrantRequest, buildEnabled: boolean = grantsEnabledInBuild()): GrantDecision {
  if (!buildEnabled) return { ok: false, reasons: [GRANTS_DISABLED] }
  const structural = grantProblems(grant)
  if (structural.length) return { ok: false, reasons: structural }
  const g = grant as DemonstrationGrant
  const r: string[] = []
  const now = request.now.getTime()
  if (now < Date.parse(g.issuedAt) - MAX_CLOCK_SKEW_SECONDS * 1000) r.push('The grant is dated in the future; check this device\'s clock.')
  if (now >= Date.parse(g.expiresAt)) r.push('The grant has expired. Ask the owner for a new approval.')
  if (request.network !== GRANT_NETWORK) r.push('The wallet is not on Midnight Preview.')
  if (request.scenario !== g.scenario) r.push('The request is for a different demonstration scenario.')
  if (request.tender !== g.tender) r.push('The request is for a different tender.')
  if (!request.wallet) r.push('No wallet account is selected.')
  else if (request.wallet.rdns !== g.wallet.rdns || request.wallet.address !== g.wallet.address) r.push('The connected wallet account is not the one the owner approved.')
  const op = DEMO_OPERATIONS.find(o => o === request.operation)
  if (!op) { r.push(`"${String(request.operation).slice(0, 20)}" is not part of the authorized demonstration lifecycle.`); return { ok: false, reasons: r } }
  const index = DEMO_OPERATIONS.indexOf(op)
  const missing = DEMO_OPERATIONS.slice(0, index).filter(o => !request.finalized.includes(o))
  if (missing.length) r.push(`Earlier steps are not finalized: ${missing.join(', ')}.`)
  if (request.finalized.includes(op)) r.push('This step is already finalized; it cannot be submitted again.')
  if (request.inFlight) r.push('An earlier attempt for this step may be on chain; resolve it by observation first.')
  const pre = OPERATION_PRECONDITION[op]
  if (op === 'deploy') {
    if (g.contract !== null) r.push('The scenario already has a deployed contract.')
    if (request.contract !== null) r.push('A deployment cannot target an existing contract.')
  } else {
    if (g.contract === null) r.push('The grant is not yet bound to this scenario\'s verified deployment.')
    else if (request.contract !== g.contract) r.push('The request targets a contract outside this demonstration grant.')
    const v = request.verification
    if (!v) r.push('No independent verification of the contract is available.')
    else if (v.status === 'unavailable') r.push('Midnight Preview providers are unavailable; the contract could not be verified.')
    else {
      if (LEVEL_RANK[v.level] < LEVEL_RANK[pre.level]) r.push(`The contract must be verified at level "${pre.level}" (currently "${v.level}").`)
      if (op === 'revoke' && LEVEL_RANK[v.level] >= LEVEL_RANK.revoked) r.push('Maintenance is already revoked.')
      if (pre.phases && (v.phase === null || !pre.phases.includes(v.phase))) r.push(`The contract phase is ${v.phase ?? 'unknown'}; ${op} needs phase ${pre.phases.join(' or ')}.`)
    }
  }
  return r.length ? { ok: false, reasons: r } : { ok: true }
}

const GRANT_KEY = 'tendershield.m06b-grant.v1'
export function loadGrant(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): unknown {
  try { const raw = storage?.getItem(GRANT_KEY); return raw ? JSON.parse(raw) as unknown : null } catch { return null }
}
export function saveGrant(grant: DemonstrationGrant | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.localStorage): void {
  if (!storage) return
  if (grant === null) storage.removeItem(GRANT_KEY)
  else storage.setItem(GRANT_KEY, JSON.stringify(grant))
}
