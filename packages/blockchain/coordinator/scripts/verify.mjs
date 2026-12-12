// M04 verification refresh (local operator command; read-only toward both chains).
// Re-derives every audit payload from Midnight (FRESH by default; --cached uses the verified
// finalized-block cache) with the M03 source adapter, then checks the Cardano anchors with the M03
// auditor and persists a VerificationRun. A provider failure is persisted as UNAVAILABLE and never
// replaces the last completed results; nothing is ever reported as verified without evidence.
// Exit codes: 0 all VERIFIED, 1 completed with non-verified results (or a source binding failure), 3 provider unavailable.
// Sources (M06-C1/C2): recorded plus approved live sources, each bound to its configuration (contract,
// deployment, tender identity) with a complete, canonically ordered, deterministic event chain. Events
// without a canonical anchor stay PENDING_ANCHOR (reported as `missing`), never VERIFIED.
// `--recorded-only` restricts the run to the four recorded M02 sources.
import { SourceUnavailable } from '../../../contracts/midnight/src/procurement/audit-source.mjs'
import { collectAuditSources, SourceBindingError } from '../../../contracts/midnight/src/procurement/audit-sources.mjs'
import { buildPayload, eventChainProblems, KoiosDestination } from '../../cardano/dist/audit/index.js'
import { recordSourceUnavailable, referenceOf, outcomesEqual, publicState, runVerification, stateSha256 } from '../dist/index.js'
import { log, openDatabase, root, sources } from './lib.mjs'

const cached = process.argv.includes('--cached')
const sourceMode = cached ? 'verified-cache' : 'fresh', kind = cached ? 'CACHED' : 'LIVE'
const selected = process.argv.includes('--recorded-only') ? sources.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION') : sources.sources
const db = await openDatabase()
try {
  let collected
  try { collected = await collectAuditSources(selected, { log, cacheDir: cached ? `${root}tmp/m03/indexer-blocks` : undefined }) }
  catch (error) {
    if (error instanceof SourceBindingError) { log({ stage: 'summary', status: 'FAILED', reason: `source binding: ${error.message.slice(0, 300)}`, verdicts: 'none issued' }); process.exit(1) }
    if (!(error instanceof SourceUnavailable)) throw error
    await recordSourceUnavailable(db, { kind, sourceMode, reason: error.message })
    log({ stage: 'summary', status: 'UNAVAILABLE', provider: 'midnight', reason: error.message.slice(0, 200), verdicts: 'none issued' }); process.exit(3)
  }
  const events = collected.tenders.flatMap(t => t.events.map(buildPayload))
  const chainProblems = Object.fromEntries(collected.tenders.map(t => [t.scenario, eventChainProblems(t.source, t.events, t.final, { requireTerminal: true })]))
  const chainsComplete = collected.tenders.every(t => {
    const n = name => t.events.filter(e => e.event === name).length, terminal = t.final.phase === 4 ? 'TENDER_AWARDED' : t.final.phase === 5 ? 'TENDER_NO_AWARD' : null
    return terminal !== null && n('TENDER_CREATED') === 1 && n('TENDER_CLOSED') === 1 && n(terminal) === 1 && n('BID_COMMITTED') === t.final.nextIndex && chainProblems[t.scenario].length === 0
  })
  const outcomesAgree = collected.tenders.every(t => { const p = publicState(t.final); return p.outcome !== null && outcomesEqual(referenceOf(p.slots), p.outcome) })
  const result = await runVerification(db, { events, destination: new KoiosDestination(), anchoringAddress: sources.anchoringAddress, kind, sourceMode, midnightFinalizedHeight: collected.node.finalizedHeight, sourceChecks: { chainsComplete, outcomesAgree }, sourceActions: collected.tenders.flatMap(t => t.verified.map(a => ({ contract: t.contract, tx: a.tx, actionPosition: a.actionPosition, blockHash: a.blockHash, stateSha256: stateSha256(a.state) }))) })
  const run = await db.verificationRun.findUniqueOrThrow({ where: { id: result.runId } })
  log({ stage: 'summary', runId: result.runId, status: result.status, sourceMode, scan: collected.scan, byClass: collected.tenders.reduce((m, t) => ({ ...m, [t.evidenceClass]: (m[t.evidenceClass] ?? 0) + 1 }), {}), chainProblems: Object.fromEntries(Object.entries(chainProblems).filter(([, p]) => p.length)), anchorStates: result.anchorStates ? Object.fromEntries(Object.entries(result.anchorStates).map(([k, v]) => [k, v.length])) : null, midnightFinalizedHeight: collected.node.finalizedHeight, cardanoTipHeight: run.cardanoTipHeight, events: events.length, counts: result.counts, chainsComplete, outcomesAgree, indexDrift: result.indexDrift.length, unexpectedAnchors: result.unexpectedAnchors.length, reason: result.reason })
  if (result.status === 'UNAVAILABLE') process.exitCode = 3
  else if (result.counts.VERIFIED !== events.length || !chainsComplete || !outcomesAgree || result.indexDrift.length || result.unexpectedAnchors.length) process.exitCode = 1
} finally { await db.$disconnect() }
