import { describe, expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY, PREVIEW_HEADERS } from '../../security-headers'

describe('security headers', () => {
  const directives = new Map(CONTENT_SECURITY_POLICY.split('; ').map(d => { const [k, ...v] = d.split(' '); return [k!, v] as const }))
  it('has no wildcards, unsafe-inline or unsafe-eval', () => {
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/\*|'unsafe-inline'|'unsafe-eval'|http:/)
  })
  it('allows WASM compilation only through wasm-unsafe-eval and denies by default', () => {
    expect(directives.get('default-src')).toEqual(["'none'"])
    expect(directives.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"])
    expect(directives.get('frame-ancestors')).toEqual(["'none'"])
    expect(directives.get('object-src')).toEqual(["'none'"])
  })
  it('connects only to the same origin and the exact Midnight Preview hosts', () => {
    expect(directives.get('connect-src')).toEqual(["'self'", 'https://indexer.preview.midnight.network', 'https://rpc.preview.midnight.network'])
  })
  it('sends the standard hardening headers', () => {
    expect(PREVIEW_HEADERS).toMatchObject({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin' })
  })
})
