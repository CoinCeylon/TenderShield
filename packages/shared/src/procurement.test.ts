import { describe, expect, it } from 'vitest'
import { evaluateReference, MAX_AMOUNT, parseLkrCents } from './procurement.ts'
describe('independent procurement oracle', () => {
  it('selects minimum eligible revealed amount, ignoring withheld slots', () => {
    expect(evaluateReference([{supplier:'A',index:0n,amount:1800000000n,revealed:true},{supplier:'B',index:1n,amount:1650000000n,revealed:true},{supplier:'C',index:2n,amount:1550000000n,revealed:false},{supplier:'D',index:3n,amount:1720000000n,revealed:true}])).toEqual({present:true,supplier:'B',index:1n,amount:1650000000n})
  })
  it('ties use original index independent of input traversal', () => {
    expect(evaluateReference([{supplier:'B',index:1n,amount:10n,revealed:true},{supplier:'A',index:0n,amount:10n,revealed:true}])).toEqual({present:true,supplier:'A',index:0n,amount:10n})
  })
  it('handles empty, withheld and full capacity', () => {
    expect(evaluateReference([])).toEqual({present:false})
    expect(evaluateReference([{supplier:'A',index:0n,amount:0n,revealed:false}])).toEqual({present:false})
    expect(evaluateReference(Array.from({length:16},(_,i)=>({supplier:String(i),index:BigInt(i),amount:BigInt(16-i),revealed:true})))).toEqual({present:true,supplier:'15',index:15n,amount:1n})
  })
  it('rejects duplicated/out-of-range ordering and bad monetary values', () => {
    const a={supplier:'A',index:0n,amount:1n,revealed:true}
    for(const slots of [[a,a],[{...a,index:16n}],[{...a,amount:0n}],[{...a,amount:MAX_AMOUNT+1n}],Array.from({length:17},(_,i)=>({...a,supplier:String(i),index:BigInt(i)}))]) expect(()=>evaluateReference(slots)).toThrow()
  })
  it('round-trips canonical cents without floating point', () => {
    expect(parseLkrCents('2000000000')).toBe(2000000000n)
    expect(parseLkrCents(MAX_AMOUNT.toString())).toBe(MAX_AMOUNT)
    for(const s of ['0','01','1.00','-1','1e3',(MAX_AMOUNT+1n).toString()]) expect(()=>parseLkrCents(s)).toThrow()
  })
})

import { newApplicationSecret, newPrivateBid } from './procurement.ts'
it('client bid constructor creates fresh openings and copies identity secrets', () => {
  const secret=newApplicationSecret(),a=newPrivateBid(secret,100n,3n,2n),b=newPrivateBid(secret,100n,3n,2n)
  expect(a.nonce.length).toBe(32);expect(b.nonce).not.toEqual(a.nonce)
  secret.fill(0);expect(a.identitySecret).not.toEqual(secret)
  expect(()=>newPrivateBid(new Uint8Array(31),1n,3n,2n)).toThrow()
  expect(()=>newPrivateBid(new Uint8Array(32),0n,3n,2n)).toThrow()
  expect(()=>newPrivateBid(new Uint8Array(32),1n,65536n,2n)).toThrow()
})
