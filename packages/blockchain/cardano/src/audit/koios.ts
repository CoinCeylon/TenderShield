// Koios (Preprod) destination and Mesh wallet signer. Replaceable implementations of the
// coordinator boundaries; no API credentials. Provider observations are not a local node.
import assert from 'node:assert/strict';
import { readFile, lstat } from 'node:fs/promises';
import { createPublicKey, verify } from 'node:crypto';
import { MeshWallet, MeshTxBuilder, KoiosProvider, resolveTxHash } from '@meshsdk/core';
import { deserializeTx, blake2b, resolvePaymentKeyHash, CborReader, Serialization } from '@meshsdk/core-cst';
import { LABEL } from '../anchor.js';
import { endpoint } from '../provider.js';
import { ProviderUnavailable, type BuiltTx, type Destination, type IncludedTx, type InspectedTx, type ProtocolParameters, type Signer, type Tip, type TxShape, type UtxoInfo } from './coordinator.js';
import type { AuditMetadata } from './metadata.js';
import type { Input } from './store.js';

async function koios<T>(path: string, body?: unknown): Promise<T> { return (await koiosResponse<T>(path, body)).data; }

async function koiosResponse<T>(path: string, body?: unknown): Promise<{ data: T; contentRange: string | null }> {
  let response: Response;
  try {
    response = await fetch(`${endpoint}/${path}`, body === undefined ? { signal: AbortSignal.timeout(20000) }
      : { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  } catch (error) { throw new ProviderUnavailable(`Koios transport failure: ${(error as Error).name}`); }
  // 403/429/5xx are reported as unavailability (fail closed, no verdict), never as "not found".
  if (response.status === 403 || response.status === 429 || response.status >= 500) throw new ProviderUnavailable(`Koios HTTP ${response.status}`);
  assert.ok(response.ok, `Koios HTTP ${response.status} for ${path.split('?')[0]}`);
  return { data: await response.json() as T, contentRange: response.headers.get('content-range') };
}

/** Koios (PostgREST) returns at most 1,000 rows per request; more rows are on later pages (Koios API docs, Pagination). */
export const KOIOS_PAGE_ROWS = 1000;

/**
 * Anchor discovery must see the complete address history: a truncated or ambiguous page is never read as
 * "no anchor exists". Fails closed (ProviderUnavailable: no verdict, nothing submitted) when the response is
 * not an array, reaches the page limit, or carries a Content-Range that is malformed, not the first page,
 * inconsistent with the rows returned, or reports a larger total.
 */
export function assertCompleteList(rows: unknown, contentRange: string | null, what: string): asserts rows is unknown[] {
  const incomplete = (reason: string) => new ProviderUnavailable(`${what}: completeness not established (${reason})`);
  if (!Array.isArray(rows)) throw incomplete('response is not a list');
  if (rows.length >= KOIOS_PAGE_ROWS) throw incomplete(`${rows.length} rows reach the ${KOIOS_PAGE_ROWS}-row page limit`);
  if (contentRange === null) return;
  const m = /^(?:(\d+)-(\d+)|\*)\/(\d+|\*)$/.exec(contentRange.trim());
  if (!m) throw incomplete('malformed Content-Range');
  const returned = m[1] === undefined ? 0 : Number(m[2]) - Number(m[1]) + 1;
  if (m[1] !== undefined && Number(m[1]) !== 0) throw incomplete('not the first page');
  if (returned !== rows.length) throw incomplete('Content-Range differs from the rows returned');
  if (m[3] !== '*' && Number(m[3]) !== rows.length) throw incomplete(`the provider reports ${m[3]} rows`);
}

export class KoiosDestination implements Destination {
  readonly mesh = new KoiosProvider('preprod');
  async identity() {
    const g = await koios<{ networkmagic: string; networkid: string }[]>('genesis');
    return { network: g[0]?.networkid === 'Testnet' && String(g[0]?.networkmagic) === '1' ? 'preprod' : `unexpected-${g[0]?.networkid}`, magic: String(g[0]?.networkmagic) };
  }
  async tip(): Promise<Tip> {
    const t = (await koios<{ hash: string; abs_slot: number; block_height: number }[]>('tip'))[0];
    assert.ok(t); return { height: t.block_height, slot: t.abs_slot, hash: t.hash };
  }
  async parameters(): Promise<ProtocolParameters> {
    try { const p = await this.mesh.fetchProtocolParameters(); return { minFeeA: p.minFeeA, minFeeB: p.minFeeB, maxTxSize: p.maxTxSize, coinsPerUtxoSize: p.coinsPerUtxoSize }; }
    catch (error) { throw new ProviderUnavailable(`protocol parameters: ${(error as Error).name}`); }
  }
  async transaction(hash: string): Promise<IncludedTx | null> {
    const rows = await koios<{ tx_hash: string; block_hash: string; block_height: number; fee: string; metadata: Record<string, unknown> | null }[]>('tx_info', { _tx_hashes: [hash], _metadata: true });
    const row = rows.find(r => r.tx_hash === hash);
    if (!row || !row.block_hash) return null;
    return { hash: row.tx_hash, blockHash: row.block_hash, blockHeight: row.block_height, fee: String(row.fee), metadata: row.metadata?.[String(LABEL)] };
  }
  async blockHashAt(height: number) {
    const rows = await koios<{ hash: string; block_height: number }[]>(`blocks?block_height=eq.${height}&select=hash,block_height`);
    return rows.length === 1 && rows[0]!.block_height === height ? rows[0]!.hash : null;
  }
  async anchorHistory(address: string) {
    const page = await koiosResponse<{ tx_hash: string }[]>('address_txs', { _addresses: [address] });
    assertCompleteList(page.data, page.contentRange, 'address history');
    const hashes = page.data.map(t => t?.tx_hash);
    if (!hashes.every(h => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)) || new Set(hashes).size !== hashes.length) throw new ProviderUnavailable('address history: malformed or repeated transaction hashes');
    if (!hashes.length) return [];
    // Metadata for every listed transaction: a hash missing from tx_metadata is looked up with tx_info, and
    // a transaction that neither returns is a refusal (an anchor must never be missed silently).
    type Row = { tx_hash: string; metadata: Record<string, unknown> | null };
    const found = new Map<string, Row>();
    const collect = (rows: unknown, requested: string[], what: string) => {
      assertCompleteList(rows, null, what);
      for (const r of rows as Row[]) {
        if (!requested.includes(r?.tx_hash) || found.has(r.tx_hash)) throw new ProviderUnavailable(`${what}: unexpected or repeated transaction`);
        found.set(r.tx_hash, { tx_hash: r.tx_hash, metadata: r.metadata ?? null });
      }
    };
    for (let i = 0; i < hashes.length; i += 50) { const batch = hashes.slice(i, i + 50); collect(await koios('tx_metadata', { _tx_hashes: batch }), batch, 'transaction metadata'); }
    const missing = hashes.filter(h => !found.has(h));
    for (let i = 0; i < missing.length; i += 50) { const batch = missing.slice(i, i + 50); collect(await koios('tx_info', { _tx_hashes: batch, _metadata: true }), batch, 'transaction info'); }
    if (hashes.some(h => !found.has(h))) throw new ProviderUnavailable('address history: metadata not available for every listed transaction');
    return hashes.map(h => found.get(h)!).filter(r => r.metadata && String(LABEL) in r.metadata).map(r => ({ hash: r.tx_hash, metadata: r.metadata![String(LABEL)] }));
  }
  async isUnspent(input: Input) {
    const rows = await koios<{ tx_hash: string; tx_index: number; is_spent: boolean }[]>('utxo_info', { _utxo_refs: [`${input.txHash}#${input.index}`] });
    const row = rows.find(r => r.tx_hash === input.txHash && r.tx_index === input.index);
    assert.ok(row, 'input not found by provider'); return !row.is_spent;
  }
  async utxo(input: Input): Promise<UtxoInfo | null> {
    const rows = await koios<{ tx_hash: string; tx_index: number; address: string; value: string; is_spent: boolean; asset_list: unknown[] | null }[]>('utxo_info', { _utxo_refs: [`${input.txHash}#${input.index}`] });
    const row = rows.find(r => r.tx_hash === input.txHash && r.tx_index === input.index);
    if (!row) return null;
    assert.ok(/^\d+$/.test(String(row.value)), 'provider returned a malformed output value');
    return { address: row.address, lovelace: BigInt(row.value), onlyLovelace: !row.asset_list || row.asset_list.length === 0, spent: row.is_spent === true };
  }
  async submit(cborHex: string) {
    try { return await this.mesh.submitTx(cborHex); }
    catch (error) { throw new Error(`submission not acknowledged: ${String((error as Error).message ?? error).slice(0, 160)}`); }
  }
}

export class MeshSigner implements Signer {
  private wallet?: MeshWallet; private changeAddress?: string;
  constructor(private readonly walletDirectory: string, private readonly destination: KoiosDestination) {}
  private async open() {
    if (this.wallet) return this.wallet;
    for (const path of [this.walletDirectory, `${this.walletDirectory}/wallet.json`]) {
      const info = await lstat(path); assert.ok(!info.isSymbolicLink() && (info.mode & 0o077) === 0, 'wallet storage must be private');
    }
    const saved = JSON.parse(await readFile(`${this.walletDirectory}/wallet.json`, 'utf8')) as { network: string; words: string[] };
    assert.equal(saved.network, 'preprod');
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: saved.words }, fetcher: this.destination.mesh, submitter: this.destination.mesh });
    await wallet.init();
    const publicWallet = JSON.parse(await readFile(`${this.walletDirectory}/public.json`, 'utf8')) as { address: string };
    this.changeAddress = await wallet.getChangeAddress();
    assert.equal(this.changeAddress, publicWallet.address, 'wallet does not match the recorded disposable Preprod address');
    this.wallet = wallet; return wallet;
  }
  async address() { await this.open(); return this.changeAddress!; }
  async build(metadata: AuditMetadata, options: { ttlSlot: number; spend?: Input[]; parameters: ProtocolParameters; beforeSign?: (unsignedCborHex: string) => Promise<void> }): Promise<BuiltTx> {
    const wallet = await this.open(); const address = this.changeAddress!;
    assert.ok(!options.spend || options.spend.length === 1, 'replacement must spend the single expired input');
    const required = options.spend?.[0] && `${options.spend[0].txHash}#${options.spend[0].index}`;
    const utxos = (await this.destination.mesh.fetchAddressUTxOs(address))
      .filter(u => (!required || `${u.input.txHash}#${u.input.outputIndex}` === required) && u.output.amount.length === 1 && u.output.amount[0]!.unit === 'lovelace')
      .sort((a, b) => Number(BigInt(b.output.amount[0]!.quantity) - BigInt(a.output.amount[0]!.quantity)));
    const input = utxos[0]; assert.ok(input && BigInt(input.output.amount[0]!.quantity) > 5_000_000n, required ? 'expired attempt input is no longer available' : 'no suitable lovelace-only UTxO');
    const params = await this.destination.mesh.fetchProtocolParameters();
    const unsigned = await new MeshTxBuilder({ params, network: 'preprod', fetcher: this.destination.mesh })
      .txIn(input.input.txHash, input.input.outputIndex, input.output.amount, address)
      .changeAddress(address).metadataValue(LABEL, { ...metadata }).invalidHereafter(options.ttlSlot).complete();
    await options.beforeSign?.(unsigned); // a refusal here means nothing is signed
    const signed = await wallet.signTx(unsigned);
    assert.equal(resolveTxHash(signed), resolveTxHash(unsigned), 'signing changed the transaction body');
    return { cborHex: signed, inputValue: BigInt(input.output.amount[0]!.quantity) };
  }
  inspect(cborHex: string): InspectedTx { return inspectSigned(cborHex); }
}
/** Payment key hash of a Shelley address (the LIVE anchoring wallet's expected witness). */
export const paymentKeyHashOf = (address: string): string => resolvePaymentKeyHash(address);

