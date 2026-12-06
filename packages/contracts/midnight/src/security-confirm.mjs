import assert from 'node:assert/strict';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import * as lr from '@midnightntwrk/ledger-v9';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { ledger } from '../generated/security/contract/index.js';
import { directory, endpoints, verifyNetwork } from './preview-wallet.mjs';
import { publicProvider } from './preview-providers.mjs';
await verifyNetwork();
async function rpc(method,params=[]){const r=await fetch(endpoints.rpc,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const b=await r.json();assert.ok(!b.error);return b.result;}
const pd=publicProvider(), results=[];
try {
 const head=await rpc('chain_getFinalizedHead'), header=await rpc('chain_getHeader',[head]), finalizedHeight=Number(BigInt(header.number));
 const files=(await readdir(directory)).filter(f=>/^security-(resume-)?[a-z-]+-confirmed\.json$/.test(f)).sort();
 for(const file of files){
  const known=JSON.parse(await readFile(`${directory}${file}`,'utf8'));
  const tx=await pd.watchForTxData(known.txId,{maxWaitMs:120000});
  assert.equal(tx.txHash,known.txHash);assert.equal((await rpc('chain_getBlockHash',[tx.blockHeight])).replace(/^0x/,''),tx.blockHash.replace(/^0x/,''));assert.ok(finalizedHeight>=tx.blockHeight);
  const historical=await pd.queryContractState(known.address,{type:'blockHeight',blockHeight:tx.blockHeight});assert.ok(historical);
  const cs=historical.contractState.deserialize({v9:lr.ContractState}), l=ledger(historical.contractState.deserialize({v9:ContractState}).data);
  const raw=tx.tx.deserialize({v9:lr.Transaction});const calls=[...raw.intents.values()].flatMap(i=>i.actions).filter(a=>a.address===known.address&&'proof' in a);
  const data={operation:known.operation,address:known.address,txId:tx.txId,txHash:tx.txHash,blockHash:tx.blockHash,blockHeight:tx.blockHeight,status:tx.status,nodeFinalizedHeight:finalizedHeight,proofBytes:calls.map(c=>c.proof.serialize().length),rules:{budget:String(l.budget),submissionEnd:String(l.submissionEnd),revealEnd:String(l.revealEnd),minExperience:String(l.minExperience),minWarranty:String(l.minWarranty)},nextIndex:String(l.nextIndex),indices:[...l.indices].map(([k,v])=>[Buffer.from(k).toString('hex'),String(v)]),amounts:[...l.amounts].map(([k,v])=>[Buffer.from(k).toString('hex'),String(v)]),finalized:l.finalized,maintenance:{committeeSize:cs.maintenanceAuthority.committee.length,threshold:cs.maintenanceAuthority.threshold,counter:String(cs.maintenanceAuthority.counter),buyerVerifierKeyBytes:cs.operation('buyerOnly')?.verifierKey?.length ?? 0}};
  results.push(data);
 }
 await mkdir('tmp/m01-security',{recursive:true});await writeFile('tmp/m01-security/network-evidence.json',JSON.stringify({checkedAt:new Date().toISOString(),results},null,2));
 console.log(JSON.stringify({independentlyConfirmed:results.length,finalizedHeight,operations:results.map(r=>({operation:r.operation,status:r.status,proofBytes:r.proofBytes}))}));
}finally{await pd.dispose();}
