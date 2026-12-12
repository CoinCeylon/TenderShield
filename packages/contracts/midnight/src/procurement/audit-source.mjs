// M03 Midnight source adapter (read-only). Enumerates every action on a procurement contract
// by scanning indexer blocks from deployment to the latest action, verifies each transaction
// (status, raw hash, action/entry point, canonical finalized block) and every state transition,
// then derives TenderShield.audit.v1 SourceEvidence. Public data only; no wallet, no proving.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import * as lr from '@midnightntwrk/ledger-v9';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { ledger } from '../../generated/procurement/contract/index.js';
import { endpoints } from '../preview-wallet.mjs';
import { assets, circuitNames } from './publication.mjs';

export const NETWORK = 'midnight-preview';
const HEX64 = /^[0-9a-f]{64}$/;
const hex = b => Buffer.from(b).toString('hex');
const sha = b => createHash('sha256').update(b).digest('hex');
const Phase = { DRAFT: 0, OPEN: 1, REVEAL: 2, EVALUATED: 3, AWARDED: 4, NO_AWARD: 5, CANCELLED: 6 };

export class SourceUnavailable extends Error {}
const sleep = ms => new Promise(r => setTimeout(r, ms));
/**
 * Read-only JSON POST with bounded exponential backoff. HTTP 403/429/5xx and transport failures are
 * treated as transient (the provider does not say why it refuses); after `attempts` tries the call
 * fails as SourceUnavailable. Any other non-2xx status is a hard error and is not retried.
 */
export async function requestJson(url, body, { attempts = 6, baseDelayMs = 2000, maxRetryAfterMs = 120000, fetchImpl = fetch, sleepImpl = sleep, now = Date.now } = {}) {
  for (let attempt = 1; ; attempt++) {
    let response, transient;
    try { response = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }); }
    catch (error) { transient = `transport: ${error.name}`; }
    if (response && (response.status === 403 || response.status === 429 || response.status >= 500)) transient = `HTTP ${response.status}`;
    if (!transient) { assert.ok(response.ok, `HTTP ${response.status}`); return response.json(); }
    if (attempt >= attempts) throw new SourceUnavailable(`${transient} after ${attempts} attempts`);
    // Honour Retry-After (seconds or HTTP date) when present; never retry sooner than the backoff, and
    // stop instead of waiting when the provider asks for longer than maxRetryAfterMs.
    const retryAfter = retryAfterMs(response?.headers?.get?.('retry-after'), now());
    if (retryAfter !== null && retryAfter > maxRetryAfterMs) throw new SourceUnavailable(`${transient}; provider asked to retry after ${Math.ceil(retryAfter / 1000)} s`);
    await sleepImpl(Math.max(baseDelayMs * 2 ** (attempt - 1), retryAfter ?? 0)); // 2, 4, 8, 16, 32 s: at most ~62 s per request without Retry-After
  }
}
/** Parses a Retry-After header value (delta seconds or HTTP date) into milliseconds; null when absent or invalid. */
export function retryAfterMs(value, nowMs = Date.now()) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}
// Global request pacing for public providers (default 300 ms between request starts, ~3 req/s),
// so a fresh full scan does not burst the indexer. Override with TS_SOURCE_MIN_INTERVAL_MS.
const MIN_INTERVAL_MS = Number(process.env.TS_SOURCE_MIN_INTERVAL_MS ?? 300);
let nextSlot = 0;
async function paced() { const now = Date.now(), wait = Math.max(0, nextSlot - now); nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS; if (wait) await sleep(wait); }
const post = async (url, body) => requestJson(url, body, { fetchImpl: async (...a) => { await paced(); return fetch(...a); } });
export async function gql(query, variables) {
  const body = await post(endpoints.http, { query, variables });
  if (body.errors) throw new Error(`indexer error: ${JSON.stringify(body.errors).slice(0, 200)}`);
  return body.data;
}
export async function rpc(method, params = []) {
  const body = await post(endpoints.rpc, { jsonrpc: '2.0', id: 1, method, params });
  assert.ok(!body.error, `node RPC ${method} error`);
  return body.result;
}
/** Live node view used for canonical/finalized checks. */
export async function nodeView() {
  assert.equal(await rpc('system_chain'), 'Midnight Preview', 'source is not Midnight Preview');
  const head = await rpc('chain_getFinalizedHead');
  const finalizedHeight = Number(BigInt((await rpc('chain_getHeader', [head])).number));
  const cache = new Map();
  return { finalizedHeight, canonicalHash: async height => {
    if (!cache.has(height)) cache.set(height, String(await rpc('chain_getBlockHash', [height])).replace(/^0x/, ''));
    return cache.get(height);
  } };
}

