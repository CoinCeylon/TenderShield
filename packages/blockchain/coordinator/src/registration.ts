// M06 registration of new procurement contracts into the non-authoritative public index.
// A contract is accepted only after the M03/M04 verified collector has checked its whole action
// chain on Midnight Preview (raw transactions, finalized canonical blocks, state binding,
// transitions, locked verifier keys). These checks add the registration-specific rules: valid
// operator input, and a single maintenance revocation directly after deployment and before any
// publication. PostgreSQL never decides outcomes; the index only mirrors verified public data.
import type { PublicIndexSnapshot, SnapshotTender } from './snapshot.js'
import { SNAPSHOT_SCHEMA } from './snapshot.js'

export interface RegistrationInput { contract: string; deployTx: string; scenario: string; label: string }
const HEX64 = /^[0-9a-f]{64}$/

export function registrationInputProblems(i: RegistrationInput): string[] {
  const p: string[] = []
  if (!HEX64.test(i.contract)) p.push('contract must be 64 lowercase hexadecimal characters')
  if (!HEX64.test(i.deployTx)) p.push('deploy transaction must be 64 lowercase hexadecimal characters')
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(i.scenario)) p.push('scenario must be a short lowercase slug')
  if (i.label.trim().length === 0 || i.label.length > 120 || [...i.label].some(ch => ch.charCodeAt(0) < 0x20)) p.push('label must be 1–120 printable characters')
  return p
}

/** Deployment first, exactly one revocation directly after it, and publication (if any) only after that. */
export function revocationOrderProblems(actions: Pick<SnapshotTender['actions'][number], 'operation'>[]): string[] {
  const ops = actions.map(a => a.operation)
  const p: string[] = []
  if (ops[0] !== 'ContractDeploy') p.push('the first action is not the deployment')
  const updates = ops.flatMap((o, i) => o === 'ContractUpdate' ? [i] : [])
  if (updates.length !== 1) p.push(`expected exactly one maintenance revocation, found ${updates.length}`)
  else if (updates[0] !== 1) p.push('the maintenance revocation must directly follow the deployment')
  const publish = ops.indexOf('publish')
  if (publish !== -1 && (updates.length === 0 || publish < updates[0]!)) p.push('publication precedes the maintenance revocation')
  return p
}

/** A Midnight-only public snapshot (Cardano anchors arrive later through the operator anchoring flow). */
export function registrationSnapshot(tenders: SnapshotTender[], o: { recordedAt: string; finalizedHeight: number; anchoringAddress: string }): PublicIndexSnapshot {
  return {
    schema: SNAPSHOT_SCHEMA, recordedAt: o.recordedAt, sourceMode: 'fresh',
    midnight: { network: 'midnight-preview', finalizedHeight: o.finalizedHeight },
    // Cardano is not observed during registration; tipHeight 0 marks "not observed", and no anchors or verification run are included.
    cardano: { network: 'preprod', magic: '1', anchoringAddress: o.anchoringAddress, tipHeight: 0 },
    tenders, anchors: [], verification: null,
  }
}
