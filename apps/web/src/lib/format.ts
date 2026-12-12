// Display formatting. Money is integer LKR cents carried as canonical decimal strings and
// handled with BigInt only; no floating-point arithmetic touches an amount.

const DECIMAL = /^(0|[1-9][0-9]*)$/

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** "1650000000" -> "LKR 16,500,000.00". Throws on a non-canonical value rather than guessing. */
export function formatCents(cents: string | bigint, { currency = true }: { currency?: boolean } = {}): string {
  const value = typeof cents === 'bigint' ? cents : (() => {
    if (!DECIMAL.test(cents)) throw new Error('noncanonical cents')
    return BigInt(cents)
  })()
  if (value < 0n) throw new Error('negative amount')
  const whole = value / 100n
  const fraction = (value % 100n).toString().padStart(2, '0')
  return `${currency ? 'LKR ' : ''}${group(whole.toString())}.${fraction}`
}

export const MAX_U64 = (1n << 64n) - 1n

/**
 * Parses a user-entered LKR amount ("16,500,000.50", "16500000") into integer cents without
 * floating point. Accepts at most two decimal places; commas only as thousands separators.
 */
export function parseLkrInput(input: string): { ok: true; cents: bigint } | { ok: false; error: string } {
  const text = input.trim().replace(/^LKR\s*/i, '')
  if (text === '') return { ok: false, error: 'Enter an amount in LKR.' }
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(text)) return { ok: false, error: 'Use digits with up to two decimal places, for example 16,500,000.00.' }
  const [whole, fraction = ''] = text.replace(/,/g, '').split('.')
  const cents = BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0') || '0')
  if (cents <= 0n) return { ok: false, error: 'The amount must be greater than zero.' }
  if (cents > MAX_U64) return { ok: false, error: 'The amount exceeds the contract maximum (2^64 - 1 cents).' }
  return { ok: true, cents }
}

/** Parses a non-negative whole number of years bounded by the contract's Uint<16>. */
export function parseYears(input: string): { ok: true; value: bigint } | { ok: false; error: string } {
  const text = input.trim()
  if (!/^\d{1,5}$/.test(text)) return { ok: false, error: 'Enter whole years (0-65535).' }
  const value = BigInt(text)
  if (value > 65535n) return { ok: false, error: 'Must be at most 65535.' }
  return { ok: true, value }
}

/** Visual abbreviation only; the full value must stay available (title, copy control). */
export function abbreviateHash(hash: string, head = 8, tail = 6): string {
  return hash.length <= head + tail + 1 ? hash : `${hash.slice(0, head)}…${hash.slice(-tail)}`
}

/** Unix seconds (decimal string) -> Date, or null when not representable. */
export function unixSecondsToDate(seconds: string): Date | null {
  if (!DECIMAL.test(seconds)) return null
  const ms = BigInt(seconds) * 1000n
  if (ms > 8_640_000_000_000_000n) return null
  return new Date(Number(ms))
}

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
export function formatUtc(date: Date | string | null): string {
  if (date === null) return 'Not recorded'
  const d = typeof date === 'string' ? new Date(date) : date
  if (Number.isNaN(d.getTime())) return 'Invalid date'
  return `${dateTime.format(d)} UTC`
}

export function formatUnixSeconds(seconds: string): string {
  const d = unixSecondsToDate(seconds)
  return d ? formatUtc(d) : `Unix ${seconds}`
}

/** Relative age for observation timestamps ("3 h ago"); never implies the data is current. */
export function formatAge(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'never'
  const ms = now.getTime() - new Date(iso).getTime()
  if (Number.isNaN(ms)) return 'unknown'
  if (ms < 0) return 'in the future'
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.floor(hours / 24)} days ago`
}

/** Decodes a zero-padded Bytes<32> hex label (e.g. "synthetic-org-1") when it is printable ASCII. */
export function decodePaddedAscii(hex: string): string | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null
  const bytes = hex.match(/../g)!.map(b => parseInt(b, 16))
  const end = bytes.indexOf(0)
  const used = end === -1 ? bytes : bytes.slice(0, end)
  if (used.length === 0 || bytes.slice(used.length).some(b => b !== 0) || used.some(b => b < 0x20 || b > 0x7e)) return null
  return String.fromCharCode(...used)
}

/** Encodes text as zero-padded Bytes<32> hex (UTF-8, at most 32 bytes). */
export function encodePaddedText(text: string): { ok: true; hex: string } | { ok: false; error: string } {
  const bytes = new TextEncoder().encode(text)
  if (bytes.length === 0) return { ok: false, error: 'Required.' }
  if (bytes.length > 32) return { ok: false, error: 'At most 32 bytes (UTF-8).' }
  const padded = new Uint8Array(32)
  padded.set(bytes)
  return { ok: true, hex: Array.from(padded, b => b.toString(16).padStart(2, '0')).join('') }
}