const ACTION_FIELDS = '__typename address state ... on ContractCall { entryPoint }';
export const CACHE_SCHEMA = 'TenderShield.indexer-block-cache.v1';
const fetchIndexerBlock = async h => (await gql(`query($h:Int!){block(offset:{height:$h}){hash height transactions{hash contractActions{${ACTION_FIELDS}}}}}`, { h })).block;
/** Serialise a finalized, canonical indexer block with a content digest (detects truncation/modification). */
export function cacheEntry(block) { const json = JSON.stringify(block); return JSON.stringify({ schema: CACHE_SCHEMA, height: block.height, hash: block.hash, sha256: sha(json), block: json }); }
/** Parse a cache entry; returns the block or null with a reason. Never trusts an entry it cannot fully check. */
export function readCacheEntry(text, height) {
  let e; try { e = JSON.parse(text); } catch { return { block: null, reason: 'unparseable' }; }
  if (e?.schema !== CACHE_SCHEMA || e.height !== height || !HEX64.test(e.hash ?? '') || typeof e.block !== 'string') return { block: null, reason: 'malformed' };
  if (sha(e.block) !== e.sha256) return { block: null, reason: 'digest-mismatch' };
  let block; try { block = JSON.parse(e.block); } catch { return { block: null, reason: 'unparseable-block' }; }
  if (block?.height !== height || block.hash !== e.hash || !Array.isArray(block.transactions)) return { block: null, reason: 'identity-mismatch' };
  return { block, reason: null };
}
/**
 * Fetch the ordered actions on `addresses` in blocks [from, to]; block order then in-block order.
 * Optional cache (cacheDir): only blocks at or below the node's finalized height whose hash equals the
 * node's canonical hash are written; every cached block is re-checked for integrity (digest, height,
 * hash) and canonicality against the live node before use, otherwise it is discarded and refetched.
 * Without cacheDir every block is fetched fresh from the indexer.
 */
