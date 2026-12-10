/* eslint-disable @typescript-eslint/no-explicit-any -- fake transactions are deliberately mutated to prove rejection */
// M06-C Step 5A: LIVE anchoring safety (fake providers and offline throwaway-key transactions; nothing is submitted).
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { MeshTxBuilder, MeshWallet } from '@meshsdk/core';
import { CborReader, resolvePaymentKeyHash } from '@meshsdk/core-cst';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditMetadata } from './metadata.js';
import { MemoryStore, FileStore, type AnchorRecord, type Input } from './store.js';
import { inspectSigned, KoiosDestination, KOIOS_PAGE_ROWS, MeshSigner } from './koios.js';
import {
  AuditCoordinator, LiveSafetyError, ProviderUnavailable, LIVE_MAX_FEE_LOVELACE, LIVE_TOTAL_FEE_LOVELACE, liveFeeExposure, liveShapeProblems,
  type BuiltTx, type Destination, type IncludedTx, type InspectedTx, type LivePolicy, type Signer, type TxShape, type UtxoInfo,
} from './coordinator.js';
import type { BuiltPayload } from './schema.js';
import type { AuditMetadata } from './metadata.js';

// The four reviewed M06-B3 events (public evidence; the plan fixture is a byte copy of the reviewed plan).
const plan = JSON.parse(readFileSync(new URL('../../test-fixtures/m06b3-anchor-plan-reviewed.json', import.meta.url), 'utf8')) as { events: any[] };
const EVENTS: BuiltPayload[] = plan.events.map(e => ({ payload: e.payload, digest: e.digest, key: e.key, event: e.event, contract: e.contract, tx: e.midnightTx }));
const [CREATED, BID, CLOSED, AWARDED] = EVENTS as [BuiltPayload, BuiltPayload, BuiltPayload, BuiltPayload];
const ADDRESS = 'addr_test1qqfakeanchoringaddress';
const PKH = 'ab'.repeat(28);
const POLICY: LivePolicy = { anchoringAddress: ADDRESS, paymentKeyHash: PKH, keys: EVENTS.map(e => e.key), contracts: [CREATED.contract], maxFeeLovelace: LIVE_MAX_FEE_LOVELACE, totalFeeLovelace: LIVE_TOTAL_FEE_LOVELACE };
const INPUT_VALUE = 10_000_000_000n;
const hex = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('hex');
const unhex = (h: string) => JSON.parse(Buffer.from(h, 'hex').toString());

