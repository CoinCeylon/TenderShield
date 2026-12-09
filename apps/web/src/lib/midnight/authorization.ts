// Operation-specific authorization for browser procurement actions (M06-A).
//
// There is no global "write-ready" flag. Each operation has its own prerequisites:
//   deploy   - valid draft, buyer identity and maintenance key held in the encrypted vault; no
//              prior revocation (nothing exists yet).
//   revoke   - deployment verified on chain (canonical, finalized, configuration, keys, one-key
//              authority) and the vault key is that authority.
//   publish  - verified, finalized revocation (level "revoked"), DRAFT, buyer identity matches.
//   cancel   - verified deployment, DRAFT, buyer identity matches.
//   submit / reveal / advance / evaluate / award / noAward - the full verified configuration
//              (level "published") plus phase and role conditions.
// Deadline checks in the browser are advisory: block time on chain decides.
// "Prepare" means local construction and genuine local proving; "submit" additionally needs a
// connected Preview wallet and a matching scoped demonstration grant (grant.ts, M06-B1). There is
// no global submission switch: without a grant decision of { ok: true } submission is blocked.
import type { CircuitName } from './artifacts'
import type { GrantDecision } from './grant'
import type { VerificationLevel } from './publication'

export const SUBMISSION_NOT_AUTHORIZED = 'Public submission is not authorized for this tender. Only the owner-approved demonstration tender can be submitted, from the demonstration page, and only in a build with demonstration grants enabled.'

export type Operation = 'deploy' | 'revoke' | CircuitName
export interface AuthorizationContext {
  wallet: { connected: boolean; networkId: string | null }
  provingAvailable: boolean
  artifactsVerified: boolean
  /** Null for deploy (no contract yet). */
  verification: { status: 'verified' | 'failed' | 'unavailable'; level: VerificationLevel; phase: number | null } | null
  buyer: { identityMatches: boolean; maintenanceKeyStored: boolean; maintenanceKeyMatches: boolean; draftValid: boolean }
  supplier: { enrolled: boolean; hasCommitment: boolean; openingStored: boolean; openingMatchesCommitment: boolean; revealed: boolean }
  state: { nextIndex: number; winnerPresent: boolean; submissionEnd: number | null; revealEnd: number | null }
  nowSeconds: number
  /** An earlier attempt for this contract and operation is submitted, pending or uncertain. */
  inFlight: boolean
  /** Result of checkGrant for this exact request; absent means no grant applies (blocked). */
  grant?: GrantDecision
}
export interface Decision {
  operation: Operation; canPrepare: boolean; canSubmit: boolean
  /** Everything currently blocking the operation (preparation first, then submission). */
  blockers: string[]
  /** What blocks local construction and proving. */
  prepareBlockers: string[]
  /** What blocks wallet balancing and submission once prepared. */
  submitBlockers: string[]
  advisories: string[]
}

const LEVEL_RANK: Record<VerificationLevel, number> = { none: 0, deployment: 1, revoked: 2, published: 3 }
const PHASE = { DRAFT: 0, OPEN: 1, REVEAL: 2, EVALUATED: 3 } as const

