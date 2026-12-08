// Idempotent Cardano audit-anchor coordinator. Replaceable destination/signer boundaries,
// journal-before-submit, reconciliation before any resubmission, rollback/expiry handling.
// A Cardano anchor records a digest of public Midnight evidence; it never decides outcomes.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { auditMetadata, parseMetadata, type AuditMetadata } from './metadata.js';
import type { BuiltPayload } from './schema.js';
import type { AnchorRecord, Attempt, CoordinationStore, Input } from './store.js';

export const CONFIRMATION_DEPTH = 10;
export const MAX_FEE_LOVELACE = 2_000_000n;
export interface ProtocolParameters { minFeeA: number; minFeeB: number; maxTxSize: number; coinsPerUtxoSize: number }
export interface Tip { height: number; slot: number; hash: string }
export interface IncludedTx { hash: string; blockHash: string; blockHeight: number; fee: string; metadata: unknown }
/** Cardano destination provider (replaceable). Every method is read-only except submit. */
export interface Destination {
  identity(): Promise<{ network: string; magic: string }>;
  tip(): Promise<Tip>;
  parameters(): Promise<ProtocolParameters>;
  transaction(hash: string): Promise<IncludedTx | null>;
  blockHashAt(height: number): Promise<string | null>;
  /** Label-65536 metadata of transactions involving the anchoring address. */
  anchorHistory(address: string): Promise<{ hash: string; metadata: unknown }[]>;
  isUnspent(input: Input): Promise<boolean>;
  submit(cborHex: string): Promise<string>;
}
export interface InspectedTx {
  hash: string; networkId: number; fee: bigint; size: number; ttlSlot: number | undefined;
  inputs: Input[]; outputs: { address: string; lovelace: bigint; onlyLovelace: boolean }[]; metadata: unknown;
}
export interface BuiltTx { cborHex: string; inputValue: bigint }
/** Wallet boundary: builds and signs; the coordinator independently inspects the signed bytes. */
export interface Signer {
  address(): Promise<string>;
  /** `spend`: when set, the transaction must spend exactly these inputs (conflicting replacement of an expired attempt). */
  build(metadata: AuditMetadata, options: { ttlSlot: number; spend?: Input[]; parameters: ProtocolParameters }): Promise<BuiltTx>;
  inspect(cborHex: string): InspectedTx;
}
export interface StepResult { record: AnchorRecord; action: string; unavailable?: boolean }

export class AuditCoordinator {
  constructor(private readonly store: CoordinationStore, private readonly destination: Destination, private readonly signer: Signer,
    private readonly options: { depth?: number; ttlSlots?: number; rebroadcast?: boolean } = {}) {}
  private get depth() { return this.options.depth ?? CONFIRMATION_DEPTH; }

  async verifyNetwork() {
    const id = await this.destination.identity();
    assert.ok(id.network === 'preprod' && id.magic === '1', `refusing non-Preprod destination (${id.network}/${id.magic})`);
  }
  /** Advance one anchor by at most one externally visible step. Safe to call repeatedly and after restarts. */
  async step(built: BuiltPayload): Promise<StepResult> {
    try { await this.verifyNetwork(); }
    catch (error) { if (error instanceof ProviderUnavailable) { const r = await this.store.get(built.key); if (r) return { record: r, action: 'provider-unavailable', unavailable: true }; } throw error; }
    let record = await this.store.get(built.key);
    if (!record) {
      record = { key: built.key, event: built.event, contract: built.contract, sourceTx: built.tx, digest: built.digest, metadata: auditMetadata(built), status: 'PENDING', attempts: [], notes: [] };
      try { await this.store.create(record); } catch { record = await this.store.get(built.key); assert.ok(record, 'store create failed'); }
    }
    assert.equal(record.digest, built.digest, 'stored digest differs from rebuilt evidence; refusing to continue');
    try {
      switch (record.status) {
        case 'CONFIRMED': return await this.track(record);
        case 'FAILED': return { record, action: 'failed-needs-review' };
        case 'SIGNED': case 'SUBMITTED': case 'INCLUDED': return await this.reconcile(record);
        case 'PENDING': case 'EXPIRED': return await this.submitNew(record);
      }
    } catch (error) {
      if (error instanceof ProviderUnavailable) return { record, action: 'provider-unavailable', unavailable: true };
      throw error;
    }
  }