class FakeChain implements Destination {
  network = { network: 'preprod', magic: '1' }; tipHeight = 100; tipSlot = 1000; outage = false; submitFails = 0;
  included = new Map<string, IncludedTx>(); blocks = new Map<number, string>(); spent = new Set<string>(); history: { hash: string; metadata: unknown }[] = [];
  submitted: string[] = []; calls: string[] = []; utxoOverride?: (i: Input) => UtxoInfo | null;
  private check() { if (this.outage) throw new ProviderUnavailable('outage'); }
  async identity() { this.check(); return this.network; }
  async tip() { this.check(); return { height: this.tipHeight, slot: this.tipSlot, hash: 'h' }; }
  async parameters() { this.check(); return { minFeeA: 44, minFeeB: 155381, maxTxSize: 16384, coinsPerUtxoSize: 4310 }; }
  async transaction(hash: string) { this.check(); return this.included.get(hash) ?? null; }
  async blockHashAt(height: number) { this.check(); return this.blocks.get(height) ?? null; }
  async anchorHistory() { this.check(); return this.history; }
  async isUnspent(i: Input) { return !this.spent.has(`${i.txHash}#${i.index}`); }
  async utxo(i: Input): Promise<UtxoInfo | null> { this.check(); return this.utxoOverride ? this.utxoOverride(i) : { address: ADDRESS, lovelace: INPUT_VALUE, onlyLovelace: true, spent: this.spent.has(`${i.txHash}#${i.index}`) }; }
  anchor(hash: string, metadata: unknown, fee = '180000', height = 90) {
    this.history.push({ hash, metadata }); this.included.set(hash, { hash, blockHash: `b${height}`, blockHeight: height, fee, metadata }); this.blocks.set(height, `b${height}`);
  }
  async submit(cbor: string) {
    this.calls.push('submit'); this.check(); const tx = unhex(cbor);
    if (this.submitFails > 0) { this.submitFails--; throw new Error('timeout'); }
    this.submitted.push(tx.hash); this.blocks.set(this.tipHeight, `block${this.tipHeight}`);
    this.included.set(tx.hash, { hash: tx.hash, blockHash: `block${this.tipHeight}`, blockHeight: this.tipHeight, fee: tx.fee, metadata: tx.metadata });
    return tx.hash;
  }
}
const validShape = (signed: boolean): TxShape => ({
  bodyKeys: [0, 1, 2, 3, 7], witnessKeys: signed ? [0] : [], isValid: true, bodyHashMatches: true,
  auxiliary: { form: 'map', labels: ['65536'], scripts: 0, hashMatches: true }, outputExtras: 0,
  vkeys: signed ? [{ keyHash: PKH, signatureValid: true }] : [],
});
class FakeSigner implements Signer {
  n = 0; signs = 0; fee = 180_000n; signedFee?: bigint; addr = ADDRESS; skipBeforeSign = false;
  tamperUnsigned?: (tx: any) => void; tamperSigned?: (tx: any) => void; mutateAfterReturn?: (built: { cborHex: string }) => void;
  constructor(private chain: FakeChain) {}
  async address() { return this.addr; }
  async build(metadata: AuditMetadata, o: { ttlSlot: number; spend?: Input[]; beforeSign?: (u: string) => Promise<void> }): Promise<BuiltTx> {
    const input = o.spend?.[0] ?? { txHash: 'f'.repeat(63) + String(this.n % 10), index: this.n }; this.n++;
    const unsigned: any = { hash: `tx${this.n}`, fee: String(this.fee), size: 400, ttlSlot: o.ttlSlot, inputs: [input], outputs: [{ address: ADDRESS, lovelace: String(INPUT_VALUE - this.fee), onlyLovelace: true }], metadata, networkId: 0, shape: validShape(false) };
    this.tamperUnsigned?.(unsigned);
    if (!this.skipBeforeSign) await o.beforeSign?.(hex(unsigned));
    this.signs++; this.chain.calls.push('sign');
    const signed: any = { ...structuredClone(unsigned), shape: validShape(true) };
    if (this.signedFee !== undefined) { signed.fee = String(this.signedFee); signed.outputs[0].lovelace = String(INPUT_VALUE - this.signedFee); }
    this.tamperSigned?.(signed);
    const built = { cborHex: hex(signed), inputValue: INPUT_VALUE };
    return built;
  }
  inspect(cbor: string): InspectedTx { const t = unhex(cbor); return { ...t, fee: BigInt(t.fee), outputs: t.outputs.map((o: any) => ({ ...o, lovelace: BigInt(o.lovelace) })) }; }
}
function setup(options: { policy?: LivePolicy; store?: MemoryStore | FileStore; chain?: FakeChain; allowNewSubmissions?: boolean; rebroadcast?: boolean } = {}) {
  const store = options.store ?? new MemoryStore(), chain = options.chain ?? new FakeChain(), signer = new FakeSigner(chain);
  const origPut = store.put.bind(store); store.put = async r => { chain.calls.push(`put:${r.status}`); return origPut(r); };
  const c = new AuditCoordinator(store, chain, signer, { depth: 10, ttlSlots: 100, rebroadcast: options.rebroadcast ?? false, live: options.policy ?? POLICY, ...(options.allowNewSubmissions === false ? { allowNewSubmissions: false } : {}) });
  return { store, chain, signer, c };
}
const noSubmission = (chain: FakeChain) => { expect(chain.calls).not.toContain('submit'); expect(chain.calls).not.toContain('put:SIGNED'); };
const record = (built: BuiltPayload, patch: Partial<AnchorRecord>): AnchorRecord => ({ key: built.key, event: built.event, contract: built.contract, sourceTx: built.tx, digest: built.digest, metadata: auditMetadata(built), status: 'PENDING', attempts: [], notes: [], ...patch });
/** A journalled attempt whose signed (fake) bytes are consistent with its recorded id, fee, inputs and TTL. */
const attempt = (n: number, fee: string, inputs: Input[], state: 'signed' | 'submitted' | 'expired' | 'included' = 'submitted', built: BuiltPayload = CREATED) => {
  const tx = { hash: `own${n}`, fee, size: 400, ttlSlot: 1, inputs, outputs: [{ address: ADDRESS, lovelace: String(INPUT_VALUE - (/^\d+$/.test(fee) ? BigInt(fee) : 0n)), onlyLovelace: true }], metadata: auditMetadata(built), networkId: 0, shape: validShape(true) };
  return { n, txHash: `own${n}`, cborHex: hex(tx), ttlSlot: 1, inputs, fee, size: 400, state };
};
const IN = (i: number): Input => ({ txHash: 'e'.repeat(64), index: i });

