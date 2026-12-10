// M06 registration of a new procurement contract into the public index (local operator command).
// Read-only toward Midnight Preview; submits nothing; uses no wallet. The contract is accepted only
// after the M03/M04 verified collector checks its full action chain (raw transactions, finalized
// canonical blocks, live state binding, transitions, locked verifier keys) plus the registration
// rules (single revocation directly after deployment, before publication).
//   --contract <hex64> --deploy-tx <hex64> --scenario <slug> [--label <text>]
// M06-C1: only an approved live source (packages/blockchain/cardano/evidence/m06-live-sources.json) can be
// registered; contract, deployment and scenario must equal that entry (and --label, when given, its label).
// Recorded and excluded contracts are refused. The collected tender is bound to the configured tender identity.
//   --apply        import into PostgreSQL (default: dry run that writes only tmp/m06/registrations/)
//   --cache        reuse the verified finalized-block cache (tmp/m03/indexer-blocks) for the scan
// Exit 2: invalid input or refused registration. Exit 3: provider unavailable (nothing written).
import { mkdir, writeFile } from 'node:fs/promises'
import { SourceUnavailable } from '../../../contracts/midnight/src/procurement/audit-source.mjs'
import { collectAuditSources, SourceBindingError } from '../../../contracts/midnight/src/procurement/audit-sources.mjs'
import { importSnapshot, registrationInputProblems, registrationSnapshot, revocationOrderProblems, validateSnapshot } from '../dist/index.js'
import { log, openDatabase, root, sources, toSnapshotTender } from './lib.mjs'

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const input = { contract: (arg('--contract') ?? '').toLowerCase(), deployTx: (arg('--deploy-tx') ?? '').toLowerCase(), scenario: arg('--scenario') ?? '', label: arg('--label') ?? '' }
const apply = process.argv.includes('--apply')
const refuse = (reason, extra = {}) => { log({ stage: 'refused', reason, ...extra }); process.exit(2) }

const approved = sources.sources.find(s => s.contract === input.contract)
if (sources.excluded.some(e => e.contract === input.contract || e.deployTx === input.deployTx)) refuse('contract is on the exclusion list of the approved live sources')
if (!approved) refuse('contract is not an approved live source (m06-live-sources.json)')
if (approved.evidenceClass !== 'LIVE') refuse('contract is a recorded source; registration does not relabel recorded evidence')
if (approved.deployTx !== input.deployTx || approved.scenario !== input.scenario) refuse('deployment or scenario conflicts with the approved live source')
if (input.label && input.label !== approved.label) refuse('label conflicts with the approved live source label')
input.label = approved.label
const problems = registrationInputProblems(input)
if (problems.length) refuse('invalid input', { problems })

let collected
try { collected = await collectAuditSources([approved], { log, cacheDir: process.argv.includes('--cache') ? `${root}tmp/m03/indexer-blocks` : undefined }) }
catch (error) {
  if (error instanceof SourceBindingError) refuse('source binding', { error: error.message.slice(0, 300) })
  if (error instanceof SourceUnavailable) { log({ stage: 'unavailable', provider: 'midnight', reason: error.message.slice(0, 200) }); process.exit(3) }
  refuse('verified collection failed', { error: String(error?.message ?? error).slice(0, 300) })
}
const tender = { ...toSnapshotTender(collected.tenders[0]), label: input.label.trim() }
const order = revocationOrderProblems(tender.actions)
if (order.length) refuse('revocation order', { problems: order })

const snapshot = registrationSnapshot([tender], { recordedAt: new Date().toISOString(), finalizedHeight: collected.node.finalizedHeight, anchoringAddress: sources.anchoringAddress })
validateSnapshot(snapshot)
await mkdir(`${root}tmp/m06/registrations`, { recursive: true })
const out = `${root}tmp/m06/registrations/${input.contract}-${snapshot.recordedAt.replace(/[:.]/g, '-')}.json`
await writeFile(out, JSON.stringify(snapshot, null, 2) + '\n')
const summary = { contract: input.contract, scenario: input.scenario, actions: tender.actions.map(a => a.operation), phase: tender.phase, events: tender.events.length, finalizedHeight: snapshot.midnight.finalizedHeight, written: out.replace(root, '') }

if (!apply) { log({ stage: 'dry-run', ...summary, note: 'verified; nothing imported (pass --apply to import)' }); process.exit(0) }
const db = await openDatabase()
try {
  const existing = await db.tender.findUnique({ where: { contract: input.contract }, select: { evidenceClass: true } })
  if (existing?.evidenceClass === 'RECORDED_DEMONSTRATION') refuse('already indexed as recorded demonstration evidence; registration does not relabel it')
  const result = await importSnapshot(db, snapshot, { evidenceClass: 'LIVE', observationKind: 'LIVE' })
  log({ stage: 'imported', ...summary, ...result })
} finally { await db.$disconnect() }
