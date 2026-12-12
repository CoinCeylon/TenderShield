import { describe, expect, it } from 'vitest'
import { goldenVectorSelfTest } from './selftest'

describe('golden-vector self-test', () => {
  it('reports every vector as matching', () => {
    const r = goldenVectorSelfTest()
    expect(r.mismatches).toEqual([])
    expect(r.identities).toBeGreaterThan(0)
    expect(r.commitments).toBeGreaterThan(10)
    expect(r.synthetic).toBe(true)
  })
})