describe('LIVE scope, destination and pre-check (fake providers)', () => {
  it('anchors the four reviewed events with journal-before-submit when no anchor exists', async () => {
    const { c, chain } = setup();
    expect(await c.livePrecheck(EVENTS)).toEqual({ existing: [], committedFeeLovelace: 0n });
    for (const e of EVENTS) { const r = await c.step(e); expect(r.action).toBe('submitted'); await c.step(e); }
    expect(chain.submitted).toHaveLength(4);
    for (let i = 0; i < 4; i++) expect(chain.calls.indexOf('put:SIGNED')).toBeLessThan(chain.calls.indexOf('submit'));
  });
  it('refuses to build anything before the pre-check, and refuses events outside the reviewed plan without a journal record', async () => {
    const { c, chain, store } = setup();
    await expect(c.step(CREATED)).rejects.toThrow(/pre-check has not run/); noSubmission(chain); expect(chain.calls).not.toContain('sign');
    const narrow = setup({ policy: { ...POLICY, keys: [CREATED.key] } });
    await expect(narrow.c.step(BID)).rejects.toBeInstanceOf(LiveSafetyError); expect(await narrow.store.get(BID.key)).toBeNull();
    expect((await store.list()).map(r => r.status)).toEqual(['PENDING']);
  });
  it('refuses a plan whose keys or contracts differ from the approved scope', async () => {
    await expect(setup().c.livePrecheck(EVENTS.slice(0, 3))).rejects.toThrow(/plan keys differ/);
    await expect(setup({ policy: { ...POLICY, contracts: ['0'.repeat(64)] } }).c.livePrecheck(EVENTS)).rejects.toThrow(/outside the approved LIVE scope/);
  });
  it('rejects a non-Preprod destination, a different wallet and limits above the approved values', async () => {
    const a = setup(); a.chain.network = { network: 'mainnet', magic: '764824073' };
    await expect(a.c.livePrecheck(EVENTS)).rejects.toThrow(/non-Preprod/);
    const b = setup(); b.signer.addr = 'addr_test1qqotherwallet';
    await expect(b.c.livePrecheck(EVENTS)).rejects.toThrow(/wallet address differs/);
    expect(() => setup({ policy: { ...POLICY, maxFeeLovelace: 250_001n } })).toThrow(/per-anchor fee limit/);
    expect(() => setup({ policy: { ...POLICY, totalFeeLovelace: 1_000_001n } })).toThrow(/total fee limit/);
    expect(() => setup({ policy: { ...POLICY, anchoringAddress: 'addr1qmainnet' } })).toThrow(/test-network/);
  });
  it('adopts one matching canonical anchor without submitting a duplicate', async () => {
    const { c, chain } = setup(); chain.anchor('existing', auditMetadata(CREATED));
    expect((await c.livePrecheck(EVENTS)).existing).toEqual([CREATED.key]);
    const r = await c.step(CREATED); expect(r.action).toBe('adopted-existing'); expect(chain.submitted).toHaveLength(0);
  });
  it('refuses conflicting, duplicate, unexpected, malformed, unresolved and non-canonical anchors', async () => {
    const cases: [string, (chain: FakeChain) => void, RegExp][] = [
      ['conflicting', ch => ch.anchor('x', { ...auditMetadata(CREATED), digest: '0'.repeat(64) }), /conflicting/],
      ['duplicate', ch => { ch.anchor('x', auditMetadata(CREATED)); ch.anchor('y', auditMetadata(CREATED), '180000', 91); }, /duplicate/],
      ['unexpected key for the contract', ch => ch.anchor('x', { ...auditMetadata(CREATED), tx: '1'.repeat(64) }), /unexpected on-chain anchor key/],
      ['malformed', ch => ch.history.push({ hash: 'junk', metadata: { app: 'x' } }), /malformed/],
      ['unresolved', ch => ch.history.push({ hash: 'listed', metadata: auditMetadata(CREATED) }), /not resolvable/],
      ['non-canonical', ch => { ch.anchor('x', auditMetadata(CREATED)); ch.blocks.set(90, 'other'); }, /canonical/],
    ];
    for (const [name, arrange, reason] of cases) {
      const { c, chain, store } = setup(); arrange(chain);
      await expect(c.livePrecheck(EVENTS), name).rejects.toThrow(reason);
      await expect(c.step(CREATED), name).rejects.toThrow(/pre-check has not run/);
      noSubmission(chain); expect((await store.list()).every(r => r.attempts.length === 0)).toBe(true);
    }
  });
  it('keeps a provider outage distinct from anchor absence and never submits during one', async () => {
    const { c, chain, store } = setup(); chain.outage = true;
    await expect(c.livePrecheck(EVENTS)).rejects.toBeInstanceOf(ProviderUnavailable);
    expect(await store.list()).toHaveLength(0); noSubmission(chain);
  });
  it('refuses journal records outside the plan or differing from it', async () => {
    const other = { ...record(CREATED, {}), key: '9'.repeat(64) };
    const a = setup(); await a.store.create(other); await expect(a.c.livePrecheck(EVENTS)).rejects.toThrow(/unexpected key/);
    const b = setup(); await b.store.create(record(CREATED, { digest: '0'.repeat(64) })); await expect(b.c.livePrecheck(EVENTS)).rejects.toThrow(/differs from the reviewed plan/);
  });
  it('never builds a new attempt in LIVE track mode', async () => {
    const { c, chain, store } = setup({ allowNewSubmissions: false });
    await store.create(record(CREATED, { status: 'EXPIRED', attempts: [attempt(1, '180000', [IN(0)], 'expired')] }));
    expect((await c.step(CREATED)).action).toBe('new-submission-not-permitted'); expect(chain.calls).not.toContain('sign'); noSubmission(chain);
  });
});