export async function scanBlocks(addresses, from, to, { concurrency = 3, cacheDir, finalizedHeight, canonicalHash, fetchBlock = fetchIndexerBlock } = {}) {
  assert.ok(!cacheDir || (finalizedHeight !== undefined && canonicalHash), 'a block cache requires the node finalized height and canonical hashes');
  const wanted = new Set(addresses), heights = [];
  for (let h = from; h <= to; h++) heights.push(h);
  const blocks = new Array(heights.length), stats = { fetched: 0, cacheHits: 0, cacheRejected: {}, written: 0 };
  if (cacheDir) await mkdir(cacheDir, { recursive: true });
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < heights.length) {
      const i = next++, h = heights[i], file = cacheDir && `${cacheDir}/${h}.json`;
      let block = null;
      if (file) {
        const text = await readFile(file, 'utf8').catch(() => null);
        if (text !== null) {
          let { block: cached, reason } = readCacheEntry(text, h);
          if (cached && (h > finalizedHeight || await canonicalHash(h) !== cached.hash)) { cached = null; reason = 'not-canonical-finalized'; }
          if (cached) { block = cached; stats.cacheHits++; } else stats.cacheRejected[reason] = (stats.cacheRejected[reason] ?? 0) + 1;
        }
      }
      if (!block) {
        block = await fetchBlock(h); stats.fetched++;
        assert.ok(block && block.height === h && HEX64.test(block.hash), `missing block ${h}`);
        if (file && h <= finalizedHeight && await canonicalHash(h) === block.hash) { await writeFile(file, cacheEntry(block), { mode: 0o600 }); stats.written++; }
      }
      assert.ok(block && block.height === h && HEX64.test(block.hash), `missing block ${h}`);
      blocks[i] = block;
    }
  }));
  const actions = new Map(addresses.map(a => [a, []]));
  for (const block of blocks) block.transactions.forEach((tx, txPosition) => tx.contractActions.forEach((a, actionPosition) => {
    if (wanted.has(a.address)) actions.get(a.address).push({ tx: tx.hash, height: block.height, blockHash: block.hash, txPosition, actionPosition, kind: a.__typename, entryPoint: a.entryPoint ?? null, state: a.state });
  }));
  Object.defineProperty(actions, 'stats', { value: stats });
  return actions;
}
/** Bind a scanned (possibly cached) action to the live per-transaction indexer record: same kind, entry point and post-state. */
export function bindLiveAction(action, live) {
  const mine = live.actions.filter(a => a.address === action.address);
  assert.equal(mine.length, 1, 'live transaction must contain exactly one action for the contract');
  assert.equal(mine[0].kind, action.kind, 'live action kind differs from scanned action');
  assert.equal(mine[0].entryPoint, action.entryPoint, 'live entry point differs from scanned action');
  assert.equal(mine[0].state, action.state, 'live contract state differs from scanned action');
}
/** Per-transaction facts: result status and raw bytes (for independent hash/action decoding). */
export async function fetchTransaction(hash) {
  const d = await gql(`query($h:HexEncoded!){transactions(offset:{hash:$h}){hash raw block{height hash} contractActions{${ACTION_FIELDS}} ... on RegularTransaction{transactionResult{status}}}}`, { h: hash });
  assert.equal(d.transactions.length, 1, `expected exactly one transaction ${hash}`);
  const t = d.transactions[0];
  return { hash: t.hash, raw: t.raw, height: t.block.height, blockHash: t.block.hash, status: t.transactionResult?.status ?? null,
    actions: t.contractActions.map(a => ({ address: a.address, kind: a.__typename, entryPoint: a.entryPoint ?? null, state: a.state })) };
}
export async function latestAction(address) {
  const d = await gql(`query($a:HexEncoded!){contractAction(address:$a){transaction{hash block{height}}}}`, { a: address });
  assert.ok(d.contractAction, 'contract has no actions');
  return { tx: d.contractAction.transaction.hash, height: d.contractAction.transaction.block.height };
}

export function decodeState(stateHex) {
  const bytes = Buffer.from(stateHex, 'hex');
  const cs = lr.ContractState.deserialize(bytes);
  const value = ledger(rt.ContractState.deserialize(bytes).data);
  const operations = cs.operations().map(name => ({ name: String(name), verifierKeySha256: sha(cs.operation(name).verifierKey) }));
  const slots = [...value.slots].map(([index, s]) => ({ index: Number(index), supplier: hex(s.supplier), revealed: s.revealed, amount: s.amount }))
    .sort((a, b) => a.index - b.index);
  const commitments = Object.fromEntries([...value.commitments].map(([s, c]) => [hex(s), hex(c)]));
  const registry = [...value.registry].map(([id, s]) => ({ identity: hex(id), organization: hex(s.organization), experienceCeiling: String(s.experienceCeiling), warrantyCeiling: String(s.warrantyCeiling), attestation: hex(s.attestation) }));
  const r = value.rules;
  return {
    phase: Number(value.phase), nextIndex: Number(value.nextIndex), winnerPresent: value.winnerPresent,
    winner: hex(value.winner), winningIndex: Number(value.winningIndex), winningAmount: value.winningAmount,
    rules: { buyer: hex(r.buyer), budgetCents: String(r.budget), submissionEnd: String(r.submissionEnd), revealEnd: String(r.revealEnd), minExperience: String(r.minExperience), minWarranty: String(r.minWarranty) },
    tender: hex(r.tender), registryCount: Number(value.registryCount), registry, slots, commitments, operations,
    maintenance: { committee: cs.maintenanceAuthority.committee.length, threshold: Number(cs.maintenanceAuthority.threshold), counter: String(cs.maintenanceAuthority.counter) },
  };
}
/** Decode raw transaction bytes and confirm hash plus the claimed action for this contract. */
export function verifyRaw(action, rawHex) {
  const tx = lr.Transaction.deserialize('signature', 'proof', 'binding', Buffer.from(rawHex, 'hex'));
  assert.equal(tx.transactionHash(), action.tx, 'raw transaction hash mismatch');
  const mine = [...tx.intents.values()].flatMap(i => i.actions).filter(a => a.address === action.address);
  assert.equal(mine.length, 1, 'transaction must contain exactly one action for the contract');
  const a = mine[0];
  const kind = a instanceof lr.ContractDeploy ? 'ContractDeploy' : a instanceof lr.ContractCall ? 'ContractCall' : a instanceof lr.MaintenanceUpdate ? 'ContractUpdate' : 'unknown';
  assert.equal(kind, action.kind, 'raw action kind differs from indexer');
  if (kind === 'ContractCall') assert.equal(a.entryPoint, action.entryPoint, 'raw entry point differs from indexer');
}

