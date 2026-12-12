/* eslint-disable @typescript-eslint/no-explicit-any -- tests deliberately mutate untyped configuration and evidence JSON to prove rejection */
// M06-C1/C2 source configuration and event-chain tests. Fixture-based only: the tracked recorded
// manifest, the approved live-source configuration, the recorded M04 snapshot (33 public events and
// 34 Cardano anchors from 2026-12-07/08) and the public M06-B3 claims. No network access.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPayload, type SourceEvidence } from './schema.js';
import { compareMetadata } from './metadata.js';
import { indexAnchors } from './auditor.js';
import { eventChainProblems, expectedEvents, sourceBindingProblems, validateAuditSources, SourceConfigError, type AuditSource } from './sources.js';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const recorded = read('../../evidence/m02-preview-sources.json');
const live = read('../../evidence/m06-live-sources.json');
const snapshot = read('../../../coordinator/evidence/recorded-snapshot.v1.json') as { tenders: { scenario: string; contract: string; deployTx: string; tenderId: string; phase: number; nextIndex: number; actions: { tx: string; operation: string }[]; events: SourceEvidence[] }[]; anchors: { txHash: string; metadata: unknown; classification: string }[] };
const claims = read('../../../../contracts/midnight/evidence/m06b3-lifecycle.json');
const clone = <T>(v: T): T => structuredClone(v);
const B2 = 'e1e21db07e0dac7a392bbd3f6f6ff4faceddd2ade698b1639eec897f1f58cd47';
const sourceOf = (scenario: string): AuditSource => { const t = snapshot.tenders.find(x => x.scenario === scenario)!; return { scenario, contract: t.contract, deployTx: t.deployTx, evidenceClass: 'RECORDED_DEMONSTRATION', tender: null, label: null, provenance: null }; };

