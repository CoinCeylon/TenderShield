import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as runtime from '@midnight-ntwrk/compact-runtime';
import * as ledger from '@midnightntwrk/ledger-v9';
import { httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { Contract, ledger as readCounter } from '../generated/contract/index.js';

// In-memory reference ledger only. Nothing is sent to a public network.
const network = 'undeployed';
const now = new Date();
const ttl = new Date(now.getTime() + 600_000);
const strict = new ledger.WellFormedStrictness();
strict.enforceBalancing = false; // Isolate proof validation; no funded wallet in this local fixture.
strict.verifyContractProofs = true;
strict.verifyNativeProofs = true;
strict.verifySignatures = true;
strict.enforceLimits = true;
const block = { secondsSinceEpoch: BigInt(Math.floor(now.getTime() / 1000)), secondsSinceEpochErr: 0,
  parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(Math.floor(now.getTime() / 1000) - 6) };
const config = new NodeZkConfigProvider(fileURLToPath(new URL('../generated', import.meta.url)));
const provider = httpClientProvingProvider('http://127.0.0.1:6300', config);
const factor = BigInt(`0x${randomBytes(15).toString('hex')}`);
const contract = new Contract({ privateFactor: ({ privateState }) => [privateState, factor] });
const coin = '0'.repeat(64);
const initial = await contract.initialState(runtime.createConstructorContext({}, coin));
const state = ledger.ContractState.deserialize(initial.currentContractState.serialize());
const operation = new ledger.ContractOperation();
operation.verifierKey = await readFile(new URL('../generated/keys/demonstrate.verifier', import.meta.url));
state.setOperation('demonstrate', operation);
const deployment = new ledger.ContractDeploy(state);
let reference = ledger.LedgerState.blank(network);
const deployTx = await ledger.Transaction.fromParts(network, undefined, undefined,
  ledger.Intent.new(ttl).addDeploy(deployment)).prove(provider, ledger.CostModel.initialCostModel());
const deployVerified = deployTx.wellFormed(reference, strict, now);
const [deployedState, deployResult] = reference.apply(deployVerified, new ledger.TransactionContext(reference, block));
assert.equal(deployResult.type, 'success');
reference = deployedState;
const circuit = await contract.impureCircuits.demonstrate(runtime.createCircuitContext({
  circuitId: 'demonstrate', contractAddress: deployment.address, coinPublicKeyOrZswapState: coin,
  contractState: initial.currentContractState, privateState: {},
}), runtime.bigIntModFr(factor * factor));
const [data] = circuit.context.callProofDataTrace;
const rand = ledger.communicationCommitmentRandomness();
const comm = ledger.communicationCommitment(data.input, data.output, rand);
const call = new ledger.PrePartitionContractCall(deployment.address, 'demonstrate', operation,
  new ledger.PreTranscript(new ledger.QueryContext(reference.index(deployment.address).data, deployment.address), data.publicTranscript, comm),
  data.privateTranscriptOutputs, data.input, data.output, rand, 'demonstrate');
const unproven = ledger.Transaction.fromParts(network).addCalls({ tag: 'first' }, [call], reference.parameters, ttl);
const proven = await unproven.prove(provider, ledger.CostModel.initialCostModel());
const verified = proven.bind().wellFormed(reference, strict, now);
const [after, applied] = reference.apply(verified, new ledger.TransactionContext(reference, block));
assert.equal(applied.type, 'success');
assert.equal(readCounter(runtime.ContractState.deserialize(after.index(deployment.address).serialize()).data).accepted, 1n);
console.log('Local transaction wellFormed and reference-ledger application passed; counter 0 -> 1. This alone is NOT cryptographic proof-verification evidence.');
// Mutate completed proof bytes at the supported provider boundary, not the preimage.
let alteredProofCount = 0;
const negativeTx = ledger.Transaction.fromParts(network).addCalls({ tag: 'first' }, [call], reference.parameters, ttl);
const altered = await negativeTx.prove({
  ...provider,
  prove: async (...args) => {
    const bytes = Uint8Array.from(await provider.prove(...args));
    bytes[Math.floor(bytes.length / 2)] ^= 1;
    alteredProofCount += 1;
    return bytes;
  },
}, ledger.CostModel.initialCostModel());
assert.equal(alteredProofCount, 1);
assert.equal(strict.verifyContractProofs, true);
let rejected = false;
try { altered.bind().wellFormed(reference, strict, now); } catch { rejected = true; }
if (rejected) {
  console.log('Altered completed proof transaction rejected; investigate the rejection reason before claiming cryptographic verification.');
} else {
  console.error('BLOCKED: altered completed proof accepted by WASM wellFormed. Independent cryptographic verification remains unproven.');
}
// Keep this acceptance check visibly incomplete; do not turn the limitation into a passing test.
process.exitCode = 2;
