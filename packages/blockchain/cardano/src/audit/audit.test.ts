/* eslint-disable @typescript-eslint/no-explicit-any -- tests deliberately mutate untyped evidence JSON to prove rejection */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonical } from '../anchor.js';
import { buildPayload, idempotencyKey, revealedSetDigest, rulesDigest, EVENTS, type SourceEvidence } from './schema.js';
import { auditMetadata, compareMetadata, parseMetadata } from './metadata.js';
import { MemoryStore, FileStore, acquireWorkerLock, type Input } from './store.js';
import { indexAnchors, verifyEvent } from './auditor.js';
import { KoiosDestination } from './koios.js';
import { AuditCoordinator, ProviderUnavailable, type Destination, type IncludedTx, type InspectedTx, type Signer, type BuiltTx } from './coordinator.js';

const golden = JSON.parse(readFileSync(new URL('../../evidence/audit-v1-golden.json', import.meta.url), 'utf8')) as { vectors: { scenario: string; event: string; evidence: SourceEvidence; expected: { digest: string; key: string; metadata: Record<string, string> } }[] };
const vector = (event: string) => structuredClone(golden.vectors.find(v => v.event === event)!.evidence);
const mutate = (event: string, f: (e: any) => void) => { const e = vector(event); f(e); return e as SourceEvidence; };

describe('TenderShield.audit.v1 payloads (local, deterministic)', () => {
  it('covers all five event types with golden vectors from real public M02 evidence', () => {
    expect(new Set(golden.vectors.map(v => v.event))).toEqual(new Set(EVENTS));
    for (const v of golden.vectors) {
      const built = buildPayload(v.evidence);
      expect(built.digest).toBe(v.expected.digest);
      expect(built.key).toBe(v.expected.key);
      expect(auditMetadata(built)).toEqual(v.expected.metadata);
    }
  });
  it('is independent of input key order and uses only string scalars', () => {
    for (const v of golden.vectors) {
      const reordered = JSON.parse(JSON.stringify(v.evidence, Object.keys(v.evidence).reverse())) as SourceEvidence;
      Object.assign(reordered, v.evidence);
      expect(buildPayload(reordered).digest).toBe(v.expected.digest);
      const text = canonical(buildPayload(v.evidence).payload);
      expect(text).not.toMatch(/:(-?\d|true|false|null)/);
    }
  });
  it('rejects malformed, incomplete or inconsistent evidence', () => {
    const bad: [string, (e: any) => void][] = [
      ['TENDER_CREATED', e => { e.extra = 'x'; }],
      ['TENDER_CREATED', e => { delete e.revocation; }],
      ['TENDER_CREATED', e => { e.contract = e.contract.toUpperCase(); }],
      ['TENDER_CREATED', e => { e.contract = e.contract.slice(2); }],
      ['TENDER_CREATED', e => { e.rules.budgetCents = '02000000000'; }],
      ['TENDER_CREATED', e => { e.rules.budgetCents = 2000000000; }],
      ['TENDER_CREATED', e => { e.network = 'midnight-mainnet'; }],
      ['TENDER_CREATED', e => { e.source.operation = 'submit'; }],
      ['TENDER_CREATED', e => { e.revocation.committee = '1'; }],
      ['TENDER_CREATED', e => { e.revocation.blockHeight = '999999999'; }],
      ['TENDER_CREATED', e => { e.rules.revealEnd = e.rules.submissionEnd; }],
      ['TENDER_CREATED', e => { e.registry.push({ ...e.registry[0] }); }],
      ['BID_COMMITTED', e => { e.bid.nextIndex = '5'; }],
      ['BID_COMMITTED', e => { e.bid.supplier = 'ab'.repeat(32); }],
      ['TENDER_CLOSED', e => { e.outcome.amountCents = '1'; }],
      ['TENDER_CLOSED', e => { e.slots[2].revealed = 'true'; }],
      ['TENDER_CLOSED', e => { e.slots[0].amountCents = '1000'; }],
      ['TENDER_CLOSED', e => { e.slots[2].amountCents = '5'; }],
      ['TENDER_CLOSED', e => { e.slots.splice(1, 1); }],
      ['TENDER_AWARDED', e => { e.outcome = { present: 'false', supplier: '0'.repeat(64), index: '0', amountCents: '0' }; }],
      ['TENDER_AWARDED', e => { e.evaluation.tx = e.source.tx; }],
      ['TENDER_NO_AWARD', e => { e.source.operation = 'award'; }],
      ['TENDER_NO_AWARD', e => { e.slots[0].revealed = 'true'; e.slots[0].amountCents = '5'; }],
    ];
    for (const [event, f] of bad) expect(() => buildPayload(mutate(event, f)), `${event}: ${f}`).toThrow();
  });
  it('detects rules, registry and revealed-set tampering through the digests', () => {
    const e = vector('TENDER_AWARDED'); const base = buildPayload(e).digest;
    expect(buildPayload(mutate('TENDER_AWARDED', x => { x.rules.minWarranty = '1'; })).digest).not.toBe(base);
    expect(buildPayload(mutate('TENDER_AWARDED', x => { x.registry[0].attestation = 'cd'.repeat(32); })).digest).not.toBe(base);
    expect(buildPayload(mutate('TENDER_AWARDED', x => { x.slots[0].commitment = 'ef'.repeat(32); })).digest).not.toBe(base);
    const slots = e.slots!; const d = revealedSetDigest(e.contract, slots);
    expect(revealedSetDigest(e.contract, slots.map((s, i) => i === 3 ? { ...s, amountCents: '1720000001' } : s))).not.toBe(d);
    expect(rulesDigest(e.tender, e.rules, e.registry)).not.toBe(rulesDigest(e.tender, { ...e.rules, budgetCents: '1' }, e.registry));
  });
  it('derives unambiguous idempotency keys reconstructible from metadata', () => {
    const v = golden.vectors[0]!; const built = buildPayload(v.evidence);
    expect(parseMetadata(auditMetadata(built))).toMatchObject({ kind: 'audit-v1', key: built.key });
    expect(idempotencyKey('TENDER_CLOSED', 'midnight-preview', built.contract, built.tx)).not.toBe(built.key);
    expect(() => idempotencyKey('TENDER_CREATED', 'midnight-preview', built.contract, built.tx.toUpperCase())).toThrow();
  });
});