describe('audit source configuration', () => {
  it('keeps recorded-only compatibility: the four M02 sources, unchanged, in manifest order', () => {
    const r = validateAuditSources(recorded);
    expect(r.sources.map(s => [s.scenario, s.contract, s.deployTx, s.evidenceClass])).toEqual(recorded.tenders.map((t: any) => [t.scenario, t.contract, t.deployTx, 'RECORDED_DEMONSTRATION']));
    expect(r.anchoringAddress).toBe(recorded.anchoringAddress);
    expect(r.excluded).toEqual([]);
  });
  it('combines recorded and approved live sources with explicit classes and provenance', () => {
    const r = validateAuditSources(recorded, live);
    expect(r.sources.map(s => s.evidenceClass)).toEqual(['RECORDED_DEMONSTRATION', 'RECORDED_DEMONSTRATION', 'RECORDED_DEMONSTRATION', 'RECORDED_DEMONSTRATION', 'LIVE']);
    const b3 = r.sources.at(-1)!;
    expect(b3).toMatchObject({ scenario: 'm06b3', contract: claims.contract, deployTx: claims.steps[0].transaction, tender: claims.rules.tender, provenance: { synthetic: true, milestone: 'M06-B3' } });
    expect(r.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION').every(s => s.tender === null && s.provenance === null)).toBe(true);
  });
  it('excludes the abandoned M06-B2 contract and rejects any attempt to configure it', () => {
    const r = validateAuditSources(recorded, live);
    expect(r.sources.some(s => s.contract === B2)).toBe(false);
    expect(r.excluded.map(e => e.contract)).toEqual([B2]);
    const bad = clone(live); bad.tenders.push({ ...clone(live.tenders[0]), scenario: 'm06b2', contract: B2, deployTx: '5f2094ce32b1a6ddf0705d2433bc0e8f00e9100c45914ff6663ed57598c3825e' });
    expect(() => validateAuditSources(recorded, bad)).toThrow(/excluded/);
  });
  it.each([
    ['duplicate live contract', (l: any) => l.tenders.push({ ...clone(l.tenders[0]), scenario: 'other' }), /duplicate or conflicting contract/],
    ['live entry reusing a recorded contract', (l: any) => { l.tenders[0].contract = recorded.tenders[0].contract; }, /duplicate or conflicting contract/],
    ['live entry reusing a recorded scenario', (l: any) => { l.tenders[0].scenario = 'primary'; }, /duplicate or conflicting scenario/],
    ['conflicting deployment hash', (l: any) => { l.tenders[0].deployTx = recorded.tenders[1].deployTx; }, /duplicate or conflicting deployment/],
    ['wrong network', (l: any) => { l.network = 'midnight-mainnet'; }, /network/],
    ['different anchoring address', (l: any) => { l.anchoringAddress = 'addr_test1' + 'q'.repeat(98); }, /anchoring address conflicts/],
    ['class other than LIVE', (l: any) => { l.tenders[0].evidenceClass = 'RECORDED_DEMONSTRATION'; }, /evidenceClass must be LIVE/],
    ['not marked synthetic', (l: any) => { l.tenders[0].provenance.synthetic = false; }, /synthetic/],
    ['uppercase contract', (l: any) => { l.tenders[0].contract = l.tenders[0].contract.toUpperCase(); }, /hexadecimal/],
    ['missing tender identity', (l: any) => { delete l.tenders[0].tender; }, /missing fields/],
    ['unknown field', (l: any) => { l.tenders[0].verified = true; }, /unexpected/],
    ['absolute claims path', (l: any) => { l.tenders[0].provenance.claims = '/tmp/claims.json'; }, /repository-relative/],
    ['control character in label', (l: any) => { l.tenders[0].label = 'a\u0007b'; }, /printable/],
    ['wrong schema', (l: any) => { l.schema = 'TenderShield.m02-sources.v1'; }, /schema/],
  ])('rejects %s', (_name, change, message) => {
    const l = clone(live); change(l);
    expect(() => validateAuditSources(recorded, l)).toThrow(SourceConfigError);
    expect(() => validateAuditSources(recorded, l)).toThrow(message);
  });
  it('rejects a malformed recorded manifest instead of trusting it', () => {
    const r = clone(recorded); r.tenders[1].contract = r.tenders[0].contract;
    expect(() => validateAuditSources(r)).toThrow(/duplicate or conflicting contract/);
    const n = clone(recorded); n.network = 'preprod';
    expect(() => validateAuditSources(n)).toThrow(/network/);
  });
});

describe('event chains, binding and deterministic digests (recorded fixture evidence)', () => {
  it('derives exactly the 33 recorded events and rebuilds every digest and key deterministically', () => {
    expect(snapshot.tenders.reduce((s, t) => s + t.events.length, 0)).toBe(33);
    const index = indexAnchors(snapshot.anchors.map(a => ({ hash: a.txHash, metadata: a.metadata })));
    expect(index.m01).toHaveLength(1);
    for (const t of snapshot.tenders) {
      expect(eventChainProblems(sourceOf(t.scenario), t.events, t, { requireTerminal: true })).toEqual([]);
      expect(t.events.map(e => e.event)).toEqual(expectedEvents(t.actions.map(a => a.operation), t.phase));
      for (const e of t.events) {
        const built = buildPayload(e);
        const anchors = index.byKey.get(built.key) ?? [];
        expect(anchors).toHaveLength(1);
        expect(compareMetadata(anchors[0]!.metadata, built).match).toBe(true);
      }
    }
  });
  it('expects exactly four events for the M06-B3 action sequence, from the public claims', () => {
    const ops = claims.steps.map((s: any) => s.entryPoint ?? (s.kind === 'ContractDeploy' ? 'ContractDeploy' : 'ContractUpdate'));
    expect(expectedEvents(ops, 4)).toEqual(['TENDER_CREATED', 'BID_COMMITTED', 'TENDER_CLOSED', 'TENDER_AWARDED']);
    expect(expectedEvents(ops.slice(0, 4), 1)).toEqual(['TENDER_CREATED', 'BID_COMMITTED']);
  });
  const primary = () => clone(snapshot.tenders.find(t => t.scenario === 'primary')!);
  it.each([
    ['a missing terminal event', (t: any) => { t.events.pop(); }, /incomplete|order/],
    ['a missing bid', (t: any) => { t.events.splice(2, 1); }, /consecutive|incomplete/],
    ['reordered events', (t: any) => { [t.events[1], t.events[2]] = [t.events[2], t.events[1]]; }, /consecutive|order/],
    ['an event bound to another contract', (t: any) => { t.events[0].contract = snapshot.tenders[1]!.contract; }, /not the source contract/],
    ['an event on another network', (t: any) => { t.events[0].network = 'midnight-mainnet'; }, /network/],
    ['a wrong source operation', (t: any) => { t.events[1].source.operation = 'reveal'; }, /source operation/],
    ['a duplicated event', (t: any) => { t.events.splice(1, 0, clone(t.events[1])); }, /share a Midnight source transaction|duplicate idempotency key|consecutive/],
    ['non-canonical block order', (t: any) => { t.events[2].source.blockHeight = '1'; }, /canonical block order/],
    ['invalid evidence', (t: any) => { t.events[0].rules.budgetCents = '-1'; }, /evidence is invalid/],
  ])('rejects %s', (_name, change, message) => {
    const t = primary(); change(t);
    const problems = eventChainProblems(sourceOf('primary'), t.events, t, { requireTerminal: true });
    expect(problems.join('; ')).toMatch(message);
  });
  it('accepts a valid non-terminal prefix only when completeness is not required', () => {
    const t = primary(); t.events = t.events.slice(0, 3); t.phase = 1;
    expect(eventChainProblems(sourceOf('primary'), t.events, t, { requireTerminal: false })).toEqual([]);
    expect(eventChainProblems(sourceOf('primary'), t.events, t, { requireTerminal: true }).join()).toMatch(/not terminal/);
  });
  it('binds a collected tender to its configured contract, deployment and tender identity', () => {
    const t = primary(), collected = { contract: t.contract, deployTx: t.deployTx, actions: t.actions, final: { tender: t.tenderId, phase: t.phase, nextIndex: t.nextIndex }, events: t.events };
    const configured = { ...sourceOf('primary'), tender: t.tenderId };
    expect(sourceBindingProblems(configured, collected, { requireTerminal: true })).toEqual([]);
    expect(sourceBindingProblems({ ...configured, tender: claims.rules.tender }, collected, { requireTerminal: true }).join()).toMatch(/tender identity differs/);
    expect(sourceBindingProblems({ ...configured, deployTx: claims.steps[0].transaction }, collected, { requireTerminal: true }).join()).toMatch(/configured deployment/);
    expect(sourceBindingProblems({ ...configured, contract: claims.contract }, collected, { requireTerminal: true }).join()).toMatch(/collected contract differs/);
  });
});
