import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ARTIFACT_MANIFEST, ArtifactIntegrityError, ArtifactUnavailableError, CIRCUIT_NAMES, MANIFEST_SHA256, createVerifiedArtifactProvider, validateManifest, type FetchLike } from './artifacts'
import { expectedVk } from '../../contract/procurement/index.js'

const file = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)))
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

// Synthetic artifact set: the provider is tested against a manifest describing these bytes.
const synthetic: Record<string, Uint8Array> = Object.fromEntries(CIRCUIT_NAMES.flatMap(name => [`keys/${name}.prover`, `keys/${name}.verifier`, `zkir/${name}.bzkir`].map(p => [p, new TextEncoder().encode(`synthetic ${p}`)])))
const bytesOf = (p: string): Uint8Array => { const b = synthetic[p]; if (!b) throw new Error(p); return b }
const entry = (p: string) => ({ path: p, bytes: bytesOf(p).length, sha256: sha(bytesOf(p)) })
const syntheticManifest = validateManifest({
  ...ARTIFACT_MANIFEST,
  circuits: Object.fromEntries(CIRCUIT_NAMES.map(n => [n, { prover: entry(`keys/${n}.prover`), verifier: entry(`keys/${n}.verifier`), zkir: entry(`zkir/${n}.bzkir`) }])),
})
function server(overrides: Record<string, Uint8Array | number | 'throw'> = {}) {
  const calls: string[] = []
  const fetchImpl: FetchLike = async url => {
    calls.push(url)
    const path = url.replace('/zk/procurement/', '')
    const o = overrides[path]
    if (o === 'throw') throw new TypeError('network down')
    if (typeof o === 'number') return new Response('nope', { status: o })
    const body = o ?? synthetic[path]
    if (!body) return new Response('missing', { status: 404 })
    return new Response(body as Uint8Array<ArrayBuffer>, { status: 200 })
  }
  return { calls, fetchImpl }
}

describe('trusted artifact manifest', () => {
  it('matches the pinned trust-root digest', () => {
    expect(sha(file('../../contract/artifact-manifest.json'))).toBe(MANIFEST_SHA256)
  })
  it('pins the tracked generated contract module and declarations', () => {
    expect(sha(file('../../contract/procurement/index.js'))).toBe(ARTIFACT_MANIFEST.contractModule.module.sha256)
    expect(sha(file('../../contract/procurement/index.d.ts'))).toBe(ARTIFACT_MANIFEST.contractModule.declarations.sha256)
  })
  it('pins the tracked verifier keys', () => {
    for (const name of CIRCUIT_NAMES) {
      const key = file(`../../contract/verifier-keys/${name}.verifier`)
      expect(sha(key)).toBe(ARTIFACT_MANIFEST.circuits[name]?.verifier.sha256)
      expect(key.length).toBe(ARTIFACT_MANIFEST.circuits[name]?.verifier.bytes)
    }
  })
  it('agrees with the verifier-key digests compiled into the contract module', () => {
    for (const name of CIRCUIT_NAMES) expect(ARTIFACT_MANIFEST.circuits[name]?.verifier.sha256).toBe(expectedVk[name as keyof typeof expectedVk])
  })
  it('records the validated M02 toolchain and all eight provable circuits', () => {
    expect(ARTIFACT_MANIFEST).toMatchObject({ compilerVersion: '0.36.1', languageVersion: '0.28.0', runtimeVersion: '0.21.0', network: 'preview' })
    expect(Object.keys(ARTIFACT_MANIFEST.circuits).sort()).toEqual([...CIRCUIT_NAMES].sort())
  })
  it('rejects malformed manifests', () => {
    expect(() => validateManifest({ ...ARTIFACT_MANIFEST, runtimeVersion: '0.22.0' })).toThrow(ArtifactIntegrityError)
    const { noAward: _omit, ...fewer } = ARTIFACT_MANIFEST.circuits
    void _omit
    expect(() => validateManifest({ ...ARTIFACT_MANIFEST, circuits: fewer })).toThrow(/circuit set/)
    const bad = structuredClone(ARTIFACT_MANIFEST)
    bad.circuits.submit!.prover.path = '../../etc/passwd'
    expect(() => validateManifest(bad)).toThrow(/malformed/)
  })
})

describe('verified artifact provider', () => {
  it('returns bytes only after size and digest verification, and caches them', async () => {
    const s = server()
    const p = createVerifiedArtifactProvider({ manifest: syntheticManifest, fetchImpl: s.fetchImpl, baseUrl: '/zk/procurement/' })
    expect(await p.getVerifierKey('submit')).toEqual(bytesOf('keys/submit.verifier'))
    await p.getVerifierKey('submit')
    expect(s.calls).toEqual(['/zk/procurement/keys/submit.verifier'])
    expect(p.verifiedPaths()).toEqual(['keys/submit.verifier'])
  })
  it('fails closed on altered content of the same length', async () => {
    const altered = Uint8Array.from(bytesOf('keys/reveal.prover')); altered[0]! ^= 1
    const p = createVerifiedArtifactProvider({ manifest: syntheticManifest, fetchImpl: server({ 'keys/reveal.prover': altered }).fetchImpl, baseUrl: '/zk/procurement/' })
    await expect(p.getProverKey('reveal')).rejects.toThrow(ArtifactIntegrityError)
    expect(p.verifiedPaths()).toEqual([])
  })
  it('fails closed on truncated or extended content', async () => {
    const p = createVerifiedArtifactProvider({ manifest: syntheticManifest, fetchImpl: server({ 'zkir/award.bzkir': bytesOf('zkir/award.bzkir').slice(1) }).fetchImpl, baseUrl: '/zk/procurement/' })
    await expect(p.getZKIR('award')).rejects.toThrow(/bytes/)
  })
  it('reports missing artifacts and network failures as unavailable, and retries later', async () => {
    const s = server({ 'keys/publish.prover': 404, 'keys/cancel.prover': 'throw' })
    const p = createVerifiedArtifactProvider({ manifest: syntheticManifest, fetchImpl: s.fetchImpl, baseUrl: '/zk/procurement/' })
    await expect(p.getProverKey('publish')).rejects.toThrow(ArtifactUnavailableError)
    await expect(p.getProverKey('cancel')).rejects.toThrow(ArtifactUnavailableError)
    await expect(p.getProverKey('publish')).rejects.toThrow(ArtifactUnavailableError)
    expect(s.calls.filter(c => c.endsWith('publish.prover'))).toHaveLength(2)
  })
  it('refuses circuits outside the trusted manifest without fetching', async () => {
    const s = server()
    const p = createVerifiedArtifactProvider({ manifest: syntheticManifest, fetchImpl: s.fetchImpl, baseUrl: '/zk/procurement/' })
    await expect(p.getProverKey('constructor')).rejects.toThrow(ArtifactIntegrityError)
    await expect(p.getProverKey('__proto__')).rejects.toThrow(ArtifactIntegrityError)
    expect(s.calls).toEqual([])
  })
  it('resolves proof-server key material for contract circuits and leaves protocol builtins to the prover', async () => {
    const p = createVerifiedArtifactProvider({ manifest: syntheticManifest, fetchImpl: server().fetchImpl, baseUrl: '/zk/procurement/' })
    const material = await p.lookupKey('evaluate')
    expect(material?.ir).toEqual(bytesOf('zkir/evaluate.bzkir'))
    expect(await p.lookupKey('midnight/zswap/spend')).toBeUndefined()
    expect(await p.getArtifactRuntimeVersion()).toBe('0.21.0')
  })
})
