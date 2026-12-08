// M03 source-adapter validation gate. Uses a snapshot of public Midnight Preview evidence
// (tmp/m03/source-cache.json, collected read-only through the verified block cache when absent) and
// local mutations, plus offline cache-integrity and source-availability tests with injected providers.
// Nothing is submitted to any network.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { collectTenders, verifyChain, deriveEvents, lockedOperations, verifyRaw, fetchTransaction, requestJson, SourceUnavailable, scanBlocks, cacheEntry, readCacheEntry, bindLiveAction } from './audit-source.mjs';
import { buildPayload, auditMetadata, canonical } from '../../../../blockchain/cardano/dist/audit/index.js';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const cachePath = `${root}tmp/m03/source-cache.json`;
const manifest = JSON.parse(await readFile(`${root}packages/blockchain/cardano/evidence/m02-preview-sources.json`, 'utf8'));
const golden = JSON.parse(await readFile(`${root}packages/blockchain/cardano/evidence/audit-v1-golden.json`, 'utf8'));
let cache;
try { cache = JSON.parse(await readFile(cachePath, 'utf8')); assert.ok([...cache.tenders[0].facts][0][1].stateBound); }
catch {
  const r = await collectTenders(manifest.tenders, { cacheDir: `${root}tmp/m03/indexer-blocks` });
  cache = { finalizedHeight: r.node.finalizedHeight, tenders: r.tenders.map(t => ({ scenario: t.scenario, contract: t.contract, actions: t.actions, facts: [...t.facts], canonical: [...t.canonical] })) };
  await mkdir(`${root}tmp/m03`, { recursive: true }); await writeFile(cachePath, JSON.stringify(cache));
}
const ops = await lockedOperations();
const results = []; let passed = 0;
const check = (name, fn) => { fn(); passed++; results.push({ name, result: 'passed' }); };
const rejects = (name, fn, pattern) => { assert.throws(fn, pattern, name); passed++; results.push({ name, result: 'rejected as expected' }); };
const checkAsync = async (name, fn) => { await fn(); passed++; results.push({ name, result: 'passed' }); };
const ctx = t => ({ actions: structuredClone(t.actions), facts: new Map(structuredClone(t.facts)), node: { finalizedHeight: cache.finalizedHeight, canonical: new Map(t.canonical) } });
const run = (t, c) => verifyChain(t.contract, c.actions, c.facts, c.node, ops);
const tender = name => cache.tenders.find(t => t.scenario === name);

// Positive: every tender, all 33 events, golden digests reproduced.
const all = [];
for (const t of cache.tenders) { const v = run(t, ctx(t)); all.push(...deriveEvents(t.contract, v).map(e => ({ scenario: t.scenario, built: buildPayload(e) }))); }
check('derives 33 events from 60 verified actions', () => {
  assert.equal(cache.tenders.reduce((s, t) => s + t.actions.length, 0), 60); assert.equal(all.length, 33);
  const by = all.reduce((m, e) => ({ ...m, [e.built.event]: (m[e.built.event] ?? 0) + 1 }), {});
  assert.deepEqual(by, { TENDER_CREATED: 4, BID_COMMITTED: 21, TENDER_CLOSED: 4, TENDER_AWARDED: 2, TENDER_NO_AWARD: 2 });
});
check('reproduces every golden vector from chain data', () => { for (const g of golden.vectors) assert.ok(all.some(e => e.built.digest === g.expected.digest && e.built.key === g.expected.key), g.event); });
check('idempotency keys are unique across all events', () => assert.equal(new Set(all.map(e => e.built.key)).size, 33));
check('primary outcome is B at 1650000000 cents; capacity tie resolves to index 3', () => {
  const award = all.find(e => e.scenario === 'primary' && e.built.event === 'TENDER_AWARDED').built.payload;
  assert.equal(award.winner.amountCents, '1650000000'); assert.equal(award.winner.index, '1');
  assert.equal(all.find(e => e.scenario === 'capacity' && e.built.event === 'TENDER_AWARDED').built.payload.winner.index, '3');
});

