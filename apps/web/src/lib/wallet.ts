// Midnight DApp connector discovery, connection and capability state (M06-A).
//
// Types mirror @midnightntwrk/dapp-connector-api 4.1.0 (InitialAPI / ConnectedAPI). The page reads
// window.midnight without calling anything; connect() is only called on an explicit user action.
// Connecting a wallet never authorizes a procurement action: buyer and supplier rights come from
// application secrets proved in-circuit (M02 contract). The wallet balances fees, may prove, and
// relays; it is not an application identity.
import type { Configuration, ConnectedAPI, ConnectionStatus, InitialAPI, WalletConnectedAPI } from '@midnightntwrk/dapp-connector-api'

export const SUPPORTED_CONNECTOR_MAJOR = 4
/** Network id of Midnight Preview in the pinned SDK configuration (preview-wallet.mjs) and the connector docs. */
export const EXPECTED_NETWORK_ID = 'preview'
/** Expected public service hosts for Preview; a wallet using others is reported (advisory). */
export const EXPECTED_HOSTS = { indexer: 'indexer.preview.midnight.network', node: 'rpc.preview.midnight.network' }
/** Methods this application may call. Anything else on the connector is ignored. */
export const USED_METHODS = ['getConnectionStatus', 'getConfiguration', 'getProvingProvider', 'balanceUnsealedTransaction', 'submitTransaction', 'getDustBalance', 'getUnshieldedAddress'] as const satisfies readonly (keyof WalletConnectedAPI)[]

export interface InitialApiLike { rdns?: unknown; name?: unknown; icon?: unknown; apiVersion?: unknown; connect?: unknown }
export interface DiscoveredWallet { key: string; name: string; rdns: string; apiVersion: string; supported: boolean; reason: string | null }

/** Reads window.midnight without calling anything; safe to run on page load. */
export function discoverWallets(globalObject: unknown = globalThis): DiscoveredWallet[] {
  const registry = (globalObject as { midnight?: unknown }).midnight
  if (!registry || typeof registry !== 'object') return []
  return Object.entries(registry as Record<string, InitialApiLike>).flatMap(([key, api]) => {
    if (!api || typeof api !== 'object') return []
    const name = typeof api.name === 'string' ? api.name.slice(0, 60) : 'Unnamed wallet'
    const rdns = typeof api.rdns === 'string' ? api.rdns.slice(0, 120) : ''
    const apiVersion = typeof api.apiVersion === 'string' ? api.apiVersion.slice(0, 40) : ''
    const major = Number.parseInt(apiVersion.split('.')[0] ?? '', 10)
    let reason: string | null = null
    if (typeof api.connect !== 'function') reason = 'The connector does not expose connect().'
    else if (major !== SUPPORTED_CONNECTOR_MAJOR) reason = `Connector API ${apiVersion || 'unknown'} is not the validated major version ${SUPPORTED_CONNECTOR_MAJOR}.x.`
    return [{ key, name, rdns, apiVersion, supported: reason === null, reason }]
  })
}

export type WalletErrorKind = 'rejected' | 'permission-rejected' | 'disconnected' | 'insufficient-funds' | 'invalid-request' | 'internal' | 'unknown'
/** Classifies DAppConnectorAPIError by its documented `type`/`code` fields (errors.d.ts, 4.1.0). */
export function classifyWalletError(error: unknown): { kind: WalletErrorKind; message: string } {
  const e = error as { type?: unknown; code?: unknown; reason?: unknown }
  if (e && e.type === 'DAppConnectorAPIError') {
    const reason = typeof e.reason === 'string' ? e.reason.slice(0, 200) : ''
    const kind: WalletErrorKind = e.code === 'Rejected' ? 'rejected' : e.code === 'PermissionRejected' ? 'permission-rejected' : e.code === 'Disconnected' ? 'disconnected' : e.code === 'InsufficientFunds' ? 'insufficient-funds' : e.code === 'InvalidRequest' ? 'invalid-request' : e.code === 'InternalError' ? 'internal' : 'unknown'
    return { kind, message: `Wallet ${kind.replace('-', ' ')}${reason ? `: ${reason}` : ''}` }
  }
  return { kind: 'unknown', message: error instanceof Error ? error.message.slice(0, 200) : 'The wallet did not respond as expected.' }
}

