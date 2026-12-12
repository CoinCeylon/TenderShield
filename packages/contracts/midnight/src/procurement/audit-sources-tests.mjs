// M06-C1/C2 offline tests for the shared audit-source loader/collector and provider-refusal handling.
//   node packages/contracts/midnight/src/procurement/audit-sources-tests.mjs
// Fixture-based only: tracked source configuration, the recorded M04 snapshot (public 2026-12-07/08
// evidence) and injected collectors / fetch implementations. No network request is made.
// FIXTURE NOTE: the live tender used here is the recorded primary tender's evidence rebound to the
// M06-B3 contract and tender identity; it is not the real M06-B3 event set.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collectAuditSources, loadAuditSources, selectSources, sourceGroups, SourceBindingError } from './audit-sources.mjs';
import { requestJson, retryAfterMs, SourceUnavailable } from './audit-source.mjs';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const snapshot = JSON.parse(readFileSync(`${root}packages/blockchain/coordinator/evidence/recorded-snapshot.v1.json`, 'utf8'));
let passed = 0;
const test = async (name, f) => { await f(); passed++; console.log(`ok - ${name}`); };
const realNetwork = globalThis.fetch;
globalThis.fetch = () => { throw new Error('network access is not allowed in offline tests'); };

const sources = loadAuditSources();
const recorded = sources.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION');
const b3 = sources.sources.find(s => s.scenario === 'm06b3');
const asCollected = t => ({ scenario: t.scenario, contract: t.contract, deployTx: t.deployTx, actions: t.actions.map(a => ({ tx: a.tx })), final: { tender: t.tenderId, phase: t.phase, nextIndex: t.nextIndex }, events: t.events });
const primary = snapshot.tenders.find(t => t.scenario === 'primary');
const liveFixture = () => ({ scenario: 'm06b3', contract: b3.contract, deployTx: b3.deployTx, actions: [{ tx: b3.deployTx }, ...primary.actions.slice(1).map(a => ({ tx: a.tx }))], final: { tender: b3.tender, phase: primary.phase, nextIndex: primary.nextIndex }, events: structuredClone(primary.events).map(e => ({ ...e, contract: b3.contract, tender: b3.tender })) });
const fakeCollector = (override = {}) => {
  const calls = [];
  const collect = async (group) => {
    calls.push(group.map(g => g.scenario));
    if (override.fail) throw override.fail;
    const tenders = group.map(g => g.scenario === 'm06b3' ? (override.live ?? liveFixture()) : asCollected(snapshot.tenders.find(t => t.scenario === g.scenario)));
    return { node: { finalizedHeight: group.some(g => g.scenario === 'm06b3') ? 478346 : 454137 }, sourceMode: 'fresh', scan: { fetched: 10 * group.length, cached: 0 }, tenders };
  };
  return { calls, collect };
};

