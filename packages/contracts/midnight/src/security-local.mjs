import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger, pureCircuits } from '../generated/security/contract/index.js';
const buyerSecret = randomBytes(32), supplierSecret = randomBytes(32), otherSecret = randomBytes(32), nonce = randomBytes(32);
const buyer = pureCircuits.identity(buyerSecret), supplier = pureCircuits.identity(supplierSecret), other = pureCircuits.identity(otherSecret), tender = randomBytes(32);
let input = { secret: supplierSecret, amount: 73129n, experience: 7n, warranty: 3n, nonce };
const witnesses = { identitySecret: ({ privateState }) => [privateState, input.secret], bidAmount: ({ privateState }) => [privateState, input.amount], bidExperience: ({ privateState }) => [privateState, input.experience], bidWarranty: ({ privateState }) => [privateState, input.warranty], bidNonce: ({ privateState }) => [privateState, input.nonce] };
const contract = new Contract(witnesses), address = rt.dummyContractAddress(), coin = '0'.repeat(64);
const fresh = async (t = tender) => (await contract.initialState(rt.createConstructorContext({}, coin), buyer, t, 100000n, 1000n, 2000n, 5n, 2n)).currentContractState;
async function call(state, name, time, args = []) {
 const result = await contract.impureCircuits[name](rt.createCircuitContext({ circuitId: name, contractAddress: address, coinPublicKeyOrZswapState: coin, contractState: state, privateState: {}, time }), ...args);
 return { state: result.context.queryContexts[address].state, result };
}
const checks = [];
async function test(name, fn) { const outcome = await fn(); checks.push({ name, result: outcome ?? 'passed', layer: 'generated Compact local execution; not network consensus' }); }
const original = { ...input };
let committed, revealed;
await test('authorized buyer', async () => { input.secret = buyerSecret; assert.equal(ledger((await call(await fresh(), 'buyerOnly', 900)).state).buyerActions, 1n); });
await test('unauthorized buyer', async () => { input.secret = otherSecret; await assert.rejects(() => fresh().then(s => call(s, 'buyerOnly', 900)), /unauthorized buyer/); });
input = { ...original };
await test('submit before deadline hides amount', async () => { committed = (await call(await fresh(), 'submit', 999)).state; assert.equal(ledger(committed).amounts.size(), 0n); assert.equal(ledger(committed).indices.lookup(supplier), 0n); });
for (const time of [1000, 1001]) await test(`submission rejected at ${time}`, async () => { await assert.rejects(() => fresh().then(s => call(s, 'submit', time)), /submission closed/); });
await test('reveal too early', () => assert.rejects(() => call(committed, 'reveal', 999, [supplier]), /reveal early/));
for (const time of [2000, 2001]) await test(`reveal rejected at ${time}`, () => assert.rejects(() => call(committed, 'reveal', time, [supplier]), /reveal closed/));
await test('duplicate submission and replacement', () => assert.rejects(() => call(committed, 'submit', 999), /duplicate supplier/));
for (const [field, value] of [['amount', 73130n], ['nonce', randomBytes(32)], ['experience', 8n], ['warranty', 4n]]) {
 await test(`reject changed ${field}`, async () => { input = { ...original, [field]: value }; await assert.rejects(() => call(committed, 'reveal', 1000, [supplier]), /opening mismatch/); });
}
await test('other identity cannot reveal victim', async () => { input = { ...original, secret: otherSecret }; await assert.rejects(() => call(committed, 'reveal', 1000, [supplier]), /unauthorized supplier/); });
input = { ...original };
await test('valid reveal exact phase start publishes amount and preserves index', async () => { revealed = (await call(committed, 'reveal', 1000, [supplier])).state; assert.equal(ledger(revealed).amounts.lookup(supplier), original.amount); assert.equal(ledger(revealed).indices.lookup(supplier), 0n); });
await test('duplicate reveal', () => assert.rejects(() => call(revealed, 'reveal', 1001, [supplier]), /duplicate reveal/));
await test('second supplier receives next index', async () => { input = { ...original, secret: otherSecret }; const next = (await call(committed, 'submit', 999)).state; assert.equal(ledger(next).indices.lookup(other), 1n); assert.equal(ledger(next).indices.lookup(supplier), 0n); });
await test('commitment binds tender and supplier', async () => { const args = [tender, supplier, original.amount, original.experience, original.warranty, nonce]; const c = pureCircuits.commitment(...args); assert.deepEqual(c, ledger(committed).submissions.lookup(supplier)); for (const i of [0,1]) { const changed = [...args]; changed[i] = randomBytes(32); assert.notDeepEqual(pureCircuits.commitment(...changed), c); } });
await test('bounded amount guessing with wrong nonce does not match', async () => { const expected = ledger(committed).submissions.lookup(supplier); const guessNonce = new Uint8Array(32); for (let a = 73100n; a < 73200n; a++) assert.notDeepEqual(pureCircuits.commitment(tender, supplier, a, 7n, 3n, guessNonce), expected); });
await test('finalize early rejected', async () => { input.secret = buyerSecret; await assert.rejects(() => call(revealed, 'finalize', 1999), /finalize early/); });
await test('finalize at end and reject repeat', async () => { input.secret = buyerSecret; const done = (await call(revealed, 'finalize', 2000)).state; assert.equal(ledger(done).finalized, true); await assert.rejects(() => call(done, 'finalize', 2000), /finalized/); });
await test('fixed published rules preserved across operations', async () => { const a=ledger(committed), b=ledger(revealed); for (const key of ['budget','submissionEnd','revealEnd','minExperience','minWarranty']) assert.equal(a[key], b[key]); assert.deepEqual(Object.keys(contract.impureCircuits).sort(), ['buyerOnly','finalize','reveal','submit']); });
await test('prepared transcript rejected at deadline by ledger VM', async () => {
 input = { ...original };
 const { result } = await call(await fresh(), 'submit', 999);
 const d = result.context.callProofDataTrace[0];
 const transcript = { gas: { readTime: 10n**18n, computeTime: 10n**18n, bytesWritten: 10n**9n, bytesDeleted: 10n**9n }, effects: d.finalQueryContext.effects, program: d.publicTranscript };
 const model = rt.CostModel.initialCostModel();
 const before = d.initialQueryContext;
 try { before.runTranscript(transcript, model); } catch { return 'blocked: valid replay control rejected; no timing inference'; }
 before.block = { ...before.block, secondsSinceEpoch: 1000n };
 assert.throws(() => before.runTranscript(transcript, model));
});
await test('conflicting submission transcript rejected; fresh retry receives next index', async () => {
 input = { ...original };
 const base = await fresh(); const first = await call(base, 'submit', 999);
 input = { ...original, secret: otherSecret }; const concurrent = await call(base, 'submit', 999);
 const d = concurrent.result.context.callProofDataTrace[0];
 try { d.initialQueryContext.runTranscript({ gas: { readTime: 10n**18n, computeTime: 10n**18n, bytesWritten: 10n**9n, bytesDeleted: 10n**9n }, effects: d.finalQueryContext.effects, program: d.publicTranscript }, rt.CostModel.initialCostModel()); } catch { return 'blocked: valid replay control rejected; no concurrency inference'; }
 const context = new rt.QueryContext(first.state, address); context.block = { ...d.initialQueryContext.block };
 assert.throws(() => context.runTranscript({ gas: { readTime: 10n**18n, computeTime: 10n**18n, bytesWritten: 10n**9n, bytesDeleted: 10n**9n }, effects: d.finalQueryContext.effects, program: d.publicTranscript }, rt.CostModel.initialCostModel()));
 const retry = await call(first.state, 'submit', 999);
 assert.equal(ledger(retry.state).indices.lookup(other), 1n);
});
if (process.argv.includes('--prove')) {
 input = { ...original };
 const { result } = await call(await fresh(), 'submit', 999);
 const [data] = result.context.callProofDataTrace;
 const config = new NodeZkConfigProvider(fileURLToPath(new URL('../generated/security', import.meta.url)));
 const provider = httpClientProvingProvider('http://127.0.0.1:6300', config, { timeout: 120000 });
 const preimage = rt.proofDataIntoSerializedPreimage(data.input, data.output, data.publicTranscript, data.privateTranscriptOutputs, 'submit');
 await provider.check(preimage, 'submit');
 const proof = await provider.prove(preimage, 'submit'); assert.ok(proof.length > 0);
 checks.push({ name: 'genuine submit proof generation', result: 'passed', layer: 'local proof server; not independent proof verification', bytes: proof.length });
 const altered = data.privateTranscriptOutputs.map((v,i) => i === 0 ? { ...v, value: new rt.CompactTypeBytes(32).toValue(randomBytes(32)) } : v);
 const invalid = rt.proofDataIntoSerializedPreimage(data.input, data.output, data.publicTranscript, altered, 'submit');
 await assert.rejects(() => provider.check(invalid, 'submit'));
 checks.push({ name: 'altered identity witness rejected by proof preimage check', result: 'passed', layer: 'local proof-server constraint check' });
}
await mkdir('tmp/m01-security' , { recursive: true });
await writeFile('tmp/m01-security/local-results.json', JSON.stringify({ checks, count: checks.length, note: 'No secret/witness values recorded. Time injected locally; no network enforcement inferred.' }, null, 2));
console.log(JSON.stringify({ passed: checks.filter(x=>x.result==='passed').length, blocked: checks.filter(x=>x.result!=='passed').length, scope: 'local Compact execution only' }));
