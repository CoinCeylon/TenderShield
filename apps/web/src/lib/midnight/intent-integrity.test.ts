// M06-B1 safety review: the transaction a wallet returns from balanceUnsealedTransaction must carry
// the prepared procurement intent unchanged; only a separate DUST fee-payment intent may be added.
// Positive cases use genuine Midnight Preview transactions balanced by the Midnight wallet SDK
// (recorded M02 evidence, public chain data). Negative cases alter genuine TenderShield
// transactions built locally with the pinned ledger. Nothing here reaches a network or a wallet.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import recorded from '../fixtures/m02-balanced-transactions.json'
import { CIRCUIT_NAMES } from './artifacts'
import { constructCall, constructDeployment, constructRevocation, createMaintenanceKey, deriveIdentity, fromHex, lr, padText, prepareForWallet, proveTransaction, toHex } from './procurement'
import { actionFingerprint, canonical, checkBalancedTransaction, DifferentTransactionError, inspectBalancedTransaction, intentIntegrityProblems, procurementIntent } from './runner'

const verifierKeys = new Map(CIRCUIT_NAMES.map(n => [n, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${n}.verifier`, import.meta.url))))]))
const fill = (b: number) => new Uint8Array(32).fill(b)
const params = lr.LedgerState.blank('preview').parameters
const noProver: lr.ProvingProvider = { check: async () => { throw new Error('unused') }, prove: async () => { throw new Error('unused') }, lookupKey: async () => undefined }
const t0 = Math.floor(Date.now() / 1000)
const ttl = new Date((t0 + 900) * 1000)
const buyerSecret = fill(1)
type Unproven = lr.Transaction<lr.SignatureEnabled, lr.PreProof, lr.PreBinding>

const config = (budget = 10n) => ({ buyerIdentity: deriveIdentity(buyerSecret), tender: fill(2), budget, submissionEnd: BigInt(t0 + 2700), revealEnd: BigInt(t0 + 3900), minExperience: 0n, minWarranty: 0n, registry: [{ identity: deriveIdentity(fill(3)), organization: padText('org'), experienceCeiling: 1n, warrantyCeiling: 1n, attestation: padText('att') }] })
const deployment = (budget = 10n, key = createMaintenanceKey()) => constructDeployment({ ttl, maintenanceKey: key, verifierKeys, config: config(budget) })
const publish = async (address: string, state: lr.ContractState, at = t0, circuit: 'publish' | 'cancel' = 'publish') =>
  (await constructCall({ circuit, address, state, parameters: params, witness: { identitySecret: buyerSecret }, timeSeconds: at, ttl })).unproven as Unproven
const copy = (tx: Unproven): Unproven => lr.Transaction.deserialize('signature', 'pre-proof', 'pre-binding', tx.serialize())
const segOf = (tx: Unproven) => [...tx.intents!.keys()][0]!
/** Replaces the intent at a segment (writable while unbound), as a wallet could. */
function edit(tx: Unproven, segment: number, change: (i: lr.Intent<lr.SignatureEnabled, lr.PreProof, lr.PreBinding>) => void): Unproven {
  const out = copy(tx)
  const intent = out.intents!.get(segment)!
  change(intent)
  out.intents = new Map(out.intents!).set(segment, intent)
  return out
}
const addIntent = (tx: Unproven, segment: number, intent: lr.Intent<lr.SignatureEnabled, lr.PreProof, lr.PreBinding>) => copy(tx).addIntent({ tag: 'specific', value: segment }, intent)
const problems = (prepared: Unproven, balanced: Unproven) => intentIntegrityProblems(procurementIntent(prepared), balanced)

describe('genuine wallet fee balancing is accepted', () => {
  it.each(recorded.transactions.map(t => [t.operation, t] as const))('recorded M02 %s: the procurement intent is unchanged and the fee is a separate DUST-only intent', (_op, t) => {
    const tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.Binding> = lr.Transaction.deserialize('signature', 'proof', 'binding', fromHex(t.raw))
    expect(tx.transactionHash()).toBe(t.hash)
    const [segment, intent] = [...tx.intents!.entries()].find(([, i]) => i.actions.length > 0)!
    expect(intentIntegrityProblems({ segment, intent, identifiers: tx.identifiers() }, tx)).toEqual([])
    const fee = [...tx.intents!.entries()].filter(([s]) => s !== segment)
    expect(fee).toHaveLength(1)
    expect(fee[0]![1]).toMatchObject({ actions: [] })
    expect(fee[0]![1].dustActions!.spends).toHaveLength(1)
    expect(fee[0]![1].dustActions!.registrations).toHaveLength(0)
    // What the confirmation panel shows: the declared DUST fee of that spend, no transfers.
    const s = inspectBalancedTransaction(tx, { stage: 'wallet-prepared', kind: _op === 'revoke' ? 'revoke' : _op as 'deploy', address: intent.actions[0]!.address, serialized: '', identifiers: [] }, params, t.hash)
    expect(s).toMatchObject({ dustSpends: 1, dustFeePaid: fee[0]![1].dustActions!.spends[0]!.vFee, intents: 2, unshieldedInputs: 0, unshieldedOutputs: 0, shieldedOffers: 0 })
    expect(s.latestTtl.getTime()).toBeGreaterThanOrEqual(s.ttl.getTime())
  })

  it('a genuine balanced transaction is refused when it is not the one prepared', () => {
    const decode = (op: string) => lr.Transaction.deserialize('signature', 'proof', 'binding', fromHex(recorded.transactions.find(t => t.operation === op)!.raw))
    const intentOf = (tx: ReturnType<typeof decode>) => { const [segment, intent] = [...tx.intents!.entries()].find(([, i]) => i.actions.length > 0)!; return { segment, intent, identifiers: tx.identifiers() } }
    // Same segment, different action (deploy prepared, revocation returned).
    expect(intentIntegrityProblems(intentOf(decode('deploy')), decode('revoke')).join(' ')).toMatch(/contract action was changed/)
    // Prepared publish, returned submit: the prepared segment is missing.
    expect(intentIntegrityProblems(intentOf(decode('publish')), decode('submit'))).toEqual(['The procurement intent is missing from the balanced transaction.'])
  })
})

describe('changes to the procurement intent are refused', () => {
  it('deploy: substituted initial state (rules, deadlines, registry, keys or authority)', async () => {
    const a = (await deployment(10n)).unproven as Unproven
    const b = (await deployment(11n)).unproven as Unproven
    expect(problems(a, copy(a))).toEqual([])
    const swapped = edit(a, segOf(a), i => { i.actions = b.intents!.get(segOf(b))!.actions })
    expect(problems(a, swapped).join(' ')).toMatch(/contract action was changed/)
  })

  it('maintenance update: substituted update or counter', async () => {
    const key = createMaintenanceKey()
    const d = await deployment(10n, key)
    const r = constructRevocation({ address: d.address, state: d.localState!, maintenanceKey: key, ttl }).unproven as Unproven
    const other = new lr.MaintenanceUpdate(d.address, [new lr.ReplaceAuthority(new lr.ContractMaintenanceAuthority([lr.signatureVerifyingKey(createMaintenanceKey())], 1, 1n))], 0n)
    const forged = edit(r, segOf(r), i => { i.actions = [other.addSignature(0n, lr.signData(key, other.dataToSign))] })
    expect(problems(r, copy(r))).toEqual([])
    expect(problems(r, forged).join(' ')).toMatch(/contract action was changed/)
  })

  it('call: substituted operation, contract address or public inputs', async () => {
    const d = await deployment(10n), e = await deployment(12n)
    const call = await publish(d.address, d.localState!)
    expect(problems(call, copy(call))).toEqual([])
    const replace = (other: Unproven) => edit(call, segOf(call), i => { i.actions = other.intents!.get(segOf(other))!.actions })
    expect(problems(call, replace(await publish(d.address, d.localState!, t0, 'cancel'))).join(' ')).toMatch(/contract action was changed/)
    expect(problems(call, replace(await publish(e.address, e.localState!))).join(' ')).toMatch(/contract action was changed/)
    // Same circuit and address, built on different contract state: different public transcript.
    expect(problems(call, replace(await publish(d.address, e.localState!))).join(' ')).toMatch(/contract action was changed/)
  })

  it('an added contract action, in the procurement intent or in another intent', async () => {
    const d = await deployment(10n)
    const call = await publish(d.address, d.localState!)
    const extra = (await publish(d.address, d.localState!, t0, 'cancel'))
    const extraIntent = extra.intents!.get(segOf(extra))!
    expect(problems(call, edit(call, segOf(call), i => { i.actions = [...i.actions, ...extraIntent.actions] })).join(' ')).toMatch(/contract action was changed/)
    const other = segOf(call) === 7 ? 8 : 7
    expect(problems(call, addIntent(call, other, extraIntent)).join(' ')).toMatch(new RegExp(`Intent ${other} adds a contract action`))
  })

  it('a changed time-to-live, a removed intent or missing identifiers', async () => {
    const d = (await deployment()).unproven as Unproven
    expect(problems(d, edit(d, segOf(d), i => { i.ttl = new Date(ttl.getTime() + 60_000) })).join(' ')).toMatch(/time-to-live was changed/)
    expect(intentIntegrityProblems({ ...procurementIntent(d), segment: segOf(d) + 1 }, d)).toEqual(['The procurement intent is missing from the balanced transaction.'])
    expect(intentIntegrityProblems({ ...procurementIntent(d), identifiers: ['00' + 'ab'.repeat(32)] }, d).join(' ')).toMatch(/identifiers/)
    expect(intentIntegrityProblems({ ...procurementIntent(d), identifiers: [] }, d).join(' ')).toMatch(/identifiers/)
  })
})

describe('only DUST fee payment may be added', () => {
  const night = () => lr.signatureVerifyingKey(createMaintenanceKey())
  it('refuses DUST actions inside the procurement intent, NIGHT registrations, and an extra intent that pays nothing', async () => {
    const d = (await deployment()).unproven as Unproven
    const s = segOf(d)
    const ctime = new Date(t0 * 1000)
    expect(problems(d, edit(d, s, i => { i.dustActions = new lr.DustActions('signature', 'pre-proof', ctime, [], []) })).join(' ')).toMatch(/added to the procurement intent itself/)
    const registering = lr.Intent.new(ttl)
    registering.dustActions = new lr.DustActions('signature', 'pre-proof', ctime, [], [new lr.DustRegistration('signature', night(), undefined, 0n)])
    expect(problems(d, addIntent(d, s + 1, registering)).join(' ')).toMatch(/registers NIGHT/)
    expect(problems(d, addIntent(d, s + 1, lr.Intent.new(ttl))).join(' ')).toMatch(/not a DUST fee payment/)
  })

  it('refuses unshielded token transfers in any intent', async () => {
    const d = (await deployment()).unproven as Unproven
    const output = { value: 1n, owner: lr.addressFromKey(night()), type: lr.nativeToken().raw }
    const offer = lr.UnshieldedOffer.new([], [output], [])
    expect(problems(d, edit(d, segOf(d), i => { i.guaranteedUnshieldedOffer = offer })).join(' ')).toMatch(/moves unshielded tokens/)
    const paying = lr.Intent.new(ttl)
    paying.fallibleUnshieldedOffer = offer
    expect(problems(d, addIntent(d, segOf(d) + 1, paying)).join(' ')).toMatch(/moves unshielded tokens/)
  })

  it('fails closed on a value it cannot compare exactly (never toString, never a guess)', () => {
    class Opaque { readonly x = 1 }
    expect(() => canonical({ a: new Opaque() })).toThrow(DifferentTransactionError)
    expect(canonical({ b: 1n, a: new Uint8Array([1, 2]), m: new Map([['k', 2n]]) })).toBe('{"a":x0102,"b":n1,"m":M{"k":n2}}')
  })
})

describe('production decoding (checkBalancedTransaction on the wallet\'s hex)', () => {
  it('accepts the sealed prepared transaction and refuses a sealed variant with an extra contract action', async () => {
    const d = await deployment()
    const proven = await proveTransaction(d, noProver)
    const prepared = prepareForWallet(proven, [])
    const sealed = proven.proven.bind()
    expect(checkBalancedTransaction(toHex(sealed.serialize()), prepared)).toBe(sealed.transactionHash())
    const other = await deployment(11n)
    const tampered = proven.proven.addIntent({ tag: 'specific', value: 9 }, (await proveTransaction(other, noProver)).proven.intents!.get(1)!).bind()
    expect(() => checkBalancedTransaction(toHex(tampered.serialize()), prepared)).toThrow(DifferentTransactionError)
    expect(actionFingerprint(sealed.intents!.get(1)!.actions[0]!)).toBe(actionFingerprint(d.unproven.intents!.get(1)!.actions[0]!))
  })
})
