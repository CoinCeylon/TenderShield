// Genuine local proving of the browser-constructed procurement transactions (M06-A).
// Runs only with TS_PROOF_SERVER=1 and a local midnightntwrk/proof-server:9.0.2 on 127.0.0.1:6300
// (infrastructure/compose.midnight.yaml); CI never needs a prover, wallet or network.
// Artifacts are read from the ignored local M02 compile output and verified against the tracked
// manifest by the same provider the browser uses. Fee balancing is disabled (no wallet); nothing
// is submitted anywhere. Synthetic secrets only.
import { describe, expect, it } from 'vitest'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createVerifiedArtifactProvider, CIRCUIT_NAMES } from './artifacts'
import { createChainClient } from './chain'
import { constructCall, constructDeployment, constructRevocation, createLocalProvingProvider, createMaintenanceKey, decodeLedger, deriveIdentity, fromHex, lr, padText, prepareForWallet, proveTransaction, toHex, type ConstructedTransaction } from './procurement'
import { newPrivateBid } from '@tendershield/shared'
import { checkBalancedTransaction } from './runner'

const generated = fileURLToPath(new URL('../../../../../packages/contracts/midnight/generated/procurement/', import.meta.url))
const fileFetch = async (url: string) => {
  try { return new Response(new Uint8Array(await readFile(generated + url.replace('/zk/procurement/', ''))), { status: 200 }) }
  catch { return new Response('missing', { status: 404 }) }
}

/** Wraps a prover and counts zero-knowledge proof requests (one per proved circuit call). */
function countingProver(inner: lr.ProvingProvider) {
  const calls = { check: 0, prove: 0 }
  const prover: lr.ProvingProvider = {
    check: (...a: Parameters<lr.ProvingProvider['check']>) => { calls.check++; return inner.check(...a) },
    prove: (...a: Parameters<lr.ProvingProvider['prove']>) => { calls.prove++; return inner.prove(...a) },
    lookupKey: (...a: Parameters<lr.ProvingProvider['lookupKey']>) => inner.lookupKey(...a),
  }
  return { prover, calls }
}

