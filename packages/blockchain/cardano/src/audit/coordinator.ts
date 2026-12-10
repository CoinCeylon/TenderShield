// Idempotent Cardano audit-anchor coordinator. Replaceable destination/signer boundaries,
// journal-before-submit, reconciliation before any resubmission, rollback/expiry handling.
// A Cardano anchor records a digest of public Midnight evidence; it never decides outcomes.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { auditMetadata, parseMetadata, type AuditMetadata } from './metadata.js';
import type { BuiltPayload } from './schema.js';
import type { AnchorRecord, Attempt, CoordinationStore, Input } from './store.js';

export const CONFIRMATION_DEPTH = 10;
/** Ceiling for the recorded (M03) workflow; LIVE runs use the stricter LivePolicy limits below. */
export const MAX_FEE_LOVELACE = 2_000_000n;
/** M06-C approved LIVE limits: per anchor transaction and across all anchors of the reviewed plan. */
export const LIVE_MAX_FEE_LOVELACE = 250_000n;
export const LIVE_TOTAL_FEE_LOVELACE = 1_000_000n;
/** Maximum TTL distance accepted for a LIVE anchor (slots past the observed tip). */
export const LIVE_MAX_TTL_SLOTS = 3600;
/** Transaction body fields a LIVE anchor may carry: inputs, outputs, fee, TTL, auxiliary-data hash (all required). */
export const LIVE_BODY_FIELDS = [0, 1, 2, 3, 7] as const;
const BODY_FIELD_NAMES: Record<number, string> = {
  0: 'inputs', 1: 'outputs', 2: 'fee', 3: 'ttl', 4: 'certificates', 5: 'withdrawals', 6: 'protocol update', 7: 'auxiliary data hash', 8: 'validity start',
  9: 'mint', 11: 'script data hash', 13: 'collateral inputs', 14: 'required signers', 15: 'network id', 16: 'collateral return', 17: 'total collateral',
  18: 'reference inputs', 19: 'voting procedures', 20: 'proposal procedures', 21: 'treasury value', 22: 'donation',
};
/** A LIVE run is refused (exit 2): a safety rule failed. Never a provider outage. */
export class LiveSafetyError extends Error {}
/**
 * Approved LIVE anchoring scope, bound from configuration (never from command-line values):
 * the published anchoring address and its payment key hash, the reviewed plan's keys and contracts, and the fee limits.
 */
export interface LivePolicy {
  anchoringAddress: string; paymentKeyHash: string; keys: readonly string[]; contracts: readonly string[];
  maxFeeLovelace: bigint; totalFeeLovelace: bigint;
}
/** Independently decoded structure of a transaction (CBOR field keys, witnesses, auxiliary data). */
export interface TxShape {
  bodyKeys: number[]; witnessKeys: number[]; isValid: boolean; bodyHashMatches: boolean;
  auxiliary: { form: 'map' | 'tagged' | 'array' | 'none' | 'other'; labels: string[]; scripts: number; hashMatches: boolean };
  outputExtras: number; vkeys: { keyHash: string; signatureValid: boolean }[];
}
export interface UtxoInfo { address: string; lovelace: bigint; onlyLovelace: boolean; spent: boolean }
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
  /** Address, value and spent state of one output (required for LIVE runs; null when the provider does not know it). */
  utxo?(input: Input): Promise<UtxoInfo | null>;
  submit(cborHex: string): Promise<string>;
}
export interface InspectedTx {
  hash: string; networkId: number; fee: bigint; size: number; ttlSlot: number | undefined;
  inputs: Input[]; outputs: { address: string; lovelace: bigint; onlyLovelace: boolean }[]; metadata: unknown;
  /** Independent structural decode; required for LIVE runs. */
  shape?: TxShape;
}
export interface BuiltTx { cborHex: string; inputValue: bigint }
/** Wallet boundary: builds and signs; the coordinator independently inspects the signed bytes. */
export interface Signer {
  address(): Promise<string>;
  /**
   * `spend`: when set, the transaction must spend exactly these inputs (conflicting replacement of an expired attempt).
   * `beforeSign`: called with the unsigned transaction before signing; a throw must prevent signing.
   */
  build(metadata: AuditMetadata, options: { ttlSlot: number; spend?: Input[]; parameters: ProtocolParameters; beforeSign?: (unsignedCborHex: string) => Promise<void> }): Promise<BuiltTx>;
  inspect(cborHex: string): InspectedTx;
}