describe('label-65536 metadata', () => {
  const built = buildPayload(vector('TENDER_AWARDED'));
  it('keeps every value within 64 UTF-8 bytes without truncating identifiers', () => {
    const m = auditMetadata(built);
    for (const [k, v] of Object.entries(m)) { expect(Buffer.byteLength(k)).toBeLessThanOrEqual(64); expect(Buffer.byteLength(v)).toBeLessThanOrEqual(64); }
    expect(m.contract).toBe(built.contract); expect(m.tx).toBe(built.tx); expect(m.digest).toHaveLength(64);
  });
  it('distinguishes the M01 format and rejects unexpected or malformed fields', () => {
    expect(parseMetadata({ app: 'TenderShield', v: 1, event: 'feasibility-execution', source: 'midnight-preview', sha256: '9'.repeat(64) }).kind).toBe('m01-feasibility');
    const m = auditMetadata(built);
    expect(() => parseMetadata({ ...m, extra: 'x' })).toThrow();
    expect(() => parseMetadata({ ...m, digest: m.digest.toUpperCase() })).toThrow();
    expect(() => parseMetadata({ ...m, event: 'BID_REVEALED' })).toThrow();
    const { digest: _omit, ...missing } = m; void _omit; expect(() => parseMetadata(missing)).toThrow();
    expect(compareMetadata(m, built)).toEqual({ match: true, differences: [] });
    expect(compareMetadata({ ...m, digest: '0'.repeat(64) }, built).differences).toEqual(['digest']);
  });
});