describe.runIf(process.env.TS_PROOF_SERVER === '1')('genuine local proving of browser-built procurement transactions', () => {
  it('deploys, revokes, publishes, submits, advances, reveals, evaluates and awards on the local reference ledger', async () => {
    const artifacts = createVerifiedArtifactProvider({ fetchImpl: fileFetch, baseUrl: '/zk/procurement/' })
    const { prover, calls } = countingProver(createLocalProvingProvider(artifacts, 'http://127.0.0.1:6300'))
    const verifierKeys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await artifacts.getVerifierKey(n)] as const)))

    const buyerSecret = globalThis.crypto.getRandomValues(new Uint8Array(32))
    const supplierSecret = globalThis.crypto.getRandomValues(new Uint8Array(32))
    const bid = newPrivateBid(supplierSecret, 1_650_000_000n, 4n, 2n)
    const t0 = Math.floor(Date.now() / 1000), S = t0 + 600, R = t0 + 1200
    const ttl = new Date((t0 + 3600) * 1000)
    const config = {
      buyerIdentity: deriveIdentity(buyerSecret), tender: globalThis.crypto.getRandomValues(new Uint8Array(32)), budget: 2_000_000_000n,
      submissionEnd: BigInt(S), revealEnd: BigInt(R), minExperience: 3n, minWarranty: 2n,
      registry: [{ identity: deriveIdentity(supplierSecret), organization: padText('synthetic-org-a'), experienceCeiling: 10n, warrantyCeiling: 5n, attestation: padText('synthetic-evidence-a') }],
    }
    const privateValues = [buyerSecret, supplierSecret, bid.nonce]
    const strict = new lr.WellFormedStrictness(); strict.enforceBalancing = false
    // Fee estimates (pre-balancing lower bound: the wallet's DUST spend adds to them) with the reference
    // parameters and, when TS_LIVE_PREVIEW=1, the current Midnight Preview ledger parameters (read-only).
    const recordedPrimary = '4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6'
    const live = process.env.TS_LIVE_PREVIEW === '1' ? await createChainClient({ fetchImpl: (i, init) => fetch(i, init) }).latest(recordedPrimary) : null
    const liveParams = live ? lr.LedgerParameters.deserialize(fromHex(live.ledgerParameters, live.ledgerParameters.length / 2)) : null
    const measurements: { operation: string; zkProofs: number; provingMs: number; bytes: number; feeReference: string; feePreview: string | null; feePreviewMargin3: string | null }[] = []
    const apply = (ref: lr.LedgerState, tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.PreBinding>, time: number) => {
      const checked = tx.bind().wellFormed(ref, strict, new Date(time * 1000))
      const [after, result] = ref.apply(checked, new lr.TransactionContext(ref, { secondsSinceEpoch: BigInt(time), secondsSinceEpochErr: 0, parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(time - 6) }))
      expect(result.type, result.type === 'success' ? '' : String((result as { error?: unknown }).error)).toBe('success')
      return after
    }
    const run = async (ref: lr.LedgerState, constructed: ConstructedTransaction, time: number) => {
      const before = calls.prove
      const proven = await proveTransaction(constructed, prover)
      const zkProofs = calls.prove - before
      // Deploy and maintenance updates carry no zero-knowledge proof; every circuit call carries one.
      expect(zkProofs, constructed.kind).toBe(constructed.kind === 'deploy' || constructed.kind === 'revoke' ? 0 : 1)
      const prepared = prepareForWallet(proven, privateValues)
      expect(prepared.serialized).toMatch(/^[0-9a-f]+$/)
      expect(proven.identifiers.length).toBeGreaterThan(0)
      // M06-B1: the sealed form of the genuine proven transaction passes the production intent-integrity check exactly.
      const sealed = lr.Transaction.deserialize('signature', 'proof', 'pre-binding', fromHex(prepared.serialized)).bind()
      expect(checkBalancedTransaction(toHex(sealed.serialize()), prepared), constructed.kind).toBe(sealed.transactionHash())
      measurements.push({ operation: constructed.kind, zkProofs, provingMs: proven.provingMs, bytes: proven.bytes, feeReference: proven.proven.fees(ref.parameters).toString(), feePreview: liveParams ? proven.proven.fees(liveParams).toString() : null, feePreviewMargin3: liveParams ? proven.proven.feesWithMargin(liveParams, 3).toString() : null })
      return apply(ref, proven.proven, time)
    }
    const call = (ref: lr.LedgerState, circuit: typeof CIRCUIT_NAMES[number], time: number, witness: Parameters<typeof constructCall>[0]['witness'] = {}) =>
      constructCall({ circuit, address, state: ref.index(address)!, parameters: ref.parameters, witness, timeSeconds: time, ttl })

    const key = createMaintenanceKey()
    const deploy = await constructDeployment({ config, verifierKeys, maintenanceKey: key, ttl })
    const address = deploy.address
    let ref = await run(lr.LedgerState.blank('preview'), deploy, t0)
    ref = await run(ref, constructRevocation({ address, state: ref.index(address)!, maintenanceKey: key, ttl }), t0)
    ref = await run(ref, await call(ref, 'publish', t0, { identitySecret: buyerSecret }), t0)
    const supplierWitness = { identitySecret: supplierSecret, amount: bid.amount, experience: bid.experience, warranty: bid.warranty, nonce: bid.nonce }
    ref = await run(ref, await call(ref, 'submit', S - 1, supplierWitness), S - 1)
    expect(decodeLedger(ref.index(address)!).nextIndex).toBe(1n)
    ref = await run(ref, await call(ref, 'advance', S), S)
    ref = await run(ref, await call(ref, 'reveal', S + 1, supplierWitness), S + 1)
    ref = await run(ref, await call(ref, 'evaluate', R), R)
    const evaluated = decodeLedger(ref.index(address)!)
    expect(evaluated.winnerPresent).toBe(true)
    expect(evaluated.winningAmount).toBe(1_650_000_000n)
    expect(toHex(evaluated.winner)).toBe(toHex(deriveIdentity(supplierSecret)))
    ref = await run(ref, await call(ref, 'award', R + 1, { identitySecret: buyerSecret }), R + 1)
    expect(decodeLedger(ref.index(address)!).phase).toBe(4)
    expect(artifacts.verifiedPaths().length).toBeGreaterThanOrEqual(18)

    await mkdir(fileURLToPath(new URL('../../../../../tmp/m06/', import.meta.url)), { recursive: true })
    await writeFile(fileURLToPath(new URL('../../../../../tmp/m06/browser-builder-proving.json', import.meta.url)), JSON.stringify({ at: new Date().toISOString(), environment: 'vitest node, browser module, local proof server 9.0.2', feeBalancing: 'disabled (no wallet)', feeUnit: 'smallest DUST unit (ledger fees(), pre-balancing)', previewParametersAt: live ? { height: live.tipHeight, protocolVersion: live.protocolVersion, inputFeeOverhead: liveParams!.transactionCostModel?.inputFeeOverhead?.toString() ?? null, outputFeeOverhead: liveParams!.transactionCostModel?.outputFeeOverhead?.toString() ?? null, nightDustRatio: liveParams!.dust.nightDustRatio.toString() } : null, measurements, verifiedArtifacts: artifacts.verifiedPaths().length }, null, 2))
  }, 900_000)
  it('proves cancel (from DRAFT) and noAward (evaluated without eligible bids) with genuine proofs', async () => {
    const artifacts = createVerifiedArtifactProvider({ fetchImpl: fileFetch, baseUrl: '/zk/procurement/' })
    const { prover, calls } = countingProver(createLocalProvingProvider(artifacts, 'http://127.0.0.1:6300'))
    const verifierKeys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await artifacts.getVerifierKey(n)] as const)))
    const buyerSecret = globalThis.crypto.getRandomValues(new Uint8Array(32))
    const t0 = Math.floor(Date.now() / 1000), S = t0 + 1200, R = S + 1200
    const ttl = new Date((t0 + 3600) * 1000)
    const strict = new lr.WellFormedStrictness(); strict.enforceBalancing = false
    const apply = (ref: lr.LedgerState, tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.PreBinding>, time: number) => {
      const [after, result] = ref.apply(tx.bind().wellFormed(ref, strict, new Date(time * 1000)), new lr.TransactionContext(ref, { secondsSinceEpoch: BigInt(time), secondsSinceEpochErr: 0, parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(time - 6) }))
      expect(result.type, result.type === 'success' ? '' : String((result as { error?: unknown }).error)).toBe('success')
      return after
    }
    const results: { operation: string; zkProofs: number; provingMs: number; bytes: number }[] = []
    const run = async (ref: lr.LedgerState, constructed: ConstructedTransaction, time: number) => {
      const before = calls.prove
      const proven = await proveTransaction(constructed, prover)
      prepareForWallet(proven, [buyerSecret])
      results.push({ operation: constructed.kind, zkProofs: calls.prove - before, provingMs: proven.provingMs, bytes: proven.bytes })
      return apply(ref, proven.proven, time)
    }
    const fresh = async () => {
      const key = createMaintenanceKey()
      const config = {
        buyerIdentity: deriveIdentity(buyerSecret), tender: globalThis.crypto.getRandomValues(new Uint8Array(32)), budget: 2_000_000_000n,
        submissionEnd: BigInt(S), revealEnd: BigInt(R), minExperience: 3n, minWarranty: 2n,
        registry: [{ identity: deriveIdentity(globalThis.crypto.getRandomValues(new Uint8Array(32))), organization: padText('synthetic-org-a'), experienceCeiling: 10n, warrantyCeiling: 5n, attestation: padText('synthetic-evidence-a') }],
      }
      const deploy = await constructDeployment({ config, verifierKeys, maintenanceKey: key, ttl })
      let ref = await run(lr.LedgerState.blank('preview'), deploy, t0)
      ref = await run(ref, constructRevocation({ address: deploy.address, state: ref.index(deploy.address)!, maintenanceKey: key, ttl }), t0)
      return { ref, address: deploy.address }
    }
    const call = (ref: lr.LedgerState, address: string, circuit: typeof CIRCUIT_NAMES[number], time: number, witness: Parameters<typeof constructCall>[0]['witness'] = {}) =>
      constructCall({ circuit, address, state: ref.index(address)!, parameters: ref.parameters, witness, timeSeconds: time, ttl })

    // Scenario 1: the buyer cancels a revoked, unpublished draft.
    const a = await fresh()
    const cancelled = await run(a.ref, await call(a.ref, a.address, 'cancel', t0, { identitySecret: buyerSecret }), t0)
    expect(decodeLedger(cancelled.index(a.address)!).phase).toBe(6)

    // Scenario 2: published, no bids, advanced and evaluated without a winner, then anyone records no award.
    const b = await fresh()
    let ref = await run(b.ref, await call(b.ref, b.address, 'publish', t0, { identitySecret: buyerSecret }), t0)
    ref = await run(ref, await call(ref, b.address, 'advance', S), S)
    ref = await run(ref, await call(ref, b.address, 'evaluate', R), R)
    expect(decodeLedger(ref.index(b.address)!).winnerPresent).toBe(false)
    ref = await run(ref, await call(ref, b.address, 'noAward', R + 1), R + 1)
    expect(decodeLedger(ref.index(b.address)!).phase).toBe(5)

    for (const r of results) expect(r.zkProofs, r.operation).toBe(r.operation === 'deploy' || r.operation === 'revoke' ? 0 : 1)
    expect(results.map(r => r.operation)).toEqual(['deploy', 'revoke', 'cancel', 'deploy', 'revoke', 'publish', 'advance', 'evaluate', 'noAward'])
    await mkdir(fileURLToPath(new URL('../../../../../tmp/m06/', import.meta.url)), { recursive: true })
    await writeFile(fileURLToPath(new URL('../../../../../tmp/m06/browser-builder-proving-cancel-noaward.json', import.meta.url)), JSON.stringify({ at: new Date().toISOString(), environment: 'vitest node, browser module, local proof server 9.0.2', results }, null, 2))
  }, 900_000)
})
