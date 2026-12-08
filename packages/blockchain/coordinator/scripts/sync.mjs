// M04 incremental index sync (local operator command; read-only toward Midnight, no Cardano writes).
// For each indexed tender: ask the indexer for the latest contract action. If it is the indexed
// latest action, re-check every indexed action block against the node's canonical finalized chain
// and refresh only observation fields. If new actions exist, re-collect that tender through the
// hardened M03 source adapter (verified block cache, raw decoding, state binding, transition checks)
// and import it idempotently. Never rewrites indexed facts; a reorganised block is reported and
// nothing is changed. Exit 3 when the Midnight source is unavailable (nothing changed).
import { collectTenders, latestAction, nodeView, SourceUnavailable } from '../../../contracts/midnight/src/procurement/audit-source.mjs'
import { CanonicalMismatch, SNAPSHOT_SCHEMA, importSnapshot, recheckCanonical } from '../dist/index.js'
import { log, manifest, openDatabase, root, toSnapshotTender } from './lib.mjs'

const db = await openDatabase()
try {
  const indexed = await db.tender.findMany({ select: { contract: true, scenario: true, deployTx: true, latestActionTx: true, evidenceClass: true } })
  if (indexed.length === 0) { log({ stage: 'sync', skipped: 'index is empty; run evidence:import first' }); process.exit(0) }
  let node, latest
  try {
    node = await nodeView()
    latest = await Promise.all(indexed.map(t => latestAction(t.contract)))
  } catch (error) {
    if (error instanceof SourceUnavailable) { log({ stage: 'unavailable', provider: 'midnight', reason: error.message.slice(0, 200), changed: false }); process.exit(3) }
    throw error
  }
  const changed = indexed.filter((t, i) => latest[i].tx !== t.latestActionTx)
  const heights = [...new Set((await db.contractAction.findMany({ select: { blockHeight: true } })).map(a => a.blockHeight))]
  const canonical = new Map()
  try { for (const h of heights) canonical.set(h, await node.canonicalHash(h)) }
  catch (error) { if (error instanceof SourceUnavailable) { log({ stage: 'unavailable', provider: 'midnight-node', reason: error.message.slice(0, 200), changed: false }); process.exit(3) } throw error }
  const recheck = await recheckCanonical(db, canonical)
  if (recheck.mismatches.length) { log({ stage: 'canonical-mismatch', mismatches: recheck.mismatches, changed: false }); process.exitCode = 1 }
  else {
    const unchanged = indexed.filter(t => !changed.includes(t)).map(t => t.contract)
    const at = new Date()
    await db.tender.updateMany({ where: { contract: { in: unchanged } }, data: { midnightFinalizedHeight: node.finalizedHeight, observationKind: 'LIVE', sourceMode: 'incremental', observedAt: at } })
    let imported = null
    if (changed.length) {
      const sources = changed.map(t => manifest.tenders.find(m => m.contract === t.contract) ?? { scenario: t.scenario, contract: t.contract, deployTx: t.deployTx })
      const collected = await collectTenders(sources, { log, cacheDir: `${root}tmp/m03/indexer-blocks` })
      const snapshot = { schema: SNAPSHOT_SCHEMA, recordedAt: at.toISOString(), sourceMode: 'incremental', midnight: { network: 'midnight-preview', finalizedHeight: collected.node.finalizedHeight }, cardano: { network: 'preprod', magic: '1', anchoringAddress: manifest.anchoringAddress, tipHeight: 0 }, tenders: collected.tenders.map(toSnapshotTender), anchors: [], verification: null }
      imported = await importSnapshot(db, snapshot, { evidenceClass: changed[0].evidenceClass, observationKind: 'LIVE' })
    }
    const cursor = await db.indexerCursor.findFirst()
    log({ stage: 'sync', finalizedHeight: node.finalizedHeight, tenders: indexed.length, unchangedTenders: unchanged.length, changedTenders: changed.map(t => t.scenario), canonicalChecked: recheck.checked, imported, cursor: cursor && { height: cursor.height } })
  }
} catch (error) {
  if (error instanceof SourceUnavailable) { log({ stage: 'unavailable', provider: 'midnight', reason: error.message.slice(0, 200) }); process.exitCode = 3 }
  else if (error instanceof CanonicalMismatch) { log({ stage: 'canonical-mismatch', detail: error.message }); process.exitCode = 1 }
  else throw error
} finally { await db.$disconnect() }
