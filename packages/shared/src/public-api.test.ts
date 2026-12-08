// Public API contracts: strict allowlists; private material has no representation.
import { describe, expect, it } from 'vitest'
import { FORBIDDEN_INPUT_NAMES, cardanoAnchorEvidenceSchema, paginationQuerySchema, publicBidSlotSchema, sourceFreshnessSchema, tenderSummarySchema } from './public-api.ts'

const H = (c: string) => c.repeat(64)
describe('public API contracts', () => {
  it('rejects unknown fields (no private field can ride along)', () => {
    const slot = { index: 0, supplier: H('a'), commitment: H('b'), revealed: true, amountCents: '100' }
    expect(publicBidSlotSchema.parse(slot)).toEqual(slot)
    expect(() => publicBidSlotSchema.parse({ ...slot, nonce: H('c') })).toThrow()
    expect(() => tenderSummarySchema.parse({ contract: H('a'), privateState: {} })).toThrow()
  })
  it('never carries an amount for an unrevealed slot', () => {
    const base = { index: 1, supplier: H('a'), commitment: H('b') }
    expect(() => publicBidSlotSchema.parse({ ...base, revealed: false, amountCents: '5' })).toThrow()
    expect(() => publicBidSlotSchema.parse({ ...base, revealed: true, amountCents: null })).toThrow()
    expect(publicBidSlotSchema.parse({ ...base, revealed: false, amountCents: null }).amountCents).toBeNull()
  })
  it('uses canonical decimal strings and lowercase hex, never floats', () => {
    const anchor = { network: 'cardano-preprod', tx: H('a'), blockHeight: 1, blockHash: H('b'), feeLovelace: '170000', label: 65536, metadata: { app: 'TenderShield' }, observedDepth: 12, observedAt: '2026-12-08T00:00:00.000Z', explorerUrl: `https://preprod.cardanoscan.io/transaction/${H('a')}` }
    expect(cardanoAnchorEvidenceSchema.parse(anchor).feeLovelace).toBe('170000')
    for (const bad of [{ feeLovelace: '1.5' }, { feeLovelace: '012' }, { tx: H('A') }, { label: 674 }]) expect(() => cardanoAnchorEvidenceSchema.parse({ ...anchor, ...bad })).toThrow()
  })
  it('distinguishes freshness states explicitly', () => {
    const f = { status: 'UNAVAILABLE', lastSuccessfulAt: '2026-12-08T00:00:00.000Z', lastSuccessfulKind: 'RECORDED', lastAttemptAt: '2026-12-08T01:00:00.000Z', lastAttemptStatus: 'UNAVAILABLE', staleAfterSeconds: 86400, midnightFinalizedHeight: 1, cardanoTipHeight: 2 }
    expect(sourceFreshnessSchema.parse(f).status).toBe('UNAVAILABLE')
    expect(() => sourceFreshnessSchema.parse({ ...f, status: 'VERIFIED' })).toThrow()
  })
  it('bounds pagination and flags witness-like input names', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 })
    for (const q of [{ limit: '0' }, { limit: '101' }, { offset: '-1' }, { offset: '10001' }, { sort: 'x' }]) expect(() => paginationQuerySchema.parse(q)).toThrow()
    for (const n of ['nonce', 'identitySecret', 'witness', 'amount', 'opening', 'signedTx', 'cborHex', 'seedPhrase']) expect(FORBIDDEN_INPUT_NAMES.test(n)).toBe(true)
    for (const n of ['limit', 'offset']) expect(FORBIDDEN_INPUT_NAMES.test(n)).toBe(false)
  })
})
