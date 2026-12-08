// Browser port of the M03 canonical encoding (packages/blockchain/cardano/src/anchor.ts `canonical`)
// with identical semantics: strings via JSON.stringify, safe integers only, arrays in order, plain
// objects with keys sorted by code unit. Booleans, null and non-integers are rejected, as in M03.
// The digest is SHA-256 over the UTF-8 canonical text, computed with WebCrypto.
// This checks evidence digest matching only; it is not zero-knowledge proof verification.

export function canonical(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('canonical: numbers must be safe integers')
    return String(value)
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) throw new Error('canonical: unsupported value')
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map(k => `${JSON.stringify(k)}:${canonical(record[k])}`).join(',')}}`
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

export type DigestCheck =
  | { status: 'match'; recomputed: string }
  | { status: 'mismatch'; recomputed: string }
  | { status: 'error'; message: string }

/** Recomputes sha256(canonical(payload)) and compares it with each recorded digest supplied. */
export async function checkDigest(payload: unknown, ...recorded: (string | undefined)[]): Promise<DigestCheck> {
  try {
    const recomputed = await sha256Hex(canonical(payload))
    const expected = recorded.filter((d): d is string => typeof d === 'string')
    if (expected.length === 0) return { status: 'error', message: 'no recorded digest to compare' }
    return { status: expected.every(d => d === recomputed) ? 'match' : 'mismatch', recomputed }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'canonical encoding failed' }
  }
}