describe('LIVE transaction shape (fake signer; refused before journal and submission)', () => {
  const signedCases: [string, (tx: any) => void, RegExp][] = [
    ['changed metadata payload', tx => { tx.metadata = { ...tx.metadata, digest: '0'.repeat(64) }; }, /metadata differs|signed metadata differs/],
    ['additional metadata label', tx => { tx.shape.auxiliary.labels = ['674', '65536']; }, /labels must be exactly 65536/],
    ['unexpected recipient', tx => { tx.outputs.push({ address: 'addr_test1qqother', lovelace: '1000000', onlyLovelace: true }); tx.outputs[0].lovelace = String(BigInt(tx.outputs[0].lovelace) - 1000000n); }, /recipient|outputs must return/],
    ['native asset', tx => { tx.outputs[0].onlyLovelace = false; }, /native assets|outputs must return/],
    ['minting', tx => { tx.shape.bodyKeys.push(9); }, /mint/],
    ['withdrawal', tx => { tx.shape.bodyKeys.push(5); }, /withdrawals/],
    ['certificate', tx => { tx.shape.bodyKeys.push(4); }, /certificates/],
    ['collateral', tx => { tx.shape.bodyKeys.push(13, 16, 17); }, /collateral inputs, collateral return, total collateral/],
    ['reference input', tx => { tx.shape.bodyKeys.push(18); }, /reference inputs/],
    ['required signer', tx => { tx.shape.bodyKeys.push(14); }, /required signers/],
    ['governance', tx => { tx.shape.bodyKeys.push(19, 20, 21, 22); }, /voting procedures, proposal procedures, treasury value, donation/],
    ['unsupported field', tx => { tx.shape.bodyKeys.push(99); }, /field 99/],
    ['script witness', tx => { tx.shape.witnessKeys = [0, 1]; }, /witness types/],
    ['redeemers', tx => { tx.shape.witnessKeys = [0, 5]; }, /witness types/],
    ['auxiliary scripts', tx => { tx.shape.auxiliary.scripts = 1; }, /carries scripts/],
    ['auxiliary hash', tx => { tx.shape.auxiliary.hashMatches = false; }, /auxiliary data hash/],
    ['unexpected signer', tx => { tx.shape.vkeys = [{ keyHash: 'cd'.repeat(28), signatureValid: true }]; }, /payment key/],
    ['additional witness', tx => { tx.shape.vkeys.push({ keyHash: 'cd'.repeat(28), signatureValid: true }); }, /exactly one wallet witness/],
    ['invalid signature', tx => { tx.shape.vkeys[0].signatureValid = false; }, /signature is invalid/],
    ['two inputs', tx => { tx.inputs.push(IN(7)); }, /exactly one wallet input/],
    ['no shape', tx => { delete tx.shape; }, /could not be decoded/],
  ];
  for (const [name, tamper, reason] of signedCases) it(`refuses ${name}`, async () => {
    const { c, chain, store, signer } = setup(); await c.livePrecheck(EVENTS); signer.tamperSigned = tamper;
    await expect(c.step(CREATED)).rejects.toThrow(reason);
    noSubmission(chain); expect((await store.get(CREATED.key))?.status).toBe('PENDING');
  });
  it('checks the unsigned transaction before signing: nothing is signed when it is refused', async () => {
    const { c, chain, signer } = setup(); await c.livePrecheck(EVENTS); signer.tamperUnsigned = tx => { tx.shape.bodyKeys.push(9); };
    await expect(c.step(CREATED)).rejects.toThrow(/unsigned transaction rejected: unexpected body fields: mint/);
    expect(signer.signs).toBe(0); noSubmission(chain);
  });
  it('refuses a signer that skips the pre-signing checks', async () => {
    const { c, chain, signer } = setup(); await c.livePrecheck(EVENTS); signer.skipBeforeSign = true;
    await expect(c.step(CREATED)).rejects.toThrow(/did not run the pre-signing checks/); noSubmission(chain);
  });
  it('refuses inputs not controlled by the wallet, spent, carrying assets, unknown or not balancing', async () => {
    const cases: [string, (i: Input) => UtxoInfo | null, RegExp][] = [
      ['foreign input', () => ({ address: 'addr_test1qqother', lovelace: INPUT_VALUE, onlyLovelace: true, spent: false }), /not controlled/],
      ['spent input', () => ({ address: ADDRESS, lovelace: INPUT_VALUE, onlyLovelace: true, spent: true }), /already spent/],
      ['asset input', () => ({ address: ADDRESS, lovelace: INPUT_VALUE, onlyLovelace: false, spent: false }), /native assets/],
      ['unknown input', () => null, /unknown to the provider/],
      ['value mismatch', () => ({ address: ADDRESS, lovelace: INPUT_VALUE + 1n, onlyLovelace: true, spent: false }), /does not balance/],
    ];
    for (const [name, info, reason] of cases) {
      const { c, chain } = setup(); await c.livePrecheck(EVENTS); chain.utxoOverride = info;
      await expect(c.step(CREATED), name).rejects.toThrow(reason); noSubmission(chain);
    }
  });
  it('refuses a TTL beyond the LIVE bound', async () => {
    const chain = new FakeChain(), store = new MemoryStore(), signer = new FakeSigner(chain);
    const c = new AuditCoordinator(store, chain, signer, { ttlSlots: 5000, live: POLICY }); await c.livePrecheck(EVENTS);
    await expect(c.step(CREATED)).rejects.toThrow(/TTL is not valid/); noSubmission(chain);
  });
  it('journals and submits exactly the bytes that were validated, even if the builder object changes afterwards', async () => {
    const chain = new FakeChain(), store = new MemoryStore();
    const signer = new FakeSigner(chain);
    const original = signer.build.bind(signer);
    signer.build = async (m, o) => {
      const built = await original(m, o); let reads = 0; const first = built.cborHex;
      const other = hex({ ...unhex(first), hash: 'swapped' });
      return { inputValue: built.inputValue, get cborHex() { reads++; return reads === 1 ? first : other; } };
    };
    const c = new AuditCoordinator(store, chain, signer, { ttlSlots: 100, live: POLICY }); await c.livePrecheck(EVENTS);
    const r = await c.step(CREATED);
    expect(r.action).toBe('submitted'); expect(chain.submitted).toEqual([r.record.attempts[0]!.txHash]); expect(chain.submitted[0]).not.toBe('swapped');
    expect(unhex(r.record.attempts[0]!.cborHex).hash).toBe(chain.submitted[0]);
  });
});

