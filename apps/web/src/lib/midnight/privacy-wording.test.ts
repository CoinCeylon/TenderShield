// M06-C3 regression: the demonstration must describe disclosure exactly as procurement.compact does.
// submit publishes the supplier identity and the sealed commitment; reveal discloses only the amount;
// experience and warranty are checked in the reveal circuit but never disclosed on-chain.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { bidDisclosure, PRIVACY_NOTE, SEALED_BID_SUMMARY } from './privacy'

const bid = { supplierIdentity: '41'.repeat(32), commitment: 'f1'.repeat(32), amount: 1_650_000_000n, experience: 4n, warranty: 2n }
const text = (rows: [string, string][]) => rows.map(([k, v]) => `${k}: ${v}`).join('\n')

describe('demonstration privacy wording', () => {
  it('submit: only the supplier identity and the commitment are presented as public', () => {
    const d = bidDisclosure('submit', bid)
    expect(d.publicValues.map(([k]) => k)).toEqual(['Supplier identity (public)', 'Sealed commitment (public)'])
    expect(text(d.publicValues)).not.toMatch(/amount|experience|warranty|1650000000/i)
    expect(text(d.privateValues)).toMatch(/Bid amount: 1650000000 cents \(LKR\): private until a successful reveal/)
    expect(text(d.privateValues)).toMatch(/Experience \/ warranty: 4 \/ 2 years: private on-chain, never disclosed; checked by a zero-knowledge proof at reveal/)
  })
  it('reveal: the amount becomes public; experience and warranty stay private and are never shown as revealed', () => {
    const d = bidDisclosure('reveal', bid)
    expect(text(d.publicValues)).toMatch(/Bid amount \(public once this reveal is accepted\): 1650000000 cents/)
    expect(text(d.publicValues)).not.toMatch(/experience|warranty/i)
    expect(text(d.privateValues)).toMatch(/private on-chain, never disclosed; this reveal's zero-knowledge proof shows they meet the minimums and approved ceilings/)
    expect(text([...d.publicValues, ...d.privateValues])).not.toMatch(/revealed experience|experience.*becomes public/i)
  })
  it('the page note states all four disclosure facts', () => {
    expect(PRIVACY_NOTE).toMatch(/only the supplier identity and the bid commitment public/)
    expect(PRIVACY_NOTE).toMatch(/bid amount stays private until a successful reveal/)
    expect(PRIVACY_NOTE).toMatch(/Experience and warranty stay private on-chain: the reveal's zero-knowledge proof/)
    expect(PRIVACY_NOTE).toMatch(/showing them to you does not disclose them on-chain/)
    expect(SEALED_BID_SUMMARY).toMatch(/experience 4 and warranty 2 years \(private on-chain; checked by a zero-knowledge proof at reveal, never disclosed\)/)
    expect(SEALED_BID_SUMMARY).not.toMatch(/warranty 2 \(private until reveal\)/)
  })
  it('keeps the wording out of the Midnight runtime graph (the page must not eagerly load the ledger)', () => {
    const lib = fileURLToPath(new URL('./', import.meta.url))
    expect(readFileSync(join(lib, 'privacy.ts'), 'utf8')).not.toMatch(/^import /m)
    const page = readFileSync(join(lib, '../../pages/demonstration.tsx'), 'utf8')
    expect(page.match(/^import .* from '\.\.\/lib\/midnight\/demonstration'$/gm)?.every(l => l.startsWith('import type '))).toBe(true)
  })
  it('no application source repeats the contradictory wording', () => {
    const src = fileURLToPath(new URL('../../', import.meta.url))
    const files: string[] = []
    const walk = (dir: string) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) { if (n !== 'contract') walk(p) } else if (/\.(ts|tsx)$/.test(n) && !n.endsWith('.test.ts')) files.push(p) } }
    walk(src)
    const forbidden = [/Revealed experience/i, /Amount, experience, warranty/i, /experience 4, warranty 2 \(private until reveal\)/i, /experience (and|\/) warranty[^.\n]{0,40}become[s]? public/i]
    const hits = files.flatMap(f => { const body = readFileSync(f, 'utf8'); return forbidden.filter(r => r.test(body)).map(r => `${f.replace(src, '')}: ${r}`) })
    expect(files.length).toBeGreaterThan(20)
    expect(hits).toEqual([])
  })
})
