// In-browser golden-vector self-test: the browser's WASM runtime must reproduce the Node
// reference identities and v2 commitments exactly (synthetic inputs only).
import vectors from '../fixtures/procurement-golden-vectors.json'
import { bidCommitment, deriveIdentity, fromHex, toHex } from './procurement'

export interface SelfTestResult { identities: number; commitments: number; mismatches: string[]; synthetic: boolean }

export function goldenVectorSelfTest(): SelfTestResult {
  const mismatches: string[] = []
  for (const v of vectors.identities) if (toHex(deriveIdentity(fromHex(v.secret, 32))) !== v.identity) mismatches.push(`identity for secret ${v.secret.slice(0, 8)}…`)
  for (const v of vectors.commitments) {
    const c = bidCommitment({ address: fromHex(v.address, 32), tender: fromHex(v.tender, 32), supplier: fromHex(v.supplier, 32) }, { amount: BigInt(v.amount), experience: BigInt(v.experience), warranty: BigInt(v.warranty) }, fromHex(v.nonce, 32))
    if (toHex(c) !== v.commitment) mismatches.push(`commitment "${v.label}"`)
  }
  return { identities: vectors.identities.length, commitments: vectors.commitments.length, mismatches, synthetic: vectors.synthetic }
}
