import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { canonical, checkDigest, sha256Hex } from './digest'
import golden from './fixtures/audit-golden-vectors.json'
import eventsExample from '../../../../docs/api-examples/events-primary.json'

describe('browser canonical encoding and digest (M03 compatibility)', () => {
  it('reproduces all 33 golden vectors built by the M03 buildPayload from the recorded snapshot', async () => {
    expect(golden.count).toBe(33)
    expect(golden.vectors).toHaveLength(33)
    for (const v of golden.vectors) expect(await sha256Hex(canonical(v.payload))).toBe(v.digest)
  })
  it('matches digests in the captured API events response', async () => {
    for (const e of eventsExample.response.data.items) expect(await checkDigest(e.payload, e.digest)).toMatchObject({ status: 'match' })
  })
  it('uses WebCrypto SHA-256 identical to node:crypto over UTF-8', async () => {
    const text = canonical({ b: 'é "\\', a: ['1', 2, { z: 'x', y: '' }] })
    expect(text).toBe('{"a":["1",2,{"y":"","z":"x"}],"b":"é \\"\\\\"}')
    expect(await sha256Hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'))
  })
  it('detects any change to the payload', async () => {
    const v = golden.vectors[0]!
    const changed = structuredClone(v.payload) as Record<string, unknown>
    changed.event = 'TENDER_AWARDED'
    expect(await checkDigest(changed, v.digest)).toMatchObject({ status: 'mismatch' })
    expect(await checkDigest(v.payload, v.digest, 'f'.repeat(64))).toMatchObject({ status: 'mismatch' })
  })
  it('is independent of field order and sorts keys by UTF-16 code unit like M03', async () => {
    const v = golden.vectors[5]!
    const reversed = Object.fromEntries(Object.entries(v.payload as Record<string, unknown>).reverse())
    expect(canonical(reversed)).toBe(canonical(v.payload))
    expect(await checkDigest(reversed, v.digest)).toMatchObject({ status: 'match' })
    expect(canonical({ b: '1', a: '2', B: '3', 'é': '4', aa: '5' })).toBe('{"B":"3","a":"2","aa":"5","b":"1","é":"4"}')
  })
  it('detects an altered recorded digest even when the payload is untouched', async () => {
    for (const v of golden.vectors) {
      const altered = (v.digest[0] === '0' ? '1' : '0') + v.digest.slice(1)
      expect(await checkDigest(v.payload, altered)).toMatchObject({ status: 'mismatch' })
    }
    expect(await checkDigest(golden.vectors[0]!.payload, golden.vectors[1]!.digest)).toMatchObject({ status: 'mismatch' })
  })
  it('does not hash an arbitrary JSON rendering', async () => {
    const v = golden.vectors[0]!
    expect(await sha256Hex(JSON.stringify(v.payload))).not.toBe(v.digest)
    expect(await sha256Hex(JSON.stringify(v.payload, null, 2))).not.toBe(v.digest)
  })
  it('rejects values outside the M03 encoding (booleans, null, non-integers)', async () => {
    for (const bad of [true, null, 1.5, Number.MAX_SAFE_INTEGER + 1, new Date(0), undefined, 1n, Number.NaN, [1, null], { a: undefined }, new Map()]) expect(() => canonical(bad)).toThrow()
    expect(await checkDigest({ a: null }, 'a'.repeat(64))).toMatchObject({ status: 'error' })
    expect(await checkDigest({ a: '1' })).toMatchObject({ status: 'error' })
  })
})
