// Midnight DApp connector discovery and capability state.
//
// The structural types below mirror only members verified in the published declarations of
// @midnightntwrk/dapp-connector-api 4.1.0 (the version Midnight.js 5.0.1's dapp-connector proof
// provider depends on): window.midnight is a record of InitialAPI objects { rdns, name, icon,
// apiVersion, connect(networkId) }, and ConnectedAPI exposes getConnectionStatus(),
// getConfiguration() and getProvingProvider(). No other method is called by this app.
//
// Connecting a wallet never authorizes a procurement action: buyer and supplier rights come from
// application secrets proved in-circuit (M02 contract). Write controls stay disabled until every
// prerequisite below is validated; there is no mock-success fallback.

export const SUPPORTED_CONNECTOR_MAJOR = 4
/** Network id used by the pinned Midnight SDK configuration for Preview (preview-wallet.mjs). */
export const EXPECTED_NETWORK_ID = 'preview'

export interface InitialApiLike {
  rdns?: unknown
  name?: unknown
  icon?: unknown
  apiVersion?: unknown
  connect?: unknown
}
export interface ConnectedApiLike {
  getConnectionStatus?: () => Promise<{ status: 'connected'; networkId: string } | { status: 'disconnected' }>
  getProvingProvider?: unknown
}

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

export type WalletCapability =
  | 'wallet-unavailable'
  | 'unsupported-connector'
  | 'disconnected'
  | 'wrong-network'
  | 'connected'
  | 'prover-unavailable'
  | 'ready'

export interface CapabilityInput {
  wallets: DiscoveredWallet[]
  connection: { status: 'connected'; networkId: string } | { status: 'disconnected' } | null
  provingProviderExposed: boolean
  /** True only when the browser transaction builder for the procurement contract has been validated. */
  transactionBuilderValidated: boolean
}

export interface CapabilityView { state: WalletCapability; label: string; detail: string; blockers: string[] }

export const TRANSACTION_BUILDER_BLOCKER = 'The browser transaction builder for the procurement contract (compiled circuits, proving keys and v2 commitment encoding in the browser) is not validated in M05.'

export function walletCapability(input: CapabilityInput): CapabilityView {
  const supported = input.wallets.filter(w => w.supported)
  if (input.wallets.length === 0) return { state: 'wallet-unavailable', label: 'Wallet unavailable', detail: 'No Midnight DApp connector was found in this browser (window.midnight is absent).', blockers: ['Install a Midnight-compatible wallet extension that implements DApp connector API 4.x.'] }
  if (supported.length === 0) return { state: 'unsupported-connector', label: 'Unsupported connector', detail: input.wallets.map(w => `${w.name}: ${w.reason}`).join(' '), blockers: ['Use a wallet that implements DApp connector API 4.x.'] }
  if (!input.connection || input.connection.status === 'disconnected') return { state: 'disconnected', label: 'Wallet disconnected', detail: `${supported.map(w => w.name).join(', ')} detected. Connecting shares wallet addresses with this page; it does not authorize procurement actions.`, blockers: ['Connect the wallet.'] }
  if (input.connection.networkId !== EXPECTED_NETWORK_ID) return { state: 'wrong-network', label: 'Wrong network', detail: `The wallet reports network "${input.connection.networkId.slice(0, 40)}"; TenderShield uses Midnight Preview ("${EXPECTED_NETWORK_ID}").`, blockers: ['Switch the wallet to Midnight Preview.'] }
  if (!input.provingProviderExposed) return { state: 'prover-unavailable', label: 'Prover unavailable', detail: 'The connected wallet does not expose getProvingProvider().', blockers: ['Use a wallet that provides proving, or a trusted local proof server.'] }
  if (!input.transactionBuilderValidated) return { state: 'connected', label: 'Connected (read-only)', detail: 'The wallet is connected on Preview, but transaction preparation is not enabled in this build.', blockers: [TRANSACTION_BUILDER_BLOCKER, 'New Preview transactions require separate owner authorization.'] }
  return { state: 'ready', label: 'Ready for transaction preparation', detail: 'All prerequisites are validated.', blockers: [] }
}

/** Whether this build can prepare procurement transactions. Deliberately false in M05. */
export const TRANSACTION_BUILDER_VALIDATED = false
