// Public index snapshot: allowlisted, publicly observable or publicly derived data for the
// procurement contracts and their Cardano anchors. Produced from verified Midnight evidence
// (M03 source adapter) and Koios observations; validated here by rebuilding every audit
// payload with the M03 implementation. Contains no private bid material by construction.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { buildPayload, EVENTS, SOURCE_OPERATION, type AuditEvent, type SourceEvidence } from '@tendershield/cardano-feasibility/audit/schema'
import { compareMetadata } from '@tendershield/cardano-feasibility/audit/metadata'
import { evaluateReference } from '@tendershield/shared'

export const SNAPSHOT_SCHEMA = 'TenderShield.public-index-snapshot.v1'
export const PHASES = ['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED', 'NO_AWARD', 'CANCELLED'] as const
export const OPERATIONS = ['ContractDeploy', 'ContractUpdate', 'publish', 'submit', 'reveal', 'advance', 'evaluate', 'award', 'noAward', 'cancel'] as const
const HEX64 = /^[0-9a-f]{64}$/
const DECIMAL = /^(0|[1-9][0-9]*)$/

export interface PublicRules { buyer: string; budgetCents: string; submissionEnd: string; revealEnd: string; minExperience: string; minWarranty: string }
export interface PublicRegistryEntry { identity: string; organization: string; experienceCeiling: string; warrantyCeiling: string; attestation: string }
export interface PublicSlot { index: number; supplier: string; commitment: string; revealed: boolean; amountCents: string | null }
export type PublicOutcome = { present: false } | { present: true; supplier: string; index: number; amountCents: string }
export interface SnapshotAction {
  tx: string; actionPosition: number; txPosition: number; blockHeight: number; blockHash: string
  kind: 'ContractDeploy' | 'ContractCall' | 'ContractUpdate'; entryPoint: string | null; operation: typeof OPERATIONS[number]
  sequence: number; stateSha256: string; status: 'SUCCESS'; rawVerified: true; stateBound: true
}
export interface SnapshotTender {
  scenario: string; label: string; contract: string; deployTx: string; deployHeight: number
  tenderId: string; rulesDigest: string; rules: PublicRules; registryCount: number; registry: PublicRegistryEntry[]
  phase: number; nextIndex: number; slots: PublicSlot[]; outcome: PublicOutcome | null
  latestActionTx: string; latestActionHeight: number
  actions: SnapshotAction[]; events: SourceEvidence[]
}
export interface SnapshotAnchor {
  txHash: string; classification: 'audit-v1' | 'm01-feasibility' | 'malformed'; eventKey: string | null
  blockHeight: number; blockHash: string; feeLovelace: string; metadata: Record<string, string | number>; observedDepth: number | null
}
export interface SnapshotVerification {
  observedAt: string; sourceMode: 'fresh' | 'verified-cache' | 'incremental'; midnightFinalizedHeight: number; cardanoTipHeight: number; requiredDepth: number
  /** Audit-v1 anchors at the address whose key matches no expected event (should be empty). */
  unexpectedAnchors: string[]
  results: { key: string; verdict: 'VERIFIED' | 'PENDING_ANCHOR' | 'MISMATCH' | 'UNAVAILABLE' | 'DUPLICATE'; detail: string; anchorTxs: string[]; depth: number | null }[]
}
export interface PublicIndexSnapshot {
  schema: typeof SNAPSHOT_SCHEMA
  recordedAt: string
  sourceMode: 'fresh' | 'verified-cache' | 'incremental'
  midnight: { network: 'midnight-preview'; finalizedHeight: number }
  cardano: { network: 'preprod'; magic: '1'; anchoringAddress: string; tipHeight: number }
  tenders: SnapshotTender[]
  anchors: SnapshotAnchor[]
  verification: SnapshotVerification | null
}