// ---------- coordinator with fake replaceable providers ----------
const ADDRESS = 'addr_test1fake';
class FakeChain implements Destination {
  network = { network: 'preprod', magic: '1' }; tipHeight = 100; tipSlot = 1000; outage = false; submitFails = 0; submitLands = false;
  included = new Map<string, IncludedTx>(); blocks = new Map<number, string>(); spent = new Set<string>(); history: { hash: string; metadata: unknown }[] = []; submitted: string[] = []; calls: string[] = [];
  private check() { if (this.outage) throw new ProviderUnavailable('outage'); }
  async identity() { this.check(); return this.network; }
  async tip() { this.check(); return { height: this.tipHeight, slot: this.tipSlot, hash: 'h' }; }
  async parameters() { this.check(); return { minFeeA: 44, minFeeB: 155381, maxTxSize: 16384, coinsPerUtxoSize: 4310 }; }
  async transaction(hash: string) { this.check(); return this.included.get(hash) ?? null; }
  async blockHashAt(height: number) { this.check(); return this.blocks.get(height) ?? null; }
  async anchorHistory() { this.check(); return this.history; }
  async isUnspent(i: Input) { return !this.spent.has(`${i.txHash}#${i.index}`); }
  include(cbor: string) { const tx = JSON.parse(Buffer.from(cbor, 'hex').toString()); this.blocks.set(this.tipHeight, `block${this.tipHeight}`); this.included.set(tx.hash, { hash: tx.hash, blockHash: `block${this.tipHeight}`, blockHeight: this.tipHeight, fee: tx.fee, metadata: tx.metadata }); this.history.push({ hash: tx.hash, metadata: tx.metadata }); }
  async submit(cbor: string) { this.calls.push('submit'); this.check(); const tx = JSON.parse(Buffer.from(cbor, 'hex').toString()); if (this.submitFails > 0) { this.submitFails--; if (this.submitLands) this.include(cbor); throw new Error('timeout'); } this.submitted.push(tx.hash); this.include(cbor); return tx.hash as string; }
}
class FakeSigner implements Signer {
  n = 0; tamper?: (tx: any) => void; wrongInput = false;
  constructor(private store: MemoryStore | FileStore, private chain: FakeChain) {}
  async address() { return ADDRESS; }
  async build(metadata: unknown, o: { ttlSlot: number; spend?: Input[] }): Promise<BuiltTx> {
    const input = this.wrongInput ? { txHash: 'e'.repeat(64), index: 0 } : o.spend?.[0] ?? { txHash: 'f'.repeat(63) + String(this.n), index: 0 }; this.n++;
    const tx: any = { hash: `tx${this.n}`, fee: '180000', size: 400, ttlSlot: o.ttlSlot, inputs: [input], outputs: [{ address: ADDRESS, lovelace: '9999820000', onlyLovelace: true }], metadata, networkId: 0 };
    this.tamper?.(tx);
    this.chain.calls.push(`build:${JSON.stringify((await this.store.list()).map(r => r.status))}`);
    return { cborHex: Buffer.from(JSON.stringify(tx)).toString('hex'), inputValue: 10_000_000_000n };
  }
  inspect(cbor: string): InspectedTx { const t = JSON.parse(Buffer.from(cbor, 'hex').toString()); return { ...t, fee: BigInt(t.fee), outputs: t.outputs.map((o: any) => ({ ...o, lovelace: BigInt(o.lovelace) })) }; }
}
function setup(options: { rebroadcast?: boolean } = {}) {
  const store = new MemoryStore(), chain = new FakeChain(), signer = new FakeSigner(store, chain);
  const origPut = store.put.bind(store); store.put = async r => { chain.calls.push(`put:${r.status}`); return origPut(r); };
  return { store, chain, signer, c: new AuditCoordinator(store, chain, signer, { depth: 10, ttlSlots: 100, ...options }) };
}
const B = buildPayload(vector('TENDER_CREATED')), B2 = buildPayload(vector('BID_COMMITTED'));