/**
 * Pure verification of an ordered action chain plus per-transaction facts. Throws on any
 * malformed, unfinalized, noncanonical, failed, unexpected or inconsistent evidence.
 * `facts`: Map tx -> { status, rawVerified: true, height, blockHash }; `node`: { finalizedHeight, canonical: Map height->hash }.
 */
export function verifyChain(address, actions, facts, node, expectedOperations) {
  assert.match(address, HEX64);
  assert.ok(actions.length >= 1 && actions[0].kind === 'ContractDeploy', 'chain must start with deployment');
  const seen = new Set(); let previous = null; const verified = [];
  for (const [i, action] of actions.entries()) {
    assert.ok(!seen.has(action.tx), 'duplicate transaction in chain'); seen.add(action.tx);
    if (previous) assert.ok(action.height > previous.height || (action.height === previous.height && (action.txPosition > previous.txPosition || (action.txPosition === previous.txPosition && action.actionPosition > previous.actionPosition))), 'actions out of order');
    const f = facts.get(action.tx); assert.ok(f, `missing transaction facts ${action.tx}`);
    assert.equal(f.status, 'SUCCESS', 'source transaction did not succeed');
    assert.equal(f.rawVerified, true, 'raw transaction not verified');
    assert.equal(f.stateBound, true, 'action state not bound to the live transaction record');
    assert.ok(f.height === action.height && f.blockHash === action.blockHash, 'transaction block differs from scanned block');
    assert.ok(action.height <= node.finalizedHeight, 'source transaction is not finalized');
    assert.equal(node.canonical.get(action.height), action.blockHash, 'source block is not canonical');
    const post = decodeState(action.state), pre = previous ? decodeState(previous.state) : null;
    if (pre) {
      assert.deepEqual(post.rules, pre.rules, 'sealed rules changed'); assert.equal(post.tender, pre.tender, 'tender changed');
      assert.deepEqual(post.registry, pre.registry, 'sealed registry changed');
    }
    const op = action.kind === 'ContractCall' ? action.entryPoint : action.kind;
    switch (op) {
      case 'ContractDeploy':
        assert.equal(i, 0, 'second deployment'); assert.ok(post.phase === Phase.DRAFT && post.nextIndex === 0 && post.maintenance.committee > 0, 'unexpected deployed state');
        assert.equal(post.registry.length, post.registryCount, 'registry count mismatch'); break;
      case 'ContractUpdate':
        assert.equal(pre.phase, Phase.DRAFT, 'maintenance outside DRAFT'); assert.equal(post.phase, Phase.DRAFT);
        assert.ok(post.maintenance.committee === 0 && post.maintenance.threshold === 1, 'maintenance update is not a revocation');
        assert.equal(BigInt(post.maintenance.counter), BigInt(pre.maintenance.counter) + 1n, 'authority counter not advanced');
        break;
      case 'publish': assert.ok(pre.phase === Phase.DRAFT && post.phase === Phase.OPEN, 'invalid publish transition'); break;
      case 'submit': {
        assert.ok(pre.phase === Phase.OPEN && post.phase === Phase.OPEN && post.nextIndex === pre.nextIndex + 1, 'invalid submit transition');
        const slot = post.slots.find(s => s.index === pre.nextIndex);
        assert.ok(slot && !slot.revealed && slot.amount === 0n && post.commitments[slot.supplier] && !pre.commitments[slot.supplier], 'submit did not create exactly the expected slot');
        break;
      }
      case 'reveal': assert.ok([Phase.OPEN, Phase.REVEAL].includes(pre.phase) && post.phase === Phase.REVEAL && post.nextIndex === pre.nextIndex, 'invalid reveal transition');
        assert.equal(post.slots.filter(s => s.revealed).length, pre.slots.filter(s => s.revealed).length + 1, 'reveal must reveal exactly one slot'); break;
      case 'advance': assert.ok(pre.phase === Phase.OPEN && post.phase === Phase.REVEAL, 'invalid advance'); break;
      case 'evaluate': assert.ok([Phase.OPEN, Phase.REVEAL].includes(pre.phase) && post.phase === Phase.EVALUATED, 'invalid evaluate transition'); break;
      case 'award': assert.ok(pre.phase === Phase.EVALUATED && post.phase === Phase.AWARDED && post.winnerPresent, 'invalid award transition'); break;
      case 'noAward': assert.ok(pre.phase === Phase.EVALUATED && post.phase === Phase.NO_AWARD && !post.winnerPresent, 'invalid noAward transition'); break;
      case 'cancel': assert.ok(pre.phase === Phase.DRAFT && post.phase === Phase.CANCELLED, 'invalid cancel'); break;
      default: assert.fail(`unexpected operation ${op}`);
    }
    if (pre && pre.phase >= Phase.AWARDED) assert.fail('action after terminal state');
    if (pre) assertContinuity(op, pre, post);
    if (post.maintenance.committee === 0 && expectedOperations) assert.deepEqual([...post.operations].sort((a, b) => a.name < b.name ? -1 : 1), expectedOperations, 'deployed operations differ from locked verifier keys');
    verified.push({ ...action, operation: op, pre, post });
    previous = action;
  }
  return verified;
}