describe('LIVE fee limits and exposure accounting', () => {
  it('accepts exactly 250,000 lovelace and refuses 250,001 before signing, journalling or submitting', async () => {
    const ok = setup(); await ok.c.livePrecheck(EVENTS); ok.signer.fee = 250_000n;
    expect((await ok.c.step(CREATED)).action).toBe('submitted');
    const over = setup(); await over.c.livePrecheck(EVENTS); over.signer.fee = 250_001n;
    await expect(over.c.step(CREATED)).rejects.toThrow(/per-anchor limit/); expect(over.signer.signs).toBe(0); noSubmission(over.chain);
  });
  it('refuses a signed fee above the limit even when the unsigned fee was acceptable', async () => {
    const { c, chain, signer } = setup(); await c.livePrecheck(EVENTS); signer.signedFee = 250_001n;
    await expect(c.step(CREATED)).rejects.toThrow(/outside \[.*250000\]|per-anchor limit/); noSubmission(chain);
  });
  it('accepts exactly 1,000,000 lovelace across the four anchors', async () => {
    const { c, chain, signer } = setup(); await c.livePrecheck(EVENTS); signer.fee = 250_000n;
    for (const e of EVENTS) { expect((await c.step(e)).action).toBe('submitted'); await c.step(e); }
    expect(chain.submitted).toHaveLength(4);
  });
  it('refuses a new attempt that would take the total above 1,000,000 lovelace (adopted anchor counted once)', async () => {
    const { c, chain, signer, store } = setup();
    // CREATED: own expired attempt (1 lovelace) plus an adopted external anchor (250,000) => 250,001.
    chain.anchor('ext', auditMetadata(CREATED), '250000');
    await store.create(record(CREATED, { status: 'INCLUDED', attempts: [attempt(1, '1', [IN(0)], 'expired')], inclusion: { txHash: 'ext', blockHash: 'b90', blockHeight: 90, fee: '250000' } }));
    expect((await c.livePrecheck(EVENTS)).committedFeeLovelace).toBe(250_001n);
    signer.fee = 250_000n;
    for (const e of [BID, CLOSED]) { expect((await c.step(e)).action).toBe('submitted'); await c.step(e); }
    await expect(c.step(AWARDED)).rejects.toThrow(/would exceed the LIVE total 1000000/);
    expect(chain.submitted).toHaveLength(2); expect((await store.get(AWARDED.key))?.attempts).toHaveLength(0);
  });
  it('keeps cumulative accounting across a restart (durable journal; the allowance is not reset)', async () => {
    const dir = await mkdtemp(`${tmpdir()}/ts-live-`);
    try {
      const chain = new FakeChain();
      const first = setup({ store: new FileStore(`${dir}/store`), chain }); await (first.store as FileStore).init();
      await first.c.livePrecheck(EVENTS); first.signer.fee = 250_000n;
      for (const e of [CREATED, BID]) { await first.c.step(e); await first.c.step(e); }
      chain.submitFails = 1; await first.c.step(CLOSED); // uncertain: journalled, never free
      const restarted = setup({ store: new FileStore(`${dir}/store`), chain });
      expect((await restarted.c.livePrecheck(EVENTS)).committedFeeLovelace).toBe(750_000n);
      restarted.signer.fee = 250_000n;
      const r = await restarted.c.step(CLOSED); expect(r.action).toBe('awaiting-inclusion'); // reconciled, never resubmitted
      expect(chain.calls.filter(x => x === 'submit')).toHaveLength(3);
    } finally { await rm(dir, { recursive: true }); }
  });
  it('counts uncertain attempts, and same-input replacements once at the highest fee', async () => {
    const { c, chain, signer, store } = setup(); await c.livePrecheck(EVENTS);
    chain.submitFails = 1; signer.fee = 200_000n;
    const first = await c.step(CREATED); expect(first.action).toBe('submission-uncertain');
    expect(liveFeeExposure(await store.list(), POLICY, new Map())).toBe(200_000n);
    chain.tipSlot = first.record.attempts[0]!.ttlSlot + 1; expect((await c.step(CREATED)).record.status).toBe('EXPIRED');
    signer.fee = 240_000n; const next = await c.step(CREATED);
    expect(next.action).toBe('submitted'); expect(next.record.attempts[1]!.inputs).toEqual(next.record.attempts[0]!.inputs);
    expect(liveFeeExposure(await store.list(), POLICY, new Map())).toBe(240_000n);
  });
  it('refuses when fee exposure cannot be determined', () => {
    const undetermined: AnchorRecord[][] = [
      [record(CREATED, { status: 'EXPIRED', attempts: [attempt(1, '1000', [IN(0)], 'expired'), attempt(2, '1000', [IN(1)])] })],
      [record(CREATED, { status: 'FAILED', attempts: [attempt(1, '1000', [IN(0)])] })],
      [record(CREATED, { status: 'SIGNED', attempts: [attempt(1, 'abc', [IN(0)], 'signed')] })],
      [record(CREATED, { status: 'SIGNED', attempts: [attempt(1, '1000', [], 'signed')] })],
    ];
    for (const records of undetermined) expect(() => liveFeeExposure(records, POLICY, new Map())).toThrow(LiveSafetyError);
    expect(liveFeeExposure([record(CREATED, { status: 'SIGNED', attempts: [attempt(1, '1000', [IN(0)], 'signed')] })], POLICY, new Map([[CREATED.key, { hash: 'ext', fee: 5n }]]))).toBe(1005n);
  });
  it('refuses the pre-check when the journal already makes the exposure undetermined', async () => {
    const { c, store, chain } = setup(); await store.create(record(CREATED, { status: 'FAILED' }));
    await expect(c.livePrecheck(EVENTS)).rejects.toThrow(/cannot be determined/); noSubmission(chain);
  });
});

