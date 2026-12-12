// Freshness semantics: an outage never lets earlier verification read as current; recorded is never live.
import { describe, expect, it } from 'vitest'
import { freshnessOf, type Run } from './public-index.js'

const run = (kind: Run['kind'], status: string, at: string): Run => ({ id: `${kind}-${at}`, kind, status, sourceMode: kind === 'RECORDED' ? 'verified-cache' : 'fresh', startedAt: new Date(at), completedAt: new Date(at), midnightFinalizedHeight: 1, cardanoTipHeight: 2, reason: null, summary: {} })
const now = new Date('2026-12-08T12:00:00Z'), DAY = 86400

describe('verification freshness', () => {
  it('is NEVER_VERIFIED without runs', () => { expect(freshnessOf({ lastCompleted: null, lastAttempt: null }, now, DAY).status).toBe('NEVER_VERIFIED') })
  it('labels a recorded snapshot run RECORDED, never FRESH', () => {
    const r = run('RECORDED', 'COMPLETED', '2026-12-08T11:59:00Z')
    expect(freshnessOf({ lastCompleted: r, lastAttempt: r }, now, DAY)).toMatchObject({ status: 'RECORDED', lastSuccessfulKind: 'RECORDED' })
  })
  it('is FRESH only for a recent completed live run, then STALE', () => {
    const r = run('LIVE', 'COMPLETED', '2026-12-08T11:00:00Z')
    expect(freshnessOf({ lastCompleted: r, lastAttempt: r }, now, DAY).status).toBe('FRESH')
    expect(freshnessOf({ lastCompleted: r, lastAttempt: r }, new Date('2026-12-09T11:00:01Z'), DAY).status).toBe('STALE')
  })
  it('a provider outage after a successful verification is UNAVAILABLE, keeping the original timestamp', () => {
    const ok = run('LIVE', 'COMPLETED', '2026-12-08T11:00:00Z'), failed = run('LIVE', 'UNAVAILABLE', '2026-12-08T11:30:00Z')
    expect(freshnessOf({ lastCompleted: ok, lastAttempt: failed }, now, DAY)).toMatchObject({ status: 'UNAVAILABLE', lastSuccessfulAt: '2026-12-08T11:00:00.000Z', lastSuccessfulKind: 'LIVE', lastAttemptAt: '2026-12-08T11:30:00.000Z', lastAttemptStatus: 'UNAVAILABLE' })
    expect(freshnessOf({ lastCompleted: ok, lastAttempt: run('LIVE', 'FAILED', '2026-12-08T11:40:00Z') }, now, DAY).status).toBe('UNAVAILABLE')
  })
})