/** Structural rules for a LIVE anchor transaction (applied to the unsigned and the signed transaction). */
export function liveShapeProblems(tx: InspectedTx, expected: { metadata: AuditMetadata; address: string; paymentKeyHash: string; signed: boolean }): string[] {
  const p: string[] = [];
  const s = tx.shape;
  if (!s) return ['transaction structure could not be decoded independently'];
  const extra = s.bodyKeys.filter(k => !(LIVE_BODY_FIELDS as readonly number[]).includes(k));
  if (extra.length) p.push(`unexpected body fields: ${extra.map(k => BODY_FIELD_NAMES[k] ?? `field ${k}`).join(', ')}`);
  const missing = LIVE_BODY_FIELDS.filter(k => !s.bodyKeys.includes(k));
  if (missing.length) p.push(`missing body fields: ${missing.map(k => BODY_FIELD_NAMES[k]).join(', ')}`);
  if (new Set(s.bodyKeys).size !== s.bodyKeys.length) p.push('repeated body fields');
  const witnesses = s.witnessKeys.filter(k => k !== 0);
  if (witnesses.length) p.push(`unexpected witness types (script, redeemer, datum or bootstrap): ${witnesses.join(', ')}`);
  if (!s.isValid) p.push('transaction is not marked valid');
  if (!s.bodyHashMatches) p.push('transaction id does not match the body');
  if (!['map', 'tagged', 'array'].includes(s.auxiliary.form)) p.push('auxiliary data has an unsupported form');
  if (!isDeepStrictEqual(s.auxiliary.labels, ['65536'])) p.push(`metadata labels must be exactly 65536 (found ${s.auxiliary.labels.join(',') || 'none'})`);
  if (s.auxiliary.scripts !== 0) p.push('auxiliary data carries scripts');
  if (!s.auxiliary.hashMatches) p.push('auxiliary data hash does not bind the metadata');
  if (!isDeepStrictEqual(normalize(tx.metadata), normalize(expected.metadata))) p.push('metadata differs from the expected anchor metadata');
  if (tx.networkId !== 0) p.push('transaction is not for a test network');
  if (tx.inputs.length !== 1) p.push(`expected exactly one wallet input (found ${tx.inputs.length})`);
  if (tx.outputs.length !== 1) p.push(`expected exactly one change output (found ${tx.outputs.length})`);
  if (!tx.outputs.every(o => o.address === expected.address)) p.push('an output pays an unexpected recipient');
  if (!tx.outputs.every(o => o.onlyLovelace)) p.push('an output carries native assets');
  if (s.outputExtras !== 0) p.push('an output carries a datum or script reference');
  if (expected.signed) {
    if (!isDeepStrictEqual(s.witnessKeys, [0])) p.push('signed transaction must carry only key witnesses');
    if (s.vkeys.length !== 1) p.push(`expected exactly one wallet witness (found ${s.vkeys.length})`);
    else {
      if (s.vkeys[0]!.keyHash !== expected.paymentKeyHash) p.push('witness key is not the anchoring wallet payment key');
      if (!s.vkeys[0]!.signatureValid) p.push('wallet witness signature is invalid');
    }
  } else if (s.vkeys.length !== 0) p.push('unsigned transaction already carries witnesses');
  return p;
}

const parseFee = (value: string, label: string): bigint => {
  if (!/^\d{1,16}$/.test(value)) throw new LiveSafetyError(`fee exposure cannot be determined: ${label} fee is not an integer`);
  return BigInt(value);
};
const inputsKey = (inputs: Input[]) => sortInputs(inputs).join('|');
/**
 * Conservative fee exposure of the reviewed plan's keys, from durable journal records and chain observations.
 * Per key: all own attempts must spend identical inputs (ledger-level mutual exclusion), so at most one of them can
 * ever be included and the key costs at most the highest attempt fee (signed, uncertain, submitted and expired
 * attempts all count; none is free). An included own attempt counts as max(highest attempt fee, chain fee).
 * An anchor that is not one of our attempts (adopted or observed on chain) is added on top. A FAILED record,
 * attempts with different inputs or an unreadable fee make the exposure undetermined: the run is refused.
 * `candidate` simulates a new attempt (same-input replacement or first attempt) before it is signed or journalled.
 */
