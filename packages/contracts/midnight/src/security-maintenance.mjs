import assert from 'node:assert/strict';
import * as lr from '@midnightntwrk/ledger-v9';
import { writeFile } from 'node:fs/promises';
const key=lr.sampleSigningKey(), vk=lr.signatureVerifyingKey(key);
const state=new lr.ContractState();state.maintenanceAuthority=new lr.ContractMaintenanceAuthority([vk],1);
const deployment=new lr.ContractDeploy(state);
const strict=new lr.WellFormedStrictness();strict.enforceBalancing=false;
const now=new Date(), ttl=new Date(now.getTime()+600000);
const block={secondsSinceEpoch:BigInt(Math.floor(now.getTime()/1000)),secondsSinceEpochErr:0,parentBlockHash:'0'.repeat(64),lastBlockTime:BigInt(Math.floor(now.getTime()/1000)-6)};
// No circuit calls/proofs: this is local maintenance/signature enforcement only.
const unexpected=async()=>{throw new Error('Unexpected proof request in maintenance-only test');};
const prover={prove:unexpected,check:unexpected,getVerifierKey:unexpected,lookupKey:unexpected};
let reference=lr.LedgerState.blank('undeployed');
async function apply(tx) { const proven=await tx.prove(prover,lr.CostModel.initialCostModel());const checked=proven.bind().wellFormed(reference,strict,now);return reference.apply(checked,new lr.TransactionContext(reference,block)); }
const [deployed,result]=await apply(lr.Transaction.fromParts('undeployed',undefined,undefined,lr.Intent.new(ttl).addDeploy(deployment)));assert.equal(result.type,'success');reference=deployed;
function update(authority, signingKey) { let u=new lr.MaintenanceUpdate(deployment.address,[new lr.ReplaceAuthority(authority)],reference.index(deployment.address).maintenanceAuthority.counter);if(signingKey)u=u.addSignature(0n,lr.signData(signingKey,u.dataToSign));return lr.Transaction.fromParts('undeployed',undefined,undefined,lr.Intent.new(ttl).addMaintenanceUpdate(u)); }
const outcomes=[];
async function rejected(name,tx) {let rejects=false,reason;try {const [,r]=await apply(tx);rejects=r.type!=='success';reason=r.error;}catch(error){rejects=true;reason=String(error.message);}assert.ok(rejects);outcomes.push({name,result:'rejected',reason,layer:'local reference ledger; fee balancing disabled; no circuit proof verification claimed'});}
await rejected('unauthorized maintenance signature',update(new lr.ContractMaintenanceAuthority([],1,1n),lr.sampleSigningKey()));
const [locked,r]=await apply(update(new lr.ContractMaintenanceAuthority([],1,1n),key));assert.equal(r.type,'success');reference=locked;assert.equal(reference.index(deployment.address).maintenanceAuthority.committee.length,0);outcomes.push({name:'authorized replacement with empty committee threshold one',result:'success',layer:'local reference ledger'});
await rejected('old maintenance key cannot restore authority',update(new lr.ContractMaintenanceAuthority([vk],1,2n),key));
await writeFile('tmp/m01-security/maintenance-local.json',JSON.stringify(outcomes,null,2));console.log(JSON.stringify(outcomes));