  private async submitNew(record: AnchorRecord): Promise<StepResult> {
    const address = await this.signer.address();
    // Duplicate prevention against chain history before building anything.
    const existing = (await this.destination.anchorHistory(address)).filter(a => { try { const p = parseMetadata(a.metadata); return p.kind === 'audit-v1' && p.key === record.key; } catch { return false; } });
    if (existing.length > 1) { record.status = 'FAILED'; record.notes.push(`duplicate on-chain anchors: ${existing.map(e => e.hash).join(',')}`); await this.store.put(record); return { record, action: 'duplicate-detected' }; }
    if (existing.length === 1) {
      // Any single on-chain anchor for this key (including an earlier attempt of ours) is adopted; never submit another.
      const tx = await this.destination.transaction(existing[0]!.hash);
      if (!tx) { record.notes.push(`on-chain anchor ${existing[0]!.hash} listed but not yet resolvable; not submitting`); await this.store.put(record); return { record, action: 'existing-anchor-unresolved' }; }
      const own = record.attempts.find(a => a.txHash === tx.hash); if (own) own.state = 'included';
      record.status = 'INCLUDED'; record.inclusion = { txHash: tx.hash, blockHash: tx.blockHash, blockHeight: tx.blockHeight, fee: tx.fee };
      record.notes.push(own ? `attempt ${own.n} found on chain; adopted` : 'adopted pre-existing on-chain anchor; no submission'); await this.store.put(record); return { record, action: 'adopted-existing' };
    }
    const pending = (await this.store.list()).filter(r => r.status === 'SIGNED' || r.status === 'SUBMITTED');
    assert.equal(pending.length, 0, 'another anchor is awaiting reconciliation; single sequential worker only');
    const [tip, parameters] = [await this.destination.tip(), await this.destination.parameters()];
    const ttlSlot = tip.slot + (this.options.ttlSlots ?? 900);
    // A replacement for an EXPIRED attempt spends exactly the same inputs, so at most one attempt can ever be
    // included (ledger-level conflict), even if the expired transaction resurfaces after a rollback.
    const spend = record.attempts.at(-1)?.inputs;
    const built = await this.signer.build(record.metadata, { ttlSlot, spend, parameters });
    const inspected = this.signer.inspect(built.cborHex);
    this.validate(inspected, built, record.metadata, address, parameters, ttlSlot);
    if (spend) assert.ok(isDeepStrictEqual(sortInputs(inspected.inputs), sortInputs(spend)), 'replacement attempt must spend exactly the expired attempt inputs');
    const attempt: Attempt = { n: record.attempts.length + 1, txHash: inspected.hash, cborHex: built.cborHex, ttlSlot, inputs: inspected.inputs, fee: String(inspected.fee), size: inspected.size, state: 'signed' };
    record.attempts.push(attempt); record.status = 'SIGNED';
    await this.store.put(record); // journal BEFORE submission
    try {
      const id = await this.destination.submit(built.cborHex);
      assert.equal(id, attempt.txHash, 'provider returned an unexpected transaction id');
      attempt.state = 'submitted'; record.status = 'SUBMITTED';
    } catch (error) {
      attempt.submitError = (error as Error).message.slice(0, 200); // uncertain: reconcile on the next step, never blind retry
    }
    await this.store.put(record);
    return { record, action: attempt.state === 'submitted' ? 'submitted' : 'submission-uncertain' };
  }

  /** Build, sign and inspect without journaling or submitting (preflight only). */
  async preview(built: BuiltPayload) {
    await this.verifyNetwork();
    const address = await this.signer.address();
    const [tip, parameters] = [await this.destination.tip(), await this.destination.parameters()];
    const ttlSlot = tip.slot + (this.options.ttlSlots ?? 900);
    const metadata = auditMetadata(built);
    const tx = await this.signer.build(metadata, { ttlSlot, parameters });
    const inspected = this.signer.inspect(tx.cborHex);
    this.validate(inspected, tx, metadata, address, parameters, ttlSlot);
    return { hash: inspected.hash, fee: String(inspected.fee), size: inspected.size, ttlSlot, parameters, tipHeight: tip.height };
  }

