// M06-C Step 4A: pre-import evidence pinning for LIVE registration.
// A LIVE `index:register --apply` must name an accepted registration report (`--expect`) and its
// SHA-256 (`--expect-sha256`). The report is an additional acceptance constraint, never a substitute
// for collection: the tender is still collected fresh from Midnight Preview and fully verified, and
// the fresh snapshot is imported only if its deterministic evidence equals the accepted report.
// Only the fields in VOLATILE_FIELDS may differ; every other field, including every action, event,
// derived idempotency key and evidence digest, must be identical.
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { buildPayload, type SourceEvidence } from '@tendershield/cardano-feasibility/audit/schema'
import type { AuditSource } from '@tendershield/cardano-feasibility/audit/sources'
import { validateSnapshot, type PublicIndexSnapshot } from './snapshot.js'

const SHA256_HEX = /^[0-9a-f]{64}$/
/** AWARDED and NO_AWARD: the phases in which a complete (terminal) audit event chain exists. */
export const TERMINAL_PHASES: readonly number[] = [4, 5]
/**
 * Operational metadata excluded from the comparison (and only these):
 * - `recordedAt`: the collection time.
 * - `midnight.finalizedHeight`: the observed finalized head; it may only be equal or newer than the report's.
 * Request and scan statistics are not part of the snapshot and so are never compared.
 */
export const VOLATILE_FIELDS = ['recordedAt', 'midnight.finalizedHeight'] as const
const MAX_DIFFERENCES = 40

export class PinnedReportError extends Error {}

export interface PinArguments { apply: boolean; expect: string | undefined; expectSha256: string | undefined; duplicated: string[] }

/** Both pinning arguments together; mandatory for LIVE `--apply`; optional (but complete) for a dry run. */
export function pinArgumentProblems(a: PinArguments): string[] {
  const p: string[] = []
  for (const flag of a.duplicated) p.push(`${flag} may be given only once`)
  const hasReport = a.expect !== undefined, hasSha = a.expectSha256 !== undefined
  if (a.apply && !hasReport && !hasSha) p.push('LIVE registration with --apply requires --expect <accepted report> and --expect-sha256 <sha256>')
  else if (hasReport !== hasSha) p.push('--expect and --expect-sha256 must be given together')
  if (hasReport && (a.expect === '' || a.expect!.startsWith('--'))) p.push('--expect requires a report path')
  if (hasSha && !SHA256_HEX.test(a.expectSha256!)) p.push('--expect-sha256 must be 64 lowercase hexadecimal characters')
  return p
}

/**
 * Verify the SHA-256 of the report bytes (read once by the caller), then parse those same bytes and
 * require a valid single-tender, Midnight-only registration snapshot. Throws PinnedReportError.
 */
export function readPinnedReport(bytes: Uint8Array, expectedSha256: string): PublicIndexSnapshot {
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== expectedSha256) throw new PinnedReportError(`expected report SHA-256 mismatch (file has ${actual})`)
  let report: PublicIndexSnapshot
  try { report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as PublicIndexSnapshot }
  catch { throw new PinnedReportError('expected report is not valid UTF-8 JSON') }
  if (report === null || typeof report !== 'object' || Array.isArray(report)) throw new PinnedReportError('expected report is not a snapshot object')
  try { validateSnapshot(report) }
  catch (error) { throw new PinnedReportError(`expected report is not a valid public index snapshot (${briefError(error)})`) }
  const unsupported: string[] = []
  if (report.sourceMode !== 'fresh') unsupported.push('source mode is not fresh')
  if (!Array.isArray(report.tenders) || report.tenders.length !== 1) unsupported.push('report must contain exactly one tender')
  if (report.anchors.length !== 0 || report.verification !== null || report.cardano.tipHeight !== 0) unsupported.push('report must be a Midnight-only registration snapshot (no anchors or verification)')
  if (unsupported.length) throw new PinnedReportError(`unsupported expected report: ${unsupported.join('; ')}`)
  return report
}

