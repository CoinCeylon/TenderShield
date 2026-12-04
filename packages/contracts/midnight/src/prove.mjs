import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as runtime from '@midnight-ntwrk/compact-runtime';
import { httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { Contract, ledger } from '../generated/contract/index.js';

// Ephemeral test witness, never logged or persisted. No wallet is created.
const factor = BigInt(`0x${randomBytes(15).toString('hex')}`);
const expected = runtime.bigIntModFr(factor * factor);
const coinPublicKey = '0'.repeat(64); // Explicit local context placeholder, not a wallet.
const contract = new Contract({ privateFactor: ({ privateState }) => [privateState, factor] });
const initial = await contract.initialState(runtime.createConstructorContext({}, coinPublicKey));
const context = () => runtime.createCircuitContext({
  circuitId: 'demonstrate', contractAddress: runtime.dummyContractAddress(),
  coinPublicKeyOrZswapState: coinPublicKey,
  contractState: initial.currentContractState, privateState: initial.currentPrivateState,
});
const result = await contract.impureCircuits.demonstrate(context(), expected);
assert.equal(ledger(result.context.queryContexts[runtime.dummyContractAddress()].state).accepted, 1n);
await assert.rejects(
  () => contract.impureCircuits.demonstrate(context(), runtime.bigIntModFr(expected + 1n)),
  /invalid private factor/,
);
console.log('Local execution passed; invalid witness/public-input relation rejected by generated circuit assertion.');
assert.equal(result.context.callProofDataTrace.length, 1);
const [proofData] = result.context.callProofDataTrace;
const preimage = runtime.proofDataIntoSerializedPreimage(
  proofData.input, proofData.output, proofData.publicTranscript,
  proofData.privateTranscriptOutputs, 'demonstrate',
);
const endpoint = 'http://127.0.0.1:6300';
assert.equal(await (await fetch(`${endpoint}/version`)).text(), '9.0.2');
const config = new NodeZkConfigProvider(fileURLToPath(new URL('../generated', import.meta.url)));
const provider = httpClientProvingProvider(endpoint, config, { timeout: 120_000 });
await provider.check(preimage, 'demonstrate');
console.log('Proof-server preimage check passed (not completed-proof verification).');
assert.equal(proofData.privateTranscriptOutputs.length, 1);
const invalidOutputs = proofData.privateTranscriptOutputs.map((output) => ({
  ...output, value: runtime.bigIntToValue(factor + 1n),
}));
const invalidPreimage = runtime.proofDataIntoSerializedPreimage(
  proofData.input, proofData.output, proofData.publicTranscript, invalidOutputs, 'demonstrate',
);
await assert.rejects(() => provider.check(invalidPreimage, 'demonstrate'), /code="400"/);
console.log('Altered private witness rejected by proof-server preimage check with HTTP 400; not a tampered-proof verification test.');

const start = performance.now();
const proof = await provider.prove(preimage, 'demonstrate');
assert.ok(proof.length > 0);
console.log(JSON.stringify({ stage: 'proof-generated', bytes: proof.length,
  sha256: createHash('sha256').update(proof).digest('hex'), milliseconds: Math.round(performance.now() - start) }));
console.log('Standalone completed-proof verification is not exposed by this provider; not claimed. No public transaction performed.');