// Negative source evidence (local mutations only).
const p = tender('primary');
const mut = (name, f, pattern) => rejects(name, () => { const c = ctx(p); f(c); run(p, c); }, pattern);
mut('unfinalized source block', c => { c.node.finalizedHeight = c.actions.at(-1).height - 1; }, /not finalized/);
mut('noncanonical source block', c => { c.node.canonical.set(c.actions[3].height, 'f'.repeat(64)); }, /not canonical/);
mut('failed source transaction', c => { c.facts.get(c.actions[4].tx).status = 'FAILURE'; }, /did not succeed/);
mut('unverified raw transaction', c => { c.facts.get(c.actions[4].tx).rawVerified = false; }, /raw transaction not verified/);
mut('indexer/transaction block disagreement', c => { c.facts.get(c.actions[4].tx).blockHash = 'e'.repeat(64); }, /differs from scanned block/);
mut('chain not starting at deployment', c => { c.actions.shift(); }, /start with deployment/);
mut('reordered actions', c => { [c.actions[3], c.actions[4]] = [c.actions[4], c.actions[3]]; }, /out of order|invalid submit|submit must add/);
mut('missing intermediate submit', c => { c.actions.splice(4, 1); }, /invalid submit transition|submit must add/);
mut('duplicated transaction', c => { c.actions.splice(4, 0, c.actions[3]); }, /duplicate transaction|out of order/);
mut('mislabelled entry point', c => { c.actions[3].entryPoint = 'reveal'; }, /invalid reveal transition/);
mut('evaluate relabelled as award', c => { c.actions[10].entryPoint = 'award'; }, /invalid award transition/);
mut('unknown operation', c => { c.actions[3].entryPoint = 'setRules'; }, /unexpected operation/);
mut('action after terminal state', c => { c.actions.push({ ...c.actions.at(-1), tx: 'a'.repeat(64), height: c.actions.at(-1).height + 1 }); c.facts.set('a'.repeat(64), { ...c.facts.get(c.actions.at(-2).tx), height: c.actions.at(-1).height }); c.node.canonical.set(c.actions.at(-1).height, c.actions.at(-1).blockHash); }, /terminal|invalid award|differs/);
mut('action state not bound to the live transaction', c => { c.facts.get(c.actions[5].tx).stateBound = false; }, /not bound/);
mut('omitted final reveal (hidden action) breaks state continuity', c => { const i = c.actions.findLastIndex(a => a.entryPoint === 'reveal'); c.actions.splice(i, 1); }, /evaluate changed bid slots/);
mut('evaluate carrying a substituted earlier state is rejected', c => { const i = c.actions.findIndex(a => a.entryPoint === 'evaluate'); c.actions[i].state = c.actions[i - 2].state; }, /changed bid slots|invalid|reveal/);
mut('sealed rules/registry changed (foreign contract state)', c => { c.actions[5].state = tender('capacity').actions[5].state; }, /changed|invalid/);
rejects('deployed operations differ from locked verifier keys', () => { const c = ctx(p); verifyChain(p.contract, c.actions, c.facts, c.node, ops.map((o, i) => i ? o : { ...o, verifierKeySha256: '0'.repeat(64) })); }, /locked verifier keys/);
rejects('second revocation is not accepted as creation evidence', () => { const c = ctx(p); const v = run(p, c); deriveEvents(p.contract, [...v.slice(0, 2), { ...v[1], tx: 'b'.repeat(64) }, ...v.slice(2)]); }, /exactly one revocation/);

// Multiple transactions in one block: ordering by in-block position is honoured.
check('same-block actions are ordered by transaction position', () => {
  const c = ctx(p); const [a, b] = [c.actions[4], c.actions[5]];
  b.height = a.height; b.blockHash = a.blockHash; b.txPosition = a.txPosition + 1; c.facts.get(b.tx).height = a.height; c.facts.get(b.tx).blockHash = a.blockHash;
  run(p, c);
  b.txPosition = a.txPosition - 1; assert.throws(() => run(p, c), /out of order/);
});

