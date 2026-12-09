// Read-only live verification of the four recorded M02 Preview contracts with the browser
// verifier. Runs only with TS_LIVE_PREVIEW=1, the local M04 API on 127.0.0.1:4000 (claims to be
// verified) and network access to the public Preview indexer/RPC. No wallet, signing or submission.
import { describe, expect, it } from 'vitest'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { tenderDetailSchema, type TenderDetail } from '@tendershield/shared'
import { createVerifiedArtifactProvider, CIRCUIT_NAMES } from './artifacts'
import { createChainClient } from './chain'
import { verifierOperations } from './procurement'
import { evidenceFromClaims, expectedFromClaims, verifyPublication } from './publication'

const generated = fileURLToPath(new URL('../../../../../packages/contracts/midnight/generated/procurement/', import.meta.url))
const fileFetch = async (url: string) => new Response(new Uint8Array(await readFile(generated + url.replace('/zk/procurement/', ''))), { status: 200 })

describe.runIf(process.env.TS_LIVE_PREVIEW === '1')('live publication verification of recorded Preview contracts', () => {
  it('verifies all four recorded contracts and rejects altered claims', async () => {
    const list = await (await fetch('http://127.0.0.1:4000/api/tenders')).json() as { data: { items: { contract: string }[] } }
    expect(list.data.items).toHaveLength(4)
    const artifacts = createVerifiedArtifactProvider({ fetchImpl: fileFetch, baseUrl: '/zk/procurement/' })
    const operations = verifierOperations(new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await artifacts.getVerifierKey(n)] as const))))
    const client = createChainClient({ timeoutMs: 30000 })
    const results = []
    for (const { contract } of list.data.items) {
      const detail: TenderDetail = tenderDetailSchema.parse((await (await fetch(`http://127.0.0.1:4000/api/tenders/${contract}`)).json()).data)
      const report = await verifyPublication({ client, expected: expectedFromClaims(detail), evidence: evidenceFromClaims(detail), operations })
      results.push({ scenario: detail.scenario, contract, status: report.status, level: report.level, phase: report.phase, facts: report.facts, failed: report.checks.filter(c => !c.ok) })
      expect(report.status, JSON.stringify(report.checks)).toBe('verified')
      expect(report.level).toBe('published')
      expect(report.facts).toMatchObject({ committee: 0, threshold: 1, counter: '1' })
    }
    // Negative controls against live data: altered budget claim, swapped revocation, missing publish.
    const primary = tenderDetailSchema.parse((await (await fetch(`http://127.0.0.1:4000/api/tenders/${list.data.items[0]!.contract}`)).json()).data)
    const altered = await verifyPublication({ client, expected: expectedFromClaims({ ...primary, rules: { ...primary.rules, budgetCents: String(BigInt(primary.rules.budgetCents) + 1n) } }), evidence: evidenceFromClaims(primary), operations })
    expect(altered.status).toBe('failed')
    expect(altered.checks.find(c => !c.ok)?.id).toBe('deployment-config')
    const other = tenderDetailSchema.parse((await (await fetch(`http://127.0.0.1:4000/api/tenders/${list.data.items[1]!.contract}`)).json()).data)
    const swapped = await verifyPublication({ client, expected: expectedFromClaims(primary), evidence: { ...evidenceFromClaims(primary), revocationTx: evidenceFromClaims(other).revocationTx }, operations })
    expect(swapped.status).toBe('failed')
    expect(swapped.checks.find(c => !c.ok)?.id).toBe('revocation')
    const noPublish = await verifyPublication({ client, expected: expectedFromClaims(primary), evidence: { ...evidenceFromClaims(primary), publishTx: null }, operations })
    expect(noPublish.status).toBe('failed')
    expect(noPublish.level).toBe('revoked')
    await mkdir(fileURLToPath(new URL('../../../../../tmp/m06/', import.meta.url)), { recursive: true })
    await writeFile(fileURLToPath(new URL('../../../../../tmp/m06/live-publication-verification.json', import.meta.url)), JSON.stringify({ at: new Date().toISOString(), results, negativeControls: { alteredBudget: altered.checks.at(-1), swappedRevocation: swapped.checks.at(-1), missingPublish: noPublish.checks.at(-1) } }, null, 2))
  }, 300_000)
})
