import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as ledgerRuntime from '@midnightntwrk/ledger-v9';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { SucceedEntirely, SegmentSuccess } from '@midnight-ntwrk/midnight-js-types';
import { ledger as readCounter } from '../generated/contract/index.js';
import { endpoints, verifyNetwork } from './preview-wallet.mjs';
import { loadRecord, record, publicProvider, summary } from './preview-providers.mjs';
await verifyNetwork();
async function rpc(method, params = []) {
  const response = await fetch(endpoints.rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  const body = await response.json(); assert.ok(!body.error); return body.result;
}
const provider = publicProvider();
try {
  const deployment = await loadRecord('deploy-confirmed');
  const invocation = await loadRecord('invoke-confirmed');
  assert.ok(deployment && invocation, 'Complete deployment and invocation before final confirmation');
  const results = {};
  for (const operation of ['register', 'deploy', 'invoke']) {
    const journal = await loadRecord(`${operation}-submission`); assert.ok(journal);
    const tx = await provider.watchForTxData(journal.identifiers[0], { maxWaitMs: 120000 });
    assert.equal(tx.status, SucceedEntirely);
    for (const status of tx.segmentStatusMap?.values() ?? []) assert.equal(status, SegmentSuccess);
    const finalizedHead = await rpc('chain_getFinalizedHead');
    const header = await rpc('chain_getHeader', [finalizedHead]);
    const finalizedHeight = Number(BigInt(header.number));
    assert.ok(finalizedHeight >= tx.blockHeight);
    const blockHash = await rpc('chain_getBlockHash', [tx.blockHeight]);
    assert.equal(blockHash.replace(/^0x/, ''), tx.blockHash.replace(/^0x/, ''));
    results[operation] = { ...summary(tx), fees: tx.fees, nodeFinalizedHeight: finalizedHeight, canonicalBlockHashMatches: true };
    if (operation === 'invoke') {
      const raw = tx.tx.deserialize({ v9: ledgerRuntime.Transaction });
      const calls = [...raw.intents.values()].flatMap(intent => intent.actions).filter(action => action.address === deployment.address && 'proof' in action);
      assert.equal(calls.length, 1); assert.equal(calls[0].proof.instance, 'proof');
      results.invocationProofBytes = calls[0].proof.serialize().length;
      assert.ok(results.invocationProofBytes > 0);
    }
  }
  for (const [label, evidence, expected] of [['initial', deployment, 0n], ['result', invocation, 1n]]) {
    const read = await provider.queryContractState(deployment.address, { type: 'blockHeight', blockHeight: evidence.blockHeight });
    assert.ok(read); assert.equal(read.contractState.era, 'v9');
    const accepted = readCounter(read.contractState.deserialize({ v9: ContractState }).data).accepted;
    assert.equal(accepted, expected);
    results[label] = { blockHeight: evidence.blockHeight, accepted: String(accepted) };
  }
  const current = await provider.queryContractState(deployment.address);
  const state = current.contractState.deserialize({ v9: ledgerRuntime.ContractState });
  const actualKey = state.operation('demonstrate').verifierKey;
  const compiledKey = await readFile(new URL('../generated/keys/demonstrate.verifier', import.meta.url));
  assert.deepEqual(Buffer.from(actualKey), compiledKey);
  results.verifierKeyMatchesCompiled = true;
  results.verifierKeySha256 = createHash('sha256').update(actualKey).digest('hex');
  results.address = deployment.address;
  await record('final-public-evidence', results);
  console.log(JSON.stringify(results));
} finally { await provider.dispose(); }