export function liveFeeExposure(records: readonly AnchorRecord[], policy: Pick<LivePolicy, 'keys'>, observed: ReadonlyMap<string, { hash: string; fee: bigint }>,
  candidate?: { key: string; fee: bigint; inputs: Input[] }): bigint {
  let total = 0n;
  for (const key of policy.keys) {
    const r = records.find(x => x.key === key);
    if (r?.status === 'FAILED') throw new LiveSafetyError(`fee exposure cannot be determined: ${key.slice(0, 16)} is FAILED and needs review`);
    const attempts = (r?.attempts ?? []).map(a => ({ txHash: a.txHash, fee: parseFee(a.fee, `attempt ${a.n}`), inputs: a.inputs }));
    if (candidate?.key === key) attempts.push({ txHash: '', fee: candidate.fee, inputs: candidate.inputs });
    if (attempts.some(a => !a.inputs.length) || (attempts.length > 1 && attempts.some(a => inputsKey(a.inputs) !== inputsKey(attempts[0]!.inputs))))
      throw new LiveSafetyError(`fee exposure cannot be determined: attempts for ${key.slice(0, 16)} do not spend identical inputs`);
    const own = new Set(attempts.map(a => a.txHash));
    const ownMax = attempts.reduce((m, a) => a.fee > m ? a.fee : m, 0n);
    let exposure = ownMax;
    if (r?.inclusion) {
      const fee = parseFee(r.inclusion.fee, 'inclusion');
      exposure = own.has(r.inclusion.txHash) ? (fee > ownMax ? fee : ownMax) : ownMax + fee;
    }
    const seen = observed.get(key);
    if (seen && !own.has(seen.hash) && seen.hash !== r?.inclusion?.txHash) exposure += seen.fee;
    total += exposure;
  }
  return total;
}
export interface StepResult { record: AnchorRecord; action: string; unavailable?: boolean }

export class AuditCoordinator {
  private prechecked = false;
  /** Pinned-key anchors observed on chain by the LIVE pre-check (counted in the fee exposure). */
  private readonly observed = new Map<string, { hash: string; fee: bigint }>();
  constructor(private readonly store: CoordinationStore, private readonly destination: Destination, private readonly signer: Signer,
    private readonly options: {
      depth?: number; ttlSlots?: number; rebroadcast?: boolean;
      /** LIVE scope and limits (M06-C Step 5A). When set, every new attempt must pass liveShapeProblems, input and fee checks. */
      live?: LivePolicy;
      /** false: reconcile, adopt and track only; never build a new attempt (LIVE track). */
      allowNewSubmissions?: boolean;
    } = {}) {
    const live = options.live;
    if (live) {
      assert.ok(live.keys.length > 0 && new Set(live.keys).size === live.keys.length, 'LIVE policy needs distinct plan keys');
      assert.ok(live.contracts.length > 0, 'LIVE policy needs the approved contracts');
      assert.ok(live.maxFeeLovelace > 0n && live.maxFeeLovelace <= LIVE_MAX_FEE_LOVELACE, 'LIVE per-anchor fee limit exceeds the approved limit');
      assert.ok(live.totalFeeLovelace > 0n && live.totalFeeLovelace <= LIVE_TOTAL_FEE_LOVELACE, 'LIVE total fee limit exceeds the approved limit');
      assert.ok(/^addr_test1[0-9a-z]+$/.test(live.anchoringAddress) && /^[0-9a-f]{56}$/.test(live.paymentKeyHash), 'LIVE policy needs a test-network anchoring address and payment key hash');
    }
  }
  private get depth() { return this.options.depth ?? CONFIRMATION_DEPTH; }

  async verifyNetwork() {
    const id = await this.destination.identity();
    assert.ok(id.network === 'preprod' && id.magic === '1', `refusing non-Preprod destination (${id.network}/${id.magic})`);
  }

