import { describe, expect, it } from 'vitest'
import {
  approvalStatement, bindDeployment, checkGrant, DEMO_OPERATIONS, GRANTS_BUILD_VALUE, GRANTS_DISABLED, grantProblems, grantsEnabledInBuild, issueGrant, loadGrant, saveGrant,
  type DemoOperation, type DemonstrationGrant, type GrantRequest,
} from './grant'

const SCENARIO = 'm06b-demo-20261209-a1b2c3'
const TENDER = 'ab'.repeat(32)
const CONTRACT = 'cd'.repeat(32)
const RECORDED = 'ef'.repeat(32) // stands in for any recorded or indexed tender
const DEPLOY_TX = '12'.repeat(32)
const WALLET = { rdns: 'io.lace.wallet', address: 'mn_addr_preview1v0ucqglzh4vt6ztt24zmsmxq3y2jxxf4k0k6mnfgu6mr9u7cxrfq05tacq' }
const NOW = new Date('2026-12-10T10:00:00Z')
const PHASE: Record<DemoOperation, number | null> = { deploy: null, revoke: 0, publish: 0, submit: 1, advance: 1, reveal: 2, evaluate: 2, award: 3 }
const LEVEL: Record<DemoOperation, 'none' | 'deployment' | 'revoked' | 'published'> = { deploy: 'none', revoke: 'deployment', publish: 'revoked', submit: 'published', advance: 'published', reveal: 'published', evaluate: 'published', award: 'published' }

const fresh = (): DemonstrationGrant => issueGrant({ scenario: SCENARIO, tender: TENDER, wallet: WALLET, statement: approvalStatement(SCENARIO), hours: 3, now: NOW })
const bound = (): DemonstrationGrant => ({ ...fresh(), contract: CONTRACT, deployTx: DEPLOY_TX })
function request(op: DemoOperation | string, overrides: Partial<GrantRequest> = {}): GrantRequest {
  const o = op as DemoOperation
  const index = DEMO_OPERATIONS.indexOf(o)
  return {
    network: 'preview', scenario: SCENARIO, tender: TENDER, wallet: { ...WALLET }, operation: op,
    contract: o === 'deploy' ? null : CONTRACT,
    verification: o === 'deploy' || index < 0 ? null : { status: 'verified', level: LEVEL[o], phase: PHASE[o] },
    finalized: index < 0 ? [] : DEMO_OPERATIONS.slice(0, index), inFlight: false, now: new Date(NOW.getTime() + 60_000), ...overrides,
  }
}
const reasons = (d: ReturnType<typeof checkGrant>) => d.ok ? [] : d.reasons

