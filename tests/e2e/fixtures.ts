/* eslint-disable @typescript-eslint/no-explicit-any -- fixture JSON is mutated freely in tests; responses are re-validated by the app schemas */
// Deterministic API fixtures for Playwright, built from the sanitized real captures in
// docs/api-examples (recorded demonstration evidence). Routine CI needs no blockchain provider.
import { readFileSync } from 'node:fs'
import type { Page, Route } from '@playwright/test'

const load = (name: string) => (JSON.parse(readFileSync(new URL(`../../docs/api-examples/${name}`, import.meta.url), 'utf8')) as { response: { data: unknown } }).response
export const PRIMARY = '4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6'
export const WITHHELD = '9fb397728eb773d953c1b56faf9790ad67a7951e2e4cf872afa419195d4d5630'
/** A registry identity from the recorded primary tender (public). */
export const PRIMARY_REGISTRY_IDENTITY = '003d983add406f5fafc51baff07db0011df70ed7eba852683c1162ab19ace135'

export const fixtures = {
  summary: () => structuredClone(load('audit-summary.json').data) as Record<string, any>,
  tenders: () => structuredClone(load('tenders.json').data) as Record<string, any>,
  primary: () => structuredClone(load('tender-primary.json').data) as Record<string, any>,
  withheld: () => structuredClone(load('tender-withheld.json').data) as Record<string, any>,
  events: () => structuredClone(load('events-primary.json').data) as Record<string, any>,
  verification: () => structuredClone(load('verification-primary.json').data) as Record<string, any>,
}

export type Reply = { status?: number; body?: unknown; delayMs?: number; abort?: boolean }
export interface MockOptions {
  summary?: Reply
  tenders?: Reply
  tender?: (contract: string) => Reply
  events?: Reply
  verification?: Reply
}

const ok = (data: unknown): Reply => ({ status: 200, body: { ok: true, data } })
export const err = (status: number, code: string): Reply => ({ status, body: { ok: false, error: { code, message: code }, requestId: 'test-request' } })

/** Routes every procurement API call to fixtures; /api/health still reaches the real local API. */
export async function mockApi(page: Page, options: MockOptions = {}) {
  const requests: string[] = []
  await page.route(/\/api\/(tenders|audit)/, async (route: Route) => {
    const url = new URL(route.request().url())
    requests.push(url.pathname + url.search)
    const path = url.pathname
    let reply: Reply
    let m: RegExpMatchArray | null
    if (path === '/api/audit/summary') reply = options.summary ?? ok(fixtures.summary())
    else if (path === '/api/tenders') reply = options.tenders ?? ok(fixtures.tenders())
    else if ((m = path.match(/^\/api\/tenders\/([0-9a-f]{64})\/events$/))) reply = options.events ?? ok(fixtures.events())
    else if ((m = path.match(/^\/api\/tenders\/([0-9a-f]{64})\/verification$/))) reply = options.verification ?? ok(fixtures.verification())
    else if ((m = path.match(/^\/api\/tenders\/([0-9a-f]{64})$/))) {
      const contract = m[1]!
      reply = options.tender?.(contract) ?? (contract === PRIMARY ? ok(fixtures.primary()) : contract === WITHHELD ? ok(fixtures.withheld()) : err(404, 'NOT_FOUND'))
    } else reply = err(404, 'NOT_FOUND')
    if (reply.delayMs) await new Promise(r => setTimeout(r, reply.delayMs))
    if (reply.abort) return route.abort()
    await route.fulfill({ status: reply.status ?? 200, contentType: 'application/json', headers: { 'X-Request-Id': 'test-request' }, body: JSON.stringify(reply.body) })
  })
  return requests
}
export { ok }

export async function noHorizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
}
