import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchHealth } from './api'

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
