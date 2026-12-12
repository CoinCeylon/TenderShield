import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Server } from 'node:http'
import { once } from 'node:events'
import { createApp } from './app.js'
import { readConfig } from './config.js'
import { safeLog, type LogEntry } from './logger.js'

const servers: Server[] = []
afterEach(async () => { for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) } vi.restoreAllMocks() })
async function setup(checkDatabase = async () => {}) {
  const logs: LogEntry[] = []
  const server = createApp({ checkDatabase, corsOrigins: ['http://localhost:5173'], logger: entry => logs.push(entry) }).listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test address')
  return { url: `http://127.0.0.1:${address.port}`, logs }
}
describe('API foundations', () => {
  it('reports health only after the database probe succeeds', async () => {
    const probe = vi.fn(async () => {})
    const { url } = await setup(probe)
    const response = await fetch(`${url}/api/health`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, data: { status: 'ok', service: 'tendershield-api', database: 'connected' } })
    expect(probe).toHaveBeenCalledOnce()
    expect(response.headers.get('x-powered-by')).toBeNull()
  })
  it('returns sanitized 503 when the database fails', async () => {
    const { url, logs } = await setup(async () => { throw new Error('password=DO_NOT_LEAK') })
    const response = await fetch(`${url}/api/health?token=DO_NOT_LEAK`, { headers: { authorization: 'Bearer DO_NOT_LEAK' } })
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).toContain('SERVICE_UNAVAILABLE')
    expect(text + JSON.stringify(logs)).not.toContain('DO_NOT_LEAK')
    expect(response.headers.get('x-request-id')).toBeTruthy()
  })
  it('returns version and applies an exact CORS allowlist', async () => {
    const { url } = await setup()
    const response = await fetch(`${url}/api/version`, { headers: { origin: 'http://localhost:5173' } })
    expect(await response.json()).toEqual({ ok: true, data: { service: 'tendershield-api', version: '0.1.0' } })
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    const rejected = await fetch(`${url}/api/version`, { headers: { origin: 'https://untrusted.example' } })
    expect(rejected.headers.get('access-control-allow-origin')).toBeNull()
    const preflight = await fetch(`${url}/api/health`, { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET' } })
    expect(preflight.status).toBe(204)
  })
  it('returns structured 404, invalid JSON and payload limit errors', async () => {
    const { url } = await setup()
    expect((await fetch(`${url}/missing`)).status).toBe(404)
    const invalid = await fetch(`${url}/api/health`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"secret":"DO_NOT_LEAK"' })
    expect(invalid.status).toBe(400)
    expect(await invalid.text()).not.toContain('DO_NOT_LEAK')
    const large = await fetch(`${url}/api/health`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: 'x'.repeat(20000) }) })
    expect(large.status).toBe(413)
  })
  it('validates configuration without exposing input values', () => {
    expect(() => readConfig({ DATABASE_URL: 'DO_NOT_LEAK', PORT: '0' })).toThrow('Invalid configuration fields:')
    try { readConfig({ DATABASE_URL: 'DO_NOT_LEAK' }) } catch (error) { expect(String(error)).not.toContain('DO_NOT_LEAK') }
    expect(() => readConfig({ DATABASE_URL: 'postgresql://localhost/test', CORS_ORIGINS: '*' })).toThrow()
    expect(() => readConfig({ DATABASE_URL: 'postgresql://localhost/test', CORS_ORIGINS: 'http://localhost:5173/path' })).toThrow()
    expect(readConfig({ DATABASE_URL: 'postgresql://localhost/test' }).PORT).toBe(4000)
  })
  it('logs only explicitly allowed fields', () => {
    const output = vi.spyOn(console, 'info').mockImplementation(() => {})
    safeLog({ event: 'request', status: 200, ...{ authorization: 'DO_NOT_LEAK', body: 'DO_NOT_LEAK' } })
    expect(JSON.stringify(output.mock.calls)).not.toContain('DO_NOT_LEAK')
  })
})
