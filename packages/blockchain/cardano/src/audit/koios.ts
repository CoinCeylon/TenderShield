// Koios (Preprod) destination and Mesh wallet signer. Replaceable implementations of the
// coordinator boundaries; no API credentials. Provider observations are not a local node.
import assert from 'node:assert/strict';
import { readFile, lstat } from 'node:fs/promises';
import { MeshWallet, MeshTxBuilder, KoiosProvider, resolveTxHash } from '@meshsdk/core';
import { deserializeTx } from '@meshsdk/core-cst';
import { LABEL } from '../anchor.js';
import { endpoint } from '../provider.js';
import { ProviderUnavailable, type BuiltTx, type Destination, type IncludedTx, type InspectedTx, type ProtocolParameters, type Signer, type Tip } from './coordinator.js';
import type { AuditMetadata } from './metadata.js';
import type { Input } from './store.js';

async function koios<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${endpoint}/${path}`, body === undefined ? { signal: AbortSignal.timeout(20000) }
      : { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  } catch (error) { throw new ProviderUnavailable(`Koios transport failure: ${(error as Error).name}`); }
  // 403/429/5xx are reported as unavailability (fail closed, no verdict), never as "not found".
  if (response.status === 403 || response.status === 429 || response.status >= 500) throw new ProviderUnavailable(`Koios HTTP ${response.status}`);
  assert.ok(response.ok, `Koios HTTP ${response.status} for ${path.split('?')[0]}`);
  return await response.json() as T;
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
    const txs = await koios<{ tx_hash: string }[]>('address_txs', { _addresses: [address] });
    if (!txs.length) return [];
    const rows: { tx_hash: string; metadata: Record<string, unknown> | null }[] = [];
    for (let i = 0; i < txs.length; i += 50) rows.push(...await koios<typeof rows>('tx_metadata', { _tx_hashes: txs.slice(i, i + 50).map(t => t.tx_hash) }));
    return rows.filter(r => r.metadata && String(LABEL) in r.metadata).map(r => ({ hash: r.tx_hash, metadata: r.metadata![String(LABEL)] }));
  }
  async isUnspent(input: Input) {
    const rows = await koios<{ tx_hash: string; tx_index: number; is_spent: boolean }[]>('utxo_info', { _utxo_refs: [`${input.txHash}#${input.index}`] });
    const row = rows.find(r => r.tx_hash === input.txHash && r.tx_index === input.index);
    assert.ok(row, 'input not found by provider'); return !row.is_spent;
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
  async build(metadata: AuditMetadata, options: { ttlSlot: number; spend?: Input[]; parameters: ProtocolParameters }): Promise<BuiltTx> {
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
    const signed = await wallet.signTx(unsigned);
    assert.equal(resolveTxHash(signed), resolveTxHash(unsigned), 'signing changed the transaction body');
    return { cborHex: signed, inputValue: BigInt(input.output.amount[0]!.quantity) };
  }
  inspect(cborHex: string): InspectedTx { return inspectSigned(cborHex); }
}
/** Decode signed CBOR independently of the builder. */
export function inspectSigned(cborHex: string): InspectedTx {
  const core = deserializeTx(cborHex).toCore();
  const outputs = core.body.outputs.map(o => ({ address: String(o.address), lovelace: o.value.coins, onlyLovelace: !o.value.assets || o.value.assets.size === 0 }));
  const blob = core.auxiliaryData?.blob?.get(BigInt(LABEL));
  return {
    hash: resolveTxHash(cborHex),
    networkId: outputs.every(o => o.address.startsWith('addr_test')) ? 0 : 1,
    fee: core.body.fee, size: cborHex.length / 2,
    ttlSlot: core.body.validityInterval?.invalidHereafter === undefined ? undefined : Number(core.body.validityInterval.invalidHereafter),
    inputs: core.body.inputs.map(i => ({ txHash: String(i.txId), index: i.index })), outputs, metadata: blob,
  };
}