// ---------- the real decoder on offline transactions signed with a throwaway in-memory key ----------
describe('independent decoder (offline throwaway key; never submitted)', () => {
  const params = { minFeeA: 44, minFeeB: 155381, maxTxSize: 16384, coinsPerUtxoSize: 4310, priceMem: 0.0577, priceStep: 0.0000721, collateralPercent: 150, maxCollateralInputs: 3, keyDeposit: 2000000, poolDeposit: 500000000, maxValSize: 5000, maxBlockSize: 90112, maxBlockHeaderSize: 1100, maxTxExMem: '14000000', maxTxExSteps: '10000000000', maxBlockExMem: '62000000', maxBlockExSteps: '20000000000', minPoolCost: '170000000', epoch: 0, decentralisation: 0, coinsPerUtxoSizeExt: 4310, minFeeRefScriptCostPerByte: 15 };
  const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } });
  const other = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } });
  let address = '', pkh = '', reward = '';
  let valid: { unsigned: string; signed: string };
  const metadata = auditMetadata(CREATED);
  const lovelace = [{ unit: 'lovelace', quantity: '10000000000' }];
  const fetcherFor = (amount: { unit: string; quantity: string }[]) => ({ fetchUTxOs: async (h: string) => [0, 1, 2].map(i => ({ input: { txHash: h, outputIndex: i }, output: { address, amount } })), fetchProtocolParameters: async () => params });
  const build = async (extra: (b: MeshTxBuilder) => MeshTxBuilder = b => b, amount = lovelace, signer = wallet) => {
    const b = new MeshTxBuilder({ params: params as never, fetcher: fetcherFor(amount) as never }).txIn('a'.repeat(64), 0, amount, address).changeAddress(address).metadataValue(65536, { ...metadata }).invalidHereafter(1000);
    const unsigned = await extra(b).complete();
    return { unsigned, signed: await signer.signTx(unsigned) };
  };
  const problems = (cbor: string, signed = true) => liveShapeProblems(inspectSigned(cbor), { metadata, address, paymentKeyHash: pkh, signed });
  const hexOf = (b: Uint8Array) => Buffer.from(b).toString('hex');
  /** Adds one raw field to the body (or witness set) map of a signed transaction: proves the allow-list, not the builder. */
  const inject = (signed: string, where: 'body' | 'witness', keyHex: string, valueHex: string) => {
    const r = new CborReader(signed as never); r.readStartArray();
    let body = hexOf(r.readEncodedValue()), witness = hexOf(r.readEncodedValue()); r.readBoolean(); const aux = hexOf(r.readEncodedValue());
    const add = (map: string) => { const n = parseInt(map.slice(0, 2), 16); expect(n >= 0xa1 && n < 0xb7).toBe(true); return (n + 1).toString(16) + map.slice(2) + keyHex + valueHex; };
    if (where === 'body') body = add(body); else witness = add(witness);
    return `84${body}${witness}f5${aux}`;
  };
  beforeAll(async () => {
    await wallet.init(); await other.init();
    address = await wallet.getChangeAddress(); pkh = resolvePaymentKeyHash(address); reward = (await wallet.getRewardAddresses())[0]!;
    valid = await build();
  });

  it('production MeshSigner runs the LIVE pre-signing check before signTx, and the LIVE coordinator validates its real output', async () => {
    // Throwaway wallet in a private temporary directory (never the operator wallet); the Mesh provider is an offline fake.
    const dir = await mkdtemp(`${tmpdir()}/ts-signer-`);
    const signSpy = vi.spyOn(MeshWallet.prototype, 'signTx');
    try {
      const words = MeshWallet.brew() as string[], throwaway = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words } }); await throwaway.init();
      const own = await throwaway.getChangeAddress();
      await writeFile(`${dir}/wallet.json`, JSON.stringify({ network: 'preprod', words }), { mode: 0o600 });
      await writeFile(`${dir}/public.json`, JSON.stringify({ address: own }), { mode: 0o600 });
      const utxo = { input: { txHash: 'c'.repeat(64), outputIndex: 0 }, output: { address: own, amount: lovelace } };
      const destination = new KoiosDestination();
      Object.defineProperty(destination, 'mesh', { value: { fetchAddressUTxOs: async () => [utxo], fetchUTxOs: async () => [utxo], fetchProtocolParameters: async () => params } });
      const signer = new MeshSigner(dir, destination);
      // A pre-signing refusal means signTx is never called.
      await expect(signer.build(metadata, { ttlSlot: 1100, parameters: params as never, beforeSign: async () => { throw new LiveSafetyError('refused before signing'); } })).rejects.toThrow('refused before signing');
      expect(signSpy).not.toHaveBeenCalled();
      // The hook receives the unsigned bytes before signing.
      let seenUnsigned = '';
      const built = await signer.build(metadata, { ttlSlot: 1100, parameters: params as never, beforeSign: async u => { expect(signSpy).not.toHaveBeenCalled(); seenUnsigned = u; } });
      expect(signSpy).toHaveBeenCalledTimes(1);
      expect(inspectSigned(seenUnsigned).hash).toBe(inspectSigned(built.cborHex).hash);
      // Full LIVE prepare path with the production signer and decoder (preview: nothing journalled or submitted).
      const chain = new FakeChain(); chain.utxoOverride = () => ({ address: own, lovelace: 10_000_000_000n, onlyLovelace: true, spent: false });
      const store = new MemoryStore();
      const c = new AuditCoordinator(store, chain, signer, { depth: 10, ttlSlots: 100, live: { ...POLICY, anchoringAddress: own, paymentKeyHash: resolvePaymentKeyHash(own) } });
      await c.livePrecheck(EVENTS);
      const preview = await c.preview(CREATED);
      expect(BigInt(preview.fee)).toBeGreaterThan(150_000n); expect(BigInt(preview.fee)).toBeLessThanOrEqual(LIVE_MAX_FEE_LOVELACE);
      expect(chain.calls).not.toContain('submit'); expect(await store.list()).toEqual([]);
      // The same production path refuses a wallet that is not the approved anchoring address.
      const wrong = new AuditCoordinator(new MemoryStore(), chain, signer, { depth: 10, ttlSlots: 100, live: { ...POLICY, anchoringAddress: address, paymentKeyHash: pkh } });
      await expect(wrong.livePrecheck(EVENTS)).rejects.toThrow(/approved anchoring address/);
    } finally { signSpy.mockRestore(); await rm(dir, { recursive: true, force: true }); }
  });
  it('accepts a well-formed anchor: unsigned before signing, signed after', () => {
    expect(problems(valid.unsigned, false)).toEqual([]);
    expect(problems(valid.signed)).toEqual([]);
    expect(inspectSigned(valid.signed).shape).toMatchObject({ bodyKeys: [0, 1, 2, 3, 7], witnessKeys: [0], auxiliary: { form: 'map', labels: ['65536'], hashMatches: true }, vkeys: [{ keyHash: pkh, signatureValid: true }] });
  });
  it('rejects builder-produced extra effects', async () => {
    const cases: [string, (b: MeshTxBuilder) => MeshTxBuilder, RegExp][] = [
      ['metadata label 674', b => b.metadataValue(674, { msg: ['x'] }), /labels must be exactly 65536/],
      ['unexpected recipient', b => b.txOut('addr_test1qqzlthf4lw3vj8ayp7ve5u4vz7njpe58gh4k4cvynv4jgp5akax8r3dsrad265ccxy6242u0u0fhukvk8ucs7z0vauqq7n0fjp', [{ unit: 'lovelace', quantity: '2000000' }]), /unexpected recipient/],
      ['withdrawal', b => b.withdrawal(reward, '0'), /withdrawals/],
      ['certificate', b => b.registerStakeCertificate(reward), /certificates/],
      ['collateral', b => b.txInCollateral('c'.repeat(64), 1, lovelace, address), /collateral inputs/],
      ['reference input', b => b.readOnlyTxInReference('d'.repeat(64), 2), /reference inputs/],
      ['required signer', b => b.requiredSignerHash(pkh), /required signers/],
      ['validity start', b => b.invalidBefore(10), /validity start/],
    ];
    for (const [name, extra, reason] of cases) expect(problems((await build(extra)).signed).join('; '), name).toMatch(reason);
  });
  it('rejects a native asset carried to the change output', async () => {
    const withAsset = [...lovelace, { unit: 'ab'.repeat(28) + '74657374', quantity: '5' }];
    expect(problems((await build(b => b, withAsset)).signed).join('; ')).toMatch(/native assets/);
  });
  it('rejects raw mint, governance, unsupported and script-witness fields (and the broken signature after any body change)', () => {
    const cases: [string, 'body' | 'witness', string, string, RegExp][] = [
      ['mint', 'body', '09', 'a1581c' + 'ab'.repeat(28) + 'a1447465737401', /mint/],
      ['voting', 'body', '13', 'a0', /voting procedures/],
      ['proposals', 'body', '14', '80', /proposal procedures/],
      ['treasury', 'body', '15', '01', /treasury value/],
      ['donation', 'body', '16', '01', /donation/],
      ['unknown field', 'body', '1863', '01', /field 99/],
      ['native script witness', 'witness', '01', '81' + '8200581c' + 'ab'.repeat(28), /witness types/],
      ['redeemers', 'witness', '05', '80', /witness types/],
    ];
    for (const [name, where, k, v, reason] of cases) {
      const found = problems(inject(valid.signed, where, k, v)).join('; ');
      expect(found, name).toMatch(reason);
      if (where === 'body') expect(found, name).toMatch(/signature is invalid/);
    }
  });
  it('rejects a witness from a different key and changed metadata', async () => {
    expect(problems((await build(b => b, lovelace, other)).signed).join('; ')).toMatch(/not the anchoring wallet payment key/);
    expect(liveShapeProblems(inspectSigned(valid.signed), { metadata: { ...metadata, digest: '0'.repeat(64) }, address, paymentKeyHash: pkh, signed: true }).join('; ')).toMatch(/metadata differs/);
  });
});

