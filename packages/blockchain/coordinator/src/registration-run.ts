// M06 registration flow (`index:register`), with its effects injected so that every refusal path can
// be tested without a network or a database. scripts/register.mjs supplies the real collector,
// file system and database. Exit codes: 0 success, 2 refused (nothing imported), 3 provider unavailable.
// Order of checks: approved source and input -> evidence pin (read, hash, parse, bind; no network yet)
// -> fresh verified collection (terminal chain required when pinned) -> registration rules ->
// snapshot validation -> pinned comparison -> report -> (with --apply) recorded-tender guard -> atomic import.
import type { AuditSource } from '@tendershield/cardano-feasibility/audit/sources'
import type { ImportOptions } from './index-store.js'
import { registrationInputProblems, registrationSnapshot, revocationOrderProblems } from './registration.js'
import { briefError, deepFreeze, evidenceDifferences, pinArgumentProblems, pinnedReportBindingProblems, PinnedReportError, readPinnedReport } from './registration-pin.js'
import { validateSnapshot, type PublicIndexSnapshot, type SnapshotTender } from './snapshot.js'

export interface RegistrationSources { anchoringAddress: string; sources: AuditSource[]; excluded: { contract: string; deployTx: string }[] }
export interface RegistrationDatabase {
  tender: { findUnique(args: { where: { contract: string }; select: { evidenceClass: true } }): Promise<{ evidenceClass: string } | null> }
  $disconnect(): Promise<void>
}
export interface RegistrationDeps<D extends RegistrationDatabase = RegistrationDatabase> {
  sources: RegistrationSources
  /** Verified collection (collectAuditSources). */
  collect(sources: AuditSource[], options: { requireTerminal: boolean; cacheDir: string | undefined }): Promise<{ node: { finalizedHeight: number }; tenders: unknown[] }>
  toSnapshotTender(collected: unknown): SnapshotTender
  collectionFailure(error: unknown): Promise<'binding' | 'unavailable' | 'other'>
  readExpected(path: string): Promise<Uint8Array>
  /** Create a new report file (must never overwrite an existing file); returns its display path. */
  writeReport(name: string, content: string): Promise<string>
  openDatabase(): Promise<D>
  importSnapshot(db: D, snapshot: PublicIndexSnapshot, options: ImportOptions): Promise<unknown>
  log(entry: Record<string, unknown>): void
  now(): Date
  cacheDir: string
}

const PIN_FLAGS = ['--expect', '--expect-sha256'] as const