/**
 * State continuity: only `submit` may add a slot/commitment (exactly one), only `reveal` may change a slot
 * (exactly one, unrevealed -> revealed, same index/supplier); every other operation leaves bid state intact.
 * An omitted reveal or submit therefore surfaces as an inconsistent later transition.
 */
function assertContinuity(op, pre, post) {
  const key = s => `${s.index}:${s.supplier}`;
  const same = (a, b) => a.index === b.index && a.supplier === b.supplier && a.revealed === b.revealed && a.amount === b.amount;
  const preSlots = new Map(pre.slots.map(s => [key(s), s]));
  const changed = post.slots.filter(s => !preSlots.has(key(s)) || !same(preSlots.get(key(s)), s));
  const removed = pre.slots.filter(s => !post.slots.some(p => key(p) === key(s)));
  assert.equal(removed.length, 0, `${op} removed a bid slot`);
  for (const [supplier, c] of Object.entries(pre.commitments)) assert.equal(post.commitments[supplier], c, `${op} altered a commitment`);
  const added = Object.keys(post.commitments).filter(s => !(s in pre.commitments));
  if (op === 'submit') { assert.ok(changed.length === 1 && !preSlots.has(key(changed[0])) && added.length === 1, 'submit must add exactly one slot and commitment'); return; }
  assert.equal(added.length, 0, `${op} added a commitment`);
  if (op === 'reveal') {
    assert.equal(changed.length, 1, 'reveal must change exactly one slot');
    const before = preSlots.get(key(changed[0])); assert.ok(before && !before.revealed && changed[0].revealed, 'reveal must reveal a previously unrevealed slot');
    return;
  }
  assert.equal(changed.length, 0, `${op} changed bid slots (missing or unexpected action)`);
}

