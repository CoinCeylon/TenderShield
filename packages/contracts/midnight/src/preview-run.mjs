import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import * as ledgerRuntime from '@midnightntwrk/ledger-v9';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { deployContract, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts';
import { SucceedEntirely, SegmentSuccess } from '@midnight-ntwrk/midnight-js-types';
import { isInsufficientDustForFeeError } from '@midnightntwrk/wallet-sdk';
import { Contract, ledger as readCounter } from '../generated/contract/index.js';
import { openWallet, saveWallet, directory, verifyNetwork } from './preview-wallet.mjs';
import { assets, providersFor, publicProvider, record, loadRecord, summary } from './preview-providers.mjs';

const mode = process.argv[2];
assert.ok(['register', 'deploy', 'invoke'].includes(mode), 'Usage: preview-run.mjs register|deploy|invoke');
const lock = await open(`${directory}operation.lock`, 'wx', 0o600);
let wallet, publicDataProvider, checkpoint;
const deadline = setTimeout(() => { console.error('Operation timed out: inspect submission journal before retrying.'); process.exit(2); }, 1800000);
function confirmed(tx) {
  assert.equal(tx.status, SucceedEntirely);
  for (const status of tx.segmentStatusMap?.values() ?? []) assert.equal(status, SegmentSuccess);
}
try {
  const opened = await openWallet(); wallet = opened.wallet;
  const { keystore } = opened;
  console.log('Synchronizing existing Preview wallet.');
  checkpoint = setInterval(() => { saveWallet(wallet).catch(() => console.error('Wallet checkpoint failed')); }, 30000);
  const state = await wallet.waitForSyncedState();
  await saveWallet(wallet);
  console.log(JSON.stringify({ synced: true, nightStar: String(state.unshielded.balances[ledgerRuntime.unshieldedToken().raw] ?? 0n), dustSpeck: String(state.dust.balance(new Date())) }));
  await verifyNetwork();
  if (mode === 'register') {
    publicDataProvider = publicProvider();
    const prior = await loadRecord('register-submission');
    if (prior) {
      const tx = await publicDataProvider.watchForTxData(prior.identifiers[0], { maxWaitMs: 120000 });
      confirmed(tx); await record('register-confirmed', summary(tx));
      console.log(JSON.stringify(summary(tx)));
    } else {
      assert.equal(state.unshielded.balances[ledgerRuntime.unshieldedToken().raw], 5_000_000_000n);
      const coins = state.unshielded.availableCoins.filter(c => c.utxo.type === ledgerRuntime.unshieldedToken().raw && !c.meta.registeredForDustGeneration);
      assert.ok(coins.length > 0, 'No unregistered spendable NIGHT outputs');
      let recipe;
      try { recipe = await wallet.registerNightUtxosForDustGeneration(coins, keystore.getPublicKey(), keystore.signDataAsync); }
      catch (error) {
        if (!isInsufficientDustForFeeError(error) || error.estimate._tag !== 'Reachable') throw error;
        console.log('Waiting for the SDK projected registration fee.');
        await wallet.waitForGeneratedDust(coins, error.fee, { timeoutMs: 300000 });
        recipe = await wallet.registerNightUtxosForDustGeneration(coins, keystore.getPublicKey(), keystore.signDataAsync);
      }
      const tx = await wallet.finalizeRecipe(recipe);
      const raw = ledgerRuntime.Transaction.deserialize('signature', 'proof', 'binding', tx.serialize());
      const identifiers = raw.identifiers();
      await record('register-submission', { identifiers, transactionHex: Buffer.from(tx.serialize()).toString('hex'), submitted: false });
      const id = await wallet.submitTransaction(tx);
      await record('register-submission', { identifiers, transactionHex: Buffer.from(tx.serialize()).toString('hex'), submitted: true, id });
      console.log(JSON.stringify({ submittedIdentifier: id }));
      const found = await publicDataProvider.watchForTxData(id, { maxWaitMs: 180000 });
      confirmed(found); await record('register-confirmed', summary(found));
      console.log(JSON.stringify(summary(found)));
    }
  } else {
    assert.ok(state.dust.balance(new Date()) > 0n, 'No spendable DUST; synchronization/registration required');
    const factor = BigInt(`0x${randomBytes(15).toString('hex')}`);
    const compiledContract = CompiledContract.make('TenderShieldFeasibility', Contract).pipe(
      CompiledContract.withWitnesses({ privateFactor: ({ privateState }) => [privateState, factor] }),
      CompiledContract.withCompiledFileAssets(assets));
    const providers = await providersFor(wallet, keystore, state, mode);
    publicDataProvider = providers.publicDataProvider;
    if (mode === 'deploy') {
      assert.equal(await loadRecord('deploy-submission'), null, 'Deployment already journaled; inspect confirmation before retrying');
      const deployed = await deployContract(providers, { compiledContract, privateStateId: 'feasibility', initialPrivateState: {} });
      const address = deployed.deployTxData.public.contractAddress;
      await record('deployment-address', { address });
      const tx = await publicDataProvider.watchForDeployTxData(address, { maxWaitMs: 180000 });
      confirmed(tx);
      const read = await publicDataProvider.queryContractState(address);
      assert.ok(read); assert.equal(read.contractState.era, 'v9');
      const accepted = readCounter(read.contractState.deserialize({ v9: ContractState }).data).accepted;
      assert.equal(accepted, 0n);
      const evidence = { address, accepted: String(accepted), ...summary(tx) };
      await record('deploy-confirmed', evidence); console.log(JSON.stringify(evidence));
    } else {
      const deployment = await loadRecord('deploy-confirmed'); assert.ok(deployment);
      assert.equal(await loadRecord('invoke-submission'), null, 'Invocation already journaled; inspect confirmation before retrying');
      const address = deployment.address;
      const before = await publicDataProvider.queryContractState(address);
      assert.equal(readCounter(before.contractState.deserialize({ v9: ContractState }).data).accepted, 0n);
      const contract = await findDeployedContract(providers, { compiledContract, contractAddress: address, privateStateId: 'feasibility' });
      const call = await contract.callTx.demonstrate(factor * factor);
      const tx = await publicDataProvider.watchForTxData(call.public.txId, { maxWaitMs: 180000 });
      confirmed(tx);
      const after = await publicDataProvider.queryContractState(address);
      const accepted = readCounter(after.contractState.deserialize({ v9: ContractState }).data).accepted;
      assert.equal(accepted, 1n);
      // Inspect independently retrieved public bytes, without printing the witness or payload.
      const publicTx = Buffer.from(tx.tx.serialize());
      const publicState = Buffer.from(after.contractState.serialize());
      const be = Buffer.from(factor.toString(16).padStart(64, '0'), 'hex');
      const le = Buffer.from(be).reverse();
      const encodings = [be, le, Buffer.from(factor.toString()), Buffer.from(factor.toString(16))];
      const witnessBytesFound = [publicTx, publicState].some(bytes => encodings.some(value => bytes.includes(value)));
      const squareBE = Buffer.from((factor * factor).toString(16).padStart(64, '0'), 'hex');
      const squareEncodingFound = [publicTx, publicState].some(bytes => bytes.includes(squareBE) || bytes.includes(Buffer.from(squareBE).reverse()));
      const evidence = { address, before: '0', after: String(accepted), ...summary(tx), witnessBytesFound, squareEncodingFound,
        privacyLimit: 'Only direct fixed-width integer/hex/decimal witness encoding scan; not a confidentiality proof. Arithmetic fixture is not secure procurement.' };
      await record('invoke-confirmed', evidence); console.log(JSON.stringify(evidence));
      assert.equal(witnessBytesFound, false, 'Direct witness encoding found in retrieved public data');
    }
  }
  await saveWallet(wallet);
} catch (error) {
  // Do not print arbitrary SDK errors: their nested payload may hold private proving material.
  console.error(JSON.stringify({ stage: mode, error: error.name, tag: error._tag, code: error.code,
    causeName: error.cause?.name, causeTag: error.cause?._tag,
    frames: error.stack?.split('\n').slice(1, 4) }));
  process.exitCode = 1;
} finally {
  clearTimeout(deadline); clearInterval(checkpoint);
  if (wallet) { await saveWallet(wallet).catch(() => {}); await wallet.stop(); }
  if (publicDataProvider) await publicDataProvider.dispose();
  await lock.close(); await unlink(`${directory}operation.lock`);
}