describe('audit coordinator (fake providers, no network)', () => {
  it('journals SIGNED before submission, then tracks inclusion to depth k=10', async () => {
    const { c, chain } = setup();
    expect((await c.step(B)).action).toBe('submitted');
    expect(chain.calls.indexOf('put:SIGNED')).toBeLessThan(chain.calls.indexOf('submit'));
    expect((await c.step(B)).record.status).toBe('INCLUDED');
    chain.tipHeight += 9; expect((await c.step(B)).record.status).toBe('INCLUDED');
    chain.tipHeight += 1; const r = await c.step(B); expect(r.record.status).toBe('CONFIRMED'); expect(r.record.confirmation?.depth).toBe(10);
  });
  it('is idempotent under repeated requests: one attempt, one submission', async () => {
    const { c, chain } = setup();
    for (let i = 0; i < 6; i++) await c.step(B);
    expect(chain.submitted).toHaveLength(1);
    expect((await c.step(B)).record.attempts).toHaveLength(1);
  });
  it('never blindly retries an uncertain submission; reconciles first', async () => {
    const { c, chain } = setup(); chain.submitFails = 1;
    const first = await c.step(B); expect(first.action).toBe('submission-uncertain'); expect(first.record.status).toBe('SIGNED');
    expect((await c.step(B)).action).toBe('awaiting-inclusion');
    expect(chain.calls.filter(x => x === 'submit')).toHaveLength(1);
  });
  it('detects an uncertain submission that actually landed without resubmitting', async () => {
    const { c, chain } = setup(); chain.submitFails = 1; chain.submitLands = true;
    await c.step(B); const r = await c.step(B);
    expect(r.record.status).toBe('INCLUDED'); expect(chain.calls.filter(x => x === 'submit')).toHaveLength(1);
  });
  it('rebroadcasts only identical signed bytes when enabled', async () => {
    const { c, chain } = setup({ rebroadcast: true }); chain.submitFails = 1;
    const a = await c.step(B); const b = await c.step(B);
    expect(b.action).toBe('rebroadcast-identical'); expect(b.record.attempts).toHaveLength(1); expect(chain.submitted[0]).toBe(a.record.attempts[0]!.txHash);
  });
  it('recovers after restart from durable file state without duplicating', async () => {
    const dir = await mkdtemp(`${tmpdir()}/ts-audit-`);
    try {
      const store = new FileStore(`${dir}/store`); await store.init();
      expect((await stat(`${dir}/store`)).mode & 0o077).toBe(0);
      const chain = new FakeChain(); chain.submitFails = 1;
      await new AuditCoordinator(store, chain, new FakeSigner(store, chain), { ttlSlots: 100 }).step(B);
      const restarted = new AuditCoordinator(new FileStore(`${dir}/store`), chain, new FakeSigner(store, chain), { ttlSlots: 100 });
      expect((await restarted.step(B)).action).toBe('awaiting-inclusion');
      expect(chain.calls.filter(x => x === 'submit')).toHaveLength(1);
      await expect(store.create((await store.get(B.key))!)).rejects.toThrow();
    } finally { await rm(dir, { recursive: true }); }
  });
  it('marks expired attempts only after TTL with unspent inputs, then builds a new attempt', async () => {
    const { c, chain } = setup(); chain.submitFails = 1;
    const first = await c.step(B); chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1;
    expect((await c.step(B)).record.status).toBe('EXPIRED');
    const next = await c.step(B); expect(next.action).toBe('submitted'); expect(next.record.attempts).toHaveLength(2);
    // Conflicting replacement: both attempts spend the same input, so at most one can ever be included.
    expect(next.record.attempts[1]!.inputs).toEqual(first.record.attempts[0]!.inputs);
  });
  it('refuses a replacement that does not spend the expired attempt inputs', async () => {
    const { c, chain, signer } = setup(); chain.submitFails = 1;
    const first = await c.step(B); chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1;
    await c.step(B); signer.wrongInput = true;
    await expect(c.step(B)).rejects.toThrow(/exactly the expired attempt inputs/); expect(chain.calls.filter(x => x === 'submit')).toHaveLength(1);
  });
  it('adopts an expired attempt that later appears on chain instead of submitting again', async () => {
    const { c, chain } = setup(); chain.submitFails = 1;
    const first = await c.step(B); chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1;
    expect((await c.step(B)).record.status).toBe('EXPIRED');
    const cbor = first.record.attempts[0]!.cborHex; chain.include(cbor); // e.g. resurfaced after a rollback
    const r = await c.step(B); expect(r.action).toBe('adopted-existing'); expect(r.record.attempts).toHaveLength(1);
    expect(r.record.attempts[0]!.state).toBe('included'); expect(chain.calls.filter(x => x === 'submit')).toHaveLength(1);
  });
  it('never submits when a listed on-chain anchor cannot yet be resolved', async () => {
    const { c, chain } = setup(); chain.history.push({ hash: 'listed', metadata: auditMetadata(B) });
    expect((await c.step(B)).action).toBe('existing-anchor-unresolved'); expect(chain.calls).not.toContain('submit');
  });
  it('fails closed when an absent attempt has inputs spent elsewhere', async () => {
    const { c, chain } = setup(); chain.submitFails = 1;
    const first = await c.step(B); const i = first.record.attempts[0]!.inputs[0]!; chain.spent.add(`${i.txHash}#${i.index}`);
    chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1;
    expect((await c.step(B)).record.status).toBe('FAILED');
  });
  it('detects rollback of an included anchor', async () => {
    const { c, chain } = setup(); await c.step(B); const r = await c.step(B);
    chain.blocks.set(r.record.inclusion!.blockHeight, 'other-block');
    expect((await c.step(B)).action).toBe('rollback-detected');
  });
  it('adopts a single pre-existing on-chain anchor and refuses duplicates', async () => {
    const { c, chain } = setup(); const m = auditMetadata(B);
    chain.history.push({ hash: 'existing', metadata: m }); chain.included.set('existing', { hash: 'existing', blockHash: 'b', blockHeight: 90, fee: '1', metadata: m }); chain.blocks.set(90, 'b');
    expect((await c.step(B)).action).toBe('adopted-existing'); expect(chain.submitted).toHaveLength(0);
    const d = setup(); d.chain.history.push({ hash: 'a', metadata: m }, { hash: 'b', metadata: m });
    expect((await d.c.step(B)).record.status).toBe('FAILED');
  });
  it('allows one active signer: lock file and pending-anchor guard', async () => {
    const dir = await mkdtemp(`${tmpdir()}/ts-lock-`);
    try { const release = await acquireWorkerLock(`${dir}/lock`); await expect(acquireWorkerLock(`${dir}/lock`)).rejects.toThrow(); await release(); await (await acquireWorkerLock(`${dir}/lock`))(); }
    finally { await rm(dir, { recursive: true }); }
    const { c, chain } = setup(); chain.submitFails = 1; await c.step(B);
    await expect(c.step(B2)).rejects.toThrow(/single sequential worker/);
  });
  it('rejects the wrong network and reports provider outages without state changes', async () => {
    const { c, chain, store } = setup(); chain.network = { network: 'mainnet', magic: '764824073' };
    await expect(c.step(B)).rejects.toThrow(/non-Preprod/); expect(await store.list()).toHaveLength(0);
    const o = setup(); await o.c.step(B); o.chain.outage = true;
    const r = await o.c.step(B); expect(r.unavailable).toBe(true); expect(r.record.status).toBe('SUBMITTED');
  });
  it('inspects signed transactions before journaling: metadata, outputs, fee, TTL', async () => {
    const cases: ((tx: any) => void)[] = [
      tx => { tx.metadata = { ...tx.metadata, digest: '0'.repeat(64) }; },
      tx => { tx.outputs[0].address = 'addr_test1other'; },
      tx => { tx.fee = '5000000'; tx.outputs[0].lovelace = '9995000000'; },
      tx => { tx.ttlSlot += 1; },
      tx => { tx.networkId = 1; },
      tx => { tx.outputs[0].lovelace = '9999000000'; },
    ];
    for (const tamper of cases) {
      const { c, signer, chain, store } = setup(); signer.tamper = tamper;
      await expect(c.step(B)).rejects.toThrow(); expect(chain.calls).not.toContain('submit');
      expect((await store.get(B.key))?.status).toBe('PENDING');
    }
  });
});

