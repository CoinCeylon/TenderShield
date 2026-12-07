import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
export const LABEL = 65536; // CIP-10 private-use range; experimental, not globally registered.
export type Json = string | number | Json[] | { [key: string]: Json };
export function canonical(value: Json): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') { assert.ok(Number.isSafeInteger(value)); return String(value); }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  assert.ok(value !== null && Object.getPrototypeOf(value) === Object.prototype);
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k]!)}`).join(',')}}`;
}
export const digest = (evidence: Json): string => createHash('sha256').update(canonical(evidence), 'utf8').digest('hex');
export function validateMetadata(value: Json | Uint8Array): void {
  if (typeof value === 'string') { assert.ok(Buffer.byteLength(value, 'utf8') <= 64); return; }
  if (value instanceof Uint8Array) { assert.ok(value.length <= 64); return; }
  if (typeof value === 'number') { assert.ok(Number.isSafeInteger(value)); return; }
  if (Array.isArray(value)) { value.forEach(validateMetadata); return; }
  assert.ok(value !== null && Object.getPrototypeOf(value) === Object.prototype);
  for (const [key, item] of Object.entries(value)) { validateMetadata(key); validateMetadata(item); }
}
export function metadata(evidence: Json): Record<string, Json> {
  const result = { app: 'TenderShield', v: 1, event: 'feasibility-execution', source: 'midnight-preview', sha256: digest(evidence) };
  validateMetadata(result); return result;
}
export function verifyMetadata(retrieved: unknown, evidence: Json): void { assert.deepEqual(retrieved, metadata(evidence)); }
export function assertPreprod(network: string, magic: string | number): void {
  assert.equal(network, 'preprod'); assert.equal(String(magic), '1');
}