export interface WalletSession {
  key: string
  name: string
  rdns: string
  apiVersion: string
  api: ConnectedAPI
  status: ConnectionStatus
  configuration: Configuration | null
  /** Advisory observations about the wallet's reported services (never secrets). */
  configIssues: string[]
  /** Methods of interest the wallet does not expose. */
  missingMethods: string[]
  provingProvider: boolean
  connectedAt: string
}
export class WrongNetworkError extends Error { override name = 'WrongNetworkError' }

export function inspectConfiguration(config: Configuration | null): string[] {
  if (!config) return ['The wallet did not report its service configuration.']
  const issues: string[] = []
  const host = (u: string) => { try { return new URL(u).host } catch { return '' } }
  if (config.networkId !== EXPECTED_NETWORK_ID) issues.push(`Configuration network is "${String(config.networkId).slice(0, 40)}", not "${EXPECTED_NETWORK_ID}".`)
  if (host(config.indexerUri) !== EXPECTED_HOSTS.indexer) issues.push(`Wallet indexer is ${host(config.indexerUri) || 'unparseable'}; TenderShield verifies with ${EXPECTED_HOSTS.indexer}.`)
  if (host(config.substrateNodeUri) !== EXPECTED_HOSTS.node) issues.push(`Wallet node is ${host(config.substrateNodeUri) || 'unparseable'}; TenderShield verifies with ${EXPECTED_HOSTS.node}.`)
  if (config.proverServerUri) {
    const h = new URL(config.proverServerUri, 'http://x').hostname
    if (!['localhost', '127.0.0.1', '[::1]'].includes(h)) issues.push('The wallet reports a non-local proof server; private bid witnesses must only go to a local prover.')
  }
  return issues
}

/** Explicit user action only. Requests Preview, then validates status, network and configuration. */
export async function connectWallet(key: string, globalObject: unknown = globalThis): Promise<WalletSession> {
  const wallet = discoverWallets(globalObject).find(w => w.key === key)
  if (!wallet) throw new Error('The wallet is no longer available.')
  if (!wallet.supported) throw new Error(wallet.reason ?? 'Unsupported connector.')
  const initial = (globalObject as { midnight: Record<string, InitialAPI> }).midnight[key]!
  const api = await initial.connect(EXPECTED_NETWORK_ID)
  const missingMethods = USED_METHODS.filter(m => typeof (api as unknown as Record<string, unknown>)[m] !== 'function')
  if (missingMethods.includes('getConnectionStatus')) throw new Error('The wallet does not report its connection status.')
  const status = await api.getConnectionStatus()
  if (status.status !== 'connected') throw new Error('The wallet reports it is disconnected.')
  if (status.networkId !== EXPECTED_NETWORK_ID) throw new WrongNetworkError(`The wallet is on "${status.networkId.slice(0, 40)}"; switch it to Midnight Preview.`)
  let configuration: Configuration | null = null
  try { configuration = typeof api.getConfiguration === 'function' ? await api.getConfiguration() : null } catch { configuration = null }
  if (configuration && configuration.networkId !== EXPECTED_NETWORK_ID) throw new WrongNetworkError(`The wallet configuration is for "${configuration.networkId.slice(0, 40)}".`)
  return { key, name: wallet.name, rdns: wallet.rdns, apiVersion: wallet.apiVersion, api, status, configuration, configIssues: inspectConfiguration(configuration), missingMethods, provingProvider: !missingMethods.includes('getProvingProvider'), connectedAt: new Date().toISOString() }
}

/** Re-reads the connection status; a lost connection or network change is reported, never hidden. */
export async function refreshSession(session: WalletSession): Promise<WalletSession> {
  const status = await session.api.getConnectionStatus()
  return { ...session, status }
}

