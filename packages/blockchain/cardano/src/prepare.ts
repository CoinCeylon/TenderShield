import assert from 'node:assert/strict';
import { mkdir, writeFile, lstat, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MeshWallet, MeshTxBuilder, resolveTxHash } from '@meshsdk/core';
import { connectPreprod } from './provider.js';
import { LABEL, metadata, type Json } from './anchor.js';
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const directory = `${root}wallets/m01-cardano-preprod`;
let stage = 'identity';
try {
  const provider = await connectPreprod();
  stage = 'parameters';
  const params = await provider.fetchProtocolParameters();
  assert.ok(params.minFeeA > 0 && params.minFeeB > 0);
  stage = 'storage';
  execFileSync('git', ['check-ignore', '-q', 'wallets/m01-cardano-preprod/wallet.json'], { cwd: root });
  await mkdir(`${root}wallets`, { recursive: true, mode: 0o700 });
  assert.ok(!(await lstat(`${root}wallets`)).isSymbolicLink());
  let words: string[];
  try {
    await mkdir(directory, { mode: 0o700 });
    words = MeshWallet.brew() as string[];
    assert.ok(Array.isArray(words) && words.length === 24);
    await writeFile(`${directory}/wallet.json`, JSON.stringify({ network: 'preprod', words }), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
    for (const path of [directory, `${directory}/wallet.json`]) {
      const info = await lstat(path); assert.ok(!info.isSymbolicLink() && (info.mode & 0o077) === 0);
    }
    const saved = JSON.parse(await readFile(`${directory}/wallet.json`, 'utf8')) as { network: string; words: string[] };
    assert.equal(saved.network, 'preprod'); words = saved.words;
  }
  stage = 'wallet-runtime';
  const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words }, fetcher: provider, submitter: provider });
  await wallet.init();
  const address = await wallet.getChangeAddress(); assert.ok(address.startsWith('addr_test1'));
  await writeFile(`${directory}/public.json`, JSON.stringify({ network: 'preprod', address }, null, 2), { mode: 0o600 });
  const evidence = JSON.parse(await readFile(`${root}tmp/m01-cardano/evidence.canonical.json`, 'utf8')) as Json;
  // Explicitly synthetic, offline-only UTxO. Never submitted or counted as network execution.
  stage = 'synthetic-build';
  const unsigned = new MeshTxBuilder({ params, network: 'preprod' })
    .txIn('0'.repeat(64), 0, [{ unit: 'lovelace', quantity: '10000000' }], address)
    .txOut(address, [{ unit: 'lovelace', quantity: '2000000' }])
    .changeAddress(address).metadataValue(LABEL, metadata(evidence)).completeSync();
  stage = 'synthetic-sign';
  const signed = await wallet.signTx(unsigned);
  assert.equal(resolveTxHash(signed), resolveTxHash(unsigned));
  assert.notEqual(signed, unsigned);
  console.log('Local synthetic metadata construction/signing passed; no transaction submitted.');
  stage = 'utxo-read';
  const utxos = await provider.fetchAddressUTxOs(address);
  const lovelace = utxos.flatMap(u => u.output.amount).filter(a => a.unit === 'lovelace').reduce((sum,a) => sum + BigInt(a.quantity), 0n);
  console.log(JSON.stringify({ network: 'preprod', address, confirmedLovelace: String(lovelace), utxos: utxos.length, minFeeA: params.minFeeA, minFeeB: params.minFeeB }));
  console.log('If unfunded, select Preprod at https://docs.cardano.org/cardano-testnets/tools/faucet and request free test ADA for this public address. Never share wallet.json.');
} catch (error) {
  console.error('Preparation failed at', stage, error instanceof Error ? error.name : 'UnknownError'); process.exitCode = 1;
}
