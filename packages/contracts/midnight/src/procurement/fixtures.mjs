import { randomBytes } from 'node:crypto';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger, pureCircuits } from '../../generated/procurement/contract/index.js';
export { ledger, pureCircuits };
export const phase={DRAFT:0,OPEN:1,REVEAL:2,EVALUATED:3,AWARDED:4,NO_AWARD:5,CANCELLED:6};
export const pad=text=>{const b=new Uint8Array(32);b.set(new TextEncoder().encode(text));return b;};
export const hex=b=>Buffer.from(b).toString('hex');
export function setup(count=4, overrides={}) {
 const buyerSecret=randomBytes(32),secrets=Array.from({length:16},()=>randomBytes(32)),nonces=Array.from({length:16},()=>randomBytes(32));
 const identities=secrets.map(s=>pureCircuits.identity(s));
 const rules={buyer:pureCircuits.identity(buyerSecret),tender:randomBytes(32),budget:2000000000n,submissionEnd:1000n,revealEnd:2000n,minExperience:3n,minWarranty:2n,...overrides};
 const suppliers=identities.map((identity,i)=>({identity,organization:pad(`synthetic-org-${i}`),experienceCeiling:10n,warrantyCeiling:5n,attestation:pad(`test-evidence-${i}`)}));
 const bids=secrets.map((identitySecret,i)=>({identitySecret,nonce:nonces[i],amount:[1800000000n,1650000000n,1550000000n,1720000000n][i]??1000000000n+BigInt(i),experience:[5n,4n,1n,6n][i]??5n,warranty:[3n,2n,1n,3n][i]??3n}));
 let input=bids[0];
 const witness=k=>({privateState})=>[privateState,input[k]];
 const contract=new Contract({identitySecret:witness('identitySecret'),bidAmount:witness('amount'),bidExperience:witness('experience'),bidWarranty:witness('warranty'),bidNonce:witness('nonce')});
 const fresh=async(config=rules,n=BigInt(count),members=suppliers)=>(await contract.initialState(rt.createConstructorContext({},'0'.repeat(64)),config,n,members)).currentContractState;
 const call=async(state,name,time,who=bids[0],address='ab'.repeat(32))=>{
  input=who;const result=await contract.impureCircuits[name](rt.createCircuitContext({circuitId:name,contractAddress:address,coinPublicKeyOrZswapState:'0'.repeat(64),contractState:state,privateState:{},time}));
  return {state:result.context.queryContexts[address].state,result};
 };
 const buyer={...bids[0],identitySecret:buyerSecret};
 return {contract,rules,suppliers,bids,identities,buyer,fresh,call};
}
export function bidEncoding(rules,supplier,bid,address='ab'.repeat(32)) {
 return {domain:pad('TenderShield.bid.v2'),version:2n,network:pad('midnight-preview'),address:Buffer.from(address,'hex'),tender:rules.tender,supplier,amount:bid.amount,experience:bid.experience,warranty:bid.warranty};
}