const S = Serialization.CborReaderState;
const hexOf = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
/** Integer keys of a CBOR map, in encoded order (throws on non-integer keys or malformed CBOR). */
function mapKeys(hex: string): number[] {
  const r = new CborReader(hex as never); const keys: number[] = [];
  r.readStartMap();
  while (r.peekState() !== S.EndMap) { keys.push(Number(r.readInt())); r.skipValue(); }
  return keys;
}
function auxiliaryShape(hex: string | null, bodyHash: string | undefined): TxShape['auxiliary'] {
  if (hex === null) return { form: 'none', labels: [], scripts: 0, hashMatches: bodyHash === undefined };
  const hashMatches = bodyHash !== undefined && blake2b.hash(hex as never, 32) === bodyHash;
  const r = new CborReader(hex as never);
  const state = r.peekState();
  if (state === S.StartMap) return { form: 'map', labels: mapKeys(hex).map(String), scripts: 0, hashMatches };
  if (state === S.StartArray) {
    r.readStartArray(); const labels = mapKeys(hexOf(r.readEncodedValue()));
    let scripts = 0; while (r.peekState() !== S.EndArray) { scripts++; r.skipValue(); }
    return { form: 'array', labels: labels.map(String), scripts, hashMatches };
  }
  if (state === S.Tag && Number(r.readTag()) === 259) {
    let labels: string[] = [], scripts = 0;
    r.readStartMap();
    while (r.peekState() !== S.EndMap) {
      const k = Number(r.readInt());
      if (k === 0) labels = mapKeys(hexOf(r.readEncodedValue())).map(String); else { scripts++; r.skipValue(); }
    }
    return { form: 'tagged', labels, scripts, hashMatches };
  }
  return { form: 'other', labels: [], scripts: 0, hashMatches };
}
/** Raw structure of a transaction: body and witness-set field keys, validity flag, auxiliary data, key witnesses. */
function decodeShape(cborHex: string, hash: string, core: ReturnType<ReturnType<typeof deserializeTx>['toCore']>): TxShape {
  const r = new CborReader(cborHex as never);
  assert.equal(r.readStartArray(), 4, 'transaction must be a 4-element array');
  const bodyHex = hexOf(r.readEncodedValue()), witnessHex = hexOf(r.readEncodedValue());
  assert.ok(r.peekState() === S.Boolean, 'transaction validity flag missing');
  const isValid = r.readBoolean();
  let auxHex: string | null = null;
  if (r.peekState() === S.Null) r.readNull(); else auxHex = hexOf(r.readEncodedValue());
  const bodyHashMatches = blake2b.hash(bodyHex as never, 32) === hash;
  const vkeys = [...(core.witness.signatures ?? new Map())].map(([publicKey, signature]) => {
    const pk = String(publicKey), sig = String(signature);
    let signatureValid = false;
    try {
      const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(pk, 'hex')]), format: 'der', type: 'spki' });
      signatureValid = verify(null, Buffer.from(hash, 'hex'), key, Buffer.from(sig, 'hex'));
    } catch { signatureValid = false; }
    return { keyHash: String(blake2b.hash(pk as never, 28)), signatureValid };
  });
  return {
    bodyKeys: mapKeys(bodyHex), witnessKeys: mapKeys(witnessHex), isValid, bodyHashMatches,
    auxiliary: auxiliaryShape(auxHex, core.body.auxiliaryDataHash === undefined ? undefined : String(core.body.auxiliaryDataHash)),
    outputExtras: core.body.outputs.filter(o => o.datum !== undefined || o.datumHash !== undefined || o.scriptReference !== undefined).length,
    vkeys,
  };
}
/** Decode signed (or unsigned) CBOR independently of the builder. */
export function inspectSigned(cborHex: string): InspectedTx {
  const core = deserializeTx(cborHex).toCore();
  const outputs = core.body.outputs.map(o => ({ address: String(o.address), lovelace: o.value.coins, onlyLovelace: !o.value.assets || o.value.assets.size === 0 }));
  const blob = core.auxiliaryData?.blob?.get(BigInt(LABEL));
  const hash = resolveTxHash(cborHex);
  return {
    hash,
    networkId: outputs.every(o => o.address.startsWith('addr_test')) ? 0 : 1,
    fee: core.body.fee, size: cborHex.length / 2,
    ttlSlot: core.body.validityInterval?.invalidHereafter === undefined ? undefined : Number(core.body.validityInterval.invalidHereafter),
    inputs: core.body.inputs.map(i => ({ txHash: String(i.txId), index: i.index })), outputs, metadata: blob,
    shape: decodeShape(cborHex, hash, core),
  };
}
