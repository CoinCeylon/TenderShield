// Independent reference oracle for contract tests; never authoritative backend selection.
export const MAX_SUPPLIERS = 16
export const MAX_AMOUNT = (1n << 64n) - 1n
export interface RevealedSlot { supplier: string; index: bigint; amount: bigint; revealed: boolean }
export type ReferenceOutcome = { present: false } | { present: true; supplier: string; index: bigint; amount: bigint }
export function evaluateReference(slots: readonly RevealedSlot[]): ReferenceOutcome {
  if (slots.length > MAX_SUPPLIERS) throw new Error('capacity')
  const indices = new Set<bigint>(), suppliers = new Set<string>()
  let winner: ReferenceOutcome = { present: false }
  for (const slot of slots) {
    if (slot.index < 0n || slot.index >= 16n || indices.has(slot.index) || suppliers.has(slot.supplier)) throw new Error('invalid accepted order')
    indices.add(slot.index); suppliers.add(slot.supplier)
    if (!slot.revealed) continue
    if (slot.amount <= 0n || slot.amount > MAX_AMOUNT) throw new Error('amount range')
    if (!winner.present || slot.amount < winner.amount || (slot.amount === winner.amount && slot.index < winner.index)) {
      winner = { present: true, supplier: slot.supplier, index: slot.index, amount: slot.amount }
    }
  }
  return winner
}
export function parseLkrCents(value: string): bigint {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) throw new Error('noncanonical cents')
  const n = BigInt(value)
  if (n <= 0n || n > MAX_AMOUNT) throw new Error('amount range')
  return n
}
// Client-only witness boundary. Never accept this structure in an API/Prisma schema.
export interface PrivateBidV2 {
  identitySecret: Uint8Array
  nonce: Uint8Array
  amount: bigint
  experience: bigint
  warranty: bigint
}
export interface PrivateBidContext { network: 'midnight-preview'; contract: string; tender: string; supplier: string }
export interface EncryptedBidStore {
  save(context: PrivateBidContext, bid: PrivateBidV2): Promise<void>
  load(context: PrivateBidContext): Promise<PrivateBidV2 | undefined>
  exportEncryptedBackup(): Promise<Uint8Array>
  importEncryptedBackup(backup: Uint8Array): Promise<void>
}
// Local-client constructors. No persistence, networking or logging occurs here.
export function newApplicationSecret(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32))
}
export function newPrivateBid(identitySecret: Uint8Array, amount: bigint, experience: bigint, warranty: bigint): PrivateBidV2 {
  if (identitySecret.length !== 32 || amount <= 0n || amount > MAX_AMOUNT || experience < 0n || experience > 65535n || warranty < 0n || warranty > 65535n) throw new Error('invalid private bid input')
  return { identitySecret: Uint8Array.from(identitySecret), nonce: newApplicationSecret(), amount, experience, warranty }
}
