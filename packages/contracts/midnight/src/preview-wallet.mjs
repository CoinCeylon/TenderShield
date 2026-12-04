import assert from 'node:assert/strict';
import { readFile, lstat, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WalletFacade, ShieldedWallet, DustWallet, UnshieldedWallet, PublicKey,
  NoOpTransactionHistoryStorage, WalletSeeds, createKeystore } from '@midnightntwrk/wallet-sdk';
export const directory = fileURLToPath(new URL('../../../../wallets/m01-preview/', import.meta.url));
export const endpoints = Object.freeze({ rpc: 'https://rpc.preview.midnight.network',
  http: 'https://indexer.preview.midnight.network/api/v4/graphql',
  ws: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws' });
export async function verifyNetwork() {
  const r = await fetch(endpoints.rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'system_chain', params: [] }), signal: AbortSignal.timeout(15000) });
  assert.equal((await r.json()).result, 'Midnight Preview');
}
export async function openWallet() {
  await verifyNetwork();
  for (const path of [directory, `${directory}master.seed`]) {
    const info = await lstat(path);
    assert.ok(!info.isSymbolicLink() && (info.mode & 0o077) === 0, 'Wallet storage must be private and not symlinked');
  }
  const master = await readFile(`${directory}master.seed`);
  const seeds = WalletSeeds.fromMasterSeed(master); master.fill(0);
  const keystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, 'preview');
  const descriptor = JSON.parse(await readFile(`${directory}public.json`, 'utf8'));
  assert.equal(descriptor.network, 'preview');
  assert.equal(keystore.getBech32Address().toString(), descriptor.address);
  let saved;
  try { saved = JSON.parse(await readFile(`${directory}snapshot.json`, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const wallet = await WalletFacade.init({
    configuration: { networkId: 'preview', indexerClientConnection: {
      indexerHttpUrl: endpoints.http, indexerWsUrl: endpoints.ws },
      provingServerUrl: new URL('http://127.0.0.1:6300'), relayURL: new URL('wss://rpc.preview.midnight.network'),
      txHistoryStorage: new NoOpTransactionHistoryStorage(),
      costParameters: { additionalFeeOverhead: 300_000_000_000_000n, feeBlocksMargin: 5 } },
    shielded: cfg => saved ? ShieldedWallet(cfg).restore(saved.shielded) : ShieldedWallet(cfg).startWithSeed(seeds.shielded),
    unshielded: cfg => saved ? UnshieldedWallet(cfg).restore(saved.unshielded) : UnshieldedWallet(cfg).startWithPublicKey(PublicKey.fromKeyStore(keystore)),
    dust: cfg => saved ? DustWallet(cfg).restore(saved.dust) : DustWallet(cfg).startWithSeed(seeds.dust),
  });
  await wallet.start(seeds);
  return { wallet, keystore };
}
export async function saveWallet(wallet) {
  const snapshot = { shielded: await wallet.shielded.serializeState(), unshielded: await wallet.unshielded.serializeState(), dust: await wallet.dust.serializeState() };
  await writeFile(`${directory}snapshot.json.tmp`, JSON.stringify(snapshot), { mode: 0o600 });
  await rename(`${directory}snapshot.json.tmp`, `${directory}snapshot.json`);
}
