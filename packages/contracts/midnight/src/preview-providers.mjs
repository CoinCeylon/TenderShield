import assert from 'node:assert/strict';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createLedger9WalletProvider, createLedger9MidnightProvider } from '@midnight-ntwrk/midnight-js-types';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import * as ledger from '@midnightntwrk/ledger-v9';
import { directory, endpoints, verifyNetwork, saveWallet } from './preview-wallet.mjs';
export const assets = fileURLToPath(new URL('../generated', import.meta.url));
export const publicProvider = () => indexerPublicDataProvider({ queryURL: endpoints.http, subscriptionURL: endpoints.ws });
export async function record(name, data) {
  assert.match(name, /^[a-z-]+$/);
  await writeFile(`${directory}${name}.json.tmp`, JSON.stringify(data, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n', { mode: 0o600 });
  await rename(`${directory}${name}.json.tmp`, `${directory}${name}.json`);
}
export async function loadRecord(name) {
  assert.match(name, /^[a-z-]+$/);
  try { return JSON.parse(await readFile(`${directory}${name}.json`, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}
export function summary(tx) {
  return { txId: tx.txId, identifiers: tx.identifiers, txHash: tx.txHash, blockHash: tx.blockHash,
    blockHeight: tx.blockHeight, status: tx.status, protocolVersion: tx.protocolVersion,
    segments: tx.segmentStatusMap ? [...tx.segmentStatusMap] : [] };
}
// Deliberately narrow disposable-test store: only empty fixture state and maintenance signing keys.
// Never stores the ephemeral private factor. Not a production encrypted private-state provider.
async function fixtureStore() {
  const data = await loadRecord('contract-private') ?? { states: {}, signingKeys: {} };
  const persist = () => record('contract-private', data);
  const addressKey = address => { assert.match(address, /^[a-fA-F0-9]{64}$/); return address.toLowerCase(); };
  return {
    forContract: address => {
      const key = addressKey(address);
      return { contractAddress: key,
        set: async (id, state) => { assert.deepEqual(state, {}); assert.equal(id, 'feasibility'); data.states[key] = {}; await persist(); },
        get: async id => { assert.equal(id, 'feasibility'); return data.states[key] ?? null; },
        remove: async () => { delete data.states[key]; await persist(); },
        clear: async () => { delete data.states[key]; await persist(); },
      };
    },
    setSigningKey: async (address, key) => { data.signingKeys[addressKey(address)] = key; await persist(); },
    getSigningKey: async address => data.signingKeys[addressKey(address)] ?? null,
    removeSigningKey: async address => { delete data.signingKeys[addressKey(address)]; await persist(); },
    clearAll: async () => { data.states = {}; await persist(); },
    clearSigningKeys: async () => { data.signingKeys = {}; await persist(); },
  };
}
export async function providersFor(wallet, keystore, state, operation) {
  const zkConfigProvider = new NodeZkConfigProvider(assets);
  const publicDataProvider = publicProvider();
  const walletProvider = createLedger9WalletProvider({
    getCoinPublicKey: () => state.shielded.coinPublicKey.toHexString(),
    getEncryptionPublicKey: () => state.shielded.encryptionPublicKey.toHexString(),
    balanceTx: async (tx, ttl) => {
      await verifyNetwork();
      const handle = wallet.adoptTransaction(tx.serialize(), 'Unbound');
      const recipe = await wallet.balanceUnboundTransaction(handle, { ttl });
      const signed = await wallet.signRecipe(recipe, keystore.signDataAsync);
      const finalized = await wallet.finalizeRecipe(signed);
      await saveWallet(wallet);
      return finalized.serialize();
    },
  });
  const midnightProvider = createLedger9MidnightProvider(async tx => {
    await verifyNetwork();
    assert.equal(await loadRecord(`${operation}-submission`), null, 'Existing submission journal: confirm it before retrying');
    const raw = ledger.Transaction.deserialize('signature', 'proof', 'binding', tx.serialize());
    const identifiers = raw.identifiers();
    const addresses = [...raw.intents.values()].flatMap(intent => intent.actions.map(action => action.address).filter(Boolean));
    await record(`${operation}-submission`, { identifiers, addresses, transactionHex: Buffer.from(tx.serialize()).toString('hex'), submitted: false });
    const id = await wallet.submitTransaction(wallet.adoptTransaction(tx.serialize(), 'Finalized'));
    await record(`${operation}-submission`, { identifiers, addresses, transactionHex: Buffer.from(tx.serialize()).toString('hex'), submitted: true, id });
    console.log(JSON.stringify({ operation, submittedIdentifier: id }));
    return id;
  });
  return { config: { networkId: 'preview', ttlSeconds: 1800 }, privateStateProvider: await fixtureStore(),
    publicDataProvider, zkConfigProvider, walletProvider, midnightProvider,
    proofProvider: httpClientProofProvider({ url: 'http://127.0.0.1:6300', zkConfigProvider }) };
}
