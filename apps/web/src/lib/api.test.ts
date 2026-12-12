import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, fetchHealth } from './api'
import summaryExample from '../../../../docs/api-examples/audit-summary.json'
import tendersExample from '../../../../docs/api-examples/tenders.json'
import tenderExample from '../../../../docs/api-examples/tender-primary.json'
import eventsExample from '../../../../docs/api-examples/events-primary.json'
import verificationExample from '../../../../docs/api-examples/verification-primary.json'
import notFoundExample from '../../../../docs/api-examples/error-not-found.json'

const PRIMARY = '4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-1' } })

afterEach(() => vi.unstubAllGlobals())

describe('frontend service health client', () => {
  it('accepts the real API response contract', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, data: { status: 'ok', service: 'tendershield-api', database: 'connected' } })))
    vi.stubGlobal('fetch', fetch)
    expect((await fetchHealth()).database).toBe('connected')
    expect(fetch).toHaveBeenCalledWith('/api/health', { signal: undefined })
  })
  it('rejects a non-success HTTP response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })))
    await expect(fetchHealth()).rejects.toThrow('Service unavailable')
  })
  it('rejects a malformed success response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"ok":true}')))
    await expect(fetchHealth()).rejects.toThrow()
  })
})

describe('typed public API client', () => {
  it('parses every real captured M04 response with the shared strict schemas', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(json(summaryExample.response))
      .mockResolvedValueOnce(json(tendersExample.response))
      .mockResolvedValueOnce(json(tenderExample.response))
      .mockResolvedValueOnce(json(eventsExample.response))
      .mockResolvedValueOnce(json(verificationExample.response))
    vi.stubGlobal('fetch', fetch)
    expect((await api.auditSummary()).events.total).toBe(33)
    expect((await api.tenders()).items).toHaveLength(4)
    expect((await api.tender(PRIMARY)).outcome.outcome).toMatchObject({ present: true, index: 1, amountCents: '1650000000' })
    expect((await api.events(PRIMARY, { limit: 2 })).page.total).toBe(7)
    expect((await api.verification(PRIMARY, { limit: 2, offset: 0 })).items[0]!.verdict).toBe('VERIFIED')
    expect(fetch.mock.calls.map(c => c[0])).toEqual([
      '/api/audit/summary', '/api/tenders', `/api/tenders/${PRIMARY}`, `/api/tenders/${PRIMARY}/events?limit=2`, `/api/tenders/${PRIMARY}/verification?limit=2&offset=0`,
    ])
  })

  it('rejects a response that does not match the schema (fail closed, nothing rendered)', async () => {
    const bad = structuredClone(tenderExample.response) as { data: Record<string, unknown> }
    ;(bad.data.slots as { amountCents: string | null }[])[2]!.amountCents = '1700000000' // unrevealed slot carrying an amount
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(bad)))
    await expect(api.tender(PRIMARY)).rejects.toMatchObject({ kind: 'invalid-response' })
  })

  it('rejects unexpected extra fields such as private material', async () => {
    const bad = structuredClone(tenderExample.response) as { data: Record<string, unknown> }
    bad.data.nonce = 'ab'.repeat(32)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(bad)))
    await expect(api.tender(PRIMARY)).rejects.toBeInstanceOf(ApiError)
  })

  it.each([
    [400, 'INVALID_QUERY', /rejected as invalid/], [404, 'NOT_FOUND', /not in the public index/], [405, 'METHOD_NOT_ALLOWED', /read-only/],
    [500, 'INTERNAL_ERROR', /fail closed/], [503, 'INDEX_UNAVAILABLE', /unavailable/],
  ])('maps HTTP %i to a typed error with code and request id', async (status, code, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ok: false, error: { code, message: 'x' }, requestId: 'r-9' }, status)))
    const error = await api.tenders().catch((e: unknown) => e) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'http', status, code, requestId: 'r-9' })
    expect(error.message).toMatch(message)
  })

  it('uses the captured 404 envelope', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(notFoundExample.response, 404)))
    await expect(api.tender('0'.repeat(64))).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('reports network failures and cancellations distinctly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(api.auditSummary()).rejects.toMatchObject({ kind: 'network' })
    const controller = new AbortController()
    controller.abort()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')))
    await expect(api.auditSummary(controller.signal)).rejects.toMatchObject({ kind: 'aborted' })
  })

  it('never sends a malformed contract or out-of-range pagination', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(api.tender('NOT-A-CONTRACT')).rejects.toMatchObject({ code: 'INVALID_CONTRACT' })
    await expect(api.tender(`${PRIMARY}/../x`)).rejects.toBeInstanceOf(ApiError)
    await expect(api.tenders({ limit: 101 })).rejects.toBeInstanceOf(ApiError)
    await expect(api.events(PRIMARY, { offset: -1 })).rejects.toBeInstanceOf(ApiError)
    expect(fetch).not.toHaveBeenCalled()
  })
})