  /**
   * LIVE pre-check, run once inside the worker lock before any step (read-only):
   * destination and wallet identity, exact plan scope, journal consistency, existing anchors at the anchoring
   * address (provenance, metadata, key, digest, resolution and canonicality) and the fee exposure.
   * Throws LiveSafetyError on any conflict or ambiguity, ProviderUnavailable when discovery is unavailable.
   */
  async livePrecheck(plan: readonly BuiltPayload[]): Promise<{ existing: string[]; committedFeeLovelace: bigint }> {
    const live = this.options.live; assert.ok(live, 'livePrecheck needs a LIVE policy');
    const refuse = (message: string): never => { throw new LiveSafetyError(message); };
    await this.verifyNetwork();
    const address = await this.signer.address();
    if (address !== live.anchoringAddress) refuse('wallet address differs from the approved anchoring address');
    if (!isDeepStrictEqual([...plan.map(p => p.key)].sort(), [...live.keys].sort())) refuse('plan keys differ from the approved LIVE scope');
    if (plan.some(p => !live.contracts.includes(p.contract))) refuse('plan names a contract outside the approved LIVE scope');
    const records = await this.store.list();
    for (const r of records) if (live.contracts.includes(r.contract) && !live.keys.includes(r.key)) refuse(`journal holds unexpected key ${r.key.slice(0, 16)} for an approved contract`);
    for (const p of plan) {
      const r = records.find(x => x.key === p.key);
      if (r && (r.digest !== p.digest || r.contract !== p.contract || r.sourceTx !== p.tx || r.event !== p.event)) refuse(`journal record ${p.key.slice(0, 16)} differs from the reviewed plan`);
      if (r && !isDeepStrictEqual(normalize(r.metadata), normalize(auditMetadata(p)))) refuse(`journal record ${p.key.slice(0, 16)} metadata differs from the reviewed plan`);
      for (const a of r?.attempts ?? []) { const problems = this.recoveredProblems(r!, a); if (problems.length) refuse(`journal attempt ${a.n} of ${p.key.slice(0, 16)} is inconsistent: ${problems.join('; ')}`); }
    }
    const history = await this.destination.anchorHistory(address);
    const byKey = new Map<string, { hash: string; metadata: unknown }[]>();
    for (const a of history) {
      let parsed: ReturnType<typeof parseMetadata>;
      try { parsed = parseMetadata(a.metadata); } catch { return refuse(`malformed label-65536 metadata in ${a.hash.slice(0, 16)} at the anchoring address; ambiguous`); }
      if (parsed.kind !== 'audit-v1') continue;
      if (live.contracts.includes(parsed.metadata.contract) && !live.keys.includes(parsed.key)) refuse(`unexpected on-chain anchor key ${parsed.key.slice(0, 16)} for an approved contract`);
      if (live.keys.includes(parsed.key)) byKey.set(parsed.key, [...(byKey.get(parsed.key) ?? []), a]);
    }
    this.observed.clear();
    for (const p of plan) {
      const found = byKey.get(p.key) ?? [];
      if (found.length > 1) refuse(`duplicate on-chain anchors for ${p.key.slice(0, 16)}`);
      if (found.length === 0) continue;
      const expected = auditMetadata(p);
      if (!isDeepStrictEqual(normalize(found[0]!.metadata), normalize(expected))) refuse(`conflicting on-chain anchor for ${p.key.slice(0, 16)}`);
      const tx = await this.destination.transaction(found[0]!.hash);
      if (!tx) refuse(`on-chain anchor ${found[0]!.hash.slice(0, 16)} is listed but not resolvable; ambiguous`);
      if (!isDeepStrictEqual(normalize(tx!.metadata), normalize(expected))) refuse(`resolved anchor ${tx!.hash.slice(0, 16)} metadata differs`);
      if (await this.destination.blockHashAt(tx!.blockHeight) !== tx!.blockHash) refuse(`anchor ${tx!.hash.slice(0, 16)} is not in the canonical chain`);
      this.observed.set(p.key, { hash: tx!.hash, fee: parseFee(tx!.fee, 'observed anchor') });
    }
    const committed = liveFeeExposure(records, live, this.observed);
    if (committed > live.totalFeeLovelace) refuse(`committed fee exposure ${committed} exceeds the LIVE total ${live.totalFeeLovelace}`);
    this.prechecked = true;
    return { existing: [...this.observed.keys()], committedFeeLovelace: committed };
  }

