// Lazy loading of the WASM-backed Midnight modules (ledger-v9, compact-runtime, generated
// contract). Pages that never prepare a transaction never download them.
import { createVerifiedArtifactProvider, type VerifiedArtifactProvider } from './artifacts'
import { createChainClient, type ChainClient } from './chain'

export interface MidnightRuntime {
  procurement: typeof import('./procurement')
  publication: typeof import('./publication')
  runner: typeof import('./runner')
  rehearsal: typeof import('./rehearsal')
  selftest: typeof import('./selftest')
  demonstration: typeof import('./demonstration')
  demoFlow: typeof import('./demo-flow')
  artifacts: VerifiedArtifactProvider
  chain: ChainClient
}

let runtime: Promise<MidnightRuntime> | null = null
const artifacts = createVerifiedArtifactProvider()
const chain = createChainClient()

export function loadMidnight(): Promise<MidnightRuntime> {
  runtime ??= Promise.all([import('./procurement'), import('./publication'), import('./runner'), import('./rehearsal'), import('./selftest'), import('./demonstration'), import('./demo-flow')])
    .then(([procurement, publication, runner, rehearsal, selftest, demonstration, demoFlow]) => ({ procurement, publication, runner, rehearsal, selftest, demonstration, demoFlow, artifacts, chain }))
  runtime.catch(() => { runtime = null })
  return runtime
}

export type ProverStatus = { state: 'available'; version: string } | { state: 'unavailable'; reason: string }
/** Health of the local proof server through the same-origin proxy (no private data is sent). */
export async function checkLocalProver(fetchImpl: typeof fetch = (i, init) => globalThis.fetch(i, init)): Promise<ProverStatus> {
  try {
    const r = await fetchImpl('/proof-server/version', { credentials: 'omit', signal: AbortSignal.timeout(5000) })
    if (!r.ok) return { state: 'unavailable', reason: `HTTP ${r.status}` }
    const version = (await r.text()).trim().slice(0, 40)
    return /^\d+\.\d+\.\d+/.test(version) ? { state: 'available', version } : { state: 'unavailable', reason: 'unexpected response' }
  } catch { return { state: 'unavailable', reason: 'not reachable (start infrastructure/compose.midnight.yaml)' } }
}
