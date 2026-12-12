import { describe, expect, it } from 'vitest'
import { abbreviateHash, decodePaddedAscii, encodePaddedText, formatAge, formatCents, formatUnixSeconds, MAX_U64, parseLkrInput, parseYears } from './format'

describe('monetary formatting (bigint only)', () => {
  it('formats integer cents exactly', () => {
    expect(formatCents('1650000000')).toBe('LKR 16,500,000.00')
    expect(formatCents('1')).toBe('LKR 0.01')
    expect(formatCents('0')).toBe('LKR 0.00')
    expect(formatCents(MAX_U64)).toBe('LKR 184,467,440,737,095,516.15')
    expect(formatCents('2000000000', { currency: false })).toBe('20,000,000.00')
  })
  it('rejects non-canonical values instead of guessing', () => {
    for (const bad of ['01', '1.5', '-1', '1e9', '', ' 1']) expect(() => formatCents(bad)).toThrow()
  })
  it('parses user input to cents without floating point', () => {
    expect(parseLkrInput('16,500,000.00')).toEqual({ ok: true, cents: 1_650_000_000n })
    expect(parseLkrInput('LKR 0.1')).toEqual({ ok: true, cents: 10n })
    expect(parseLkrInput('0.29')).toEqual({ ok: true, cents: 29n }) // 0.29 * 100 is 28.999… in floating point
    expect(parseLkrInput('184467440737095516.15')).toEqual({ ok: true, cents: MAX_U64 })
    for (const bad of ['', '0', '0.00', '1.234', '1,00', '12,3456', '-5', 'abc', '184467440737095516.16']) expect(parseLkrInput(bad).ok).toBe(false)
  })
  it('bounds years to Uint<16>', () => {
    expect(parseYears('65535')).toEqual({ ok: true, value: 65535n })
    expect(parseYears('65536').ok).toBe(false)
    expect(parseYears('2.5').ok).toBe(false)
  })
})

describe('hash and label helpers', () => {
  const h = 'ab'.repeat(32)
  it('abbreviates visually only', () => {
    expect(abbreviateHash(h)).toBe('abababab…ababab')
    expect(abbreviateHash('short')).toBe('short')
  })
  it('decodes and encodes zero-padded Bytes<32> labels', () => {
    expect(decodePaddedAscii('73796e7468657469632d6f72672d310000000000000000000000000000000000')).toBe('synthetic-org-1')
    expect(decodePaddedAscii(h)).toBeNull()
    expect(decodePaddedAscii('0'.repeat(64))).toBeNull()
    const enc = encodePaddedText('synthetic-org-1')
    expect(enc.ok && enc.hex).toBe('73796e7468657469632d6f72672d310000000000000000000000000000000000')
    expect(encodePaddedText('x'.repeat(33)).ok).toBe(false)
  })
  it('formats Unix seconds and ages', () => {
    expect(formatUnixSeconds('1796640565')).toBe('7 Dec 2026, 10:49 UTC')
    expect(formatAge('2026-12-08T10:00:00Z', new Date('2026-12-08T12:30:00Z'))).toBe('2 h ago')
    expect(formatAge(null)).toBe('never')
  })
})