describe('LIVE recovery paths (Step 5B): recovered signed attempts stay bound to their validated identity', () => {
  /** One uncertain submission of CREATED: journalled SIGNED, never acknowledged, not on chain. */
  async function uncertain(options: { allowNewSubmissions?: boolean; rebroadcast?: boolean } = {}) {
    const chain = new FakeChain(), store = new MemoryStore();
    const first = setup({ chain, store }); await first.c.livePrecheck(EVENTS);
    chain.submitFails = 1; expect((await first.c.step(CREATED)).action).toBe('submission-uncertain');
    const again = setup({ chain, store, ...options });
    return { chain, store, c: again.c, journalled: (await store.get(CREATED.key))!.attempts[0]! };
  }
  it('LIVE run rebroadcasts only the identical journalled bytes after re-validating them', async () => {
    const { chain, c, journalled } = await uncertain({ rebroadcast: true });
    await c.livePrecheck(EVENTS);
    const submitsBefore = chain.calls.filter(x => x === 'submit').length;
    expect((await c.step(CREATED)).action).toBe('rebroadcast-identical');
    expect(chain.calls.filter(x => x === 'submit').length).toBe(submitsBefore + 1);
    expect(chain.submitted).toEqual([journalled.txHash]);
  });
  it('LIVE rebroadcast without the pre-check is refused', async () => {
    const { chain, c } = await uncertain({ rebroadcast: true });
    const before = chain.calls.length;
    await expect(c.step(CREATED)).rejects.toThrow(/pre-check has not run/);
    expect(chain.calls.slice(before)).not.toContain('submit');
  });
  it('LIVE track never rebroadcasts or builds, even with --rebroadcast; it only reconciles', async () => {
    const { chain, c } = await uncertain({ allowNewSubmissions: false, rebroadcast: true });
    const before = chain.calls.length;
    expect((await c.step(CREATED)).action).toBe('rebroadcast-not-permitted');
    expect(chain.calls.slice(before)).not.toContain('submit'); expect(chain.calls.slice(before)).not.toContain('sign');
  });
  for (const [name, tamper, reason] of [
    ['a different transaction id', (a: any) => { a.txHash = 'other'; }, /transaction id differs/],
    ['a different fee', (a: any) => { a.fee = '1'; }, /fee differs/],
    ['different inputs', (a: any) => { a.inputs = [IN(7)]; }, /inputs differ/],
    ['a different TTL', (a: any) => { a.ttlSlot += 1; }, /TTL differs/],
    ['bytes with changed metadata', (a: any) => { const t = unhex(a.cborHex); t.metadata = auditMetadata(BID); a.cborHex = hex(t); }, /metadata/],
    ['bytes with a foreign witness', (a: any) => { const t = unhex(a.cborHex); t.shape.vkeys = [{ keyHash: '0c'.repeat(28), signatureValid: true }]; a.cborHex = hex(t); }, /witness/],
    ['bytes with a fee above the LIVE limit', (a: any) => { const t = unhex(a.cborHex); t.fee = '250001'; t.outputs[0].lovelace = String(INPUT_VALUE - 250_001n); a.cborHex = hex(t); a.fee = '250001'; }, /per-anchor limit/],
    ['undecodable bytes', (a: any) => { a.cborHex = 'zz'; }, /missing or malformed/],
  ] as [string, (a: any) => void, RegExp][]) {
    it(`refuses a recovered attempt with ${name} (pre-check and rebroadcast)`, async () => {
      const { chain, store } = await uncertain();
      const r = (await store.get(CREATED.key))!; tamper(r.attempts[0]); await store.put(r);
      const before = chain.calls.length;
      await expect(setup({ chain, store }).c.livePrecheck(EVENTS)).rejects.toThrow(reason);
      // A coordinator that passed its pre-check earlier still re-validates the bytes before a rebroadcast.
      const late = setup({ chain, store, rebroadcast: true }); (late.c as any).prechecked = true;
      await expect(late.c.step(CREATED)).rejects.toThrow(reason);
      expect(chain.calls.slice(before)).not.toContain('submit');
    });
  }
  it('reconciles an included attempt read-only, without requiring its (now spent) input to be unspent', async () => {
    const chain = new FakeChain(), store = new MemoryStore(), { c } = setup({ chain, store });
    await c.livePrecheck(EVENTS); expect((await c.step(CREATED)).action).toBe('submitted');
    const a = (await store.get(CREATED.key))!.attempts[0]!; chain.spent.add(`${a.inputs[0]!.txHash}#${a.inputs[0]!.index}`);
    const r = await setup({ chain, store, allowNewSubmissions: false }).c.step(CREATED);
    expect(r.record.status).toBe('INCLUDED'); expect(chain.submitted).toHaveLength(1);
  });
  it('refuses journal metadata that differs from the reviewed plan', async () => {
    const { c, store } = setup();
    await store.create(record(CREATED, { metadata: auditMetadata(BID) }));
    await expect(c.livePrecheck(EVENTS)).rejects.toThrow(/metadata differs/);
  });
});

