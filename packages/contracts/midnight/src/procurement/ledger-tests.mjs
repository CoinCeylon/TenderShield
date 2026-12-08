// Genuine local proofs and reference-ledger execution. Never opens a wallet/submits publicly.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import * as lr from '@midnightntwrk/ledger-v9';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProvingProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { setup, ledger } from './fixtures.mjs';
const now=Math.floor(Date.now()/1000),S=now+600,R=now+1200,ttl=new Date((now+3600)*1000);
const f=setup(16,{submissionEnd:BigInt(S),revealEnd:BigInt(R)});
const state=lr.ContractState.deserialize((await f.fresh()).serialize());
const names=['publish','cancel','advance','submit','reveal','evaluate','award','noAward'];
for(const name of names){const op=new lr.ContractOperation();op.verifierKey=await readFile(new URL(`../../generated/procurement/keys/${name}.verifier`,import.meta.url));state.setOperation(name,op);}
const deploy=new lr.ContractDeploy(state),address=deploy.address;
const provider=httpClientProvingProvider('http://127.0.0.1:6300',new NodeZkConfigProvider(fileURLToPath(new URL('../../generated/procurement',import.meta.url))),{timeout:180000});
const strict=new lr.WellFormedStrictness();strict.enforceBalancing=false;
const measurements=[],checks=[];
function apply(reference,proven,time){const checked=proven.bind().wellFormed(reference,strict,new Date(time*1000));return reference.apply(checked,new lr.TransactionContext(reference,{secondsSinceEpoch:BigInt(time),secondsSinceEpochErr:0,parentBlockHash:'0'.repeat(64),lastBlockTime:BigInt(time-6)}));}
const dp=await lr.Transaction.fromParts('undeployed',undefined,undefined,lr.Intent.new(ttl).addDeploy(deploy)).prove(provider,lr.CostModel.initialCostModel());
const [base,dr]=apply(lr.LedgerState.blank('undeployed'),dp,now);assert.equal(dr.type,'success');
const secrets=f.bids.flatMap(b=>[b.identitySecret,b.nonce]).concat([f.buyer.identitySecret]);
async function build(reference,name,time,bid=f.buyer,label=name){
 const start=performance.now();const call=await f.call(rt.ContractState.deserialize(reference.index(address).serialize()),name,time,bid,address);
 const [d]=call.result.context.callProofDataTrace;const rand=lr.communicationCommitmentRandomness();
 const query=new lr.QueryContext(reference.index(address).data,address);query.block={...query.block,secondsSinceEpoch:BigInt(time),secondsSinceEpochErr:0};
 const pre=new lr.PrePartitionContractCall(address,name,reference.index(address).operation(name),new lr.PreTranscript(query,d.publicTranscript,lr.communicationCommitment(d.input,d.output,rand)),d.privateTranscriptOutputs,d.input,d.output,rand,name);
 const unproven=lr.Transaction.fromParts('undeployed').addCalls({tag:'first'},[pre],reference.parameters,ttl);
 const constructionMs=performance.now()-start,proofStart=performance.now();const proven=await unproven.prove(provider,lr.CostModel.initialCostModel());
 const proofMs=performance.now()-proofStart;const calls=[...proven.intents.values()].flatMap(i=>i.actions).filter(a=>'proof' in a);
 const bytes=Buffer.from(proven.bind().serialize());
 assert.ok(!secrets.some(s=>bytes.includes(s)||bytes.includes(Buffer.from(Buffer.from(s).toString('hex')))),'private encoding appeared in public transaction');
 measurements.push({operation:label,constructionMs:Math.round(constructionMs),proofMs:Math.round(proofMs),proofBytes:calls.map(c=>c.proof.serialize().length),transactionBytes:bytes.length});
 console.log(JSON.stringify(measurements.at(-1)));return proven;
}
function success(ref,tx,time,label){const [after,r]=apply(ref,tx,time);assert.equal(r.type,'success',r.error);checks.push({name:label,result:'success',layer:'local LedgerState.apply'});return after;}
function rejection(ref,tx,time,label){let rejected=false,reason;try{const [,r]=apply(ref,tx,time);rejected=r.type!=='success';reason=r.error;}catch(e){rejected=true;reason=e.message;}assert.ok(rejected,label);checks.push({name:label,result:'rejected',reason,layer:'local reference ledger'});}
const published=success(base,await build(base,'publish',now),now,'publish');
success(base,await build(base,'cancel',now),now,'cancel draft');
const a=await build(published,'submit',S-1,f.bids[0]);
let ref=success(published,a,S-1,'submission before S');
rejection(published,a,S,'prepared submission at S');rejection(published,a,S+1,'prepared submission after S');
const stale=await build(published,'submit',S-1,f.bids[1],'stale submit');rejection(ref,stale,S-1,'stale accepted-index conflict');
ref=success(ref,await build(ref,'submit',S-1,f.bids[1],'rebuilt submit'),S-1,'rebuilt index 1');
for(let i=2;i<16;i++)ref=success(ref,await build(ref,'submit',S-1,{...f.bids[i],experience:5n,warranty:3n},`submit slot ${i}`),S-1,`slot ${i}`);
const beforeReveal=ref;
assert.equal(ledger(rt.ContractState.deserialize(ref.index(address).serialize()).data).nextIndex,16n);
const advance=await build(ref,'advance',S);rejection(ref,advance,S-1,'advance executed before S');ref=success(ref,advance,S,'advance at S');
const firstReveal=await build(ref,'reveal',S,f.bids[0]);
rejection(ref,firstReveal,S-1,'reveal executed before S');rejection(ref,firstReveal,R,'prepared reveal at R');rejection(ref,firstReveal,R+1,'prepared reveal after R');
ref=success(ref,firstReveal,S,'reveal at S');
for(let i=1;i<16;i++)ref=success(ref,await build(ref,'reveal',R-1,i===1?f.bids[i]:{...f.bids[i],experience:5n,warranty:3n},`reveal slot ${i}`),R-1,`reveal slot ${i}`);
const evalTx=await build(ref,'evaluate',R,f.buyer,'evaluate full 16');rejection(ref,evalTx,R-1,'evaluation executed before R');const evaluated=success(ref,evalTx,R,'evaluate at R');success(ref,evalTx,R+1,'evaluate after R');
const l=ledger(rt.ContractState.deserialize(evaluated.index(address).serialize()).data);assert.equal(l.winningIndex,4n);assert.equal(l.winningAmount,1000000004n);
success(evaluated,await build(evaluated,'award',R+1),R+1,'award computed winner');
const empty=success(published,await build(published,'evaluate',R,f.buyer,'evaluate zero bids'),R,'zero-bid evaluation');success(empty,await build(empty,'noAward',R+1),R+1,'noAward');
const withheld=success(beforeReveal,await build(beforeReveal,'evaluate',R,f.buyer,'evaluate sixteen unrevealed'),R,'unrevealed excluded');assert.equal(ledger(rt.ContractState.deserialize(withheld.index(address).serialize()).data).winnerPresent,false);
await writeFile('tmp/m02/ledger-results.json',JSON.stringify({checks,measurements,resourceUsage:process.resourceUsage(),limitation:'Genuine local proofs; fee balancing disabled. EX-01 applies; no independent completed-proof verification and no public transaction. Fixed synthetic block context, not public-network deadline evidence.'},null,2));
console.log(JSON.stringify({checks:checks.length,proofs:measurements.length,fullCapacity:true}));