  /** Inspect the signed transaction independently of the builder. */
  validate(tx: InspectedTx, built: BuiltTx, metadata: AuditMetadata, address: string, p: ProtocolParameters, ttlSlot: number) {
    assert.equal(tx.networkId, 0, 'transaction is not for a test network');
    assert.equal(tx.ttlSlot, ttlSlot, 'transaction TTL differs from journaled TTL');
    assert.ok(tx.size <= p.maxTxSize, 'transaction exceeds maxTxSize');
    const minFee = BigInt(p.minFeeA) * BigInt(tx.size) + BigInt(p.minFeeB);
    assert.ok(tx.fee >= minFee && tx.fee <= MAX_FEE_LOVELACE, `fee ${tx.fee} outside [${minFee}, ${MAX_FEE_LOVELACE}]`);
    assert.ok(tx.outputs.length >= 1 && tx.outputs.every(o => o.address === address && o.onlyLovelace), 'outputs must return lovelace only to the anchoring wallet');
    // Babbage min-UTxO = coinsPerUtxoSize * (160 + output bytes); 100 bytes bounds an ADA-only testnet output.
    assert.ok(tx.outputs.every(o => o.lovelace >= BigInt(p.coinsPerUtxoSize) * (160n + 100n)), 'output below minimum UTxO');
    assert.equal(tx.outputs.reduce((s, o) => s + o.lovelace, tx.fee), built.inputValue, 'inputs must equal outputs plus fee');
    assert.ok(isDeepStrictEqual(normalize(tx.metadata), normalize(metadata)), 'signed metadata differs from expected anchor metadata');
  }

  private async reconcile(record: AnchorRecord): Promise<StepResult> {
    const attempt = record.attempts.at(-1); assert.ok(attempt, 'no attempt to reconcile');
    const tx = await this.destination.transaction(attempt.txHash);
    if (tx) {
      record.inclusion = { txHash: tx.hash, blockHash: tx.blockHash, blockHeight: tx.blockHeight, fee: tx.fee };
      attempt.state = 'included'; record.status = 'INCLUDED';
      await this.store.put(record);
      return this.track(record);
    }
    if (record.status === 'INCLUDED' || record.inclusion) {
      record.notes.push(`rollback: ${attempt.txHash} no longer found at recorded block`); delete record.inclusion; delete record.confirmation;
      attempt.state = 'submitted'; record.status = 'SUBMITTED'; await this.store.put(record); return { record, action: 'rollback-detected' };
    }
    const tip = await this.destination.tip();
    if (tip.slot > attempt.ttlSlot) {
      const unspent = await Promise.all(attempt.inputs.map(i => this.destination.isUnspent(i)));
      if (unspent.every(Boolean)) { attempt.state = 'expired'; record.status = 'EXPIRED'; record.notes.push(`attempt ${attempt.n} expired unincluded; inputs unspent`); await this.store.put(record); return { record, action: 'expired' }; }
      record.status = 'FAILED'; record.notes.push(`attempt ${attempt.n} absent but its inputs were spent elsewhere; manual review`); await this.store.put(record); return { record, action: 'inputs-spent-elsewhere' };
    }
    if (this.options.rebroadcast && !attempt.cborHex) return { record, action: 'rebroadcast-unavailable' }; // signed bytes not held by this store
    if (this.options.rebroadcast) {
      // Identical signed bytes only: a transaction can be included at most once, so this cannot duplicate.
      try { const id = await this.destination.submit(attempt.cborHex); assert.equal(id, attempt.txHash); attempt.state = 'submitted'; delete attempt.submitError; record.status = 'SUBMITTED'; await this.store.put(record); return { record, action: 'rebroadcast-identical' }; }
      catch (error) { attempt.submitError = (error as Error).message.slice(0, 200); await this.store.put(record); return { record, action: 'rebroadcast-uncertain' }; }
    }
    return { record, action: 'awaiting-inclusion' };
  }

  private async track(record: AnchorRecord): Promise<StepResult> {
    assert.ok(record.inclusion);
    const [canonical, tip] = [await this.destination.blockHashAt(record.inclusion.blockHeight), await this.destination.tip()];
    if (canonical !== record.inclusion.blockHash) {
      record.notes.push(`rollback: block ${record.inclusion.blockHeight} is no longer ${record.inclusion.blockHash}`);
      delete record.inclusion; delete record.confirmation;
      const attempt = record.attempts.at(-1); if (attempt) attempt.state = 'submitted';
      record.status = 'SUBMITTED'; await this.store.put(record); return { record, action: 'rollback-detected' };
    }
    const depth = tip.height - record.inclusion.blockHeight;
    record.confirmation = { depth, tipHeight: tip.height };
    record.status = depth >= this.depth ? 'CONFIRMED' : 'INCLUDED';
    await this.store.put(record);
    return { record, action: record.status === 'CONFIRMED' ? 'confirmed' : 'awaiting-depth' };
  }
}
export class ProviderUnavailable extends Error {}
const sortInputs = (inputs: Input[]) => inputs.map(i => `${i.txHash}#${i.index}`).sort();
function normalize(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [String(k), normalize(v)]));
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]));
  return value;
}
