import { describe, expect, it } from 'vitest'
import { registrationInputProblems, registrationSnapshot, revocationOrderProblems } from './registration.js'
import { readFileSync } from 'node:fs'
import { validateSnapshot, type PublicIndexSnapshot } from './snapshot.js'

const ops = (...o: string[]) => o.map(operation => ({ operation })) as never
const recorded = JSON.parse(readFileSync(new URL('../evidence/recorded-snapshot.v1.json', import.meta.url), 'utf8')) as PublicIndexSnapshot

describe('registration of new contracts', () => {
  it('validates operator input', () => {
    expect(registrationInputProblems({ contract: 'a'.repeat(64), deployTx: 'b'.repeat(64), scenario: 'm06b-demo', label: 'M06-B demonstration tender' })).toEqual([])
    expect(registrationInputProblems({ contract: 'A'.repeat(64), deployTx: 'b', scenario: 'Bad Slug', label: '' })).toHaveLength(4)
  })
  it('requires exactly one revocation directly after deployment and before publication', () => {
    expect(revocationOrderProblems(ops('ContractDeploy', 'ContractUpdate', 'publish', 'submit'))).toEqual([])
    expect(revocationOrderProblems(ops('ContractDeploy', 'ContractUpdate'))).toEqual([])
    expect(revocationOrderProblems(ops('ContractDeploy', 'publish'))).toContain('expected exactly one maintenance revocation, found 0')
    expect(revocationOrderProblems(ops('ContractDeploy', 'ContractUpdate', 'publish', 'ContractUpdate'))).toContain('expected exactly one maintenance revocation, found 2')
    expect(revocationOrderProblems(ops('publish', 'ContractDeploy', 'ContractUpdate'))).toContain('the first action is not the deployment')
  })
  it('accepts every recorded M02 tender and builds a valid Midnight-only snapshot', () => {
    for (const t of recorded.tenders) expect(revocationOrderProblems(t.actions)).toEqual([])
    const s = registrationSnapshot([recorded.tenders[0]!], { recordedAt: recorded.recordedAt, finalizedHeight: recorded.midnight.finalizedHeight, anchoringAddress: recorded.cardano.anchoringAddress })
    expect(s.anchors).toEqual([]); expect(s.verification).toBeNull()
    expect(validateSnapshot(s).tenders).toHaveLength(1)
  })
})