// ---------- allowlisting helpers (used by the snapshot producer) ----------
interface DecodedState {
  phase: number; nextIndex: number; winnerPresent: boolean; winner: string; winningIndex: number; winningAmount: bigint
  rules: PublicRules; tender: string; registryCount: number; registry: PublicRegistryEntry[]
  slots: { index: number; supplier: string; revealed: boolean; amount: bigint }[]; commitments: Record<string, string>
}
/** Copy only public fields out of a decoded public contract state. */
export function publicState(state: DecodedState) {
  const slots: PublicSlot[] = state.slots.filter(s => s.index < state.nextIndex).map(s => ({
    index: s.index, supplier: s.supplier, commitment: req(state.commitments[s.supplier], 'commitment'), revealed: s.revealed,
    amountCents: s.revealed ? String(s.amount) : null,
  }))
  const evaluated = state.phase === 3 || state.phase === 4 || state.phase === 5
  const outcome: PublicOutcome | null = !evaluated ? null : state.winnerPresent
    ? { present: true, supplier: state.winner, index: state.winningIndex, amountCents: String(state.winningAmount) } : { present: false }
  return {
    tenderId: state.tender, phase: state.phase, nextIndex: state.nextIndex, registryCount: state.registryCount,
    rules: pick(state.rules, ['buyer', 'budgetCents', 'submissionEnd', 'revealEnd', 'minExperience', 'minWarranty']),
    registry: state.registry.map(r => pick(r, ['identity', 'organization', 'experienceCeiling', 'warrantyCeiling', 'attestation'])),
    slots, outcome,
  }
}
export const stateSha256 = (stateHex: string): string => createHash('sha256').update(Buffer.from(stateHex, 'hex')).digest('hex')
function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Pick<T, K> { return Object.fromEntries(keys.map(k => [k, o[k]])) as Pick<T, K> }
function req<T>(v: T | undefined | null, what: string): T { assert.ok(v !== undefined && v !== null, `missing ${what}`); return v }

/** Reference evaluation over public revealed slots (informational; Midnight is authoritative). */
export function referenceOf(slots: PublicSlot[]): PublicOutcome {
  const r = evaluateReference(slots.map(s => ({ supplier: s.supplier, index: BigInt(s.index), amount: s.revealed ? BigInt(req(s.amountCents, 'amount')) : 0n, revealed: s.revealed })))
  return r.present ? { present: true, supplier: r.supplier, index: Number(r.index), amountCents: String(r.amount) } : { present: false }
}
export const outcomesEqual = (a: PublicOutcome, b: PublicOutcome) => a.present === b.present && (!a.present || (b.present && a.supplier === b.supplier && a.index === b.index && a.amountCents === b.amountCents))

// ---------- validation ----------
export interface ValidatedEvent { key: string; digest: string; event: AuditEvent; sequence: number; sourceTx: string; sourceActionPosition: number; sourceBlockHeight: number; payload: object; evidence: SourceEvidence }
export interface ValidatedTender { tender: SnapshotTender; events: ValidatedEvent[]; reference: PublicOutcome; referenceAgrees: boolean | null }