  /** Advance one anchor by at most one externally visible step. Safe to call repeatedly and after restarts. */
  async step(built: BuiltPayload): Promise<StepResult> {
    try { await this.verifyNetwork(); }
    catch (error) { if (error instanceof ProviderUnavailable) { const r = await this.store.get(built.key); if (r) return { record: r, action: 'provider-unavailable', unavailable: true }; } throw error; }
    // LIVE scope: an event outside the reviewed plan never gets a journal record.
    if (this.options.live && !this.options.live.keys.includes(built.key)) throw new LiveSafetyError(`event ${built.key.slice(0, 16)} is outside the reviewed plan`);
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
    const live = this.options.live;
    if (live && this.options.allowNewSubmissions !== false && !this.prechecked) throw new LiveSafetyError('the LIVE pre-check has not run');
    const address = await this.signer.address();
    // Duplicate prevention against chain history before building anything.
    const existing = (await this.destination.anchorHistory(address)).filter(a => { try { const p = parseMetadata(a.metadata); return p.kind === 'audit-v1' && p.key === record.key; } catch { return false; } });
    if (existing.length > 1) { record.status = 'FAILED'; record.notes.push(`duplicate on-chain anchors: ${existing.map(e => e.hash).join(',')}`); await this.store.put(record); return { record, action: 'duplicate-detected' }; }
    if (existing.length === 1) {
      // Any single on-chain anchor for this key (including an earlier attempt of ours) is adopted; never submit another.
      const tx = await this.destination.transaction(existing[0]!.hash);
      if (!tx) { record.notes.push(`on-chain anchor ${existing[0]!.hash} listed but not yet resolvable; not submitting`); await this.store.put(record); return { record, action: 'existing-anchor-unresolved' }; }
      // LIVE: adopt only an anchor whose listed and resolved metadata equal the reviewed plan's metadata exactly.
      if (live && !(isDeepStrictEqual(normalize(existing[0]!.metadata), normalize(record.metadata)) && isDeepStrictEqual(normalize(tx.metadata), normalize(record.metadata))))
        throw new LiveSafetyError(`on-chain anchor ${tx.hash.slice(0, 16)} for ${record.key.slice(0, 16)} has conflicting metadata`);
      const own = record.attempts.find(a => a.txHash === tx.hash); if (own) own.state = 'included';
      record.status = 'INCLUDED'; record.inclusion = { txHash: tx.hash, blockHash: tx.blockHash, blockHeight: tx.blockHeight, fee: tx.fee };
      record.notes.push(own ? `attempt ${own.n} found on chain; adopted` : 'adopted pre-existing on-chain anchor; no submission'); await this.store.put(record); return { record, action: 'adopted-existing' };
    }
    if (this.options.allowNewSubmissions === false) return { record, action: 'new-submission-not-permitted' };
    const pending = (await this.store.list()).filter(r => r.status === 'SIGNED' || r.status === 'SUBMITTED');
    assert.equal(pending.length, 0, 'another anchor is awaiting reconciliation; single sequential worker only');
    // A replacement for an EXPIRED attempt spends exactly the same inputs, so at most one attempt can ever be
    // included (ledger-level conflict), even if the expired transaction resurfaces after a rollback.
    const spend = record.attempts.at(-1)?.inputs;
    const { cborHex, inspected, ttlSlot } = await this.prepare(record.key, record.metadata, address, spend);
    const attempt: Attempt = { n: record.attempts.length + 1, txHash: inspected.hash, cborHex, ttlSlot, inputs: inspected.inputs, fee: String(inspected.fee), size: inspected.size, state: 'signed' };
    record.attempts.push(attempt); record.status = 'SIGNED';
    await this.store.put(record); // journal BEFORE submission
    try {
      const id = await this.destination.submit(cborHex); // the exact bytes validated above and journalled
      assert.equal(id, attempt.txHash, 'provider returned an unexpected transaction id');
      attempt.state = 'submitted'; record.status = 'SUBMITTED';
    } catch (error) {
      attempt.submitError = (error as Error).message.slice(0, 200); // uncertain: reconcile on the next step, never blind retry
    }
    await this.store.put(record);
    return { record, action: attempt.state === 'submitted' ? 'submitted' : 'submission-uncertain' };
  }

