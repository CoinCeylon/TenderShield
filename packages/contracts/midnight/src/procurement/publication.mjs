// Preparation and read-only verification only: no wallet creation, signing or submission API.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import * as lr from '@midnightntwrk/ledger-v9';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { Contract, ledger } from '../../generated/procurement/contract/index.js';
const normalize=value=>value instanceof Uint8Array?Uint8Array.from(value):Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,normalize(v)])):value;
export const circuitNames=['publish','cancel','advance','submit','reveal','evaluate','award','noAward'];
export const assets=fileURLToPath(new URL('../../generated/procurement',import.meta.url));
export function prepareDeployment(witnesses,rules,count,suppliers){
 return {compiledContract:CompiledContract.make('TenderShieldProcurementV2',Contract).pipe(CompiledContract.withWitnesses(witnesses),CompiledContract.withCompiledFileAssets(assets)),privateStateId:'procurement-v2',initialPrivateState:{},args:[rules,count,suppliers]};
}
export async function expectedOperations(){
 const operations=new Map();
 for(const name of circuitNames){const op=new lr.ContractOperation();op.verifierKey=await readFile(`${assets}/keys/${name}.verifier`);operations.set(name,op);}
 return operations;
}
export function verifyDraft(state,expected,operations,{locked=false}={}){
 const value=ledger(rt.ContractState.deserialize(state.serialize()).data);
 assert.equal(value.phase,0,'Contract is not DRAFT');assert.equal(value.nextIndex,0n);assert.equal(value.winnerPresent,false);
 assert.equal(value.commitments.size(),0n);assert.equal(value.slots.size(),0n);assert.equal(value.indices.size(),0n);
 assert.deepEqual(normalize(value.rules),normalize(expected.rules),'Rules mismatch');assert.equal(value.registryCount,expected.count);assert.equal(value.registry.size(),expected.count);
 for(const supplier of expected.suppliers.slice(0,Number(expected.count)))assert.deepEqual(normalize(value.registry.lookup(supplier.identity)),normalize(supplier),'Registry mismatch');
 assert.deepEqual(state.operations().sort(),[...operations.keys()].sort(),'Unexpected circuit set');
 for(const [name,op] of operations)assert.deepEqual(Buffer.from(state.operation(name).serialize()),Buffer.from(op.serialize()),'Circuit artifact mismatch');
 if(locked){assert.equal(state.maintenanceAuthority.committee.length,0,'Maintenance remains enabled');assert.equal(state.maintenanceAuthority.threshold,1,'Unexpected threshold');}
 return value;
}
export function prepareRevocation(address,state,expected,operations){
 verifyDraft(state,expected,operations);assert.ok(state.maintenanceAuthority.committee.length>0,'Already revoked');
 const counter=state.maintenanceAuthority.counter;
 return new lr.MaintenanceUpdate(address,[new lr.ReplaceAuthority(new lr.ContractMaintenanceAuthority([],1,counter+1n))],counter);
}
export async function verifyPublication({publicDataProvider,rpc,address,revocationId,expected,operations}){
 assert.equal(await rpc('system_chain',[]),'Midnight Preview');
 const tx=await publicDataProvider.watchForTxData(revocationId,{maxWaitMs:120000});assert.equal(tx.status,'SucceedEntirely');
 const head=await rpc('chain_getFinalizedHead',[]),header=await rpc('chain_getHeader',[head]);
 assert.ok(Number(BigInt(header.number))>=tx.blockHeight,'Revocation not finalized');
 assert.equal((await rpc('chain_getBlockHash',[tx.blockHeight])).replace(/^0x/,''),tx.blockHash.replace(/^0x/,''),'Noncanonical revocation');
 const raw=tx.tx.deserialize({v9:lr.Transaction});
 const update=[...raw.intents.values()].flatMap(i=>i.actions).find(a=>a instanceof lr.MaintenanceUpdate&&a.address===address);
 assert.ok(update,'Transaction does not revoke this contract');
 assert.ok(update.updates.some(u=>u instanceof lr.ReplaceAuthority&&u.authority.committee.length===0&&u.authority.threshold===1),'Missing authority revocation');
 const historical=await publicDataProvider.queryContractState(address,{type:'blockHeight',blockHeight:tx.blockHeight});assert.ok(historical);
 const historicalState=historical.contractState.deserialize({v9:lr.ContractState});verifyDraft(historicalState,expected,operations,{locked:true});
 assert.equal(historicalState.maintenanceAuthority.counter,update.counter+1n);
 const current=await publicDataProvider.queryContractState(address);assert.ok(current);
 verifyDraft(current.contractState.deserialize({v9:lr.ContractState}),expected,operations,{locked:true});
 return {address,revocationTxHash:tx.txHash,blockHash:tx.blockHash,blockHeight:tx.blockHeight,verifiedAt:new Date().toISOString(),keys:Object.fromEntries([...operations].map(([name,op])=>[name,createHash('sha256').update(op.serialize()).digest('hex')])),scope:'Client publication gate only; this receipt is not an on-chain authorization token.'};
}