/** Strictly validate a snapshot: shapes, ordering, chain completeness, payload digests, anchors. Throws on any inconsistency. */
export function validateSnapshot(snapshot: PublicIndexSnapshot): { tenders: ValidatedTender[]; anchorsByKey: Map<string, SnapshotAnchor[]> } {
  assert.equal(snapshot.schema, SNAPSHOT_SCHEMA, 'unexpected snapshot schema')
  assert.ok(!Number.isNaN(Date.parse(snapshot.recordedAt)), 'recordedAt must be an ISO time')
  assert.equal(snapshot.midnight.network, 'midnight-preview'); assert.equal(snapshot.cardano.network, 'preprod'); assert.equal(snapshot.cardano.magic, '1')
  assert.ok(/^addr_test1[0-9a-z]+$/.test(snapshot.cardano.anchoringAddress), 'anchoring address must be a test address')
  assertPrivacy(snapshot)
  const keys = new Set<string>(), contracts = new Set<string>()
  const tenders = snapshot.tenders.map(t => {
    assert.ok(!contracts.has(t.contract), 'duplicate contract'); contracts.add(t.contract)
    for (const h of [t.contract, t.deployTx, t.tenderId, t.rulesDigest, t.latestActionTx]) assert.match(h, HEX64)
    assert.ok(/^[a-z][a-z0-9-]{0,31}$/.test(t.scenario), 'scenario label')
    assert.ok(t.phase >= 0 && t.phase <= 6 && t.nextIndex >= 0 && t.nextIndex <= 16 && t.registryCount === t.registry.length, 'state ranges')
    assert.ok(t.latestActionHeight <= snapshot.midnight.finalizedHeight, 'latest action must be finalized')
    // Actions: ordered, sequenced, unique (tx, actionPosition), deployment first.
    const ids = new Set<string>()
    t.actions.forEach((a, i) => {
      assert.equal(a.sequence, i, 'action sequence gap'); assert.match(a.tx, HEX64); assert.match(a.blockHash, HEX64); assert.match(a.stateSha256, HEX64)
      assert.ok(OPERATIONS.includes(a.operation), 'unknown operation'); assert.ok(a.status === 'SUCCESS' && a.rawVerified === true && a.stateBound === true, 'unverified action')
      const id = `${a.tx}:${a.actionPosition}`; assert.ok(!ids.has(id), 'duplicate action'); ids.add(id)
      const prev = t.actions[i - 1]
      if (prev) assert.ok(a.blockHeight > prev.blockHeight || (a.blockHeight === prev.blockHeight && (a.txPosition > prev.txPosition || (a.txPosition === prev.txPosition && a.actionPosition > prev.actionPosition))), 'actions out of order')
    })
    assert.equal(t.actions[0]?.operation, 'ContractDeploy', 'chain must start with deployment'); assert.equal(t.actions[0]?.tx, t.deployTx)
    assert.equal(t.actions.at(-1)?.tx, t.latestActionTx, 'latest action mismatch'); assert.equal(t.actions.at(-1)?.blockHeight, t.latestActionHeight)
    // Slots: public fields only, unrevealed carry no amount.
    t.slots.forEach((s, i) => { assert.equal(s.index, i); assert.match(s.supplier, HEX64); assert.match(s.commitment, HEX64); assert.ok(s.revealed ? DECIMAL.test(s.amountCents ?? '') && s.amountCents !== '0' : s.amountCents === null, 'slot amount visibility') })
    assert.equal(t.slots.length, t.nextIndex)
    // Events: rebuilt with the M03 implementation; digests/keys recomputed; chain complete.
    let seq = 0
    const events = t.events.map(e => {
      const built = buildPayload(e)
      assert.equal(built.contract, t.contract, 'event for another contract'); assert.ok(!keys.has(built.key), 'duplicate event key'); keys.add(built.key)
      const action = t.actions.find(a => a.tx === built.tx && a.operation === SOURCE_OPERATION[built.event])
      assert.ok(action, `event ${built.event} has no matching verified source action`)
      assert.equal(e.source.blockHash, action.blockHash); assert.equal(e.source.blockHeight, String(action.blockHeight))
      return { key: built.key, digest: built.digest, event: built.event, sequence: seq++, sourceTx: built.tx, sourceActionPosition: action.actionPosition, sourceBlockHeight: action.blockHeight, payload: built.payload, evidence: e }
    })
    const count = (n: AuditEvent) => events.filter(e => e.event === n).length
    const terminal = t.phase === 4 ? 'TENDER_AWARDED' : t.phase === 5 ? 'TENDER_NO_AWARD' : null
    if (terminal) assert.ok(count('TENDER_CREATED') === 1 && count('TENDER_CLOSED') === 1 && count(terminal) === 1 && count('BID_COMMITTED') === t.nextIndex, 'incomplete event chain')
    const problems = tenderBindingProblems(t, events.map(e => e.evidence))
    assert.equal(problems.length, 0, `tender ${t.contract} is not bound to its audit evidence: ${problems.join('; ')}`)
    const reference = referenceOf(t.slots)
    const referenceAgrees = t.outcome ? outcomesEqual(reference, t.outcome) : null
    return { tender: t, events, reference, referenceAgrees }
  })
  const anchorsByKey = new Map<string, SnapshotAnchor[]>()
  const builtByKey = new Map(tenders.flatMap(t => t.events.map(e => [e.key, e] as const)))
  for (const a of snapshot.anchors) {
    assert.match(a.txHash, HEX64); assert.match(a.blockHash, HEX64); assert.match(a.feeLovelace, DECIMAL)
    if (a.classification !== 'audit-v1') { assert.equal(a.eventKey, null); continue }
    assert.ok(a.eventKey && builtByKey.has(a.eventKey), 'audit anchor for an unknown event')
    const e = builtByKey.get(a.eventKey)!
    const cmp = compareMetadata(a.metadata, buildPayload(e.evidence))
    assert.ok(cmp.match, `anchor ${a.txHash} metadata mismatch: ${cmp.differences.join(',')}`)
    anchorsByKey.set(a.eventKey, [...(anchorsByKey.get(a.eventKey) ?? []), a])
  }
  if (snapshot.verification) for (const r of snapshot.verification.results) assert.ok(builtByKey.has(r.key), 'verification for an unknown event')
  void EVENTS
  return { tenders, anchorsByKey }
}

