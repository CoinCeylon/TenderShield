import { describe, expect, it } from 'vitest'
import { authorize, SUBMISSION_NOT_AUTHORIZED, type AuthorizationContext } from './authorization'

const base = (over: Partial<AuthorizationContext> = {}): AuthorizationContext => ({
  wallet: { connected: true, networkId: 'preview' }, provingAvailable: true, artifactsVerified: true,
  verification: { status: 'verified', level: 'published', phase: 1 },
  buyer: { identityMatches: true, maintenanceKeyStored: true, maintenanceKeyMatches: true, draftValid: true },
  supplier: { enrolled: true, hasCommitment: false, openingStored: true, openingMatchesCommitment: true, revealed: false },
  state: { nextIndex: 0, winnerPresent: false, submissionEnd: 10_000, revealEnd: 20_000 }, nowSeconds: 5_000, inFlight: false, ...over,
})

describe('operation-specific authorization', () => {
  it('never allows public submission in M06-A, even when preparation is allowed', () => {
    const d = authorize('submit', base())
    expect(d.canPrepare).toBe(true)
    expect(d.canSubmit).toBe(false)
    expect(d.blockers).toContain(SUBMISSION_NOT_AUTHORIZED)
    expect(d.prepareBlockers).toEqual([])
    expect(d.submitBlockers).toEqual([SUBMISSION_NOT_AUTHORIZED])
  })
  it('keeps preparation blockers separate from wallet and submission blockers', () => {
    const d = authorize('submit', base({ wallet: { connected: false, networkId: null }, provingAvailable: false }))
    expect(d.canPrepare).toBe(false)
    expect(d.prepareBlockers.join()).toMatch(/prover/)
    expect(d.prepareBlockers.join()).not.toMatch(/Connect a Midnight wallet|not authorized/)
    expect(d.submitBlockers.join()).toMatch(/Connect a Midnight wallet/)
  })
  it('allows submission only with a matching grant decision and a Preview wallet; there is no global switch', () => {
    expect(authorize('submit', base({ grant: { ok: true } })).canSubmit).toBe(true)
    expect(authorize('submit', base({ grant: { ok: true }, wallet: { connected: true, networkId: 'mainnet' } })).canSubmit).toBe(false)
    expect(authorize('submit', base({ grant: { ok: true }, wallet: { connected: false, networkId: null } })).canSubmit).toBe(false)
    const denied = authorize('submit', base({ grant: { ok: false, reasons: ['The grant has expired.'] } }))
    expect(denied.canSubmit).toBe(false)
    expect(denied.submitBlockers).toContain('The grant has expired.')
    // Indexed-tender pages never pass a grant: always blocked.
    expect(authorize('submit', base()).canSubmit).toBe(false)
    expect(authorize('submit', base()).submitBlockers).toContain(SUBMISSION_NOT_AUTHORIZED)
  })
  it('deploy needs no prior revocation or verification, but needs the vault key and a valid draft', () => {
    expect(authorize('deploy', base({ verification: null })).canPrepare).toBe(true)
    expect(authorize('deploy', base({ verification: null, buyer: { ...base().buyer, maintenanceKeyStored: false } })).canPrepare).toBe(false)
    expect(authorize('deploy', base({ verification: null, buyer: { ...base().buyer, draftValid: false } })).canPrepare).toBe(false)
  })
  it('revocation follows deployment verification and requires the matching maintenance key', () => {
    expect(authorize('revoke', base({ verification: { status: 'verified', level: 'deployment', phase: 0 } })).canPrepare).toBe(true)
    expect(authorize('revoke', base({ verification: { status: 'failed', level: 'none', phase: 0 } })).canPrepare).toBe(false)
    expect(authorize('revoke', base({ verification: { status: 'verified', level: 'revoked', phase: 0 } })).blockers).toContain('Maintenance is already revoked.')
    expect(authorize('revoke', base({ verification: { status: 'verified', level: 'deployment', phase: 0 }, buyer: { ...base().buyer, maintenanceKeyMatches: false } })).canPrepare).toBe(false)
  })
  it('publication requires a verified finalized revocation, DRAFT and the buyer identity', () => {
    expect(authorize('publish', base({ verification: { status: 'verified', level: 'revoked', phase: 0 } })).canPrepare).toBe(true)
    expect(authorize('publish', base({ verification: { status: 'verified', level: 'deployment', phase: 0 } })).canPrepare).toBe(false)
    expect(authorize('publish', base({ verification: { status: 'verified', level: 'revoked', phase: 0 }, buyer: { ...base().buyer, identityMatches: false } })).canPrepare).toBe(false)
    expect(authorize('publish', base({ verification: { status: 'verified', level: 'published', phase: 1 } })).canPrepare).toBe(false)
  })
  it('supplier participation requires the full verified configuration', () => {
    for (const level of ['none', 'deployment', 'revoked'] as const) expect(authorize('submit', base({ verification: { status: 'verified', level, phase: 1 } })).canPrepare).toBe(false)
    expect(authorize('submit', base({ verification: { status: 'unavailable', level: 'none', phase: null } })).blockers[0]).toMatch(/unavailable/)
    expect(authorize('submit', base({ supplier: { ...base().supplier, enrolled: false } })).canPrepare).toBe(false)
    expect(authorize('submit', base({ supplier: { ...base().supplier, hasCommitment: true } })).canPrepare).toBe(false)
    expect(authorize('submit', base({ supplier: { ...base().supplier, openingStored: false } })).canPrepare).toBe(false)
    expect(authorize('submit', base({ state: { ...base().state, nextIndex: 16 } })).canPrepare).toBe(false)
  })
  it('reveal requires a commitment whose stored opening reproduces it', () => {
    const reveal = (s: Partial<AuthorizationContext['supplier']>) => authorize('reveal', base({ nowSeconds: 15_000, verification: { status: 'verified', level: 'published', phase: 2 }, supplier: { ...base().supplier, hasCommitment: true, ...s } }))
    expect(reveal({}).canPrepare).toBe(true)
    expect(reveal({ openingMatchesCommitment: false }).canPrepare).toBe(false)
    expect(reveal({ revealed: true }).canPrepare).toBe(false)
    expect(reveal({ hasCommitment: false }).canPrepare).toBe(false)
  })
  it('treats browser deadline checks as advisory only', () => {
    const late = authorize('submit', base({ nowSeconds: 10_500 }))
    expect(late.canPrepare).toBe(true)
    expect(late.advisories.join()).toMatch(/block time/)
    const early = authorize('advance', base({ nowSeconds: 100 }))
    expect(early.canPrepare).toBe(true)
    expect(early.advisories).toHaveLength(1)
  })
  it('permissionless operations need no identity but the right phase and outcome', () => {
    const anon = { identityMatches: false, maintenanceKeyStored: false, maintenanceKeyMatches: false, draftValid: false }
    expect(authorize('evaluate', base({ buyer: anon, verification: { status: 'verified', level: 'published', phase: 2 } })).canPrepare).toBe(true)
    expect(authorize('noAward', base({ buyer: anon, verification: { status: 'verified', level: 'published', phase: 3 } })).canPrepare).toBe(true)
    expect(authorize('noAward', base({ buyer: anon, verification: { status: 'verified', level: 'published', phase: 3 }, state: { ...base().state, winnerPresent: true } })).canPrepare).toBe(false)
    expect(authorize('award', base({ verification: { status: 'verified', level: 'published', phase: 3 }, state: { ...base().state, winnerPresent: true } })).canPrepare).toBe(true)
    expect(authorize('award', base({ buyer: anon, verification: { status: 'verified', level: 'published', phase: 3 }, state: { ...base().state, winnerPresent: true } })).canPrepare).toBe(false)
  })
  it('blocks duplicates while an attempt is in flight or uncertain', () => {
    expect(authorize('submit', base({ inFlight: true })).blockers.join()).toMatch(/uncertain/)
  })
  it('requires verified artifacts and a trusted prover', () => {
    expect(authorize('evaluate', base({ artifactsVerified: false, verification: { status: 'verified', level: 'published', phase: 2 } })).canPrepare).toBe(false)
    expect(authorize('evaluate', base({ provingAvailable: false, verification: { status: 'verified', level: 'published', phase: 2 } })).canPrepare).toBe(false)
  })
})
