import assert from 'node:assert/strict';
import { readFile, writeFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MeshWallet, MeshTxBuilder, resolveTxHash } from '@meshsdk/core';
import { deserializeTx } from '@meshsdk/core-cst';
import { connectPreprod, endpoint } from './provider.js';
import { digest, metadata, verifyMetadata, LABEL, type Json } from './anchor.js';
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const directory = `${root}wallets/m01-cardano-preprod`;
const funding = '5629c75c69a38f5a2b5946954356bd10ffe2523c04aacfbe4f585522fc45054f';
const expected = '9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436';
type PublicRow = { hash: string; tx_hash: string; block_hash: string; block_height: number; fee: string; metadata: Record<string, unknown>; outputs: { payment_addr: { bech32: string }; value: string }[] };
async function query(path: string): Promise<PublicRow[]> {
  const response = await fetch(`${endpoint}/${path}`, { signal: AbortSignal.timeout(20000) });
  assert.ok(response.ok, `Public query HTTP ${response.status}`);
  return await response.json() as PublicRow[];
}
async function main() {
  const provider = await connectPreprod();
  const evidence = JSON.parse(await readFile(new URL('../evidence/midnight-execution-v1.json', import.meta.url), 'utf8')) as Json;
  assert.equal(digest(evidence), expected);
  const journalPath = `${directory}/anchor-journal.json`;
  let journal: { hash: string; fee: string; digest: string } | undefined;
  try { journal = JSON.parse(await readFile(journalPath, 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (!journal) {
    assert.equal(process.argv[2], '--submit', 'Use --submit for first submission; otherwise confirmation only');
    for (const path of [directory, `${directory}/wallet.json`]) {
      const info = await lstat(path); assert.ok(!info.isSymbolicLink() && (info.mode & 0o077) === 0);
    }
    const saved = JSON.parse(await readFile(`${directory}/wallet.json`, 'utf8')) as { network: string; words: string[] };
    assert.equal(saved.network, 'preprod');
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: saved.words }, fetcher: provider, submitter: provider });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    const publicWallet = JSON.parse(await readFile(`${directory}/public.json`, 'utf8')) as { address: string };
    assert.equal(address, publicWallet.address);
    const funded = await query(`tx_info?_tx_hashes={${funding}}`);
    assert.equal(funded[0]?.tx_hash, funding);
    assert.ok(funded[0]!.outputs.some((o: { payment_addr: { bech32: string }; value: string }) => o.payment_addr.bech32 === address && o.value === '10000000000'));
    const utxos = await provider.fetchAddressUTxOs(address);
    const input = utxos.find(u => u.input.txHash === funding && u.input.outputIndex === 0);
    assert.ok(input, 'Exact unspent faucet output required');
    assert.deepEqual(input.output.amount, [{ unit: 'lovelace', quantity: '10000000000' }]);
    const params = await provider.fetchProtocolParameters();
    const unsigned = await new MeshTxBuilder({ params, network: 'preprod', fetcher: provider })
      .txIn(input.input.txHash, input.input.outputIndex, input.output.amount, address)
      .txOut(address, [{ unit: 'lovelace', quantity: '2000000' }])
      .changeAddress(address).metadataValue(LABEL, metadata(evidence)).complete();
    const signed = await wallet.signTx(unsigned);
    const hash = resolveTxHash(signed); assert.equal(hash, resolveTxHash(unsigned));
    const decoded = deserializeTx(signed).toCore();
    const fee = decoded.body.fee;
    console.log("Calculated fee lovelace", String(fee));
    assert.ok(fee > 0n && fee < 1000000n);
    assert.ok(fee >= BigInt(params.minFeeA * (signed.length / 2) + params.minFeeB));
    assert.ok(decoded.body.outputs.every(o => o.address === address && o.value.coins >= 1000000n));
    assert.equal(decoded.body.outputs.reduce((sum, o) => sum + o.value.coins, fee), 10000000000n);
    const rawMetadata = decoded.auxiliaryData?.blob?.get(BigInt(LABEL));
    assert.ok(rawMetadata instanceof Map);
    verifyMetadata(Object.fromEntries([...rawMetadata].map(([k,v]) => [k, typeof v === 'bigint' ? Number(v) : v])), evidence);
    journal = { hash, fee: String(fee), digest: expected };
    // Exclusive durable journal BEFORE sending: reruns only inspect, never resubmit.
    await writeFile(journalPath, JSON.stringify(journal, null, 2), { mode: 0o600, flag: 'wx', flush: true });
    await writeFile(`${directory}/anchor-signed.cbor`, signed, { mode: 0o600, flag: 'wx' });
    console.log('Recorded intended transaction', JSON.stringify(journal));
    const result = await provider.submitTx(signed);
    assert.equal(result, hash); console.log('Submission acknowledged', hash);
  }
  assert.equal(journal.digest, expected);
  const rows = await query(`tx_info?_tx_hashes={${journal.hash}}&_metadata=true`);
  if (!rows.length) { console.log('Not indexed yet; rerun without --submit. No resubmission attempted.', journal.hash); return; }
  const tx = rows[0]!; assert.equal(tx.tx_hash, journal.hash); assert.equal(tx.fee, journal.fee);
  verifyMetadata(tx.metadata[String(LABEL)], evidence);
  const blocks = await query(`block_info?_block_hashes={${tx.block_hash}}`);
  assert.equal(blocks[0]?.block_height, tx.block_height);
  assert.equal(blocks[0]?.hash, tx.block_hash);
  const membership = await query(`block_txs?_block_hashes={${tx.block_hash}}`);
  assert.ok(membership.some(row => row.tx_hash === journal.hash && row.block_hash === tx.block_hash));
  const metadataRows = await query(`tx_metadata?_tx_hashes={${journal.hash}}`);
  assert.equal(metadataRows[0]?.tx_hash, journal.hash);
  verifyMetadata(metadataRows[0]!.metadata[String(LABEL)], evidence);
  const tip = (await query('tip'))[0]!;
  const result = { checkedAt: new Date().toISOString(), network: 'preprod', sourceDigest: digest(evidence), transaction: tx, block: blocks[0], tip, blocksAfterInclusion: tip.block_height - tx.block_height, explorer: `https://preprod.cardanoscan.io/transaction/${journal.hash}` };
  assert.ok(result.blocksAfterInclusion >= 0);
  await writeFile(`${directory}/anchor-public-evidence.json`, JSON.stringify(result, null, 2), { mode: 0o600 });
  console.log(JSON.stringify(result, null, 2));
}
main().catch(error => { console.error('Anchor stopped safely:', error instanceof Error ? error.message.slice(0, 200) : 'Provider error; inspect public transaction before any retry'); process.exitCode = 1; });
