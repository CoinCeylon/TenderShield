import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vectors from '../fixtures/procurement-golden-vectors.json'
import { CIRCUIT_NAMES } from './artifacts'
import {
  addressBytes, assertNoPrivateEncoding, assertTrustedProverUrl, bidCommitment, constructCall, constructDeployment, constructRevocation, constructorArgs,
  createIdentity, createMaintenanceKey, decodeLedger, deriveIdentity, fromHex, lr, padText, toHex, MissingWitnessError, type DeploymentConfig,
} from './procurement'

// Tracked public verifier keys (pinned by the manifest; checked in artifacts.test.ts).
const verifierKeys = new Map(CIRCUIT_NAMES.map(name => [name, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${name}.verifier`, import.meta.url))))]))

const fill = (b: number) => new Uint8Array(32).fill(b)
function config(overrides: Partial<DeploymentConfig> = {}): DeploymentConfig {
  const supplier = deriveIdentity(fill(0x21))
  return {
    buyerIdentity: deriveIdentity(fill(0x11)), tender: fill(0x31), budget: 2_000_000_000n, submissionEnd: 2_000_000_000n, revealEnd: 2_000_003_600n, minExperience: 3n, minWarranty: 2n,
    registry: [{ identity: supplier, organization: padText('synthetic-org-a'), experienceCeiling: 10n, warrantyCeiling: 5n, attestation: padText('synthetic-evidence-a') }],
    ...overrides,
  }
}
const noProver: lr.ProvingProvider = {
  check: async () => { throw new Error('prover must not be used') },
  prove: async () => { throw new Error('prover must not be used') },
  lookupKey: async () => undefined,
}

describe('golden vectors (browser module vs Node reference)', () => {
  it('derives every identity exactly as the Node reference', () => {
    for (const v of vectors.identities) expect(toHex(deriveIdentity(fromHex(v.secret, 32)))).toBe(v.identity)
  })
  it('encodes every v2 commitment exactly as the Node reference, including the M02 documented digest', () => {
    for (const v of vectors.commitments) {
      const c = bidCommitment({ address: fromHex(v.address, 32), tender: fromHex(v.tender, 32), supplier: fromHex(v.supplier, 32) }, { amount: BigInt(v.amount), experience: BigInt(v.experience), warranty: BigInt(v.warranty) }, fromHex(v.nonce, 32))
      expect(toHex(c), v.label).toBe(v.commitment)
    }
    expect(vectors.commitments[0]?.commitment).toBe('b086145f64299d9d1488d00c450da1fc7761f0566996225b15000b462b47bee9')
    expect(new Set(vectors.commitments.map(v => v.commitment)).size).toBe(vectors.commitments.length)
  })
  it('is marked synthetic', () => { expect(vectors.synthetic).toBe(true) })
})

describe('identity and commitment inputs', () => {
  it('creates distinct random identities from the CSPRNG', () => {
    const a = createIdentity(), b = createIdentity()
    expect(a.secret).toHaveLength(32)
    expect(toHex(a.secret)).not.toBe(toHex(b.secret))
    expect(toHex(deriveIdentity(a.secret))).toBe(toHex(a.identity))
  })
  it('rejects malformed widths and out-of-range values', () => {
    expect(() => deriveIdentity(new Uint8Array(31))).toThrow(/32 bytes/)
    const ctx = { address: fill(1), tender: fill(2), supplier: fill(3) }
    expect(() => bidCommitment(ctx, { amount: -1n, experience: 0n, warranty: 0n }, fill(4))).toThrow(/Amount/)
    expect(() => bidCommitment(ctx, { amount: 1n << 64n, experience: 0n, warranty: 0n }, fill(4))).toThrow(/Amount/)
    expect(() => bidCommitment(ctx, { amount: 1n, experience: 65536n, warranty: 0n }, fill(4))).toThrow(/Experience/)
    expect(() => bidCommitment({ ...ctx, address: new Uint8Array(33) }, { amount: 1n, experience: 0n, warranty: 0n }, fill(4))).toThrow(/address/)
  })
  it('parses ledger contract addresses strictly', () => {
    expect(addressBytes('ab'.repeat(32))).toEqual(new Uint8Array(32).fill(0xab))
    expect(() => addressBytes('ab'.repeat(31))).toThrow()
    expect(() => addressBytes('zz'.repeat(32))).toThrow()
  })
  it('pads text like Compact pad(32, ...)', () => {
    expect(toHex(padText('TenderShield.bid.v2')).startsWith(toHex(new TextEncoder().encode('TenderShield.bid.v2')))).toBe(true)
    expect(() => padText('x'.repeat(33))).toThrow()
  })
})

describe('constructor configuration', () => {
  it('maps to Rules, count and a 16-entry supplier vector', () => {
    const args = constructorArgs(config())
    expect(args.count).toBe(1n)
    expect(args.suppliers).toHaveLength(16)
    expect(args.rules.budget).toBe(2_000_000_000n)
  })
  it('rejects invalid configurations before any construction', () => {
    expect(() => constructorArgs(config({ registry: [] }))).toThrow(/Registry/)
    expect(() => constructorArgs(config({ budget: 0n }))).toThrow(/Budget/)
    expect(() => constructorArgs(config({ revealEnd: 2_000_000_000n }))).toThrow(/reveal deadline/)
  })
})

describe('deployment and revocation construction (local reference ledger)', () => {
  it('builds a deploy with the verified keys and a one-key authority, then a revocation the ledger accepts', async () => {
    const key = createMaintenanceKey()
    const ttl = new Date(Date.now() + 600_000)
    const deploy = await constructDeployment({ config: config(), verifierKeys, maintenanceKey: key, ttl })
    expect(deploy.address).toMatch(/^[0-9a-f]{64}$/)
    const state = deploy.localState!
    expect(state.operations().map(String).sort()).toEqual([...CIRCUIT_NAMES].sort())
    expect(state.maintenanceAuthority.committee).toHaveLength(1)
    expect(state.maintenanceAuthority.threshold).toBe(1)
    const ledgerValue = decodeLedger(state)
    expect(ledgerValue.phase).toBe(0)
    expect(ledgerValue.registryCount).toBe(1n)

    const strict = new lr.WellFormedStrictness(); strict.enforceBalancing = false
    const now = Math.floor(Date.now() / 1000)
    const apply = (ref: lr.LedgerState, tx: lr.Transaction<lr.SignatureEnabled, lr.Proof, lr.PreBinding>) => {
      const checked = tx.bind().wellFormed(ref, strict, new Date(now * 1000))
      return ref.apply(checked, new lr.TransactionContext(ref, { secondsSinceEpoch: BigInt(now), secondsSinceEpochErr: 0, parentBlockHash: '0'.repeat(64), lastBlockTime: BigInt(now - 6) }))
    }
    const deployed = await deploy.unproven.prove(noProver, lr.CostModel.initialCostModel())
    const [afterDeploy, r1] = apply(lr.LedgerState.blank('preview'), deployed)
    expect(r1.type).toBe('success')
    const onChain = afterDeploy.index(deploy.address)!

    expect(() => constructRevocation({ address: deploy.address, state: onChain, maintenanceKey: createMaintenanceKey(), ttl })).toThrow(/not the contract maintenance authority/)
    const revoke = constructRevocation({ address: deploy.address, state: onChain, maintenanceKey: key, ttl })
    const [afterRevoke, r2] = apply(afterDeploy, await revoke.unproven.prove(noProver, lr.CostModel.initialCostModel()))
    expect(r2.type).toBe('success')
    const locked = afterRevoke.index(deploy.address)!
    expect(locked.maintenanceAuthority.committee).toHaveLength(0)
    expect(locked.maintenanceAuthority.threshold).toBe(1)
    expect(locked.maintenanceAuthority.counter).toBe(1n)
    expect(() => constructRevocation({ address: deploy.address, state: locked, maintenanceKey: key, ttl })).toThrow(/already revoked/)

    // Buyer publish: constructed locally from the generated circuit (proving needs the proof server).
    const publish = await constructCall({ circuit: 'publish', address: deploy.address, state: locked, parameters: afterRevoke.parameters, witness: { identitySecret: fill(0x11) }, timeSeconds: now, ttl })
    expect(publish.expectedLedger?.phase).toBe(1)
    expect(publish.keyLocations).toEqual(['publish'])
    await expect(constructCall({ circuit: 'publish', address: deploy.address, state: locked, parameters: afterRevoke.parameters, witness: {}, timeSeconds: now, ttl })).rejects.toThrow(MissingWitnessError)
    await expect(constructCall({ circuit: 'publish', address: deploy.address, state: locked, parameters: afterRevoke.parameters, witness: { identitySecret: fill(0x12) }, timeSeconds: now, ttl })).rejects.toThrow(/unauthorized buyer/)
  }, 60_000)
})

describe('privacy guards', () => {
  it('detects a raw or hex-encoded private value in public bytes', () => {
    const secret = fill(0x5a)
    expect(() => assertNoPrivateEncoding(Uint8Array.from([1, 2, ...secret, 3]), [secret])).toThrow(/private value/)
    expect(() => assertNoPrivateEncoding(new TextEncoder().encode(`x${toHex(secret)}y`), [secret])).toThrow(/private value/)
    expect(() => assertNoPrivateEncoding(fill(0x01), [secret])).not.toThrow()
  })
  it('only allows same-origin, loopback provers', () => {
    expect(() => assertTrustedProverUrl('/proof-server')).not.toThrow()
    expect(() => assertTrustedProverUrl('http://127.0.0.1:6300')).not.toThrow()
    expect(() => assertTrustedProverUrl('https://prover.example.com')).toThrow(/private witnesses/)
    expect(() => assertTrustedProverUrl('//evil.example/x')).toThrow()
  })
})
