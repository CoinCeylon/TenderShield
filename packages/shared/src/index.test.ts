import { describe, expect, it } from 'vitest'
import { healthResponseSchema, monetaryAmountSchema, publicTenderMetadataSchema, tenderLifecycleSchema, userRoleSchema } from './index.js'

describe('shared boundary validation', () => {
  it('accepts all defined phases and rejects unknown values', () => {
    for (const phase of ['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED', 'CANCELLED', 'NO_AWARD']) expect(tenderLifecycleSchema.parse(phase)).toBe(phase)
    expect(tenderLifecycleSchema.safeParse('REOPENED').success).toBe(false)
    expect(userRoleSchema.safeParse('ADMIN').success).toBe(false)
  })
  it('preserves integers above JavaScript safe precision', () => {
    const amount = monetaryAmountSchema.parse('9007199254740993')
    expect(BigInt(amount)).toBe(9007199254740993n)
  })
  it.each(['1.5', '-1', '01', '1e3', 'Infinity', '', '1'.repeat(31), 100])('rejects noncanonical money %s', value => {
    expect(monetaryAmountSchema.safeParse(value).success).toBe(false)
  })
  it('rejects private fields and malformed public metadata', () => {
    const metadata = { id: '30c9442f-4ffe-4b60-b1aa-04944b0638da', title: ' Laptops ', lifecycle: 'DRAFT' }
    expect(publicTenderMetadataSchema.parse(metadata).title).toBe('Laptops')
    expect(publicTenderMetadataSchema.safeParse({ ...metadata, nonce: 'not-allowed' }).success).toBe(false)
    expect(publicTenderMetadataSchema.safeParse({ ...metadata, title: ' ' }).success).toBe(false)
    expect(publicTenderMetadataSchema.safeParse({ ...metadata, id: 'invalid' }).success).toBe(false)
  })
  it('does not accept a false database readiness claim shape', () => {
    expect(healthResponseSchema.safeParse({ ok: true, data: { status: 'ok', service: 'tendershield-api', database: 'unknown' } }).success).toBe(false)
  })
})
