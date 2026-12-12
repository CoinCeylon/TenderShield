// Public index routes with a fake read model. All identifiers below are ILLUSTRATIVE test values,
// not chain data. Checks: read-only, strict input, no echo of rejected input, fail-closed output.
import { afterEach, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { once } from 'node:events'
import { createApp } from './app.js'
import type { LogEntry } from './logger.js'
import type { PublicIndex } from './public-index.js'

type Body = { data: { items: { contract: string }[] }; error: { code: string } }
const json = async (r: Response) => (await r.json()) as Body
const C = 'a'.repeat(64), H = (c: string) => c.repeat(64)
const freshness = { status: 'NEVER_VERIFIED', lastSuccessfulAt: null, lastSuccessfulKind: null, lastAttemptAt: null, lastAttemptStatus: null, staleAfterSeconds: 86400, midnightFinalizedHeight: null, cardanoTipHeight: null }
const counts = { VERIFIED: 0, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 }
const summary = {
  contract: C, scenario: 'illustrative', label: 'Illustrative test tender', evidenceClass: 'RECORDED_DEMONSTRATION',
  lifecycle: { phase: 'OPEN', phaseCode: 1, acceptedBids: 0, latestActionTx: H('b'), latestActionHeight: 10 },
  outcome: { evaluated: false, outcome: null }, audit: { events: 0, counts, freshness },
  observation: { kind: 'RECORDED', observedAt: '2026-12-08T00:00:00.000Z', sourceMode: 'recorded' },
}
type Calls = { method: string; args: unknown[] }[]
function fakeIndex(calls: Calls, overrides: Partial<PublicIndex> = {}): PublicIndex {
  const track = (method: string, value: unknown) => async (...args: unknown[]) => { calls.push({ method, args }); return value as never }
  return {
    listTenders: track('listTenders', { items: [summary], page: { limit: 50, offset: 0, total: 1 } }),
    getTender: async (contract: string) => { calls.push({ method: 'getTender', args: [contract] }); return null },
    getEvents: track('getEvents', { contract: C, evidenceClass: 'RECORDED_DEMONSTRATION', items: [], page: { limit: 50, offset: 0, total: 0 }, chainComplete: false }),
    getVerification: track('getVerification', { contract: C, evidenceClass: 'RECORDED_DEMONSTRATION', freshness, items: [], page: { limit: 50, offset: 0, total: 0 }, coordination: {} }),
    getSummary: track('getSummary', {}),
    ...overrides,
  }
}
const servers: Server[] = []
afterEach(async () => { for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())) } })
async function setup(index?: PublicIndex) {
  const logs: LogEntry[] = []
  const server = createApp({ checkDatabase: async () => {}, corsOrigins: ['http://localhost:5173'], logger: e => logs.push(e), publicIndex: index }).listen(0, '127.0.0.1')
  servers.push(server); await once(server, 'listening')
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('no address')
  return { url: `http://127.0.0.1:${address.port}`, logs }
}