describe('anchor discovery completeness (KoiosDestination.anchorHistory; fetch stubbed, no network)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const h = (i: number) => i.toString(16).padStart(64, '0');
  const anchorMeta = { '65536': auditMetadata(CREATED) };
  /** Stub Koios: address_txs returns `count` rows (with an optional Content-Range); tx_metadata omits `omit`. */
  function koios(count: number, options: { range?: string | null; omit?: number[]; info?: boolean; status?: number; extra?: boolean } = {}) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      const path = url.split('/').at(-1)!; calls.push(path);
      if (options.status) return new Response('{}', { status: options.status });
      if (path === 'address_txs') {
        const range = options.range === undefined ? (count ? `0-${count - 1}/*` : '*/*') : options.range;
        return new Response(JSON.stringify(Array.from({ length: count }, (_, i) => ({ tx_hash: h(i) }))), { headers: range === null ? {} : { 'content-range': range } });
      }
      const requested: string[] = JSON.parse(init.body)._tx_hashes;
      if (path === 'tx_metadata') {
        const rows = requested.filter(x => !(options.omit ?? []).includes(parseInt(x, 16))).map(x => ({ tx_hash: x, metadata: parseInt(x, 16) === 1 ? anchorMeta : null }));
        if (options.extra) rows.push({ tx_hash: h(99999), metadata: null });
        return new Response(JSON.stringify(rows));
      }
      if (path === 'tx_info') return new Response(JSON.stringify(options.info === false ? [] : requested.map(x => ({ tx_hash: x, metadata: parseInt(x, 16) === 1 ? anchorMeta : null }))));
      throw new Error(`unexpected Koios path ${path}`);
    });
    return calls;
  }
  it('returns the anchors of a complete history (rows below the page limit, consistent Content-Range)', async () => {
    koios(3); expect(await new KoiosDestination().anchorHistory(ADDRESS)).toEqual([{ hash: h(1), metadata: auditMetadata(CREATED) }]);
    koios(0); expect(await new KoiosDestination().anchorHistory(ADDRESS)).toEqual([]);
    koios(3, { range: null }); expect(await new KoiosDestination().anchorHistory(ADDRESS)).toHaveLength(1);
    koios(3, { range: '0-2/3' }); expect(await new KoiosDestination().anchorHistory(ADDRESS)).toHaveLength(1);
  });
  it('fails closed on a saturated or truncated history instead of reporting absence', async () => {
    koios(KOIOS_PAGE_ROWS); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/completeness not established .*page limit/);
    koios(3, { range: '0-2/1500' }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/reports 1500 rows/);
    koios(3, { range: '1000-1002/*' }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/not the first page/);
    koios(3, { range: '0-9/*' }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/differs from the rows/);
    koios(3, { range: 'rows 0-2' }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/malformed Content-Range/);
    koios(KOIOS_PAGE_ROWS - 1, { range: `0-${KOIOS_PAGE_ROWS - 2}/${KOIOS_PAGE_ROWS + 1}` }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(ProviderUnavailable);
  });
  it('looks up a transaction missing from tx_metadata with tx_info, and refuses when neither returns it', async () => {
    const calls = koios(3, { omit: [1] }); expect(await new KoiosDestination().anchorHistory(ADDRESS)).toEqual([{ hash: h(1), metadata: auditMetadata(CREATED) }]); expect(calls).toContain('tx_info');
    koios(3, { omit: [1], info: false }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/not available for every listed transaction/);
    koios(3, { extra: true }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(/unexpected or repeated/);
  });
  it('reports provider failure as unavailability, never as absence (403, 429, 5xx)', async () => {
    for (const status of [403, 429, 503]) { koios(3, { status }); await expect(new KoiosDestination().anchorHistory(ADDRESS)).rejects.toThrow(ProviderUnavailable); }
  });
});
