import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import * as lr from '@midnightntwrk/ledger-v9';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { Contract, ledger, pureCircuits } from '../generated/security/contract/index.js';
const secretA=randomBytes(32),secretB=randomBytes(32),nonce=randomBytes(32);let secret=secretA;
const witnesses={identitySecret:({privateState})=>[privateState,secret],bidAmount:({privateState})=>[privateState,73129n],bidExperience:({privateState})=>[privateState,7n],bidWarranty:({privateState})=>[privateState,3n],bidNonce:({privateState})=>[privateState,nonce]};
const contract=new Contract(witnesses), now=Math.floor(Date.now()/1000), end=now+1000;
const init=await contract.initialState(rt.createConstructorContext({},'0'.repeat(64)),pureCircuits.identity(secretA),randomBytes(32),100000n,BigInt(end),BigInt(end+1000),5n,2n);
const state=lr.ContractState.deserialize(init.currentContractState.serialize());
for(const name of ['buyerOnly','submit','reveal','finalize']){const op=new lr.ContractOperation();op.verifierKey=await readFile(new URL(`../generated/security/keys/${name}.verifier`,import.meta.url));state.setOperation(name,op);}
const deployment=new lr.ContractDeploy(state),address=deployment.address;
const provider=httpClientProvingProvider('http://127.0.0.1:6300',new NodeZkConfigProvider(fileURLToPath(new URL('../generated/security',import.meta.url))),{timeout:120000});
const strict=new lr.WellFormedStrictness();strict.enforceBalancing=false;
const ttl=new Date((end+2000)*1000);
async function apply(reference,tx,time){const checked=tx.bind().wellFormed(reference,strict,new Date(time*1000));return reference.apply(checked,new lr.TransactionContext(reference,{secondsSinceEpoch:BigInt(time),secondsSinceEpochErr:0,parentBlockHash:'0'.repeat(64),lastBlockTime:BigInt(time-6)}));}
const deployTx=await lr.Transaction.fromParts('undeployed',undefined,undefined,lr.Intent.new(ttl).addDeploy(deployment)).prove(provider,lr.CostModel.initialCostModel());
const [base,deployed]=await apply(lr.LedgerState.blank('undeployed'),deployTx,now);assert.equal(deployed.type,'success');
async function build(reference,identity){secret=identity;const result=await contract.impureCircuits.submit(rt.createCircuitContext({circuitId:'submit',contractAddress:address,coinPublicKeyOrZswapState:'0'.repeat(64),contractState:rt.ContractState.deserialize(reference.index(address).serialize()),privateState:{},time:end-1}));const [d]=result.context.callProofDataTrace;const rand=lr.communicationCommitmentRandomness();const comm=lr.communicationCommitment(d.input,d.output,rand);const call=new lr.PrePartitionContractCall(address,'submit',reference.index(address).operation('submit'),new lr.PreTranscript(new lr.QueryContext(reference.index(address).data,address),d.publicTranscript,comm),d.privateTranscriptOutputs,d.input,d.output,rand,'submit');return lr.Transaction.fromParts('undeployed').addCalls({tag:'first'},[call],reference.parameters,ttl).prove(provider,lr.CostModel.initialCostModel());}
const a=await build(base,secretA);const [afterA,aResult]=await apply(base,a,end-1);assert.equal(aResult.type,'success');
const outcomes=[{name:'positive ledger application before deadline',result:'success'}];
async function reject(name,reference,tx,time){let failed=false,reason,layer;try{const checked=tx.bind().wellFormed(reference,strict,new Date(time*1000));layer='LedgerState.apply';const [,r]=reference.apply(checked,new lr.TransactionContext(reference,{secondsSinceEpoch:BigInt(time),secondsSinceEpochErr:0,parentBlockHash:'0'.repeat(64),lastBlockTime:BigInt(time-6)}));failed=r.type!=='success';reason=r.error;}catch(error){failed=true;reason=String(error.message);layer ??= 'wellFormed';}assert.ok(failed);outcomes.push({name,result:'rejected',layer,reason});}
await reject('prepared before deadline applied exactly at deadline',base,a,end);
await reject('prepared before deadline applied after deadline',base,a,end+1);
const b=await build(base,secretB);await reject('concurrent stale submission index read',afterA,b,end-1);
const retry=await build(afterA,secretB);const [afterB,bResult]=await apply(afterA,retry,end-1);assert.equal(bResult.type,'success');
const decoded=ledger(rt.ContractState.deserialize(afterB.index(address).serialize()).data);assert.equal(decoded.indices.lookup(pureCircuits.identity(secretA)),0n);assert.equal(decoded.indices.lookup(pureCircuits.identity(secretB)),1n);
outcomes.push({name:'fresh retry receives next accepted index',result:'success'});
await writeFile('tmp/m01-security/ledger-local.json',JSON.stringify({outcomes,limitation:'Local reference ledger with genuine proofs; fee balancing disabled. WASM completed-proof verification remains untrusted. This tests state/time semantics only.'},null,2));console.log(JSON.stringify(outcomes));
