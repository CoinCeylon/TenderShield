// Buyer-side preparation that must keep secrets durable before anything is constructed:
// identities and the maintenance signing key are written (encrypted, write-once) to the vault
// first, so an interrupted or uncertain submission can never lose them.
import type { ContractConfig } from '../draft'
import type { BrowserBidVault } from '../vault/vault'
import type { VerifiedArtifactProvider } from './artifacts'
import { CIRCUIT_NAMES } from './artifacts'
import {
  constructDeployment, createIdentity, createMaintenanceKey, fromHex, lr, prepareForWallet, proveTransaction, toHex,
  type DeploymentConfig, type WalletPreparedTransaction,
} from './procurement'

const NETWORK = 'midnight-preview' as const

/** Generates an application identity and stores its secret before returning the public identity. */
export async function createStoredIdentity(vault: BrowserBidVault, kind: 'buyer-identity' | 'supplier-identity', label: string): Promise<string> {
  const id = createIdentity()
  try {
    const handle = toHex(id.identity)
    await vault.saveSecret({ network: NETWORK, kind, handle }, { secret: toHex(id.secret), label: label.slice(0, 80), publicData: { identity: handle } })
    return handle
  } finally { id.secret.fill(0) }
}

/** Public constructor configuration from a validated draft plus the buyer identity and tender id. */
export function deploymentConfig(config: ContractConfig, buyerIdentity: string, tender: string): DeploymentConfig {
  return {
    buyerIdentity: fromHex(buyerIdentity, 32), tender: fromHex(tender, 32), budget: BigInt(config.budgetCents),
    submissionEnd: BigInt(config.submissionEnd), revealEnd: BigInt(config.revealEnd), minExperience: BigInt(config.minExperience), minWarranty: BigInt(config.minWarranty),
    registry: config.registry.map(r => ({ identity: fromHex(r.identity, 32), organization: fromHex(r.organization, 32), experienceCeiling: BigInt(r.experienceCeiling), warrantyCeiling: BigInt(r.warrantyCeiling), attestation: fromHex(r.attestation, 32) })),
  }
}

export interface PreparedDeployment { tender: string; address: string; maintenanceVerifyingKey: string; prepared: WalletPreparedTransaction; bytes: number; provingMs: number }

/**
 * Deployment preparation: (1) require the buyer identity in the vault, (2) generate the tender id
 * and maintenance key and store the key with the public configuration (write-once) BEFORE
 * construction, (3) construct the deploy with the pinned verifier keys, (4) prove (a deploy
 * carries no zero-knowledge proof), (5) serialize for wallet balancing. Nothing is submitted.
 */
export async function prepareDeployment(args: { vault: BrowserBidVault; config: ContractConfig; buyerIdentity: string; title: string; artifacts: VerifiedArtifactProvider; prover: lr.ProvingProvider; now?: Date }): Promise<PreparedDeployment> {
  const buyer = await args.vault.loadSecret({ network: NETWORK, kind: 'buyer-identity', handle: args.buyerIdentity })
  if (!buyer) throw new Error('The buyer identity is not stored in this vault.')
  fromHex(buyer.secret, 32).fill(0)
  const tenderBytes = crypto.getRandomValues(new Uint8Array(32))
  const tender = toHex(tenderBytes)
  const key = createMaintenanceKey()
  const verifyingKey = lr.signatureVerifyingKey(key).value
  const deployment = deploymentConfig(args.config, args.buyerIdentity, tender)
  await args.vault.saveSecret({ network: NETWORK, kind: 'maintenance-key', handle: tender }, {
    secret: key.value, label: args.title.slice(0, 80),
    publicData: { tag: key.tag, verifyingKey, tender, buyerIdentity: args.buyerIdentity, config: args.config, preparedAt: (args.now ?? new Date()).toISOString() },
  })
  const keys = new Map(await Promise.all(CIRCUIT_NAMES.map(async n => [n, await args.artifacts.getVerifierKey(n)] as const)))
  const ttl = new Date((args.now ?? new Date()).getTime() + 10 * 60_000)
  const constructed = await constructDeployment({ config: deployment, verifierKeys: keys, maintenanceKey: key, ttl })
  const proven = await proveTransaction(constructed, args.prover)
  const prepared = prepareForWallet(proven, [fromHex(key.value, 32)])
  return { tender, address: constructed.address, maintenanceVerifyingKey: verifyingKey, prepared, bytes: proven.bytes, provingMs: proven.provingMs }
}
