// Authorized disposable Preview experiment only. Journals are never erased/replayed.
import assert from 'node:assert/strict';
import { open, readFile, writeFile, lstat, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import * as lr from '@midnightntwrk/ledger-v9';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { deployContract, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProofProvider, httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { openWallet, saveWallet, directory, endpoints } from '../preview-wallet.mjs';
import { providersFor, record, loadRecord, summary } from '../preview-providers.mjs';
import { assets, prepareDeployment, expectedOperations, verifyDraft, prepareRevocation, verifyPublication } from './publication.mjs';
import { pureCircuits, ledger } from '../../generated/procurement/contract/index.js';
import { pad } from './fixtures.mjs';
const [scenario,action,actor='buyer']=process.argv.slice(2);
assert.ok(['primary','capacity','empty','withheld'].includes(scenario));
assert.ok(['deploy','lock','publish','submit','reveal','advance','evaluate','award','no-award','inspect'].includes(action));
assert.match(actor,/^(buyer|[a-p])$/);
const prefix=`procurement-${scenario}`,op=`${prefix}-${action}-${actor}`;
const lock=await open(`${directory}operation.lock`,'wx',0o600);
let wallet,pd,checkpoint,input;let stage='readiness';
const timeout=setTimeout(()=>{console.error('Bounded operation timed out; inspect journal before resuming.');process.exit(2);},600000);
const rpc=async(method,params=[])=>{const r=await fetch(endpoints.rpc,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(20000)});const b=await r.json();assert.ok(!b.error);return b.result;};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bytes=s=>Uint8Array.from(Buffer.from(s,'hex'));
const hex=b=>Buffer.from(b).toString('hex');
try{
 assert.equal(await rpc('system_chain'),'Midnight Preview');
 const opened=await openWallet();wallet=opened.wallet;
 checkpoint=setInterval(()=>saveWallet(wallet).catch(()=>console.error('Snapshot checkpoint failed')),30000);
 console.log(JSON.stringify({operation:op,stage:'wallet-synchronization'}));
 const synced=await wallet.waitForSyncedState();await saveWallet(wallet);console.log(JSON.stringify({operation:op,stage:'wallet-synchronized'}));
 const dustBefore=synced.dust.balance(new Date());assert.ok(dustBefore>0n);
 const inputPath=`${directory}${prefix}-inputs.json`;
 try{const info=await lstat(inputPath);assert.ok(!info.isSymbolicLink()&&(info.mode&0o077)===0);input=JSON.parse(await readFile(inputPath,'utf8'));}
 catch(e){if(e.code!=='ENOENT')throw e;assert.equal(action,'deploy');
  const now=Math.floor(Date.now()/1000);input={network:'preview',buyer:randomBytes(32).toString('hex'),tender:randomBytes(32).toString('hex'),submissionEnd:now+1800,revealEnd:now+3000,count:{primary:4,capacity:16,empty:0,withheld:1}[scenario],bids:Array.from({length:16},(_,i)=>({secret:randomBytes(32).toString('hex'),nonce:randomBytes(32).toString('hex'),amount:String(scenario==='capacity'?(i===3||i===9?900000000:1000000000+i):[1800000000,1650000000,1550000000,1720000000][i]??1000000000+i),experience:scenario==='capacity'?5:[5,4,1,6][i]??5,warranty:scenario==='capacity'?3:[3,2,1,3][i]??3}))};
  await writeFile(inputPath,JSON.stringify(input),{mode:0o600,flag:'wx'});
 }
 assert.equal(input.network,'preview');
 const rules={buyer:pureCircuits.identity(bytes(input.buyer)),tender:bytes(input.tender),budget:2000000000n,submissionEnd:BigInt(input.submissionEnd),revealEnd:BigInt(input.revealEnd),minExperience:3n,minWarranty:2n};
 const suppliers=input.bids.map((b,i)=>({identity:pureCircuits.identity(bytes(b.secret)),organization:pad(`synthetic-org-${i}`),experienceCeiling:10n,warrantyCeiling:5n,attestation:pad(`test-evidence-${i}`)}));
 const expected={rules,count:BigInt(input.count),suppliers},operations=await expectedOperations();
 const selected=input.bids[actor==='buyer'?0:actor.charCodeAt(0)-97];
 const witnesses={identitySecret:({privateState})=>[privateState,bytes(actor==='buyer'?input.buyer:selected.secret)],bidAmount:({privateState})=>[privateState,BigInt(selected.amount)],bidExperience:({privateState})=>[privateState,BigInt(selected.experience)],bidWarranty:({privateState})=>[privateState,BigInt(selected.warranty)],bidNonce:({privateState})=>[privateState,bytes(selected.nonce)]};
 const request=prepareDeployment(witnesses,rules,expected.count,suppliers);request.privateStateId='feasibility';
 const providers=await providersFor(wallet,opened.keystore,synced,op);pd=providers.publicDataProvider;
 providers.zkConfigProvider=new NodeZkConfigProvider(assets);
 const prover=httpClientProofProvider({url:'http://127.0.0.1:6300',zkConfigProvider:providers.zkConfigProvider});
 const proofTimings=[];providers.proofProvider={...prover,proveTx:async(...args)=>{const start=performance.now();const result=await prover.proveTx(...args);proofTimings.push(Math.round(performance.now()-start));return result;}};
 let address=(await loadRecord(`${prefix}-address`))?.address;
 const prior=await loadRecord(`${op}-submission`);let tx;const started=performance.now();
 if(prior){stage='prior-submission-observation';tx=await pd.watchForTxData(prior.identifiers[0],{maxWaitMs:180000});if(!address&&action==='deploy'){assert.equal(prior.addresses.length,1);address=prior.addresses[0];await record(`${prefix}-address`,{address});}}
 else if(action==='deploy'){
  stage='deployment';assert.ok(!address);assert.ok(input.submissionEnd-Math.floor(Date.now()/1000)>1200,'Insufficient submission margin');
  const deployed=await deployContract(providers,request);address=deployed.deployTxData.public.contractAddress;
  await record(`${prefix}-address`,{address});tx=await pd.watchForDeployTxData(address,{maxWaitMs:180000});
 }else{
  assert.ok(address);const before=await pd.queryContractState(address);assert.ok(before);const cs=before.contractState.deserialize({v9:lr.ContractState});
  if(action==='lock'){
   stage='revocation';const update=prepareRevocation(address,cs,expected,operations);const key=await providers.privateStateProvider.getSigningKey(address);assert.ok(key);
   const signed=update.addSignature(0n,lr.signData(key,update.dataToSign));
   const ttl=new Date(Date.now()+600000);
   const unbound=await lr.Transaction.fromParts('preview',undefined,undefined,lr.Intent.new(ttl).addMaintenanceUpdate(signed)).prove(httpClientProvingProvider('http://127.0.0.1:6300',providers.zkConfigProvider),lr.CostModel.initialCostModel());
   const recipe=await wallet.balanceUnboundTransaction(wallet.adoptTransaction(unbound.serialize(),'Unbound'),{ttl});
   const finalized=await wallet.finalizeRecipe(await wallet.signRecipe(recipe,opened.keystore.signDataAsync));
   const raw=lr.Transaction.deserialize('signature','proof','binding',finalized.serialize());
   await record(`${op}-submission`,{identifiers:raw.identifiers(),addresses:[address],transactionHex:hex(finalized.serialize()),submitted:false});
   const id=await wallet.submitTransaction(finalized);tx=await pd.watchForTxData(id,{maxWaitMs:180000});
  }else if(action!=='inspect'){
   if(action==='publish'){
    stage='publication-gate';const revoked=await loadRecord(`${prefix}-lock-buyer-confirmed`);assert.ok(revoked);
    const receipt=await verifyPublication({publicDataProvider:pd,rpc,address,revocationId:revoked.txId,expected,operations});await record(`${prefix}-publication-gate`,receipt);
   }else{
    assert.ok(await loadRecord(`${prefix}-publication-gate`),'Missing verified publication gate');
    assert.equal(cs.maintenanceAuthority.committee.length,0);assert.equal(cs.maintenanceAuthority.threshold,1);
    for(const [name,expectedOp]of operations)assert.deepEqual(Buffer.from(cs.operation(name).serialize()),Buffer.from(expectedOp.serialize()));
   }
   stage='circuit-construction-proof-submission';
   const deployed=await findDeployedContract(providers,{compiledContract:request.compiledContract,contractAddress:address,privateStateId:'feasibility'});
   const call=await deployed.callTx[action==='no-award'?'noAward':action]();tx=await pd.watchForTxData(call.public.txId,{maxWaitMs:180000});
  }
 }
 stage='independent-confirmation';let finalizedHeight;
 if(tx){assert.equal(tx.status,'SucceedEntirely');for(let i=0;i<30;i++){const h=await rpc('chain_getFinalizedHead');finalizedHeight=Number(BigInt((await rpc('chain_getHeader',[h])).number));if(finalizedHeight>=tx.blockHeight)break;await delay(2000);}assert.ok(finalizedHeight>=tx.blockHeight);assert.equal((await rpc('chain_getBlockHash',[tx.blockHeight])).replace(/^0x/,''),tx.blockHash.replace(/^0x/,''));}
 const read=await pd.queryContractState(address,tx?{type:'blockHeight',blockHeight:tx.blockHeight}:undefined);assert.ok(read);
 const cs=read.contractState.deserialize({v9:lr.ContractState}),value=ledger(read.contractState.deserialize({v9:rt.ContractState}).data);
 if(action==='deploy'||action==='lock')verifyDraft(cs,expected,operations,{locked:action==='lock'});
 const publicBytes=[Buffer.from(read.contractState.serialize()),...(tx?[Buffer.from(tx.tx.serialize())]:[])];
 const secrets=[input.buyer,...input.bids.flatMap(b=>[b.secret,b.nonce])];
 assert.ok(!secrets.some(s=>publicBytes.some(b=>b.includes(Buffer.from(s,'hex'))||b.includes(Buffer.from(s)))),'Private encoding disclosure');
 const result={scenario,operation:op,address,...(tx?summary(tx):{}),observedAt:new Date().toISOString(),finalizedHeight,canonicalBlockVerified:!!tx,submissionEnd:input.submissionEnd,revealEnd:input.revealEnd,elapsedMs:Math.round(performance.now()-started),proofTimingsMs:proofTimings,dustBalanceBefore:String(dustBefore),phase:value.phase,nextIndex:String(value.nextIndex),winnerPresent:value.winnerPresent,winner:hex(value.winner),winningAmount:String(value.winningAmount),winningIndex:String(value.winningIndex),slots:[...value.slots].map(([i,s])=>({index:String(i),supplier:hex(s.supplier),revealed:s.revealed,amount:String(s.amount)})),maintenance:{committee:cs.maintenanceAuthority.committee.length,threshold:cs.maintenanceAuthority.threshold,counter:String(cs.maintenanceAuthority.counter)},privateEncodingMatches:0};
 await record(`${op}-confirmed`,result);console.log(JSON.stringify(result));
}catch(error){await record(`${op}-error`,{stage,name:error.name,code:error.code??null,submissionJournalPresent:!!await loadRecord(`${op}-submission`),at:new Date().toISOString()});console.error(JSON.stringify({stage,name:error.name,code:error.code,frames:error.stack?.split('\n').slice(1,3)}));process.exitCode=1;}
finally{clearTimeout(timeout);clearInterval(checkpoint);if(wallet){await saveWallet(wallet).catch(()=>{});await wallet.stop();}if(pd)await pd.dispose();await lock.close();await unlink(`${directory}operation.lock`);}

// SDK transport timers can outlive disposed providers; exit only after cleanup above.
process.exit(process.exitCode ?? 0);
