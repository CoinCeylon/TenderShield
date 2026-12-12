// M06-C3 privacy wording, kept free of Midnight runtime imports so pages can use it without
// pulling the ledger, proving or WASM code into the initial bundle.
/**
 * Privacy wording for the demonstration (M06-C3), matching procurement.compact: `submit` publishes only the
 * supplier identity and the sealed commitment; `reveal` discloses only the amount (`disclose(a)`); experience
 * and warranty are checked in the reveal circuit against the published minimums and the supplier's approved
 * ceilings but are never disclosed on-chain.
 */
export const PRIVACY_NOTE = 'Sealed submission makes only the supplier identity and the bid commitment public. The bid amount stays private until a successful reveal. Experience and warranty stay private on-chain: the reveal\'s zero-knowledge proof shows that they meet the published minimums and the supplier\'s approved ceilings without disclosing them. Private values shown on this page come from your local vault or the synthetic scenario definition; showing them to you does not disclose them on-chain.'
export const SEALED_BID_SUMMARY = 'LKR 16,500,000.00 (amount private until a successful reveal); experience 4 and warranty 2 years (private on-chain; checked by a zero-knowledge proof at reveal, never disclosed). Expected award: this bid, the only eligible one.'
export interface BidDisclosureInput { supplierIdentity: string; commitment: string; amount: bigint; experience: bigint; warranty: bigint }
/** Public and private rows for the submit and reveal review panels. Private rows are never presented as public. */
export function bidDisclosure(operation: 'submit' | 'reveal', b: BidDisclosureInput): { publicValues: [string, string][]; privateValues: [string, string][] } {
  const claims: [string, string] = ['Experience / warranty', `${b.experience} / ${b.warranty} years: private on-chain, never disclosed; ${operation === 'submit' ? 'checked by a zero-knowledge proof at reveal' : 'this reveal\'s zero-knowledge proof shows they meet the minimums and approved ceilings'}`]
  if (operation === 'submit') return {
    publicValues: [['Supplier identity (public)', b.supplierIdentity], ['Sealed commitment (public)', b.commitment]],
    privateValues: [['Bid amount', `${b.amount} cents (LKR): private until a successful reveal`], claims],
  }
  return {
    publicValues: [['Supplier identity (public)', b.supplierIdentity], ['Bid amount (public once this reveal is accepted)', `${b.amount} cents (LKR)`]],
    privateValues: [claims],
  }
}
