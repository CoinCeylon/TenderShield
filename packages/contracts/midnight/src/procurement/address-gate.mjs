import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import * as lr from '@midnightntwrk/ledger-v9';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { Contract, ledger } from '../../generated/address-gate/contract/index.js';
const contract=new Contract({});
const init=await contract.initialState(rt.createConstructorContext({},'0'.repeat(64)));
const state=lr.ContractState.deserialize(init.currentContractState.serialize());
const op=new lr.ContractOperation();op.verifierKey=await readFile(new URL('../../generated/address-gate/keys/capture.verifier',import.meta.url));state.setOperation('capture',op);
const deploy=new lr.ContractDeploy(state),address=deploy.address;
const provider=httpClientProvingProvider('http://127.0.0.1:6300',new NodeZkConfigProvider(fileURLToPath(new URL('../../generated/address-gate',import.meta.url))),{timeout:120000});
const now=Math.floor(Date.now()/1000),ttl=new Date((now+600)*1000),strict=new lr.WellFormedStrictness();strict.enforceBalancing=false;
const block={secondsSinceEpoch:BigInt(now),secondsSinceEpochErr:0,parentBlockHash:'0'.repeat(64),lastBlockTime:BigInt(now-6)};
async function apply(ref,tx){const p=await tx.prove(provider,lr.CostModel.initialCostModel());return ref.apply(p.bind().wellFormed(ref,strict,new Date(now*1000)),new lr.TransactionContext(ref,block));}
const [base,dr]=await apply(lr.LedgerState.blank('undeployed'),lr.Transaction.fromParts('undeployed',undefined,undefined,lr.Intent.new(ttl).addDeploy(deploy)));assert.equal(dr.type,'success');
async function build(contextAddress){const r=await contract.impureCircuits.capture(rt.createCircuitContext({circuitId:'capture',contractAddress:contextAddress,coinPublicKeyOrZswapState:'0'.repeat(64),contractState:rt.ContractState.deserialize(base.index(address).serialize()),privateState:{},time:now}));const [d]=r.context.callProofDataTrace;const rand=lr.communicationCommitmentRandomness();return lr.Transaction.fromParts('undeployed').addCalls({tag:'first'},[new lr.PrePartitionContractCall(address,'capture',base.index(address).operation('capture'),new lr.PreTranscript(new lr.QueryContext(base.index(address).data,address),d.publicTranscript,lr.communicationCommitment(d.input,d.output,rand)),d.privateTranscriptOutputs,d.input,d.output,rand,'capture')],base.parameters,ttl);}
const [after,result]=await apply(base,await build(address));assert.equal(result.type,'success');assert.equal(Buffer.from(ledger(rt.ContractState.deserialize(after.index(address).serialize()).data).observed).toString('hex'),address);
let rejected=false,reason;try{const [,r]=await apply(base,await build('11'.repeat(32)));rejected=r.type!=='success';reason=r.error;}catch(e){rejected=true;reason=e.message;}assert.ok(rejected);
const evidence={supported:true,positive:'kernel.self equals deployed local ledger address',spoofedContextRejected:rejected,reason,limitation:'Local ledger with fee balancing disabled; EX-01 applies; no public transaction.'};
await writeFile('tmp/m02/address-gate.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
