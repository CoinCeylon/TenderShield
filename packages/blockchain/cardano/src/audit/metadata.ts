// Cardano label-65536 metadata for TenderShield.audit.v1 anchors. M01 feasibility metadata
// ({app, v: 1, event: 'feasibility-execution', source, sha256}) remains recognisable and is
// never confused with audit anchors.
import assert from 'node:assert/strict';
import { validateMetadata, type Json } from '../anchor.js';
import { EVENTS, NETWORK, SCHEMA, idempotencyKey, type AuditEvent, type BuiltPayload } from './schema.js';

export const AUDIT_FIELDS = ['app', 'schema', 'event', 'network', 'contract', 'tx', 'digest'] as const;
export interface AuditMetadata { app: 'TenderShield'; schema: typeof SCHEMA; event: AuditEvent; network: typeof NETWORK; contract: string; tx: string; digest: string }
export type ParsedMetadata = { kind: 'audit-v1'; metadata: AuditMetadata; key: string } | { kind: 'm01-feasibility'; sha256: string };
const HEX64 = /^[0-9a-f]{64}$/;

export function auditMetadata(built: BuiltPayload): AuditMetadata {
  const m: AuditMetadata = { app: 'TenderShield', schema: SCHEMA, event: built.event, network: NETWORK, contract: built.contract, tx: built.tx, digest: built.digest };
  validateMetadata(m as unknown as Json);
  return m;
}
/** Strictly parse retrieved label-65536 metadata; throws on unexpected, missing or malformed fields. */
export function parseMetadata(value: unknown): ParsedMetadata {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), 'metadata must be a map');
  const o = value as Record<string, unknown>;
  validateMetadata(o as Json);
  const keys = Object.keys(o).sort();
  if (keys.join() === ['app', 'event', 'sha256', 'source', 'v'].join()) {
    assert.ok(o.app === 'TenderShield' && o.v === 1 && o.event === 'feasibility-execution' && o.source === 'midnight-preview' && typeof o.sha256 === 'string' && HEX64.test(o.sha256), 'malformed M01 metadata');
    return { kind: 'm01-feasibility', sha256: o.sha256 };
  }
  assert.deepEqual(keys, [...AUDIT_FIELDS].sort(), 'unexpected audit metadata fields');
  assert.equal(o.app, 'TenderShield'); assert.equal(o.schema, SCHEMA); assert.equal(o.network, NETWORK);
  assert.ok(EVENTS.includes(o.event as AuditEvent), 'unknown audit event');
  for (const field of ['contract', 'tx', 'digest']) assert.ok(typeof o[field] === 'string' && HEX64.test(o[field] as string), `metadata.${field} must be lowercase 64-hex`);
  const metadata = o as unknown as AuditMetadata;
  return { kind: 'audit-v1', metadata, key: idempotencyKey(metadata.event, metadata.network, metadata.contract, metadata.tx) };
}
/** Compare retrieved metadata with the independently rebuilt payload: every field must match. */
export function compareMetadata(retrieved: unknown, built: BuiltPayload): { match: boolean; differences: string[] } {
  const expected = auditMetadata(built);
  let parsed: ParsedMetadata;
  try { parsed = parseMetadata(retrieved); } catch (error) { return { match: false, differences: [`malformed: ${(error as Error).message}`] }; }
  if (parsed.kind !== 'audit-v1') return { match: false, differences: ['not an audit-v1 anchor'] };
  const differences = AUDIT_FIELDS.filter(f => parsed.metadata[f] !== expected[f]);
  return { match: differences.length === 0, differences: [...differences] };
}
