// Verified public ZK artifact loading for the M02 procurement contract.
//
// Trust root: src/contract/artifact-manifest.json is reviewed, tracked source bundled into the app
// (its own SHA-256 is pinned in MANIFEST_SHA256 and checked by a unit test, so any change is a
// deliberate code change). Downloaded artifacts are never trusted because a server or a second
// manifest agrees with them: each file is fetched by a fixed relative path, its size and SHA-256
// are compared with this bundled manifest, and any mismatch, missing file or transport failure
// fails closed. Only public keys and ZKIR pass through here; private witnesses never do.
import manifestJson from '../../contract/artifact-manifest.json'

export interface ArtifactEntry { path: string; bytes: number; sha256: string }
export interface CircuitArtifacts { prover: ArtifactEntry; verifier: ArtifactEntry; zkir: ArtifactEntry }
export interface ArtifactManifest {
  schema: 'tendershield.artifact-manifest.v1'
  contract: string
  contractVersion: string
  compilerVersion: string
  compilerCommit: string
  languageVersion: string
  runtimeVersion: string
  ledger: string
  network: string
  source: { path: string; sha256: string }
  contractModule: { module: ArtifactEntry; declarations: ArtifactEntry; info: ArtifactEntry }
  circuits: Record<string, CircuitArtifacts>
  note: string
}

/** SHA-256 of src/contract/artifact-manifest.json as committed (checked by artifacts.test.ts). */
export const MANIFEST_SHA256 = 'a0edb75da2e7d8097de0a95bb04a0bd4fa790cdd4e35f1cd3006fcb5b9a4d6bd'
export const CIRCUIT_NAMES = ['publish', 'cancel', 'advance', 'submit', 'reveal', 'evaluate', 'award', 'noAward'] as const
export type CircuitName = typeof CIRCUIT_NAMES[number]
export const isCircuitName = (value: string): value is CircuitName => (CIRCUIT_NAMES as readonly string[]).includes(value)

const HEX64 = /^[0-9a-f]{64}$/
const SAFE_PATH = /^(keys|zkir)\/[A-Za-z]+\.(prover|verifier|bzkir)$/

/** Structural validation of the bundled manifest; throws on any inconsistency. */
export function validateManifest(value: unknown): ArtifactManifest {
  const m = value as ArtifactManifest
  if (!m || m.schema !== 'tendershield.artifact-manifest.v1') throw new ArtifactIntegrityError('Unsupported artifact manifest schema.')
  if (m.contract !== 'procurement' || m.network !== 'preview') throw new ArtifactIntegrityError('Artifact manifest is for another contract or network.')
  if (m.runtimeVersion !== '0.21.0' || m.compilerVersion !== '0.36.1' || m.languageVersion !== '0.28.0') throw new ArtifactIntegrityError('Artifact manifest toolchain versions differ from the validated M02 toolchain.')
  const names = Object.keys(m.circuits ?? {}).sort()
  if (names.join() !== [...CIRCUIT_NAMES].sort().join()) throw new ArtifactIntegrityError('Artifact manifest circuit set differs from the procurement contract.')
  for (const name of CIRCUIT_NAMES) {
    const c = m.circuits[name]
    if (!c) throw new ArtifactIntegrityError(`Artifact manifest lacks ${name}.`)
    const expected = { prover: `keys/${name}.prover`, verifier: `keys/${name}.verifier`, zkir: `zkir/${name}.bzkir` }
    for (const kind of ['prover', 'verifier', 'zkir'] as const) {
      const e = c[kind]
      if (!e || e.path !== expected[kind] || !SAFE_PATH.test(e.path) || !HEX64.test(e.sha256) || !Number.isSafeInteger(e.bytes) || e.bytes <= 0 || e.bytes > 64 * 1024 * 1024) {
        throw new ArtifactIntegrityError(`Artifact manifest entry for ${name}/${kind} is malformed.`)
      }
    }
  }
  return m
}

export const ARTIFACT_MANIFEST: ArtifactManifest = validateManifest(manifestJson)

export class ArtifactIntegrityError extends Error { override name = 'ArtifactIntegrityError' }
export class ArtifactUnavailableError extends Error { override name = 'ArtifactUnavailableError' }

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

