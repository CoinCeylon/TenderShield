// Independent read-only refresh of every journaled M02 transaction and final outcome.
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import * as lr from '@midnightntwrk/ledger-v9';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { ledger, pureCircuits } from '../../generated/procurement/contract/index.js';
import { evaluateReference } from '../../../../shared/dist/procurement.js';
import { publicProvider, loadRecord, summary } from '../preview-providers.mjs';
import { directory, endpoints, verifyNetwork } from '../preview-wallet.mjs';
import { expectedOperations } from './publication.mjs';
const pd=publicProvider(),rows=[],states=[];
const rpc=async(method,params=[])=>{const r=await fetch(endpoints.rpc,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(20000)});const b=await r.json();assert.ok(!b.error);return b.result;};
const hex=b=>Buffer.from(b).toString('hex');
try{
 await verifyNetwork();const head=await rpc('chain_getFinalizedHead'),height=Number(BigInt((await rpc('chain_getHeader',[head])).number));
 const inputs=await Promise.all(['primary','capacity','empty','withheld'].map(s=>loadRecord(`procurement-${s}-inputs`)));
 const secrets=inputs.filter(Boolean).flatMap(d=>[d.buyer,...d.bids.flatMap(b=>[b.secret,b.nonce])]);
 const scan=b=>assert.ok(!secrets.some(s=>b.includes(Buffer.from(s,'hex'))||b.includes(Buffer.from(s))),'Private encoding found');
 const names=(await readdir(directory)).filter(n=>/^procurement-.*-confirmed\.json$/.test(n));
 for(const name of names){const saved=JSON.parse(await readFile(directory+name,'utf8'));if(!saved.txId)continue;
  const tx=await pd.watchForTxData(saved.txId,{maxWaitMs:120000});assert.equal(tx.status,'SucceedEntirely');assert.equal(tx.txHash,saved.txHash);assert.ok(height>=tx.blockHeight);assert.equal((await rpc('chain_getBlockHash',[tx.blockHeight])).replace(/^0x/,''),tx.blockHash.replace(/^0x/,''));
  const read=await pd.queryContractState(saved.address,{type:'blockHeight',blockHeight:tx.blockHeight});assert.ok(read);const value=ledger(read.contractState.deserialize({v9:rt.ContractState}).data);
  assert.equal(value.phase,saved.phase);assert.equal(String(value.nextIndex),saved.nextIndex);scan(Buffer.from(tx.tx.serialize()));scan(Buffer.from(read.contractState.serialize()));
  const raw=tx.tx.deserialize({v9:lr.Transaction});const proofBytes=[...raw.intents.values()].flatMap(i=>i.actions).filter(a=>a instanceof lr.ContractCall).map(a=>a.proof.serialize().length);
  rows.push({operation:saved.operation,address:saved.address,...summary(tx),phase:value.phase,nextIndex:String(value.nextIndex),proofBytes,transactionBytes:tx.tx.serialize().length,elapsedMs:saved.elapsedMs,proofTimingsMs:saved.proofTimingsMs,canonical:true,finalizedAtHeight:height});
 }
 const operations=await expectedOperations();
 for(const [i,scenario]of ['primary','capacity','empty','withheld'].entries()){
  const address=(await loadRecord(`procurement-${scenario}-address`))?.address;if(!address)continue;
  const read=await pd.queryContractState(address),cs=read.contractState.deserialize({v9:lr.ContractState}),value=ledger(read.contractState.deserialize({v9:rt.ContractState}).data);scan(Buffer.from(read.contractState.serialize()));
  assert.equal(cs.maintenanceAuthority.committee.length,0);assert.equal(cs.maintenanceAuthority.threshold,1);
  assert.deepEqual(cs.operations().sort(),[...operations.keys()].sort());for(const[name,op]of operations)assert.deepEqual(Buffer.from(cs.operation(name).serialize()),Buffer.from(op.serialize()));
  const slots=[...value.slots].map(([index,s])=>({index,supplier:hex(s.supplier),amount:s.amount,revealed:s.revealed}));
  const outcome=evaluateReference(slots);assert.equal(value.winnerPresent,outcome.present);
  if(outcome.present){assert.equal(hex(value.winner),outcome.supplier);assert.equal(value.winningAmount,outcome.amount);assert.equal(value.winningIndex,outcome.index);assert.equal(value.phase,4);}else assert.equal(value.phase,5);
  if(scenario==='primary'){assert.equal(value.winningAmount,1650000000n);assert.equal(value.winningIndex,1n);assert.equal(value.slots.lookup(2n).revealed,false);}
  if(scenario==='capacity'){assert.equal(value.nextIndex,16n);assert.equal(slots.filter(s=>s.revealed).length,16);assert.equal(value.winningAmount,900000000n);assert.equal(value.winningIndex,3n);assert.equal(slots.find(s=>s.index===9n).amount,900000000n);}
  if(scenario==='empty')assert.equal(value.nextIndex,0n);if(scenario==='withheld')assert.equal(value.nextIndex,1n);
  const input=inputs[i];assert.equal(value.rules.submissionEnd,BigInt(input.submissionEnd));assert.equal(value.rules.revealEnd,BigInt(input.revealEnd));assert.equal(value.registryCount,BigInt(input.count));assert.equal(hex(value.rules.buyer),hex(pureCircuits.identity(Buffer.from(input.buyer,'hex'))));
  states.push({scenario,address,phase:value.phase,nextIndex:value.nextIndex,outcome,slots,maintenance:{committee:0,threshold:1,counter:cs.maintenanceAuthority.counter}});
 }
 const result={observedAt:new Date().toISOString(),network:'Midnight Preview',finalizedHeight:height,rows:rows.sort((a,b)=>a.blockHeight-b.blockHeight),states,privateEncodingMatches:0,scope:'Indexer observations cross-checked with node canonical finalized blocks; no standalone cryptographic verification. Balance deltas are not transaction fees.'};
 await writeFile('tmp/m02-c/public-audit.json',JSON.stringify(result,(_,v)=>typeof v==='bigint'?String(v):v,2));console.log(JSON.stringify({transactions:rows.length,scenarios:states.length,finalizedHeight:height}));
}finally{await pd.dispose();}

// SDK transport timers can outlive disposed providers; exit only after cleanup above.
process.exit(process.exitCode ?? 0);