/** The pinned report must describe exactly the approved source being registered. */
export function pinnedReportBindingProblems(report: PublicIndexSnapshot, source: AuditSource, anchoringAddress: string): string[] {
  const p: string[] = []
  const t = report.tenders[0]!
  if (report.midnight.network !== 'midnight-preview') p.push('network is not midnight-preview')
  if (source.evidenceClass !== 'LIVE' || source.provenance === null || source.provenance.synthetic !== true) p.push('approved source is not a LIVE synthetic source')
  if (t.contract !== source.contract) p.push('contract differs from the approved source')
  if (t.deployTx !== source.deployTx) p.push('deployment transaction differs from the approved source')
  if (t.scenario !== source.scenario) p.push('scenario differs from the approved source')
  if (source.tender === null || t.tenderId !== source.tender) p.push('tender identity differs from the approved source')
  if (t.label !== source.label) p.push('label differs from the approved source')
  if (report.cardano.anchoringAddress !== anchoringAddress) p.push('anchoring address differs from the approved configuration')
  if (!TERMINAL_PHASES.includes(t.phase)) p.push(`tender phase ${t.phase} is not terminal (pinned registration requires a complete terminal chain)`)
  return p
}

/** The snapshot without the explicitly volatile fields (all other fields, including unknown ones, are kept). */
export function deterministicSnapshot(s: PublicIndexSnapshot): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...s }, midnight: Record<string, unknown> = { ...s.midnight }
  delete copy.recordedAt; delete midnight.finalizedHeight
  return { ...copy, midnight }
}

/** Idempotency keys and evidence digests rebuilt with the M03 audit-v1 implementation. */
export function derivedEvents(s: PublicIndexSnapshot): { event: string; key: string; digest: string }[][] {
  return s.tenders.map(t => t.events.map(e => {
    try { const b = buildPayload(e as SourceEvidence); return { event: b.event, key: b.key, digest: b.digest } }
    catch { return { event: String((e as { event?: unknown }).event), key: 'invalid', digest: 'invalid' } }
  }))
}

/**
 * Field paths in which the freshly collected snapshot differs from the pinned report (empty = identical
 * deterministic evidence). Paths only: values are never included.
 */
export function evidenceDifferences(expected: PublicIndexSnapshot, collected: PublicIndexSnapshot): string[] {
  const out: string[] = []
  const a = deterministicSnapshot(expected), b = deterministicSnapshot(collected)
  diffPaths(a, b, '', out)
  const da = derivedEvents(expected), db = derivedEvents(collected)
  diffPaths(da, db, 'derived.events', out)
  if (out.length === 0 && (!isDeepStrictEqual(a, b) || !isDeepStrictEqual(da, db))) out.push('(unclassified difference)')
  if (!(collected.midnight.finalizedHeight >= expected.midnight.finalizedHeight)) out.push('midnight.finalizedHeight: observed finalized head is older than the pinned report')
  return out.length > MAX_DIFFERENCES ? [...out.slice(0, MAX_DIFFERENCES), `… ${out.length - MAX_DIFFERENCES} more`] : out
}

/** First line of an error message only (assertion messages append value diffs, which are never logged). */
export const briefError = (error: unknown, max = 160): string => String((error as Error)?.message ?? error).split('\n')[0]!.slice(0, max)

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
function diffPaths(a: unknown, b: unknown, path: string, out: string[]) {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}: ${a.length} expected, ${b.length} collected`)
    for (let i = 0; i < Math.min(a.length, b.length); i++) diffPaths(a[i], b[i], `${path}[${i}]`, out)
    return
  }
  if (isRecord(a) && isRecord(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = path ? `${path}.${k}` : k
      if (!Object.hasOwn(b, k)) out.push(`${p}: missing from the collection`)
      else if (!Object.hasOwn(a, k)) out.push(`${p}: not in the pinned report`)
      else diffPaths(a[k], b[k], p, out)
    }
    return
  }
  if (!Object.is(a, b)) out.push(`${path}: differs`)
}

/** Recursively freeze, so the compared snapshot cannot change before it is imported. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const v of Object.values(value)) deepFreeze(v)
  }
  return value
}