  /**
   * Builds, signs and validates one attempt. The signed bytes are read from the builder exactly once; those
   * validated bytes are the ones returned for journalling and submission. LIVE adds structural checks of the
   * unsigned (before signing) and signed transaction, wallet-input checks and both fee limits.
   */
  private async prepare(key: string, metadata: AuditMetadata, address: string, spend: Input[] | undefined) {
    const live = this.options.live;
    if (live) {
      if (!this.prechecked) throw new LiveSafetyError('the LIVE pre-check has not run');
      if (address !== live.anchoringAddress) throw new LiveSafetyError('wallet address differs from the approved anchoring address');
      if (!this.destination.utxo) throw new LiveSafetyError('destination cannot resolve wallet inputs');
      await this.checkFees(key, 0n, spend); // undetermined exposure is refused before building
    }
    const [tip, parameters] = [await this.destination.tip(), await this.destination.parameters()];
    const ttlSlot = tip.slot + (this.options.ttlSlots ?? 900);
    let presigned = false;
    const beforeSign = live ? async (unsigned: string) => {
      const u = this.signer.inspect(unsigned);
      const problems = liveShapeProblems(u, { metadata, address, paymentKeyHash: live.paymentKeyHash, signed: false });
      if (problems.length) throw new LiveSafetyError(`unsigned transaction rejected: ${problems.join('; ')}`);
      await this.checkFees(key, u.fee, u.inputs);
      presigned = true;
    } : undefined;
    const built = await this.signer.build(metadata, { ttlSlot, spend, parameters, ...(beforeSign ? { beforeSign } : {}) });
    const cborHex = built.cborHex, inputValue = built.inputValue; // read once
    const inspected = this.signer.inspect(cborHex);
    this.validate(inspected, { cborHex, inputValue }, metadata, address, parameters, ttlSlot);
    if (spend) assert.ok(isDeepStrictEqual(sortInputs(inspected.inputs), sortInputs(spend)), 'replacement attempt must spend exactly the expired attempt inputs');
    if (live) {
      if (!presigned) throw new LiveSafetyError('the signer did not run the pre-signing checks');
      const problems = liveShapeProblems(inspected, { metadata, address, paymentKeyHash: live.paymentKeyHash, signed: true });
      if (problems.length) throw new LiveSafetyError(`signed transaction rejected: ${problems.join('; ')}`);
      if (inspected.ttlSlot === undefined || inspected.ttlSlot <= tip.slot || inspected.ttlSlot - tip.slot > LIVE_MAX_TTL_SLOTS) throw new LiveSafetyError('transaction TTL is not valid for the observed tip');
      let sum = 0n;
      for (const input of inspected.inputs) {
        const info = await this.destination.utxo!(input);
        if (!info) throw new LiveSafetyError('an input is unknown to the provider');
        if (info.address !== live.anchoringAddress) throw new LiveSafetyError('an input is not controlled by the anchoring wallet');
        if (!info.onlyLovelace) throw new LiveSafetyError('an input carries native assets');
        if (info.spent) throw new LiveSafetyError('an input is already spent');
        sum += info.lovelace;
      }
      if (sum !== inputValue || sum !== inspected.outputs.reduce((s, o) => s + o.lovelace, inspected.fee)) throw new LiveSafetyError('provider input value does not balance outputs plus fee');
      await this.checkFees(key, inspected.fee, inspected.inputs);
      if (this.signer.inspect(cborHex).hash !== inspected.hash) throw new LiveSafetyError('signed bytes changed after validation');
    }
    return { cborHex, inspected, ttlSlot, tipHeight: tip.height, parameters };
  }