await test('recorded-only compatibility: four recorded sources in manifest order, one shared scan group', async () => {
  const manifest = JSON.parse(readFileSync(`${root}packages/blockchain/cardano/evidence/m02-preview-sources.json`, 'utf8'));
  assert.deepEqual(recorded.map(s => s.contract), manifest.tenders.map(t => t.contract));
  const { calls, collect } = fakeCollector();
  const r = await collectAuditSources(recorded, { collect, requireTerminal: true });
  assert.deepEqual(calls, [['primary', 'capacity', 'empty', 'withheld']]);
  assert.equal(r.tenders.reduce((n, t) => n + t.events.length, 0), 33);
  assert.ok(r.tenders.every(t => t.evidenceClass === 'RECORDED_DEMONSTRATION' && t.label === null));
});
await test('combined recorded and live sources: separate scan per live tender, classes and labels kept', async () => {
  assert.deepEqual(sourceGroups(sources.sources).map(g => g.map(s => s.scenario)), [['primary', 'capacity', 'empty', 'withheld'], ['m06b3']]);
  const { calls, collect } = fakeCollector();
  const r = await collectAuditSources(sources.sources, { collect, requireTerminal: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(r.tenders.map(t => t.evidenceClass), ['RECORDED_DEMONSTRATION', 'RECORDED_DEMONSTRATION', 'RECORDED_DEMONSTRATION', 'RECORDED_DEMONSTRATION', 'LIVE']);
  assert.equal(r.tenders.at(-1).label, b3.label);
  assert.equal(r.node.finalizedHeight, 454137, 'the conservative (lowest) finalized height is reported');
  assert.deepEqual(r.scan, { fetched: 50, cached: 0, groups: 2 });
});
await test('anchoring selection: unknown or unapproved scenarios are refused, M06-B2 is not selectable', async () => {
  assert.throws(() => selectSources(sources.sources, ['m06b2']), /unknown or unapproved/);
  assert.deepEqual(selectSources(sources.sources, ['m06b3']).map(s => s.scenario), ['m06b3']);
  assert.ok(!sources.sources.some(s => s.contract.startsWith('e1e21db0')));
});
await test('wrong contract binding is refused (fail closed, not a provider outage)', async () => {
  const live = liveFixture(); live.contract = recorded[0].contract;
  await assert.rejects(collectAuditSources([b3], { collect: fakeCollector({ live }).collect }), SourceBindingError);
});
await test('wrong tender identity, deployment or event contract is refused', async () => {
  for (const change of [l => { l.final.tender = primary.tenderId; }, l => { l.actions[0].tx = primary.deployTx; }, l => { l.events[2].contract = recorded[1].contract; }]) {
    const live = liveFixture(); change(live);
    await assert.rejects(collectAuditSources([b3], { collect: fakeCollector({ live }).collect }), SourceBindingError);
  }
});
await test('an incomplete or invalid live event chain is refused when completeness is required', async () => {
  const missing = liveFixture(); missing.events.pop();
  await assert.rejects(collectAuditSources([b3], { collect: fakeCollector({ live: missing }).collect, requireTerminal: true }), /incomplete|order/);
  const reordered = liveFixture(); [reordered.events[1], reordered.events[2]] = [reordered.events[2], reordered.events[1]];
  await assert.rejects(collectAuditSources([b3], { collect: fakeCollector({ live: reordered }).collect }), /consecutive|order/);
});
await test('provider unavailability propagates unchanged and yields no partial result', async () => {
  const fail = new SourceUnavailable('HTTP 403 after 6 attempts');
  await assert.rejects(collectAuditSources(sources.sources, { collect: fakeCollector({ fail }).collect }), e => e === fail);
});
await test('HTTP 403 is retried with bounded exponential backoff, then fails as SourceUnavailable', async () => {
  const sleeps = []; let calls = 0;
  const fetchImpl = async () => { calls++; return { status: 403, ok: false, headers: new Headers() }; };
  await assert.rejects(requestJson('https://example.invalid', {}, { fetchImpl, sleepImpl: async ms => { sleeps.push(ms); } }), e => e instanceof SourceUnavailable && /HTTP 403 after 6 attempts/.test(e.message));
  assert.equal(calls, 6); assert.deepEqual(sleeps, [2000, 4000, 8000, 16000, 32000]);
});
await test('Retry-After is honoured when longer than the backoff and stops requests when excessive', async () => {
  const sleeps = []; let calls = 0;
  const seq = [{ status: 429, ok: false, headers: new Headers({ 'retry-after': '10' }) }, { status: 200, ok: true, headers: new Headers(), json: async () => ({ ok: 1 }) }];
  assert.deepEqual(await requestJson('https://example.invalid', {}, { fetchImpl: async () => seq[calls++], sleepImpl: async ms => { sleeps.push(ms); } }), { ok: 1 });
  assert.deepEqual(sleeps, [10000]);
  let n = 0;
  await assert.rejects(requestJson('https://example.invalid', {}, { fetchImpl: async () => { n++; return { status: 403, ok: false, headers: new Headers({ 'retry-after': '3600' }) }; }, sleepImpl: async () => {} }), /retry after 3600 s/);
  assert.equal(n, 1, 'no further request after an excessive Retry-After');
  assert.equal(retryAfterMs('Wed, 10 Dec 2026 10:00:30 GMT', Date.parse('Wed, 10 Dec 2026 10:00:00 GMT')), 30000);
  assert.equal(retryAfterMs('soon'), null); assert.equal(retryAfterMs(undefined), null);
});
await test('a non-retryable HTTP error is a hard error, not retried', async () => {
  let calls = 0;
  await assert.rejects(requestJson('https://example.invalid', {}, { fetchImpl: async () => { calls++; return { status: 400, ok: false, headers: new Headers() }; }, sleepImpl: async () => {} }), /HTTP 400/);
  assert.equal(calls, 1);
});
globalThis.fetch = realNetwork;
console.log(`audit-sources-tests: ${passed} passed (fixture-based; no network)`);
