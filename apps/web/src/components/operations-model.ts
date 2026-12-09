// Non-component helpers for the procurement operations UI (kept apart for React fast refresh).
import { useCallback, useState } from 'react'
import type { TenderDetail } from '@tendershield/shared'
import { CIRCUIT_NAMES } from '../lib/midnight/artifacts'
import type { Operation } from '../lib/midnight/authorization'
import { loadMidnight } from '../lib/midnight/loader'
import type { VerificationReport } from '../lib/midnight/publication'
import { vault } from '../lib/vault/instance'

export const OPERATION_LABEL: Record<Operation, string> = {
  deploy: 'Deploy contract', revoke: 'Revoke maintenance', publish: 'Publish tender', cancel: 'Cancel draft', submit: 'Submit sealed commitment', reveal: 'Reveal bid',
  advance: 'Advance to reveal', evaluate: 'Evaluate', award: 'Acknowledge award', noAward: 'Record no award',
}
/** Runs full publication verification for an indexed tender, using claims only as lookup hints. */
export function useVerification(detail: TenderDetail | null) {
  const [report, setReport] = useState<VerificationReport | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async () => {
    if (!detail) return
    setRunning(true); setError(null)
    try {
      const rt = await loadMidnight()
      const keys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await rt.artifacts.getVerifierKey(n)] as const)))
      const r = await rt.publication.verifyPublication({ client: rt.chain, expected: rt.publication.expectedFromClaims(detail), evidence: rt.publication.evidenceFromClaims(detail), operations: rt.procurement.verifierOperations(keys) })
      setReport(r)
    } catch (err) { setError(err instanceof Error ? `${err.name}: ${err.message}` : 'Verification could not run.') } finally { setRunning(false) }
  }, [detail])
  return { report, running, error, run }
}

/** Role context for one indexed tender, derived from the vault and the verified on-chain snapshot. */
export async function roleContext(detail: TenderDetail, report: VerificationReport | null): Promise<{ buyerSecretHandle: string | null; supplierHandle: string | null; openingStored: boolean; openingMatches: boolean }> {
  if (!vault.unlocked) return { buyerSecretHandle: null, supplierHandle: null, openingStored: false, openingMatches: false }
  const buyers = await vault.listSecrets('buyer-identity')
  const suppliers = await vault.listSecrets('supplier-identity')
  const buyerSecretHandle = buyers.find(b => b.context.handle === detail.rules.buyer)?.context.handle ?? null
  const registry = new Set(detail.registry.map(r => r.identity))
  const supplierHandle = suppliers.find(s => registry.has(s.context.handle))?.context.handle ?? null
  let openingStored = false, openingMatches = false
  if (supplierHandle) {
    const bid = await vault.load({ network: 'midnight-preview', contract: detail.contract, tender: detail.rules.tender, supplier: supplierHandle })
    openingStored = !!bid
    if (bid && report?.snapshot) {
      try {
        const rt = await loadMidnight()
        const p = rt.procurement
        const supplier = p.fromHex(supplierHandle, 32)
        const ledger = report.snapshot.ledger
        if (ledger.commitments.member(supplier)) {
          const c = p.bidCommitment({ address: p.addressBytes(detail.contract), tender: p.fromHex(detail.rules.tender, 32), supplier }, bid, bid.nonce)
          openingMatches = p.toHex(c) === p.toHex(ledger.commitments.lookup(supplier))
        }
      } finally { bid.identitySecret.fill(0); bid.nonce.fill(0) }
    }
  }
  return { buyerSecretHandle, supplierHandle, openingStored, openingMatches }
}

export function hasCommitment(report: VerificationReport, supplierHex: string): boolean {
  const l = report.snapshot?.ledger
  if (!l) return false
  for (const [s] of l.commitments) if (Array.from(s, b => b.toString(16).padStart(2, '0')).join('') === supplierHex) return true
  return false
}