export type WalletCapability = 'wallet-unavailable' | 'unsupported-connector' | 'disconnected' | 'wrong-network' | 'connected' | 'prover-unavailable' | 'ready'
export interface CapabilityInput {
  wallets: DiscoveredWallet[]
  connection: ConnectionStatus | null
  provingProviderExposed: boolean
  transactionBuilderValidated: boolean
}
export interface CapabilityView { state: WalletCapability; label: string; detail: string; blockers: string[] }

export const TRANSACTION_BUILDER_BLOCKER = 'The browser transaction builder for the procurement contract is not validated in this build.'
export const SUBMISSION_BLOCKER = 'Public submission is not authorized here. Only the owner-approved demonstration tender can be submitted, under a scoped, expiring grant, in a build with demonstration grants enabled.'

export function walletCapability(input: CapabilityInput): CapabilityView {
  const supported = input.wallets.filter(w => w.supported)
  if (input.wallets.length === 0) return { state: 'wallet-unavailable', label: 'Wallet unavailable', detail: 'No Midnight DApp connector was found in this browser (window.midnight is absent).', blockers: ['Install a Midnight-compatible wallet extension that implements DApp connector API 4.x.'] }
  if (supported.length === 0) return { state: 'unsupported-connector', label: 'Unsupported connector', detail: input.wallets.map(w => `${w.name}: ${w.reason}`).join(' '), blockers: ['Use a wallet that implements DApp connector API 4.x.'] }
  if (!input.connection || input.connection.status === 'disconnected') return { state: 'disconnected', label: 'Wallet disconnected', detail: `${supported.map(w => w.name).join(', ')} detected. Connecting shares wallet addresses with this page; it does not authorize procurement actions.`, blockers: ['Connect the wallet.'] }
  if (input.connection.networkId !== EXPECTED_NETWORK_ID) return { state: 'wrong-network', label: 'Wrong network', detail: `The wallet reports network "${input.connection.networkId.slice(0, 40)}"; TenderShield uses Midnight Preview ("${EXPECTED_NETWORK_ID}").`, blockers: ['Switch the wallet to Midnight Preview.'] }
  if (!input.provingProviderExposed) return { state: 'prover-unavailable', label: 'Wallet prover unavailable', detail: 'The connected wallet does not expose getProvingProvider(); the local proof server can still prove.', blockers: ['Use the local proof server, or a wallet that provides proving.'] }
  if (!input.transactionBuilderValidated) return { state: 'connected', label: 'Connected (read-only)', detail: 'The wallet is connected on Preview, but transaction preparation is not enabled in this build.', blockers: [TRANSACTION_BUILDER_BLOCKER] }
  return { state: 'ready', label: 'Connected on Preview', detail: 'Transactions can be prepared and proved locally. Balancing and submission need a scoped demonstration grant and stay disabled otherwise.', blockers: [SUBMISSION_BLOCKER] }
}

/**
 * The wallet account a demonstration grant binds to: connector rdns plus the public unshielded
 * address. Read only on an explicit user action; it is public information, never a secret.
 */
export async function readWalletAccount(session: Pick<WalletSession, 'rdns' | 'api'>): Promise<{ rdns: string; address: string }> {
  if (typeof session.api.getUnshieldedAddress !== 'function') throw new Error('The wallet does not expose its unshielded address; a demonstration grant cannot be bound to it.')
  const { unshieldedAddress } = await session.api.getUnshieldedAddress()
  if (typeof unshieldedAddress !== 'string' || !/^mn_addr_preview1[0-9a-z]{20,}$/.test(unshieldedAddress)) throw new Error('The wallet returned an address that is not a Midnight Preview unshielded address.')
  return { rdns: session.rdns, address: unshieldedAddress }
}

/** The browser builder is validated by genuine local proving against the reference ledger (M06-A evidence). */
export const TRANSACTION_BUILDER_VALIDATED = true