  /**
   * LIVE recovered-attempt binding: the journalled signed bytes must decode to the journalled transaction id,
   * fee, inputs and TTL, and pass the strict signed shape for the record's approved metadata, the anchoring
   * address and payment key and the per-anchor fee limit. Read-only: input spentness is not required (a
   * submitted attempt's inputs may legitimately be spent by its own inclusion).
   */
  private recoveredProblems(record: AnchorRecord, attempt: Attempt): string[] {
    const live = this.options.live!;
    if (!/^[0-9a-f]+$/.test(attempt.cborHex ?? '') || attempt.cborHex.length % 2) return ['signed bytes are missing or malformed'];
    let tx: InspectedTx;
    try { tx = this.signer.inspect(attempt.cborHex); } catch { return ['signed bytes cannot be decoded']; }
    const p: string[] = [];
    if (tx.hash !== attempt.txHash) p.push('transaction id differs from the signed bytes');
    if (String(tx.fee) !== attempt.fee) p.push('fee differs from the signed bytes');
    if (tx.ttlSlot !== attempt.ttlSlot) p.push('TTL differs from the signed bytes');
    if (!isDeepStrictEqual(sortInputs(tx.inputs), sortInputs(attempt.inputs ?? []))) p.push('inputs differ from the signed bytes');
    if (tx.fee > live.maxFeeLovelace) p.push('fee exceeds the LIVE per-anchor limit');
    p.push(...liveShapeProblems(tx, { metadata: record.metadata, address: live.anchoringAddress, paymentKeyHash: live.paymentKeyHash, signed: true }));
    return p;
  }

  /** Per-anchor and cumulative LIVE fee limits for a prospective attempt (fee 0n: exposure check only). */
  private async checkFees(key: string, fee: bigint, inputs: Input[] | undefined) {
    const live = this.options.live!;
    if (fee > live.maxFeeLovelace) throw new LiveSafetyError(`fee ${fee} exceeds the LIVE per-anchor limit ${live.maxFeeLovelace}`);
    const records = await this.store.list();
    const total = fee === 0n ? liveFeeExposure(records, live, this.observed) : liveFeeExposure(records, live, this.observed, { key, fee, inputs: inputs ?? [] });
    if (total > live.totalFeeLovelace) throw new LiveSafetyError(`fee exposure ${total} would exceed the LIVE total ${live.totalFeeLovelace}`);
  }

  /** Build, sign and inspect without journaling or submitting (preflight only). */
  async preview(built: BuiltPayload) {
    await this.verifyNetwork();
    const address = await this.signer.address();
    if (this.options.live && !this.options.live.keys.includes(built.key)) throw new LiveSafetyError(`event ${built.key.slice(0, 16)} is outside the reviewed plan`);
    const metadata = auditMetadata(built);
    const { inspected, ttlSlot, tipHeight, parameters } = await this.prepare(built.key, metadata, address, undefined);
    return { hash: inspected.hash, fee: String(inspected.fee), size: inspected.size, ttlSlot, parameters, tipHeight };
  }

  /** Inspect the signed transaction independently of the builder. */
  validate(tx: InspectedTx, built: BuiltTx, metadata: AuditMetadata, address: string, p: ProtocolParameters, ttlSlot: number) {
    assert.equal(tx.networkId, 0, 'transaction is not for a test network');
    assert.equal(tx.ttlSlot, ttlSlot, 'transaction TTL differs from journaled TTL');
    assert.ok(tx.size <= p.maxTxSize, 'transaction exceeds maxTxSize');
    const minFee = BigInt(p.minFeeA) * BigInt(tx.size) + BigInt(p.minFeeB);
    const maxFee = this.options.live?.maxFeeLovelace ?? MAX_FEE_LOVELACE;
    assert.ok(tx.fee >= minFee && tx.fee <= maxFee, `fee ${tx.fee} outside [${minFee}, ${maxFee}]`);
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
    if (this.options.rebroadcast && this.options.live) {
      // LIVE: observation/reconciliation only in track; a rebroadcast needs the pre-check and re-validated recovered bytes.
      if (this.options.allowNewSubmissions === false) return { record, action: 'rebroadcast-not-permitted' };
      if (!this.prechecked) throw new LiveSafetyError('the LIVE pre-check has not run');
      const problems = this.recoveredProblems(record, attempt);
      if (problems.length) throw new LiveSafetyError(`recovered attempt ${attempt.n} rejected: ${problems.join('; ')}`);
    }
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