describe('auditor classification (local fixtures only, never submitted)', () => {
  const built = buildPayload(vector('TENDER_AWARDED'));
  const anchored = (metadata: unknown, chain = new FakeChain()) => { chain.included.set('a1', { hash: 'a1', blockHash: 'blk', blockHeight: 100, fee: '180000', metadata }); chain.blocks.set(100, 'blk'); return chain; };
  it('VERIFIED only with matching metadata, canonical inclusion and depth >= 10', async () => {
    const m = auditMetadata(built); const chain = anchored(m);
    const idx = indexAnchors([{ hash: 'a1', metadata: m }]);
    expect((await verifyEvent(built, idx, chain, 110)).verdict).toBe('VERIFIED');
    const shallow = await verifyEvent(built, idx, chain, 105); expect(shallow.verdict).toBe('PENDING_ANCHOR'); expect(shallow.cardano?.depth).toBe(5);
    chain.blocks.set(100, 'other'); expect((await verifyEvent(built, idx, chain, 120)).verdict).toBe('PENDING_ANCHOR');
  });
  it('reports PENDING_ANCHOR, MISMATCH, DUPLICATE and UNAVAILABLE distinctly', async () => {
    const m = auditMetadata(built);
    expect((await verifyEvent(built, indexAnchors([]), new FakeChain(), 200)).verdict).toBe('PENDING_ANCHOR');
    const tampered = { ...m, digest: '0'.repeat(64) };
    expect((await verifyEvent(built, indexAnchors([{ hash: 'a1', metadata: tampered }]), anchored(tampered), 200)).verdict).toBe('MISMATCH');
    expect((await verifyEvent(built, indexAnchors([{ hash: 'a1', metadata: m }, { hash: 'a2', metadata: m }]), anchored(m), 200)).verdict).toBe('DUPLICATE');
    const down = anchored(m); down.outage = true;
    expect((await verifyEvent(built, indexAnchors([{ hash: 'a1', metadata: m }]), down, 200)).verdict).toBe('UNAVAILABLE');
    const altered = buildPayload(mutate('TENDER_AWARDED', x => { x.rules.minWarranty = '1'; }));
    expect((await verifyEvent(altered, indexAnchors([{ hash: 'a1', metadata: m }]), anchored(m), 200)).verdict).toBe('MISMATCH');
  });
  it('recognises M01 feasibility anchors separately and ignores malformed metadata', () => {
    const idx = indexAnchors([{ hash: 'm01', metadata: { app: 'TenderShield', v: 1, event: 'feasibility-execution', source: 'midnight-preview', sha256: '9'.repeat(64) } }, { hash: 'junk', metadata: { app: 'x' } }]);
    expect(idx.m01).toEqual(['m01']); expect(idx.malformed).toEqual(['junk']); expect(idx.byKey.size).toBe(0);
  });
});

