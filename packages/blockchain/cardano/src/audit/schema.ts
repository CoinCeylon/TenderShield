// TenderShield.audit.v1 — deterministic public audit payloads derived only from verified
// public Midnight evidence. Every scalar is a string: lowercase 64-hex identifiers or
// canonical decimal strings. No local clock values. Midnight stays authoritative.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { evaluateReference } from '@tendershield/shared';
import { canonical, type Json } from '../anchor.js';

export const SCHEMA = 'TenderShield.audit.v1';
export const RULES_SCHEMA = 'TenderShield.rules.v1';
export const SLOTS_SCHEMA = 'TenderShield.revealed-set.v1';
export const OPERATIONS_SCHEMA = 'TenderShield.operations.v1';
export const KEY_SCHEMA = 'TenderShield.anchor-key.v1';
export const NETWORK = 'midnight-preview';
export const EVENTS = ['TENDER_CREATED', 'BID_COMMITTED', 'TENDER_CLOSED', 'TENDER_AWARDED', 'TENDER_NO_AWARD'] as const;
export type AuditEvent = typeof EVENTS[number];
/** Midnight circuit that must be the source of each event. */
export const SOURCE_OPERATION: Record<AuditEvent, string> = {
  TENDER_CREATED: 'publish', BID_COMMITTED: 'submit', TENDER_CLOSED: 'evaluate', TENDER_AWARDED: 'award', TENDER_NO_AWARD: 'noAward',
};
const MAX_U64 = (1n << 64n) - 1n;
const HEX64 = /^[0-9a-f]{64}$/;
const DECIMAL = /^(0|[1-9][0-9]*)$/;

export const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
export const digestOf = (value: Json): string => sha256(canonical(value));