export async function runRegistration<D extends RegistrationDatabase>(argv: string[], deps: RegistrationDeps<D>): Promise<0 | 2 | 3> {
  const refuse = (reason: string, extra: Record<string, unknown> = {}): 2 => { deps.log({ stage: 'refused', reason, ...extra }); return 2 }
  const value = (flag: string) => { const i = argv.indexOf(flag); return i < 0 ? undefined : (argv[i + 1] ?? '') }
  const input = { contract: (value('--contract') ?? '').toLowerCase(), deployTx: (value('--deploy-tx') ?? '').toLowerCase(), scenario: value('--scenario') ?? '', label: value('--label') ?? '' }
  const apply = argv.includes('--apply')
  const { sources } = deps

  // Approved-source checks (unchanged from M06-C1).
  const approved = sources.sources.find(s => s.contract === input.contract)
  if (sources.excluded.some(e => e.contract === input.contract || e.deployTx === input.deployTx)) return refuse('contract is on the exclusion list of the approved live sources')
  if (!approved) return refuse('contract is not an approved live source (m06-live-sources.json)')
  if (approved.evidenceClass !== 'LIVE') return refuse('contract is a recorded source; registration does not relabel recorded evidence')
  if (approved.deployTx !== input.deployTx || approved.scenario !== input.scenario) return refuse('deployment or scenario conflicts with the approved live source')
  if (input.label && input.label !== approved.label) return refuse('label conflicts with the approved live source label')
  input.label = approved.label ?? ''
  const problems = registrationInputProblems(input)
  if (problems.length) return refuse('invalid input', { problems })

  // Evidence pin: validated before any network request.
  const expectPath = value('--expect'), expectSha256 = value('--expect-sha256')
  const pinProblems = pinArgumentProblems({ apply, expect: expectPath, expectSha256, duplicated: PIN_FLAGS.filter(f => argv.filter(a => a === f).length > 1) })
  if (pinProblems.length) return refuse('evidence pinning', { problems: pinProblems })
  let expected: PublicIndexSnapshot | null = null
  if (expectPath !== undefined && expectSha256 !== undefined) {
    let bytes: Uint8Array
    try { bytes = await deps.readExpected(expectPath) }
    catch (error) { return refuse('expected report could not be read', { expect: expectPath, code: (error as { code?: unknown })?.code ?? 'unknown' }) }
    try { expected = readPinnedReport(bytes, expectSha256) } catch (error) {
      if (error instanceof PinnedReportError) return refuse('expected report rejected', { error: error.message })
      throw error
    }
    const binding = pinnedReportBindingProblems(expected, approved, sources.anchoringAddress)
    if (binding.length) return refuse('expected report does not belong to this registration', { problems: binding })
  }

  // Fresh verified collection; a pinned (terminal) registration also requires a complete terminal event chain.
  const requireTerminal = expected !== null
  let collected: Awaited<ReturnType<RegistrationDeps['collect']>>
  try { collected = await deps.collect([approved], { requireTerminal, cacheDir: argv.includes('--cache') ? deps.cacheDir : undefined }) }
  catch (error) {
    const kind = await deps.collectionFailure(error)
    if (kind === 'binding') return refuse('source binding', { error: briefError(error, 300) })
    if (kind === 'unavailable') { deps.log({ stage: 'unavailable', provider: 'midnight', reason: briefError(error, 200) }); return 3 }
    return refuse('verified collection failed', { error: briefError(error, 300) })
  }
  if (collected.tenders.length !== 1) return refuse('collection did not return exactly the approved tender')

  // The snapshot that is compared is the exact object that is written and imported (JSON-normalized, then frozen).
  let snapshot: PublicIndexSnapshot, content: string
  try {
    const tender = { ...deps.toSnapshotTender(collected.tenders[0]), label: input.label.trim() }
    const order = revocationOrderProblems(tender.actions)
    if (order.length) return refuse('revocation order', { problems: order })
    content = JSON.stringify(registrationSnapshot([tender], { recordedAt: deps.now().toISOString(), finalizedHeight: collected.node.finalizedHeight, anchoringAddress: sources.anchoringAddress }), null, 2) + '\n'
    snapshot = deepFreeze(JSON.parse(content) as PublicIndexSnapshot)
    validateSnapshot(snapshot)
  } catch (error) { return refuse('collected snapshot is invalid', { error: briefError(error, 300) }) }
  const name = `${input.contract}-${snapshot.recordedAt.replace(/[:.]/g, '-')}`

  if (expected) {
    const differences = evidenceDifferences(expected, snapshot)
    if (differences.length) {
      const rejected = await deps.writeReport(`${name}.rejected.json`, content)
      return refuse('fresh collection differs from the pinned accepted report', { differences, rejectedReport: rejected })
    }
  }
  const written = await deps.writeReport(`${name}.json`, content)
  const t = snapshot.tenders[0]!
  const summary = {
    contract: input.contract, scenario: input.scenario, actions: t.actions.map(a => a.operation), phase: t.phase, events: t.events.length,
    finalizedHeight: snapshot.midnight.finalizedHeight, written, terminalChainRequired: requireTerminal,
    pinned: expected ? { report: expectPath, sha256: expectSha256, deterministicEvidence: 'identical' } : null,
  }
  if (!apply) { deps.log({ stage: 'dry-run', ...summary, note: 'verified; nothing imported (pass --apply to import)' }); return 0 }

  const db = await deps.openDatabase()
  try {
    const existing = await db.tender.findUnique({ where: { contract: input.contract }, select: { evidenceClass: true } })
    if (existing?.evidenceClass === 'RECORDED_DEMONSTRATION') return refuse('already indexed as recorded demonstration evidence; registration does not relabel it')
    const result = await deps.importSnapshot(db, snapshot, { evidenceClass: 'LIVE', observationKind: 'LIVE' })
    deps.log({ stage: 'imported', ...summary, ...(result as Record<string, unknown>) })
    return 0
  } finally { await db.$disconnect() }
}