describe('Koios provider availability (stubbed fetch, no network)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const respond = (status: number, body: unknown = []) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
  it('reports 403, 429, 5xx and transport failures as ProviderUnavailable, never as not-found', async () => {
    for (const status of [403, 429, 500, 503]) { respond(status); await expect(new KoiosDestination().tip()).rejects.toBeInstanceOf(ProviderUnavailable); }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await expect(new KoiosDestination().transaction('a'.repeat(64))).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it('treats other HTTP errors as hard failures, and an empty answer as not included', async () => {
    respond(400); const e = await new KoiosDestination().tip().catch(x => x); expect(e).not.toBeInstanceOf(ProviderUnavailable); expect(String(e)).toMatch(/HTTP 400/);
    respond(200, []); expect(await new KoiosDestination().transaction('a'.repeat(64))).toBeNull();
  });
  it('auditor yields UNAVAILABLE (not VERIFIED or PENDING) when Koios is blocked', async () => {
    const built = buildPayload(vector('TENDER_CREATED')); const m = auditMetadata(built);
    respond(403); const v = await verifyEvent(built, indexAnchors([{ hash: 'a'.repeat(64), metadata: m }]), new KoiosDestination(), 999999);
    expect(v.verdict).toBe('UNAVAILABLE');
  });
});