/** Public base URL for staged artifacts. Same-origin by default; the value is not secret. */
export function artifactBaseUrl(): string {
  const configured = (import.meta.env?.VITE_ZK_ARTIFACT_BASE as string | undefined) ?? '/zk/procurement/'
  return configured.endsWith('/') ? configured : `${configured}/`
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface ProvingKeyMaterial { proverKey: Uint8Array; verifierKey: Uint8Array; ir: Uint8Array }

export interface VerifiedArtifactProvider {
  readonly manifest: ArtifactManifest
  getZKIR(circuit: string): Promise<Uint8Array>
  getProverKey(circuit: string): Promise<Uint8Array>
  getVerifierKey(circuit: string): Promise<Uint8Array>
  /** Proof-server key material for a contract circuit; undefined for protocol builtins ("midnight/..."). */
  lookupKey(keyLocation: string): Promise<ProvingKeyMaterial | undefined>
  getArtifactRuntimeVersion(): Promise<string>
  /** Paths whose bytes have been verified in this session. */
  verifiedPaths(): string[]
}

export function createVerifiedArtifactProvider(options: { baseUrl?: string; fetchImpl?: FetchLike; manifest?: ArtifactManifest } = {}): VerifiedArtifactProvider {
  const manifest = options.manifest ?? ARTIFACT_MANIFEST
  const baseUrl = options.baseUrl ?? artifactBaseUrl()
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const cache = new Map<string, Promise<Uint8Array>>()
  const verified = new Set<string>()

  const entryFor = (circuit: string, kind: keyof CircuitArtifacts): ArtifactEntry => {
    if (!isCircuitName(circuit) || !Object.hasOwn(manifest.circuits, circuit)) throw new ArtifactIntegrityError(`"${circuit.slice(0, 40)}" is not a procurement circuit in the trusted manifest.`)
    const entry = manifest.circuits[circuit]?.[kind]
    if (!entry) throw new ArtifactIntegrityError(`Artifact manifest lacks ${circuit}/${kind}.`)
    return entry
  }

  const load = (entry: ArtifactEntry): Promise<Uint8Array> => {
    const existing = cache.get(entry.path)
    if (existing) return existing
    const pending = (async () => {
      let response: Response
      try {
        response = await fetchImpl(`${baseUrl}${entry.path}`, { credentials: 'omit', redirect: 'error', cache: 'no-cache' })
      } catch {
        throw new ArtifactUnavailableError(`Artifact ${entry.path} could not be fetched. Stage the M02 artifacts (see docs/M06_EVIDENCE.md).`)
      }
      if (!response.ok) throw new ArtifactUnavailableError(`Artifact ${entry.path} is unavailable (HTTP ${response.status}).`)
      const declared = response.headers.get('content-length')
      if (declared !== null && /^\d+$/.test(declared) && Number(declared) !== entry.bytes && !response.headers.get('content-encoding')) {
        throw new ArtifactIntegrityError(`Artifact ${entry.path} has unexpected size ${declared}; expected ${entry.bytes}.`)
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length !== entry.bytes) throw new ArtifactIntegrityError(`Artifact ${entry.path} has ${bytes.length} bytes; the trusted manifest requires ${entry.bytes}.`)
      const digest = await sha256Bytes(bytes)
      if (digest !== entry.sha256) throw new ArtifactIntegrityError(`Artifact ${entry.path} failed its SHA-256 check; it was altered or belongs to another build.`)
      verified.add(entry.path)
      return bytes
    })()
    cache.set(entry.path, pending)
    // A failed load is not cached, so a later attempt refetches; it never falls back to unverified bytes.
    pending.catch(() => cache.delete(entry.path))
    return pending
  }

  return {
    manifest,
    getZKIR: async circuit => load(entryFor(circuit, 'zkir')),
    getProverKey: async circuit => load(entryFor(circuit, 'prover')),
    getVerifierKey: async circuit => load(entryFor(circuit, 'verifier')),
    async lookupKey(keyLocation) {
      if (keyLocation.startsWith('midnight/')) return undefined
      const [proverKey, verifierKey, ir] = await Promise.all([load(entryFor(keyLocation, 'prover')), load(entryFor(keyLocation, 'verifier')), load(entryFor(keyLocation, 'zkir'))])
      return { proverKey, verifierKey, ir }
    },
    getArtifactRuntimeVersion: async () => manifest.runtimeVersion,
    verifiedPaths: () => [...verified].sort(),
  }
}