describe('scoped demonstration grant', () => {
  it('is disabled by default: no build value, no submission, whatever the grant says', () => {
    expect(grantsEnabledInBuild(undefined)).toBe(false)
    expect(grantsEnabledInBuild('true')).toBe(false)
    expect(grantsEnabledInBuild(GRANTS_BUILD_VALUE)).toBe(true)
    expect(checkGrant(fresh(), request('deploy'), false)).toEqual({ ok: false, reasons: [GRANTS_DISABLED] })
    expect(checkGrant(bound(), request('publish'), false).ok).toBe(false)
  })

  it('authorizes exactly the next step of the fixed lifecycle when everything matches', () => {
    expect(checkGrant(fresh(), request('deploy'), true)).toEqual({ ok: true })
    for (const op of DEMO_OPERATIONS.slice(1)) expect(checkGrant(bound(), request(op), true), op).toEqual({ ok: true })
  })

  it('fails closed without a grant or with a tampered grant', () => {
    expect(checkGrant(null, request('deploy'), true).ok).toBe(false)
    expect(checkGrant(undefined, request('deploy'), true).ok).toBe(false)
    expect(reasons(checkGrant({ ...fresh(), network: 'mainnet' }, request('deploy'), true))).toContain('The grant is not for Midnight Preview.')
    expect(reasons(checkGrant({ ...fresh(), operations: [...DEMO_OPERATIONS, 'cancel'] }, request('deploy'), true))).toContain('The grant does not carry exactly the demonstration lifecycle.')
    expect(reasons(checkGrant({ ...fresh(), approval: { statement: 'yes', approvedAt: NOW.toISOString() } }, request('deploy'), true))).toContain('The grant lacks the owner approval statement.')
    expect(reasons(checkGrant({ ...fresh(), contract: CONTRACT }, request('deploy'), true))).toContain('Contract and deployment transaction must be bound together.')
    expect(grantProblems({ ...fresh(), expiresAt: new Date(NOW.getTime() + 7 * 3600_000).toISOString() })).toContain('The validity window must be positive and at most 6 hours.')
  })

  it('refuses the wrong network (including mainnet) and a disconnected wallet', () => {
    expect(reasons(checkGrant(fresh(), request('deploy', { network: 'mainnet' }), true))).toContain('The wallet is not on Midnight Preview.')
    expect(reasons(checkGrant(fresh(), request('deploy', { network: null }), true))).toContain('The wallet is not on Midnight Preview.')
  })

  it('refuses a different wallet account or connector, and a missing account', () => {
    expect(reasons(checkGrant(fresh(), request('deploy', { wallet: { ...WALLET, address: 'mn_addr_preview1' + 'q'.repeat(58) } }), true))).toContain('The connected wallet account is not the one the owner approved.')
    expect(reasons(checkGrant(fresh(), request('deploy', { wallet: { ...WALLET, rdns: 'com.other.wallet' } }), true))).toContain('The connected wallet account is not the one the owner approved.')
    expect(reasons(checkGrant(fresh(), request('deploy', { wallet: null }), true))).toContain('No wallet account is selected.')
  })

  it('refuses a different scenario or tender', () => {
    expect(reasons(checkGrant(fresh(), request('deploy', { scenario: 'm06b-demo-other' }), true))).toContain('The request is for a different demonstration scenario.')
    expect(reasons(checkGrant(fresh(), request('deploy', { tender: '99'.repeat(32) }), true))).toContain('The request is for a different tender.')
  })

  it('refuses any contract other than the bound demonstration contract, including recorded tenders', () => {
    expect(reasons(checkGrant(bound(), request('publish', { contract: RECORDED }), true))).toContain('The request targets a contract outside this demonstration grant.')
    // Before binding, no call to any contract is possible.
    expect(reasons(checkGrant(fresh(), request('revoke', { contract: RECORDED }), true))).toContain('The grant is not yet bound to this scenario\'s verified deployment.')
    // A deployment cannot target an existing contract, and a second deployment is refused.
    expect(reasons(checkGrant(fresh(), request('deploy', { contract: RECORDED }), true))).toContain('A deployment cannot target an existing contract.')
    expect(reasons(checkGrant(bound(), request('deploy'), true))).toContain('The scenario already has a deployed contract.')
  })

  it('refuses operations outside the lifecycle: cancel, noAward and anything else', () => {
    for (const op of ['cancel', 'noAward', 'transfer', '']) expect(reasons(checkGrant(bound(), request(op), true)).join(' '), op).toMatch(/not part of the authorized demonstration lifecycle/)
  })

  it('enforces order: earlier steps must be finalized and a finalized step cannot be repeated', () => {
    expect(reasons(checkGrant(bound(), request('submit', { finalized: ['deploy', 'revoke'] }), true))).toContain('Earlier steps are not finalized: publish.')
    expect(reasons(checkGrant(bound(), request('publish', { finalized: ['deploy', 'revoke', 'publish'] }), true))).toContain('This step is already finalized; it cannot be submitted again.')
    expect(reasons(checkGrant(fresh(), request('deploy', { finalized: ['deploy'] }), true))).toContain('This step is already finalized; it cannot be submitted again.')
  })

  it('blocks a duplicate while an earlier attempt may be on chain', () => {
    expect(reasons(checkGrant(bound(), request('submit', { inFlight: true }), true))).toContain('An earlier attempt for this step may be on chain; resolve it by observation first.')
  })

  it('requires the verified level and the authoritative phase for each step', () => {
    expect(reasons(checkGrant(bound(), request('publish', { verification: { status: 'verified', level: 'deployment', phase: 0 } }), true))).toContain('The contract must be verified at level "revoked" (currently "deployment").')
    expect(reasons(checkGrant(bound(), request('reveal', { verification: { status: 'verified', level: 'published', phase: 1 } }), true))).toContain('The contract phase is 1; reveal needs phase 2.')
    expect(reasons(checkGrant(bound(), request('award', { verification: { status: 'verified', level: 'published', phase: null } }), true))).toContain('The contract phase is unknown; award needs phase 3.')
    expect(reasons(checkGrant(bound(), request('revoke', { verification: { status: 'verified', level: 'revoked', phase: 0 } }), true))).toContain('Maintenance is already revoked.')
    expect(reasons(checkGrant(bound(), request('submit', { verification: null }), true))).toContain('No independent verification of the contract is available.')
    expect(reasons(checkGrant(bound(), request('submit', { verification: { status: 'unavailable', level: 'none', phase: null } }), true))).toContain('Midnight Preview providers are unavailable; the contract could not be verified.')
  })

  it('expires, and refuses a grant dated in the future', () => {
    expect(reasons(checkGrant(fresh(), request('deploy', { now: new Date(NOW.getTime() + 3 * 3600_000) }), true))).toContain('The grant has expired. Ask the owner for a new approval.')
    expect(reasons(checkGrant(fresh(), request('deploy', { now: new Date(NOW.getTime() - 10 * 60_000) }), true))).toContain('The grant is dated in the future; check this device\'s clock.')
  })

  it('issues only with the exact approval statement and a bounded window', () => {
    expect(() => issueGrant({ scenario: SCENARIO, tender: TENDER, wallet: WALLET, statement: 'I approve', hours: 3, now: NOW })).toThrow(/does not match/)
    expect(() => issueGrant({ scenario: SCENARIO, tender: TENDER, wallet: WALLET, statement: approvalStatement(SCENARIO), hours: 7, now: NOW })).toThrow(/at most 6 hours/)
    expect(() => issueGrant({ scenario: 'recorded', tender: TENDER, wallet: WALLET, statement: approvalStatement('recorded'), hours: 1, now: NOW })).toThrow(/scenario/)
    expect(() => issueGrant({ scenario: SCENARIO, tender: TENDER, wallet: { rdns: 'x', address: 'addr_test1abc' }, statement: approvalStatement(SCENARIO), hours: 1, now: NOW })).toThrow(/Preview wallet address/)
  })

  it('binds only the scenario\'s own finalized, verified deployment', () => {
    const ok = { expectedAddress: CONTRACT, deployTx: DEPLOY_TX, observedFinalizedTx: DEPLOY_TX, verification: { status: 'verified', level: 'deployment' as const, address: CONTRACT } }
    expect(bindDeployment(fresh(), ok)).toMatchObject({ contract: CONTRACT, deployTx: DEPLOY_TX })
    expect(() => bindDeployment(fresh(), { ...ok, observedFinalizedTx: null })).toThrow(/not been observed finalized/)
    expect(() => bindDeployment(fresh(), { ...ok, verification: { ...ok.verification, level: 'none' } })).toThrow(/not been independently verified/)
    expect(() => bindDeployment(fresh(), { ...ok, verification: { ...ok.verification, status: 'unavailable' } })).toThrow(/not been independently verified/)
    expect(() => bindDeployment(fresh(), { ...ok, verification: { ...ok.verification, address: RECORDED } })).toThrow(/not the deployment this scenario prepared/)
    expect(() => bindDeployment(fresh(), { ...ok, expectedAddress: null })).toThrow(/No locally prepared deployment/)
    expect(() => bindDeployment(bound(), ok)).toThrow(/already bound/)
  })

  it('round-trips through storage and treats corrupt storage as no grant', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } }
    saveGrant(fresh(), storage)
    expect(grantProblems(loadGrant(storage))).toEqual([])
    store.set('tendershield.m06b-grant.v1', '{not json')
    expect(loadGrant(storage)).toBeNull()
    saveGrant(null, storage)
    expect(loadGrant(storage)).toBeNull()
  })
})
