import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonical, digest, metadata, verifyMetadata, validateMetadata, assertPreprod } from './anchor.js';
describe('local anchor integrity (not blockchain consensus)', () => {
  it('canonicalizes reordered keys, preserves arrays and stable digest', () => {
    expect(canonical({ b: 2, a: [1, 3] })).toBe('{"a":[1,3],"b":2}');
    expect(digest({ b: 2, a: 1 })).toBe(digest({ a: 1, b: 2 }));
  });
  it('changes digest when source evidence changes', () => expect(digest({ after: '1' })).not.toBe(digest({ after: '2' })));
  it('accepts intended metadata and rejects altered fields, extra data and mismatched evidence', () => {
    const source = { after: '1' }; const m = metadata(source);
    expect(() => verifyMetadata(m, source)).not.toThrow();
    expect(() => verifyMetadata({ ...m, sha256: '0'.repeat(64) }, source)).toThrow();
    expect(() => verifyMetadata({ ...m, extra: 'unapproved' }, source)).toThrow();
    expect(() => verifyMetadata(m, { after: '2' })).toThrow();
  });
  it('enforces UTF-8 byte limits including map keys and byte strings', () => {
    expect(() => validateMetadata('é'.repeat(32))).not.toThrow();
    expect(() => validateMetadata('é'.repeat(33))).toThrow();
    expect(() => validateMetadata({ ['a'.repeat(65)]: 'x' })).toThrow();
    expect(() => validateMetadata(new Uint8Array(64))).not.toThrow();
    expect(() => validateMetadata(new Uint8Array(65))).toThrow();
  });
  it('rejects unsupported numeric values', () => {
    expect(() => canonical({ value: NaN })).toThrow();
    expect(() => validateMetadata(1.5)).toThrow();
  });
  it('requires Preprod by name and network magic, not just testnet address prefix', () => {
    expect(() => assertPreprod('preprod', 1)).not.toThrow();
    expect(() => assertPreprod('preview', 2)).toThrow();
    expect(() => assertPreprod('mainnet', 764824073)).toThrow();
    expect(() => assertPreprod('preprod', 2)).toThrow();
  });
});

it('matches the real public Midnight evidence golden digest', () => {
  const evidence = JSON.parse(readFileSync(new URL('../evidence/midnight-execution-v1.json', import.meta.url), 'utf8'));
  expect(digest(evidence)).toBe('9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436');
});
