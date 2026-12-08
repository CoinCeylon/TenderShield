// M04 verification refresh (local operator command; read-only toward both chains).
// Re-derives every audit payload from Midnight (FRESH by default; --cached uses the verified
// finalized-block cache) with the M03 source adapter, then checks the Cardano anchors with the M03
// auditor and persists a VerificationRun. A provider failure is persisted as UNAVAILABLE and never
// replaces the last completed results; nothing is ever reported as verified without evidence.
// Exit codes: 0 all VERIFIED, 1 completed with non-verified results, 3 provider unavailable.
import { collectTenders, SourceUnavailable } from '../../../contracts/midnight/src/procurement/audit-source.mjs'
import { buildPayload, KoiosDestination } from '../../cardano/dist/audit/index.js'
import { recordSourceUnavailable, referenceOf, outcomesEqual, publicState, runVerification, stateSha256 } from '../dist/index.js'
import { log, manifest, openDatabase, root } from './lib.mjs'

const cached = process.argv.includes('--cached')
const sourceMode = cached ? 'verified-cache' : 'fresh', kind = cached ? 'CACHED' : 'LIVE'
const db = await openDatabase()
try {
  let collected
  try { collected = await collectTenders(manifest.tenders, { log, cacheDir: cached ? `${root}tmp/m03/indexer-blocks` : undefined }) }
  catch (error) {
    if (!(error instanceof SourceUnavailable)) throw error
    await recordSourceUnavailable(db, { kind, sourceMode, reason: error.message })
    log({ stage: 'summary', status: 'UNAVAILABLE', provider: 'midnight', reason: error.message.slice(0, 200), verdicts: 'none issued' }); process.exit(3)
  }
  const events = collected.tenders.flatMap(t => t.events.map(buildPayload))
  const chainsComplete = collected.tenders.every(t => {
    const n = name => t.events.filter(e => e.event === name).length, terminal = t.final.phase === 4 ? 'TENDER_AWARDED' : t.final.phase === 5 ? 'TENDER_NO_AWARD' : null
    return terminal !== null && n('TENDER_CREATED') === 1 && n('TENDER_CLOSED') === 1 && n(terminal) === 1 && n('BID_COMMITTED') === t.final.nextIndex
  })
  const outcomesAgree = collected.tenders.every(t => { const p = publicState(t.final); return p.outcome !== null && outcomesEqual(referenceOf(p.slots), p.outcome) })
  const result = await runVerification(db, { events, destination: new KoiosDestination(), anchoringAddress: manifest.anchoringAddress, kind, sourceMode, midnightFinalizedHeight: collected.node.finalizedHeight, sourceChecks: { chainsComplete, outcomesAgree }, sourceActions: collected.tenders.flatMap(t => t.verified.map(a => ({ contract: t.contract, tx: a.tx, actionPosition: a.actionPosition, blockHash: a.blockHash, stateSha256: stateSha256(a.state) }))) })
  const run = await db.verificationRun.findUniqueOrThrow({ where: { id: result.runId } })
  log({ stage: 'summary', runId: result.runId, status: result.status, sourceMode, scan: collected.scan, midnightFinalizedHeight: collected.node.finalizedHeight, cardanoTipHeight: run.cardanoTipHeight, events: events.length, counts: result.counts, chainsComplete, outcomesAgree, indexDrift: result.indexDrift.length, unexpectedAnchors: result.unexpectedAnchors.length, reason: result.reason })
  if (result.status === 'UNAVAILABLE') process.exitCode = 3
  else if (result.counts.VERIFIED !== events.length || !chainsComplete || !outcomesAgree || result.indexDrift.length || result.unexpectedAnchors.length) process.exitCode = 1
} finally { await db.$disconnect() }