export function authorize(operation: Operation, ctx: AuthorizationContext): Decision {
  const blockers: string[] = []
  const advisories: string[] = []
  const v = ctx.verification
  const phase = v?.phase ?? null
  const needLevel = (level: VerificationLevel, label: string) => {
    if (!v) { blockers.push(`${label}: no on-chain verification has run.`); return }
    if (v.status === 'unavailable') blockers.push('Midnight Preview providers are unavailable; verification could not complete.')
    else if (LEVEL_RANK[v.level] < LEVEL_RANK[level]) blockers.push(`${label}.`)
  }
  const needPhase = (allowed: number[], label: string) => { if (phase === null || !allowed.includes(phase)) blockers.push(label) }
  const { submissionEnd: S, revealEnd: R } = ctx.state
  const now = ctx.nowSeconds

  if (!ctx.artifactsVerified) blockers.push('Proving artifacts have not been verified against the trusted manifest.')
  if (!ctx.provingAvailable) blockers.push('No trusted prover is available (local proof server or wallet proving).')

  switch (operation) {
    case 'deploy':
      if (!ctx.buyer.draftValid) blockers.push('The tender draft is incomplete or invalid.')
      if (!ctx.buyer.maintenanceKeyStored) blockers.push('The buyer identity and maintenance key must be stored in the encrypted vault first.')
      if (S !== null && S - now < 15 * 60) advisories.push('Less than 15 minutes remain before the submission deadline; publication may not finish in time.')
      break
    case 'revoke':
      needLevel('deployment', 'The deployment must be verified on chain (canonical, finalized, expected configuration and keys)')
      if (v && LEVEL_RANK[v.level] >= LEVEL_RANK.revoked) blockers.push('Maintenance is already revoked.')
      if (!ctx.buyer.maintenanceKeyMatches) blockers.push('The vault does not hold this contract\'s maintenance key.')
      break
    case 'publish':
      needLevel('revoked', 'Publication requires a verified, finalized maintenance revocation')
      needPhase([PHASE.DRAFT], 'Only a DRAFT tender can be published.')
      if (!ctx.buyer.identityMatches) blockers.push('The vault buyer identity is not this tender\'s buyer.')
      if (S !== null && now >= S) advisories.push('The submission deadline appears to have passed; the contract will reject publication.')
      break
    case 'cancel':
      needLevel('deployment', 'Cancellation requires a verified deployment')
      needPhase([PHASE.DRAFT], 'Only a DRAFT tender can be cancelled.')
      if (!ctx.buyer.identityMatches) blockers.push('The vault buyer identity is not this tender\'s buyer.')
      break
    case 'submit':
      needLevel('published', 'Participation requires the full verified configuration (deployment, revocation, publication)')
      needPhase([PHASE.OPEN], 'Bids are accepted only while the tender is OPEN.')
      if (!ctx.supplier.enrolled) blockers.push('The vault supplier identity is not in this tender\'s approved registry.')
      if (ctx.supplier.hasCommitment) blockers.push('This supplier identity already has an accepted commitment.')
      if (ctx.state.nextIndex >= 16) blockers.push('All sixteen bid slots are used.')
      if (!ctx.supplier.openingStored) blockers.push('The bid opening must be durably encrypted in the vault before proving or submission.')
      if (S !== null && now >= S - 120) advisories.push('The submission deadline is close or past by this device\'s clock; the contract decides by block time.')
      break
    case 'reveal':
      needLevel('published', 'Revealing requires the full verified configuration')
      needPhase([PHASE.OPEN, PHASE.REVEAL], 'Reveal is possible only in OPEN or REVEAL.')
      if (!ctx.supplier.hasCommitment) blockers.push('No accepted commitment exists for this supplier identity.')
      if (ctx.supplier.revealed) blockers.push('This bid is already revealed.')
      if (!ctx.supplier.openingStored) blockers.push('No stored opening for this bid was found in the vault.')
      else if (!ctx.supplier.openingMatchesCommitment) blockers.push('The stored opening does not reproduce the on-chain commitment.')
      if (S !== null && now < S) advisories.push('The submission deadline has not passed by this device\'s clock; the contract rejects early reveals.')
      if (R !== null && now >= R) advisories.push('The reveal deadline appears to have passed.')
      break
    case 'advance':
      needLevel('published', 'Advancing requires the full verified configuration')
      needPhase([PHASE.OPEN], 'Only an OPEN tender can advance to REVEAL.')
      if (S !== null && now < S) advisories.push('The submission deadline has not passed by this device\'s clock.')
      break
    case 'evaluate':
      needLevel('published', 'Evaluation requires the full verified configuration')
      needPhase([PHASE.OPEN, PHASE.REVEAL], 'Evaluation is possible only from OPEN or REVEAL.')
      if (R !== null && now < R) advisories.push('The reveal deadline has not passed by this device\'s clock.')
      break
    case 'award':
      needLevel('published', 'Awarding requires the full verified configuration')
      needPhase([PHASE.EVALUATED], 'Only an EVALUATED tender can be awarded.')
      if (!ctx.state.winnerPresent) blockers.push('The contract computed no winner; use no-award.')
      if (!ctx.buyer.identityMatches) blockers.push('The vault buyer identity is not this tender\'s buyer.')
      break
    case 'noAward':
      needLevel('published', 'Recording no award requires the full verified configuration')
      needPhase([PHASE.EVALUATED], 'Only an EVALUATED tender can record no award.')
      if (ctx.state.winnerPresent) blockers.push('The contract computed a winner; no-award is not allowed.')
      break
  }
  if (ctx.inFlight) blockers.push('An earlier attempt for this action is submitted, pending or uncertain; resolve it by chain observation before trying again.')

  const canPrepare = blockers.length === 0
  const submitBlockers: string[] = []
  if (!ctx.wallet.connected) submitBlockers.push('Connect a Midnight wallet to balance and submit.')
  else if (ctx.wallet.networkId !== 'preview') submitBlockers.push('The wallet is not on Midnight Preview.')
  if (!ctx.grant) submitBlockers.push(SUBMISSION_NOT_AUTHORIZED)
  else if (!ctx.grant.ok) submitBlockers.push(...ctx.grant.reasons)
  return { operation, canPrepare, canSubmit: canPrepare && submitBlockers.length === 0, blockers: canPrepare ? submitBlockers : [...blockers, ...submitBlockers], prepareBlockers: blockers, submitBlockers, advisories }
}
