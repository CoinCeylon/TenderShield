// M06-C Step 5A cross-check: the reviewed M06-B3 anchor plan is exactly the plan derived from the accepted
// Step 3 registration evidence (both are committed, byte-pinned fixtures; no network, no database).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildPayload, type SourceEvidence } from '@tendershield/cardano-feasibility/audit/schema'
import { planDocument, readPinnedPlan, serializePlan } from '@tendershield/cardano-feasibility/audit/plan-pin'

const REPORT = new URL('../test-fixtures/m06b3-step3-registration-report.json', import.meta.url)
const PLAN = new URL('../../cardano/test-fixtures/m06b3-anchor-plan-reviewed.json', import.meta.url)
const REPORT_SHA256 = '23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9'
const PLAN_SHA256 = '968a482fcb48871bcc7f21a66a81f998a99b7c40c12361aad54feed4de0cbeef'
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')

describe('reviewed anchor plan against the accepted registration evidence', () => {
  it('rebuilds the reviewed plan byte for byte from the accepted Step 3 report', () => {
    const reportBytes = readFileSync(REPORT), planBytes = readFileSync(PLAN)
    expect(sha(reportBytes)).toBe(REPORT_SHA256)
    const tender = (JSON.parse(reportBytes.toString()) as { tenders: { scenario: string; events: SourceEvidence[] }[] }).tenders[0]!
    const reviewed = readPinnedPlan(planBytes, PLAN_SHA256)
    const rebuilt = planDocument(reviewed.midnightFinalizedHeight, tender.events.map(e => ({ scenario: tender.scenario, evidenceClass: 'LIVE' as const, built: buildPayload(e) })))
    expect(sha(serializePlan(rebuilt))).toBe(PLAN_SHA256)
    expect(serializePlan(rebuilt)).toBe(planBytes.toString())
  })
})
