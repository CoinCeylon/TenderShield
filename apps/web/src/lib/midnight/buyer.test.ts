import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { ContractConfig } from '../draft'
import { MemoryVaultStorage } from '../vault/storage'
import { BrowserBidVault } from '../vault/vault'
import { CIRCUIT_NAMES, type VerifiedArtifactProvider } from './artifacts'
import { createStoredIdentity, deploymentConfig, prepareDeployment } from './buyer'
import { constructorArgs, deriveIdentity, fromHex, lr, toHex } from './procurement'

const keys = new Map(CIRCUIT_NAMES.map(n => [n, new Uint8Array(readFileSync(fileURLToPath(new URL(`../../contract/verifier-keys/${n}.verifier`, import.meta.url))))]))
const artifacts = { getVerifierKey: async (n: string) => keys.get(n as never)! } as unknown as VerifiedArtifactProvider
const noProver: lr.ProvingProvider = { check: async () => { throw new Error('unused') }, prove: async () => { throw new Error('unused') }, lookupKey: async () => undefined }

async function unlocked() { const v = new BrowserBidVault(new MemoryVaultStorage(), { iterations: 100_000 }); await v.initialize('synthetic passphrase 1'); return v }
const config = (supplier: string): ContractConfig => ({ budgetCents: '2000000000', submissionEnd: '1900000000', revealEnd: '1900001200', minExperience: '3', minWarranty: '2', registry: [{ identity: supplier, organization: '11'.repeat(32), experienceCeiling: '10', warrantyCeiling: '5', attestation: '22'.repeat(32) }] })

describe('buyer preparation', () => {
  it('stores a generated identity whose secret derives the returned public identity', async () => {
    const v = await unlocked()
    const handle = await createStoredIdentity(v, 'buyer-identity', 'Synthetic buyer')
    const stored = await v.loadSecret({ network: 'midnight-preview', kind: 'buyer-identity', handle })
    expect(toHex(deriveIdentity(fromHex(stored!.secret, 32)))).toBe(handle)
  })

  it('stores the maintenance key with the public configuration before constructing, and the deploy commits to that key', async () => {
    const v = await unlocked()
    const buyer = await createStoredIdentity(v, 'buyer-identity', 'Synthetic buyer')
    const supplier = await createStoredIdentity(v, 'supplier-identity', 'Synthetic supplier')
    const r = await prepareDeployment({ vault: v, config: config(supplier), buyerIdentity: buyer, title: 'Synthetic tender', artifacts, prover: noProver })
    const stored = await v.loadSecret({ network: 'midnight-preview', kind: 'maintenance-key', handle: r.tender })
    expect(stored).toBeDefined()
    expect(lr.signatureVerifyingKey({ tag: 'schnorr', value: stored!.secret }).value).toBe(r.maintenanceVerifyingKey)
    const tx = lr.Transaction.deserialize('signature', 'proof', 'pre-binding', fromHex(r.prepared.serialized, r.prepared.serialized.length / 2))
    expect(tx.identifiers().length).toBeGreaterThan(0)
    expect(r.prepared.serialized).not.toContain(stored!.secret)
    expect(r.address).toMatch(/^[0-9a-f]{64}$/)
  })

  it('keeps the stored key when construction fails afterwards (no lost maintenance material)', async () => {
    const v = await unlocked()
    const buyer = await createStoredIdentity(v, 'buyer-identity', 'Synthetic buyer')
    const broken = { getVerifierKey: async () => { throw new Error('artifact unavailable') } } as unknown as VerifiedArtifactProvider
    await expect(prepareDeployment({ vault: v, config: config('ab'.repeat(32)), buyerIdentity: buyer, title: 'Synthetic', artifacts: broken, prover: noProver })).rejects.toThrow(/artifact unavailable/)
    expect(await v.listSecrets('maintenance-key')).toHaveLength(1)
  })

  it('refuses a buyer identity that is not in the vault', async () => {
    const v = await unlocked()
    await expect(prepareDeployment({ vault: v, config: config('ab'.repeat(32)), buyerIdentity: 'cd'.repeat(32), title: 'x', artifacts, prover: noProver })).rejects.toThrow(/not stored/)
    expect(await v.listSecrets('maintenance-key')).toHaveLength(0)
  })

  it('maps a validated draft to the constructor configuration', () => {
    const c = deploymentConfig(config('ab'.repeat(32)), 'cd'.repeat(32), 'ef'.repeat(32))
    const a = constructorArgs(c)
    expect(a.count).toBe(1n)
    expect(a.rules.budget).toBe(2000000000n)
    expect(toHex(a.suppliers[0]!.identity)).toBe('ab'.repeat(32))
  })
})