function hex(value: unknown, field: string): string {
  assert.ok(typeof value === 'string' && HEX64.test(value), `${field}: expected lowercase 64-hex`);
  return value;
}
function dec(value: unknown, field: string, max: bigint = MAX_U64): string {
  assert.ok(typeof value === 'string' && DECIMAL.test(value), `${field}: expected canonical decimal string`);
  assert.ok(BigInt(value) <= max, `${field}: out of range`);
  return value;
}
function flag(value: unknown, field: string): 'true' | 'false' {
  assert.ok(value === 'true' || value === 'false', `${field}: expected "true" or "false"`);
  return value;
}
function exactKeys(value: unknown, keys: readonly string[], field: string): Record<string, unknown> {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${field}: expected object`);
  const actual = Object.keys(value).sort();
  assert.deepEqual(actual, [...keys].sort(), `${field}: unexpected or missing fields`);
  return value as Record<string, unknown>;
}

/** A finalized, canonical Midnight transaction reference. */
export interface TxRef { tx: string; blockHeight: string; blockHash: string }
export interface Rules { buyer: string; budgetCents: string; submissionEnd: string; revealEnd: string; minExperience: string; minWarranty: string }
export interface RegistryEntry { identity: string; organization: string; experienceCeiling: string; warrantyCeiling: string; attestation: string }
export interface Slot { index: string; supplier: string; commitment: string; revealed: 'true' | 'false'; amountCents: string }
export interface Outcome { present: 'true' | 'false'; supplier: string; index: string; amountCents: string }

/** Verified public facts produced by the Midnight source adapter (never private inputs). */
export interface SourceEvidence {
  event: AuditEvent;
  network: string;
  contract: string;
  tender: string;
  source: TxRef & { operation: string };
  rules: Rules;
  registry: RegistryEntry[];
  // Event-specific facts:
  deployment?: TxRef;
  revocation?: TxRef & { committee: string; threshold: string; counter: string };
  operations?: { name: string; verifierKeySha256: string }[];
  bid?: { supplier: string; commitment: string; index: string; nextIndex: string };
  slots?: Slot[];
  outcome?: Outcome;
  evaluation?: TxRef;
}

const txRef = (v: unknown, field: string): TxRef => {
  const o = exactKeys(v, ['tx', 'blockHeight', 'blockHash'], field);
  return { tx: hex(o.tx, `${field}.tx`), blockHeight: dec(o.blockHeight, `${field}.blockHeight`), blockHash: hex(o.blockHash, `${field}.blockHash`) };
};
function rulesOf(v: unknown): Rules {
  const o = exactKeys(v, ['buyer', 'budgetCents', 'submissionEnd', 'revealEnd', 'minExperience', 'minWarranty'], 'rules');
  const r: Rules = { buyer: hex(o.buyer, 'rules.buyer'), budgetCents: dec(o.budgetCents, 'rules.budgetCents'), submissionEnd: dec(o.submissionEnd, 'rules.submissionEnd'), revealEnd: dec(o.revealEnd, 'rules.revealEnd'), minExperience: dec(o.minExperience, 'rules.minExperience', 65535n), minWarranty: dec(o.minWarranty, 'rules.minWarranty', 65535n) };
  assert.ok(BigInt(r.budgetCents) > 0n, 'rules.budgetCents must be positive');
  assert.ok(BigInt(r.submissionEnd) < BigInt(r.revealEnd), 'rules: submissionEnd must precede revealEnd');
  return r;
}
function registryOf(v: unknown): RegistryEntry[] {
  assert.ok(Array.isArray(v) && v.length <= 16, 'registry: expected at most 16 entries');
  const entries = v.map((e, i) => {
    const o = exactKeys(e, ['identity', 'organization', 'experienceCeiling', 'warrantyCeiling', 'attestation'], `registry[${i}]`);
    return { identity: hex(o.identity, 'identity'), organization: hex(o.organization, 'organization'), experienceCeiling: dec(o.experienceCeiling, 'experienceCeiling', 65535n), warrantyCeiling: dec(o.warrantyCeiling, 'warrantyCeiling', 65535n), attestation: hex(o.attestation, 'attestation') };
  });
  assert.equal(new Set(entries.map(e => e.identity)).size, entries.length, 'registry: duplicate identity');
  assert.equal(new Set(entries.map(e => e.organization)).size, entries.length, 'registry: duplicate organization');
  return entries.sort((a, b) => a.identity < b.identity ? -1 : 1);
}
function slotsOf(v: unknown, registry: RegistryEntry[]): Slot[] {
  assert.ok(Array.isArray(v) && v.length <= 16, 'slots: expected at most 16');
  const identities = new Set(registry.map(e => e.identity));
  const slots = v.map((s, i) => {
    const o = exactKeys(s, ['index', 'supplier', 'commitment', 'revealed', 'amountCents'], `slots[${i}]`);
    const slot: Slot = { index: dec(o.index, 'slot.index', 15n), supplier: hex(o.supplier, 'slot.supplier'), commitment: hex(o.commitment, 'slot.commitment'), revealed: flag(o.revealed, 'slot.revealed'), amountCents: dec(o.amountCents, 'slot.amountCents') };
    assert.ok(identities.has(slot.supplier), 'slot supplier is not enrolled');
    if (slot.revealed === 'false') assert.equal(slot.amountCents, '0', 'unrevealed slot must not carry an amount');
    else assert.ok(BigInt(slot.amountCents) > 0n, 'revealed slot amount must be positive');
    return slot;
  }).sort((a, b) => Number(a.index) - Number(b.index));
  slots.forEach((s, i) => assert.equal(s.index, String(i), 'slots must be contiguous from index 0'));
  assert.equal(new Set(slots.map(s => s.supplier)).size, slots.length, 'slots: duplicate supplier');
  return slots;
}
function outcomeOf(v: unknown): Outcome {
  const o = exactKeys(v, ['present', 'supplier', 'index', 'amountCents'], 'outcome');
  const out: Outcome = { present: flag(o.present, 'outcome.present'), supplier: hex(o.supplier, 'outcome.supplier'), index: dec(o.index, 'outcome.index', 15n), amountCents: dec(o.amountCents, 'outcome.amountCents') };
  if (out.present === 'false') assert.ok(out.supplier === '0'.repeat(64) && out.index === '0' && out.amountCents === '0', 'absent outcome must be zeroed');
  return out;
}
/** Recompute the outcome with the shared bigint reference evaluator; never trust the source outcome alone. */
export function referenceOutcome(slots: Slot[]): Outcome {
  const result = evaluateReference(slots.map(s => ({ supplier: s.supplier, index: BigInt(s.index), amount: BigInt(s.amountCents), revealed: s.revealed === 'true' })));
  return result.present
    ? { present: 'true', supplier: result.supplier, index: String(result.index), amountCents: String(result.amount) }
    : { present: 'false', supplier: '0'.repeat(64), index: '0', amountCents: '0' };
}

export function rulesDigest(tender: string, rules: Rules, registry: RegistryEntry[]): string {
  return digestOf({ schema: RULES_SCHEMA, tender, rules: { ...rules }, registryCount: String(registry.length), registry: registry.map(e => ({ ...e })) });
}
export function revealedSetDigest(contract: string, slots: Slot[]): string {
  return digestOf({ schema: SLOTS_SCHEMA, contract, slots: slots.map(s => ({ ...s })) });
}
export function operationsDigest(operations: { name: string; verifierKeySha256: string }[]): string {
  const sorted = operations.map((o, i) => ({ name: (assert.ok(/^[a-zA-Z]{1,32}$/.test(o.name), `operations[${i}].name`), o.name), verifierKeySha256: hex(o.verifierKeySha256, `operations[${i}].verifierKeySha256`) })).sort((a, b) => a.name < b.name ? -1 : 1);
  assert.equal(new Set(sorted.map(o => o.name)).size, sorted.length, 'operations: duplicate name');
  return digestOf({ schema: OPERATIONS_SCHEMA, operations: sorted });
}
/** Unambiguous, reconstructible idempotency key (canonical JSON, not string concatenation). */
export function idempotencyKey(event: AuditEvent, network: string, contract: string, tx: string): string {
  assert.ok(EVENTS.includes(event)); assert.equal(network, NETWORK); hex(contract, 'contract'); hex(tx, 'tx');
  return digestOf({ schema: KEY_SCHEMA, event, network, contract, tx });
}

export interface AuditPayload { [key: string]: Json }
export interface BuiltPayload { payload: AuditPayload; digest: string; key: string; event: AuditEvent; contract: string; tx: string }

/** Validate verified source evidence strictly and build the canonical payload. Rejects malformed or inconsistent input. */
export function buildPayload(evidence: SourceEvidence): BuiltPayload {
  const allowed: Record<AuditEvent, string[]> = {
    TENDER_CREATED: ['deployment', 'revocation', 'operations'], BID_COMMITTED: ['bid'], TENDER_CLOSED: ['slots', 'outcome'],
    TENDER_AWARDED: ['slots', 'outcome', 'evaluation'], TENDER_NO_AWARD: ['slots', 'outcome', 'evaluation'],
  };
  assert.ok(EVENTS.includes(evidence.event), 'unknown event');
  const e = exactKeys(evidence, ['event', 'network', 'contract', 'tender', 'source', 'rules', 'registry', ...allowed[evidence.event]], 'evidence') as unknown as SourceEvidence;
  assert.equal(e.network, NETWORK, 'unexpected source network');
  const contract = hex(e.contract, 'contract'), tender = hex(e.tender, 'tender');
  const srcObj = exactKeys(e.source, ['operation', 'tx', 'blockHeight', 'blockHash'], 'source');
  assert.equal(srcObj.operation, SOURCE_OPERATION[e.event], 'source operation does not match event');
  const source = { operation: srcObj.operation as string, ...txRef({ tx: srcObj.tx, blockHeight: srcObj.blockHeight, blockHash: srcObj.blockHash }, 'source') };
  const rules = rulesOf(e.rules), registry = registryOf(e.registry);
  const payload: AuditPayload = { schema: SCHEMA, event: e.event, network: NETWORK, contract, tender, rulesDigest: rulesDigest(tender, rules, registry), source: { ...source } };
  const after = (ref: TxRef, label: string) => assert.ok(BigInt(ref.blockHeight) <= BigInt(source.blockHeight), `${label} must not follow the source transaction`);
  switch (e.event) {
    case 'TENDER_CREATED': {
      const deployment = txRef(e.deployment, 'deployment');
      const r = exactKeys(e.revocation, ['tx', 'blockHeight', 'blockHash', 'committee', 'threshold', 'counter'], 'revocation');
      const revocation = { ...txRef({ tx: r.tx, blockHeight: r.blockHeight, blockHash: r.blockHash }, 'revocation'), committee: dec(r.committee, 'committee'), threshold: dec(r.threshold, 'threshold'), counter: dec(r.counter, 'counter') };
      assert.ok(revocation.committee === '0' && revocation.threshold === '1', 'maintenance authority not revoked');
      assert.ok(BigInt(deployment.blockHeight) <= BigInt(revocation.blockHeight), 'revocation precedes deployment');
      after(revocation, 'revocation');
      assert.ok(new Set([deployment.tx, revocation.tx, source.tx]).size === 3, 'creation references must be distinct transactions');
      assert.ok(Array.isArray(e.operations) && e.operations.length > 0, 'operations required');
      Object.assign(payload, { rules: { ...rules }, registryCount: String(registry.length), deployment: { ...deployment }, revocation, operationsDigest: operationsDigest(e.operations) });
      break;
    }
    case 'BID_COMMITTED': {
      const b = exactKeys(e.bid, ['supplier', 'commitment', 'index', 'nextIndex'], 'bid');
      const bid = { supplier: hex(b.supplier, 'bid.supplier'), commitment: hex(b.commitment, 'bid.commitment'), index: dec(b.index, 'bid.index', 15n), nextIndex: dec(b.nextIndex, 'bid.nextIndex', 16n) };
      assert.equal(BigInt(bid.nextIndex), BigInt(bid.index) + 1n, 'submit must advance nextIndex by exactly one');
      assert.ok(registry.some(r => r.identity === bid.supplier), 'bid supplier is not enrolled');
      payload.bid = bid;
      break;
    }
    default: {
      const slots = slotsOf(e.slots, registry), outcome = outcomeOf(e.outcome);
      assert.deepEqual(outcome, referenceOutcome(slots), 'stored outcome disagrees with the bigint reference evaluator');
      if (e.event === 'TENDER_CLOSED') {
        Object.assign(payload, { revealedSetDigest: revealedSetDigest(contract, slots), slotCount: String(slots.length), revealedCount: String(slots.filter(s => s.revealed === 'true').length), outcome: { ...outcome } });
      } else {
        const evaluation = txRef(e.evaluation, 'evaluation'); after(evaluation, 'evaluation');
        assert.notEqual(evaluation.tx, source.tx, 'evaluation and final transaction must differ');
        if (e.event === 'TENDER_AWARDED') {
          assert.equal(outcome.present, 'true', 'award requires a computed winner');
          Object.assign(payload, { evaluation: { ...evaluation }, revealedSetDigest: revealedSetDigest(contract, slots), winner: { supplier: outcome.supplier, index: outcome.index, amountCents: outcome.amountCents } });
        } else {
          assert.equal(outcome.present, 'false', 'no-award requires zero eligible revealed bids');
          Object.assign(payload, { evaluation: { ...evaluation }, revealedSetDigest: revealedSetDigest(contract, slots), slotCount: String(slots.length) });
        }
      }
    }
  }
  return { payload, digest: digestOf(payload), key: idempotencyKey(e.event, NETWORK, contract, source.tx), event: e.event, contract, tx: source.tx };
}
