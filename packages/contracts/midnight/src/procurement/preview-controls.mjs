// Read-only public-state controls. No wallet, proof generation or transaction submission.
import assert from 'node:assert/strict';
import { readFile, writeFile, lstat } from 'node:fs/promises';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger, pureCircuits } from '../../generated/procurement/contract/index.js';
import { publicProvider, loadRecord } from '../preview-providers.mjs';
import { directory, verifyNetwork } from '../preview-wallet.mjs';
import { bidEncoding } from './fixtures.mjs';
const [scenario,mode]=process.argv.slice(2);assert.ok(['primary','capacity','empty','withheld'].includes(scenario));assert.ok(['open','reveal','revealed','late','evaluated','terminal'].includes(mode));
await verifyNetwork();const path=`${directory}procurement-${scenario}-inputs.json`;const info=await lstat(path);assert.ok(!info.isSymbolicLink()&&(info.mode&0o077)===0);
const input=JSON.parse(await readFile(path,'utf8')),address=(await loadRecord(`procurement-${scenario}-address`)).address;
const bytes=s=>Uint8Array.from(Buffer.from(s,'hex')),hex=b=>Buffer.from(b).toString('hex');
const pd=publicProvider(),results=[];
let active=input.bids[0];
const contract=new Contract({identitySecret:({privateState})=>[privateState,bytes(active.secret)],bidAmount:({privateState})=>[privateState,BigInt(active.amount)],bidExperience:({privateState})=>[privateState,BigInt(active.experience)],bidWarranty:({privateState})=>[privateState,BigInt(active.warranty)],bidNonce:({privateState})=>[privateState,bytes(active.nonce)]});
try{
 const observed=await pd.queryContractState(address);assert.ok(observed);const state=observed.contractState.deserialize({v9:rt.ContractState}),value=ledger(state.data),now=Math.floor(Date.now()/1000);
 const reject=async(name,circuit,who,pattern,time=now,contextAddress=address)=>{active=who;await assert.rejects(async()=>contract.impureCircuits[circuit](rt.createCircuitContext({circuitId:circuit,contractAddress:contextAddress,coinPublicKeyOrZswapState:'0'.repeat(64),contractState:state.data,privateState:{},time})),pattern);results.push({name,result:'rejected',layer:'generated Compact client execution against retrieved public state',injectedTime:time!==now,submissions:0});};
 const buyer={...input.bids[0],secret:input.buyer};
 if(mode==='open'){
  assert.equal(value.phase,1);assert.equal(value.nextIndex,BigInt(input.count));
  for(const [index,slot]of value.slots){assert.equal(slot.revealed,false);assert.equal(slot.amount,0n);const bid=input.bids[Number(index)],identity=pureCircuits.identity(bytes(bid.secret));assert.equal(hex(slot.supplier),hex(identity));const fields={amount:BigInt(bid.amount),experience:BigInt(bid.experience),warranty:BigInt(bid.warranty)};
   assert.equal(hex(value.commitments.lookup(identity)),hex(pureCircuits.encodeCommitment(bidEncoding(value.rules,identity,fields,address),bytes(bid.nonce))));
  }results.push({name:'pre-reveal slots conceal amounts and actual commitments match exact address-bound encoding',result:'passed',layer:'retrieved public state plus independent generated encoding'});
  if(input.count){await reject('duplicate submission','submit',input.bids[0],/duplicate submission/);await reject('early reveal','reveal',input.bids[0],/reveal early/);}
  await reject('unenrolled identity','submit',buyer,/not enrolled/);await reject('unauthorized buyer','publish',input.bids[0],/unauthorized buyer/);await reject('early evaluation','evaluate',buyer,/evaluation early/);
 }
 if(mode==='reveal'){
  if(scenario==='primary')await reject('ineligible lower-priced C','reveal',input.bids[2],/experience ineligible/);
  await reject('late submission','submit',input.bids[0],/submission closed|not open/);
  if(input.count){await reject('altered opening','reveal',{...input.bids[0],nonce:'ff'.repeat(32)},/opening mismatch/);
   const other=await loadRecord(`procurement-${scenario==='primary'?'capacity':'primary'}-address`);assert.ok(other);
   await reject('cross-contract replay context','reveal',input.bids[0],/opening mismatch/,now,other.address);
  }
  await reject('evaluation before R','evaluate',buyer,/evaluation early/);
 }
 if(mode==='revealed'){
  await reject('duplicate reveal','reveal',input.bids[0],/duplicate reveal/);
  assert.equal(value.slots.lookup(0n).revealed,true);assert.equal(value.slots.lookup(0n).amount,BigInt(input.bids[0].amount));
  results.push({name:'accepted reveal publicly discloses amount',result:'passed',layer:'retrieved public state'});
 }
 if(mode==='late'){
  await reject('reveal at observed time after R','reveal',input.bids[0],/reveal closed/);
 }
 if(mode==='evaluated'){
  assert.equal(value.phase,3);
  await reject('unauthorized award','award',input.bids[0],/unauthorized buyer/);
  if(value.winnerPresent)await reject('noAward with winner','noAward',buyer,/winner exists/);
  else await reject('award without winner','award',buyer,/no winner/);
 }
 if(mode==='terminal'){
  assert.ok([4,5].includes(value.phase));
  for(const circuit of ['publish','cancel','advance','submit','reveal','evaluate','award','noAward'])await reject(`terminal ${circuit}`,circuit,buyer,/not draft|not open|not reveal phase|not evaluable|not evaluated/);
 }
 const result={scenario,mode,address,observedAt:new Date().toISOString(),results,scope:'Read-only controls, not proof-generation, local-ledger or public-node rejection evidence. Cross-contract control substitutes local context over retrieved state; it is not a submitted replay.'};
 await writeFile(`tmp/m02-c/${scenario}-${mode}-controls.json`,JSON.stringify(result,null,2));console.log(JSON.stringify({scenario,mode,checks:results.length}));
}finally{await pd.dispose();}

// SDK transport timers can outlive disposed providers; exit only after cleanup above.
process.exit(process.exitCode ?? 0);