describe('public index routes', () => {
  it('lists tenders with validated pagination and the standard envelope', async () => {
    const calls: Calls = []; const { url } = await setup(fakeIndex(calls))
    const res = await fetch(`${url}/api/tenders?limit=10&offset=5`)
    expect(res.status).toBe(200); expect(res.headers.get('x-request-id')).toBeTruthy(); expect(res.headers.get('cache-control')).toBe('no-store')
    expect((await json(res)).data.items[0]?.contract).toBe(C)
    expect(calls).toEqual([{ method: 'listTenders', args: [{ limit: 10, offset: 5 }] }])
  })
  it('rejects malformed pagination, unknown parameters and malformed contracts', async () => {
    const calls: Calls = []; const { url } = await setup(fakeIndex(calls))
    for (const q of ['limit=0', 'limit=101', 'offset=-1', 'limit=abc', 'limit=1&limit=2', 'sort=desc']) expect((await fetch(`${url}/api/tenders?${q}`)).status).toBe(400)
    for (const c of ['ABC', 'a'.repeat(63), 'A'.repeat(64), `${'a'.repeat(64)}0`, 'g'.repeat(64)]) {
      const r = await fetch(`${url}/api/tenders/${c}`); expect(r.status).toBe(400); expect((await json(r)).error.code).toBe('INVALID_CONTRACT')
    }
    expect((await fetch(`${url}/api/audit/summary?x=1`)).status).toBe(400)
    expect(calls).toEqual([])
  })
  it('rejects witness-like input without echoing it, and accepts no writes', async () => {
    const calls: Calls = []; const { url, logs } = await setup(fakeIndex(calls))
    for (const q of ['nonce=DO_NOT_LEAK', 'secret=DO_NOT_LEAK', 'amount=DO_NOT_LEAK', 'witness[a]=DO_NOT_LEAK', 'identitySecret=DO_NOT_LEAK']) {
      const r = await fetch(`${url}/api/tenders?${q}`); expect(r.status).toBe(400)
      const text = await r.text(); expect(text).toContain('FORBIDDEN_INPUT'); expect(text).not.toContain('DO_NOT_LEAK')
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const r = await fetch(`${url}/api/tenders/${C}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bid: { nonce: 'DO_NOT_LEAK' } }) })
      expect([400, 405]).toContain(r.status); expect(await r.text()).not.toContain('DO_NOT_LEAK')
    }
    const withBody = await fetch(`${url}/api/audit/summary`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"note":"x"}' })
    expect(withBody.status).toBe(405)
    expect(JSON.stringify(logs)).not.toContain('DO_NOT_LEAK'); expect(calls).toEqual([])
  })
  it('returns 404 for unknown tenders and passes paginated event and verification reads', async () => {
    const calls: Calls = []; const { url } = await setup(fakeIndex(calls))
    const missing = await fetch(`${url}/api/tenders/${C}`); expect(missing.status).toBe(404); expect((await json(missing)).error.code).toBe('NOT_FOUND')
    expect((await fetch(`${url}/api/tenders/${C}/events?limit=2`)).status).toBe(200)
    expect((await fetch(`${url}/api/tenders/${C}/verification`)).status).toBe(200)
    expect(calls.map(c => c.method)).toEqual(['getTender', 'getEvents', 'getVerification'])
  })
  it('fails closed: invalid read-model output is never sent, storage failures are 503', async () => {
    const leaky = { ...summary, privateNonce: 'DO_NOT_LEAK' }
    const { url } = await setup(fakeIndex([], {
      listTenders: async () => ({ items: [leaky], page: { limit: 50, offset: 0, total: 1 } }) as never,
      getSummary: async () => { throw new Error('connection refused password=DO_NOT_LEAK') },
    }))
    const bad = await fetch(`${url}/api/tenders`); expect(bad.status).toBe(500); expect(await bad.text()).not.toContain('DO_NOT_LEAK')
    const down = await fetch(`${url}/api/audit/summary`); expect(down.status).toBe(503)
    const text = await down.text(); expect(text).toContain('INDEX_UNAVAILABLE'); expect(text).not.toContain('DO_NOT_LEAK')
  })
  it('rejects unrevealed slots that carry an amount', async () => {
    const { url } = await setup(fakeIndex([], { getTender: async () => ({ ...summary, slots: [{ index: 0, supplier: H('c'), commitment: H('d'), revealed: false, amountCents: '100' }] }) as never }))
    expect((await fetch(`${url}/api/tenders/${C}`)).status).toBe(500)
  })
  it('reports 503 when no public index is configured', async () => {
    const { url } = await setup()
    const r = await fetch(`${url}/api/tenders`); expect(r.status).toBe(503); expect((await json(r)).error.code).toBe('INDEX_UNAVAILABLE')
  })
})
