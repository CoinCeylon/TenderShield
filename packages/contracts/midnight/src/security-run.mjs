import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, open, unlink, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as lr from '@midnightntwrk/ledger-v9';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { deployContract, findDeployedContract, createCircuitMaintenanceTxInterface } from '@midnight-ntwrk/midnight-js-contracts';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProofProvider, httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { Contract, ledger, pureCircuits } from '../generated/security/contract/index.js';
import { openWallet, saveWallet, directory, verifyNetwork, endpoints } from './preview-wallet.mjs';
import { providersFor, record, loadRecord, summary } from './preview-providers.mjs';
const mode = process.argv[2];
assert.ok(['deploy','buyer','submit-a','submit-b','delayed','reveal-a','finalize','lock','remove-key','restore-key'].includes(mode));
const round = process.env.M01_SECURITY_ROUND ?? 'original';
assert.ok(['original','resume'].includes(round));
const prefix = round === 'original' ? 'security' : 'security-resume';
const op = `${prefix}-${mode}`;
const inputFile = `${directory}${prefix}-inputs.json`;
const lock = await open(`${directory}operation.lock`, 'wx', 0o600);
let wallet, pd, checkpoint;
const deadline = setTimeout(() => { console.error('Security experiment timed out; inspect journal before retry.'); process.exit(2); }, 1800000);
const assets = fileURLToPath(new URL('../generated/security', import.meta.url));
async function rpc(method, params=[]) { const r=await fetch(endpoints.rpc,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const b=await r.json();assert.ok(!b.error);return b.result; }
try {
 const opened = await openWallet(); wallet=opened.wallet;
 checkpoint=setInterval(()=>saveWallet(wallet).catch(()=>console.error('Snapshot save failed')),30000);
 console.log('Synchronizing existing Preview wallet for',op);
 const state=await wallet.waitForSyncedState(); await saveWallet(wallet);
 assert.ok(state.dust.balance(new Date())>0n); console.log('Synchronized; spendable DUST available.');
 let saved;
 try { const info=await lstat(inputFile);assert.ok(!info.isSymbolicLink()&&(info.mode&0o077)===0);saved=JSON.parse(await readFile(inputFile,'utf8')); }
 catch(e) { if(e.code!=='ENOENT')throw e;assert.equal(mode,'deploy');const now=Math.floor(Date.now()/1000);saved={buyer:randomBytes(32).toString('hex'),a:randomBytes(32).toString('hex'),b:randomBytes(32).toString('hex'),c:randomBytes(32).toString('hex'),nonce:randomBytes(32).toString('hex'),tender:randomBytes(32).toString('hex'),submissionEnd:now+900,revealEnd:now+1200};if(round==='resume'){const original=JSON.parse(await readFile(`${directory}security-inputs.json`,'utf8'));for(const k of ['buyer','a','b','c','nonce'])saved[k]=original[k];}await writeFile(inputFile,JSON.stringify(saved),{mode:0o600,flag:'wx'}); }
 const bytes=k=>Uint8Array.from(Buffer.from(saved[k],'hex'));
 const who=mode==='submit-b'?'b':mode==='delayed'?'c':['buyer','finalize','deploy','lock'].includes(mode)?'buyer':'a';
 const amount=73129n;
 const witnesses={identitySecret:({privateState})=>[privateState,bytes(who)],bidAmount:({privateState})=>[privateState,amount],bidExperience:({privateState})=>[privateState,7n],bidWarranty:({privateState})=>[privateState,3n],bidNonce:({privateState})=>[privateState,bytes('nonce')]};
 const compiledContract=CompiledContract.make('TenderShieldSecurity',Contract).pipe(CompiledContract.withWitnesses(witnesses),CompiledContract.withCompiledFileAssets(assets));
 const providers=await providersFor(wallet,opened.keystore,state,op);pd=providers.publicDataProvider;
 providers.zkConfigProvider=new NodeZkConfigProvider(assets);
 providers.proofProvider=httpClientProofProvider({url:'http://127.0.0.1:6300',zkConfigProvider:providers.zkConfigProvider});
 const prior=await loadRecord(`${op}-submission`);
 let address=(await loadRecord(`${prefix}-address`))?.address;
 let tx;
 if(prior) { console.log('Existing journal: confirmation only.');tx=await pd.watchForTxData(prior.identifiers[0],{maxWaitMs:120000}); }
 else if(mode==='deploy') {
  assert.ok(!address);await verifyNetwork();
  const deployed=await deployContract(providers,{compiledContract,privateStateId:'feasibility',initialPrivateState:{},args:[pureCircuits.identity(bytes('buyer')),bytes('tender'),100000n,BigInt(saved.submissionEnd),BigInt(saved.revealEnd),5n,2n]});
  address=deployed.deployTxData.public.contractAddress;await record(`${prefix}-address`,{address});tx=await pd.watchForDeployTxData(address,{maxWaitMs:180000});
 } else {
  assert.ok(address);await verifyNetwork();
  const before=await pd.queryContractState(address);const publicState=ledger(before.contractState.deserialize({v9:ContractState}).data);
  if(mode.startsWith('submit')||mode==='delayed')assert.ok(!publicState.submissions.member(pureCircuits.identity(bytes(who))));
  if(mode==='reveal-a')assert.ok(!publicState.opened.member(pureCircuits.identity(bytes('a'))));
  if(mode==='finalize')assert.equal(publicState.finalized,false);
  if(mode==='delayed') {
   const send=providers.midnightProvider.submitTx;
   providers.midnightProvider.submitTx=async transaction=>{
    console.log('Proof-bearing transaction prepared before deadline; holding until after deadline.');
    assert.ok(Math.floor(Date.now()/1000)<saved.submissionEnd, 'Preparation already late');
    await record(`${prefix}-delayed-prepared`,{preparedAt:Math.floor(Date.now()/1000),submissionEnd:saved.submissionEnd});
    while(Math.floor(Date.now()/1000)<=saved.submissionEnd+20) await new Promise(resolve=>setTimeout(resolve,10000));
    return send(transaction);
   };
  }
  if(mode==='lock') {
   const cs=before.contractState.deserialize({v9:lr.ContractState});assert.equal(cs.maintenanceAuthority.threshold,1);
   const key=await providers.privateStateProvider.getSigningKey(address);assert.ok(key);
   const update=new lr.MaintenanceUpdate(address,[new lr.ReplaceAuthority(new lr.ContractMaintenanceAuthority([],1,cs.maintenanceAuthority.counter+1n))],cs.maintenanceAuthority.counter);
   const signed=update.addSignature(0n,lr.signData(key,update.dataToSign));
   const unbound=await lr.Transaction.fromParts('preview',undefined,undefined,lr.Intent.new(new Date(Date.now()+600000)).addMaintenanceUpdate(signed)).prove(httpClientProvingProvider('http://127.0.0.1:6300', providers.zkConfigProvider),lr.CostModel.initialCostModel());
   const recipe=await wallet.balanceUnboundTransaction(wallet.adoptTransaction(unbound.serialize(),'Unbound'),{ttl:new Date(Date.now()+600000)});
   const finalized=await wallet.finalizeRecipe(await wallet.signRecipe(recipe,opened.keystore.signDataAsync));
   const raw=lr.Transaction.deserialize('signature','proof','binding',finalized.serialize());
   await record(`${op}-submission`,{identifiers:raw.identifiers()});
   const id=await wallet.submitTransaction(finalized);tx=await pd.watchForTxData(id,{maxWaitMs:180000});
  } else {
   const contract = mode==='restore-key' ? undefined : await findDeployedContract(providers,{compiledContract,contractAddress:address,privateStateId:'feasibility'});
   const circuit=mode==='buyer'?'buyerOnly':mode.startsWith('submit')||mode==='delayed'?'submit':mode==='reveal-a'?'reveal':'finalize';
   const call = mode==='remove-key' ? await contract.circuitMaintenanceTx.buyerOnly.removeVerifierKey() : mode==='restore-key' ? await createCircuitMaintenanceTxInterface(providers,'buyerOnly',compiledContract,address).insertVerifierKey(await providers.zkConfigProvider.getVerifierKey('buyerOnly')) : await contract.callTx[circuit](...(mode==='reveal-a'?[pureCircuits.identity(bytes('a'))]:[]));
   tx=await pd.watchForTxData(call.public.txId,{maxWaitMs:180000});
  }
 }
 assert.ok(tx);if(mode!=='delayed')assert.equal(tx.status,'SucceedEntirely');const read=await pd.queryContractState(address);const cs=read.contractState.deserialize({v9:lr.ContractState});const value=ledger(read.contractState.deserialize({v9:ContractState}).data);
 const head=await rpc('chain_getFinalizedHead');const header=await rpc('chain_getHeader',[head]);const finalizedHeight=Number(BigInt(header.number));
 const canonical=await rpc('chain_getBlockHash',[tx.blockHeight]);assert.equal(canonical.replace(/^0x/,''),tx.blockHash.replace(/^0x/,''));assert.ok(finalizedHeight>=tx.blockHeight);
 const publicBytes=[Buffer.from(tx.tx.serialize()),Buffer.from(read.contractState.serialize())];
 const privateMatches=['buyer','a','b','c','nonce'].filter(k=>publicBytes.some(b=>b.includes(Buffer.from(bytes(k)))||b.includes(Buffer.from(saved[k]))));assert.deepEqual(privateMatches,[]);
 const amountEnc=Buffer.from(amount.toString(16).padStart(16,'0'),'hex');
 const result={operation:op,address,...summary(tx),nodeFinalizedHeight:finalizedHeight,canonicalBlockHashMatches:true,submissionEnd:saved.submissionEnd,revealEnd:saved.revealEnd,nextIndex:String(value.nextIndex),buyerActions:String(value.buyerActions),submissions:[...value.submissions].map(([k,v])=>[Buffer.from(k).toString('hex'),Buffer.from(v).toString('hex')]),indices:[...value.indices].map(([k,v])=>[Buffer.from(k).toString('hex'),String(v)]),revealedAmounts:[...value.amounts].map(([k,v])=>[Buffer.from(k).toString('hex'),String(v)]),finalized:value.finalized,maintenance:{committeeSize:cs.maintenanceAuthority.committee.length,threshold:cs.maintenanceAuthority.threshold,counter:String(cs.maintenanceAuthority.counter),buyerVerifierKeyBytes:cs.operation('buyerOnly')?.verifierKey?.length ?? 0},privateEncodingMatches:privateMatches,amountEncodingFound:publicBytes.some(b=>b.includes(amountEnc)||b.includes(Buffer.from(amountEnc).reverse()))};
 await record(`${op}-confirmed`,result);console.log(JSON.stringify(result));
} catch(error) { await record(`${op}-error`,{stage: error.method ?? 'construction-or-observation',name:error.name,code:error.code ?? null,observedAt:new Date().toISOString(),submissionJournalPresent:!!(await loadRecord(`${op}-submission`))}); console.error(JSON.stringify({operation:op,error:error.name,code:error.code,causeName:error.cause?.name,provider:error.provider,method:error.method,causeCode:error.cause?.code,causeFrames:error.cause?.stack?.split("\n").slice(1,3),tag:error._tag,frames:error.stack?.split('\n').slice(1,3)}));process.exitCode=1; }
finally {clearTimeout(deadline);clearInterval(checkpoint);if(wallet){await saveWallet(wallet).catch(()=>{});await wallet.stop();}if(pd)await pd.dispose();await lock.close();await unlink(`${directory}operation.lock`);}