// Live state binding of scanned/cached actions (pure).
{
  const a = { ...p.actions[5], address: p.contract };
  const live = { actions: [{ address: p.contract, kind: a.kind, entryPoint: a.entryPoint, state: a.state }] };
  check('scanned action bound to identical live transaction record', () => bindLiveAction(a, live));
  rejects('cached action state differs from live record', () => bindLiveAction({ ...a, state: p.actions[4].state }, live), /state differs/);
  rejects('cached entry point differs from live record', () => bindLiveAction({ ...a, entryPoint: 'reveal' }, live), /entry point differs/);
  rejects('live record lacks the contract action', () => bindLiveAction(a, { actions: [] }), /exactly one action/);
  rejects('live record has two actions for the contract', () => bindLiveAction(a, { actions: [live.actions[0], live.actions[0]] }), /exactly one action/);
}

// Verified block cache (offline: injected indexer and node, temporary directory).
{
  const H = n => n.toString(16).padStart(64, '0'), ADDR = 'c'.repeat(64);
  const chainBlock = h => ({ hash: H(h), height: h, transactions: h === 12 ? [{ hash: H(1000 + h), contractActions: [{ __typename: 'ContractCall', address: ADDR, state: 'aa', entryPoint: 'submit' }] }] : [] });
  const dir = await mkdtemp(`${tmpdir()}/ts-m03-cache-`);
  try {
    let fetches = 0; const fetchBlock = async h => { fetches++; return chainBlock(h); };
    const canonical = new Map([10, 11, 12, 13, 14].map(h => [h, H(h)])); const canonicalHash = async h => canonical.get(h);
    const scan = () => scanBlocks([ADDR], 10, 14, { cacheDir: dir, finalizedHeight: 13, canonicalHash, fetchBlock, concurrency: 2 });
    await checkAsync('cache: only finalized canonical blocks are written; reuse needs no indexer fetch', async () => {
      const first = await scan(); assert.equal(first.stats.written, 4); assert.equal(first.get(ADDR).length, 1);
      fetches = 0; const second = await scan(); assert.equal(second.stats.cacheHits, 4); assert.equal(fetches, 1, 'unfinalized block 14 always refetched');
    });
    await checkAsync('cache: truncated, malformed, digest-mismatched and identity-mismatched entries are discarded and refetched', async () => {
      const text = await readFile(`${dir}/12.json`, 'utf8'), e = JSON.parse(text);
      assert.equal(readCacheEntry(text.slice(0, 40), 12).reason, 'unparseable');
      assert.equal(readCacheEntry(JSON.stringify({ ...e, schema: 'x' }), 12).reason, 'malformed');
      assert.equal(readCacheEntry(text, 11).reason, 'malformed');
      const hidden = JSON.stringify({ ...JSON.parse(e.block), transactions: [] });
      assert.equal(readCacheEntry(JSON.stringify({ ...e, block: hidden }), 12).reason, 'digest-mismatch');
      const swapped = JSON.parse(cacheEntry({ ...chainBlock(12), hash: H(99) })); swapped.hash = H(12);
      assert.equal(readCacheEntry(JSON.stringify(swapped), 12).reason, 'identity-mismatch');
      await writeFile(`${dir}/12.json`, JSON.stringify({ ...e, block: hidden }));
      fetches = 0; const r = await scan(); assert.equal(r.stats.cacheRejected['digest-mismatch'], 1); assert.equal(r.get(ADDR).length, 1, 'hidden action restored from live fetch');
    });
    await checkAsync('cache: stale (noncanonical) entry is discarded; a noncanonical live block is never cached', async () => {
      await writeFile(`${dir}/11.json`, cacheEntry({ ...chainBlock(11), hash: H(511) }));
      const r = await scan(); assert.equal(r.stats.cacheRejected['not-canonical-finalized'], 1);
      canonical.set(13, H(777)); await rm(`${dir}/13.json`); const s2 = await scan(); assert.equal(s2.stats.written, 0);
      canonical.set(13, H(13));
    });
    await checkAsync('cache cannot be enabled without node finality and canonical hashes', () => assert.rejects(scanBlocks([ADDR], 1, 1, { cacheDir: dir, fetchBlock }), /requires the node/));
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// Source availability (offline: injected fetch and sleep).
{
  const reply = status => async () => new Response('{"data":{}}', { status });
  await checkAsync('403/429/5xx are retried with bounded exponential backoff, then SourceUnavailable', async () => {
    for (const status of [403, 429, 502]) {
      const sleeps = []; let calls = 0;
      await assert.rejects(requestJson('http://x', {}, { attempts: 6, baseDelayMs: 1, fetchImpl: async (...a) => { calls++; return reply(status)(...a); }, sleepImpl: async ms => { sleeps.push(ms); } }), e => e instanceof SourceUnavailable && /after 6 attempts/.test(e.message));
      assert.equal(calls, 6); assert.deepEqual(sleeps, [1, 2, 4, 8, 16]);
    }
  });
  await checkAsync('transport failure then success recovers; other HTTP errors fail immediately without retry', async () => {
    let n = 0; const ok = await requestJson('http://x', {}, { baseDelayMs: 0, sleepImpl: async () => {}, fetchImpl: async () => { if (n++ === 0) throw new TypeError('fetch failed'); return new Response('{"data":{"v":1}}', { status: 200 }); } });
    assert.deepEqual(ok, { data: { v: 1 } });
    let calls = 0; await assert.rejects(requestJson('http://x', {}, { sleepImpl: async () => {}, fetchImpl: async () => { calls++; return reply(400)(); } }), e => !(e instanceof SourceUnavailable) && /HTTP 400/.test(e.message));
    assert.equal(calls, 1);
  });
}

// Raw transaction decoding (one live read-only fetch).
const live = await fetchTransaction(p.actions[3].tx);
check('raw transaction hash/action/entry point verified', () => verifyRaw({ ...p.actions[3], address: p.contract }, live.raw));
rejects('raw entry point mismatch', () => verifyRaw({ ...p.actions[3], address: p.contract, entryPoint: 'reveal' }, live.raw), /entry point/);
rejects('raw hash mismatch', () => verifyRaw({ ...p.actions[3], address: p.contract, tx: '0'.repeat(64) }, live.raw), /hash mismatch/);
rejects('raw action for another contract', () => verifyRaw({ ...p.actions[3], address: tender('capacity').contract }, live.raw), /exactly one action/);

// Privacy: no restricted fixture secret appears in any payload, metadata or coordinator record.
const walletDir = `${root}wallets/m01-preview/`;
const secrets = [];
for (const s of ['primary', 'capacity', 'empty', 'withheld']) {
  const input = JSON.parse(await readFile(`${walletDir}procurement-${s}-inputs.json`, 'utf8'));
  secrets.push(input.buyer, ...input.bids.flatMap(b => [b.secret, b.nonce]));
}
const cardanoWallet = JSON.parse(await readFile(`${root}wallets/m01-cardano-preprod/wallet.json`, 'utf8')).words;
const storeDir = `${root}wallets/m01-cardano-preprod/audit`;
const stored = await readdir(storeDir).then(n => Promise.all(n.filter(x => x.endsWith('.json')).map(x => readFile(`${storeDir}/${x}`, 'utf8'))), () => []);
check(`privacy scan: ${secrets.length} fixture secrets/nonces and wallet mnemonic absent from payloads, metadata and ${stored.length} store records`, () => {
  const texts = [...all.map(e => canonical(e.built.payload)), ...all.map(e => JSON.stringify(auditMetadata(e.built))), ...stored];
  for (const text of texts) {
    for (const s of secrets) assert.ok(!text.includes(s), 'private value present');
    assert.ok(!text.includes(cardanoWallet.join(' ')) && !cardanoWallet.every(w => text.includes(w)), 'wallet mnemonic present');
  }
});
check('no unrevealed amount is disclosed: withheld/unrevealed slots carry 0', () => {
  const withheld = all.find(e => e.scenario === 'withheld' && e.built.event === 'TENDER_NO_AWARD');
  assert.equal(withheld.built.payload.slotCount, '1'); assert.equal(JSON.stringify(withheld.built.payload).includes('amountCents'), false);
});
await writeFile(`${root}tmp/m03/source-tests.json`, JSON.stringify({ passed, results }, null, 2));
console.log(JSON.stringify({ passed, cachedFinalizedHeight: cache.finalizedHeight }));