/** Decoded tender fields that the API serves; each must be implied by the digest-bound audit evidence. */
export type BoundTenderFields = Pick<SnapshotTender, 'tenderId' | 'rules' | 'registry' | 'phase' | 'nextIndex' | 'slots' | 'outcome' | 'latestActionTx'>
const CLOSING: AuditEvent[] = ['TENDER_CLOSED', 'TENDER_AWARDED', 'TENDER_NO_AWARD']
/**
 * Bind decoded public tender fields to the audit evidence (whose digests are anchored and re-derived from
 * Midnight): rules/registry/tender identity on every event, accepted bids, and — once evaluated — the exact
 * slots, outcome, phase and latest action of the last closing event. Returns problems (empty when bound).
 */
export function tenderBindingProblems(t: BoundTenderFields, evidence: SourceEvidence[]): string[] {
  const problems: string[] = []
  for (const e of evidence) {
    if (e.tender !== t.tenderId) problems.push(`${e.event} tender identity differs`)
    if (stable(e.rules) !== stable(t.rules) || stable(e.registry) !== stable(t.registry)) problems.push(`${e.event} rules/registry differ`)
  }
  const bids = evidence.filter(e => e.event === 'BID_COMMITTED').map(e => e.bid!)
  if (bids.length !== t.nextIndex || t.slots.length !== t.nextIndex) problems.push('accepted bid count differs')
  for (const b of bids) { const s = t.slots[Number(b.index)]; if (!s || s.supplier !== b.supplier || s.commitment !== b.commitment) problems.push(`bid slot ${b.index} differs`) }
  const closing = evidence.filter(e => CLOSING.includes(e.event))
  const last = closing.at(-1)
  if (t.phase >= 3 && t.phase <= 5) {
    const expected = last?.event === 'TENDER_AWARDED' ? 4 : last?.event === 'TENDER_NO_AWARD' ? 5 : last ? 3 : -1
    if (!last || expected !== t.phase) problems.push('phase is not implied by the closing evidence')
    else {
      const slots = (last.slots ?? []).map(s => ({ index: Number(s.index), supplier: s.supplier, commitment: s.commitment, revealed: s.revealed === 'true', amountCents: s.revealed === 'true' ? s.amountCents : null }))
      const o = last.outcome!
      const outcome: PublicOutcome = o.present === 'true' ? { present: true, supplier: o.supplier, index: Number(o.index), amountCents: o.amountCents } : { present: false }
      if (stable(slots) !== stable(t.slots)) problems.push('slots differ from the closing evidence')
      if (!t.outcome || stable(outcome) !== stable(t.outcome)) problems.push('outcome differs from the closing evidence')
      if (last.source.tx !== t.latestActionTx) problems.push('latest action is not the closing evidence source')
    }
  } else if (closing.length > 0 || t.outcome !== null) problems.push('unevaluated tender carries closing evidence or an outcome')
  return problems
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v)
}

const FORBIDDEN_KEYS = /^(secret|nonce|identitySecret|witness|seed|mnemonic|words|privateKey|signingKey|cborHex|signed|experience|warranty|opening|password)$/i
/** Reject any snapshot that carries a field name associated with private material. */
export function assertPrivacy(value: unknown, path = '$'): void {
  if (Array.isArray(value)) { value.forEach((v, i) => assertPrivacy(v, `${path}[${i}]`)); return }
  if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { assert.ok(!FORBIDDEN_KEYS.test(k), `private field ${path}.${k} is not allowed in public data`); assertPrivacy(v, `${path}.${k}`) }
}