const ref = a => ({ tx: a.tx, blockHeight: String(a.height), blockHash: a.blockHash });
function slotsOf(state) {
  return state.slots.filter(s => s.index < state.nextIndex).map(s => ({ index: String(s.index), supplier: s.supplier, commitment: state.commitments[s.supplier], revealed: s.revealed ? 'true' : 'false', amountCents: String(s.amount) }));
}
function outcomeOf(state) {
  return state.winnerPresent ? { present: 'true', supplier: state.winner, index: String(state.winningIndex), amountCents: String(state.winningAmount) }
    : { present: 'false', supplier: '0'.repeat(64), index: '0', amountCents: '0' };
}
/** Derive SourceEvidence (TenderShield.audit.v1 inputs) from a verified chain. */
export function deriveEvents(address, verified) {
  const deploy = verified[0].post;
  const base = { network: NETWORK, contract: address, tender: deploy.tender, rules: deploy.rules, registry: deploy.registry };
  const events = [];
  const find = op => verified.filter(v => v.operation === op);
  for (const v of verified) {
    const source = { operation: v.operation, ...ref(v) };
    if (v.operation === 'publish') {
      const updates = find('ContractUpdate'); assert.equal(updates.length, 1, 'expected exactly one revocation before publication');
      const lock = updates[0]; assert.ok(verified.indexOf(lock) < verified.indexOf(v), 'publication before revocation');
      events.push({ event: 'TENDER_CREATED', ...base, source, deployment: ref(verified[0]), revocation: { ...ref(lock), committee: String(lock.post.maintenance.committee), threshold: String(lock.post.maintenance.threshold), counter: lock.post.maintenance.counter }, operations: v.post.operations });
    } else if (v.operation === 'submit') {
      const slot = v.post.slots.find(s => s.index === v.pre.nextIndex);
      events.push({ event: 'BID_COMMITTED', ...base, source, bid: { supplier: slot.supplier, commitment: v.post.commitments[slot.supplier], index: String(v.pre.nextIndex), nextIndex: String(v.post.nextIndex) } });
    } else if (v.operation === 'evaluate') {
      events.push({ event: 'TENDER_CLOSED', ...base, source, slots: slotsOf(v.post), outcome: outcomeOf(v.post) });
    } else if (v.operation === 'award' || v.operation === 'noAward') {
      const evaluation = find('evaluate'); assert.equal(evaluation.length, 1, 'expected exactly one evaluation');
      events.push({ event: v.operation === 'award' ? 'TENDER_AWARDED' : 'TENDER_NO_AWARD', ...base, source, slots: slotsOf(v.post), outcome: outcomeOf(v.post), evaluation: ref(evaluation[0]) });
    }
  }
  return events;
}
export async function lockedOperations() {
  const ops = await Promise.all(circuitNames.map(async name => ({ name, verifierKeySha256: sha(await readFile(`${assets}/keys/${name}.verifier`)) })));
  return ops.sort((a, b) => a.name < b.name ? -1 : 1);
}
/**
 * Collection for a set of tenders: one shared block scan, then per action a live transaction fetch
 * (status, raw bytes, per-transaction contract actions), raw decoding, state binding and canonical check.
 * `cacheDir` (optional) enables the verified finalized-block cache; omit it for a fully fresh collection.
 */
export async function collectTenders(tenders, { log = () => {}, cacheDir } = {}) {
  const node = await nodeView();
  const addresses = tenders.map(t => t.contract);
  const starts = await Promise.all(tenders.map(async t => (await fetchTransaction(t.deployTx)).height));
  const latest = await Promise.all(addresses.map(latestAction));
  const from = Math.min(...starts), to = Math.max(...latest.map(l => l.height));
  log({ stage: 'scan', from, to, finalizedHeight: node.finalizedHeight, sourceMode: cacheDir ? 'verified-cache' : 'fresh' });
  const scanned = await scanBlocks(addresses, from, to, { cacheDir, finalizedHeight: node.finalizedHeight, canonicalHash: node.canonicalHash });
  log({ stage: 'scan-complete', blocks: to - from + 1, ...scanned.stats });
  const expected = await lockedOperations();
  const result = [];
  for (const [i, t] of tenders.entries()) {
    const actions = scanned.get(t.contract).map(a => ({ ...a, address: t.contract }));
    assert.equal(actions[0]?.tx, t.deployTx, 'first scanned action is not the recorded deployment');
    assert.equal(actions.at(-1).tx, latest[i].tx, 'scan did not reach the latest contract action');
    const facts = new Map(), canonical = new Map();
    for (const a of actions) {
      const f = await fetchTransaction(a.tx); verifyRaw(a, f.raw); bindLiveAction(a, f);
      facts.set(a.tx, { status: f.status, rawVerified: true, stateBound: true, height: f.height, blockHash: f.blockHash });
      canonical.set(a.height, await node.canonicalHash(a.height));
    }
    const verified = verifyChain(t.contract, actions, facts, { finalizedHeight: node.finalizedHeight, canonical }, expected);
    result.push({ ...t, actions, facts, canonical, verified, events: deriveEvents(t.contract, verified), final: verified.at(-1).post });
    log({ stage: 'verified', scenario: t.scenario, actions: actions.length });
  }
  return { node: { finalizedHeight: node.finalizedHeight }, sourceMode: cacheDir ? 'verified-cache' : 'fresh', scan: scanned.stats, tenders: result };
}
