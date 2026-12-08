// Client publication gate (M02 contract, "Deployment, authority and migration"): clients must
// refuse to publish into, or bid on, a contract whose locked configuration and maintenance
// revocation are not independently verified. The browser can only see the public action list;
// the full check (empty committee, verifier keys, IR) is the Node verifier in publication.mjs.
// So the browser result is at best "evidence present", never "verified", and write controls
// remain disabled.
import type { TenderDetail } from '@tendershield/shared'

/**
 * Preliminary only: a passing result never authorizes publication or participation. It does not
 * establish immutability or the deployed configuration (M06: full publication verification).
 */
export interface GateResult { status: 'evidence-present' | 'missing-evidence'; authorizesWrites: false; checks: { label: string; ok: boolean }[]; summary: string }

export function publicationGate(detail: Pick<TenderDetail, 'actions'>): GateResult {
  const ops = [...detail.actions].sort((a, b) => a.sequence - b.sequence).map(a => a.operation)
  const deploy = ops.indexOf('ContractDeploy')
  const update = ops.indexOf('ContractUpdate')
  const publish = ops.indexOf('publish')
  const checks = [
    { label: 'Deployment action indexed', ok: deploy === 0 },
    { label: 'Maintenance update indexed after deployment', ok: update > deploy && deploy !== -1 },
    { label: 'Publication follows the maintenance update', ok: publish === -1 || (update !== -1 && publish > update) },
  ]
  const ok = checks.every(c => c.ok)
  return {
    status: ok ? 'evidence-present' : 'missing-evidence',
    authorizesWrites: false,
    checks,
    summary: ok
      ? 'Preliminary check only: the public action order is consistent with revocation before publication. It does not show that the contract is immutable or holds the expected configuration (empty committee, verifier keys, rules). That needs full publication verification, which is not implemented in the browser, so this check never enables publication or participation.'
      : 'Required revocation-before-publication evidence is missing. A client must refuse to publish into or bid on this contract.',
  }
}
