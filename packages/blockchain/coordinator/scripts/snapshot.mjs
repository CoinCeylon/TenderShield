// M04 read-only snapshot producer. Collects the M02 procurement contracts through the hardened
// M03 Midnight source adapter (block scan, raw decoding, live state binding, finalized canonical
// checks, transition + continuity checks), observes the Cardano Preprod anchors through Koios,
// classifies them with the M03 auditor, keeps only allowlisted public fields, and validates the
// result by rebuilding every TenderShield.audit.v1 payload with the M03 implementation.
// Submits nothing, uses no wallet, and writes nothing to the database.
//   default : verified finalized-block cache (integrity + canonicality re-checked), sourceMode verified-cache
//   --fresh : every indexer block fetched live
//   --record: also write packages/blockchain/coordinator/evidence/recorded-snapshot.v1.json
// Exit 3 when a provider is unavailable (fail closed; nothing is written).
import { mkdir, writeFile } from 'node:fs/promises'
import { collectTenders, SourceUnavailable } from '../../../contracts/midnight/src/procurement/audit-source.mjs'
import { buildPayload, KoiosDestination, indexAnchors, verifyEvent, parseMetadata, CONFIRMATION_DEPTH, ProviderUnavailable } from '../../cardano/dist/audit/index.js'
import { SNAPSHOT_SCHEMA, validateSnapshot } from '../dist/index.js'
import { log, manifest, root, recordedSnapshotPath, toSnapshotTender } from './lib.mjs'

const fresh = process.argv.includes('--fresh'), record = process.argv.includes('--record')
const sourceMode = fresh ? 'fresh' : 'verified-cache'

let collected
try { collected = await collectTenders(manifest.tenders, { log, cacheDir: fresh ? undefined : `${root}tmp/m03/indexer-blocks` }) }
catch (error) { if (error instanceof SourceUnavailable) { log({ stage: 'unavailable', provider: 'midnight', reason: error.message.slice(0, 200) }); process.exit(3) } throw error }

const tenders = collected.tenders.map(toSnapshotTender)
const built = tenders.flatMap(t => t.events.map(buildPayload)), expected = new Set(built.map(b => b.key))

const destination = new KoiosDestination()
let snapshot
try {
  const identity = await destination.identity()
  if (identity.network !== 'preprod' || identity.magic !== '1') throw new Error('Cardano destination is not Preprod')
  const tip = await destination.tip()
  const history = await destination.anchorHistory(manifest.anchoringAddress)
  const index = indexAnchors(history)
  const anchors = []
  for (const a of history) {
    let classification = 'malformed', eventKey = null
    try { const p = parseMetadata(a.metadata); classification = p.kind; eventKey = p.kind === 'audit-v1' ? p.key : null } catch { /* malformed: recorded, never linked */ }
    if (eventKey && !expected.has(eventKey)) eventKey = null
    const tx = await destination.transaction(a.hash)
    if (!tx) throw new Error(`listed anchor ${a.hash} is not retrievable as an included transaction`)
    anchors.push({ txHash: a.hash, classification, eventKey, blockHeight: tx.blockHeight, blockHash: tx.blockHash, feeLovelace: tx.fee, metadata: a.metadata, observedDepth: tip.height - tx.blockHeight })
  }
  const results = []
  for (const b of built) {
    const v = await verifyEvent(b, index, destination, tip.height)
    results.push({ key: b.key, verdict: v.verdict, detail: v.detail, anchorTxs: (index.byKey.get(b.key) ?? []).map(x => x.hash), depth: v.cardano?.depth ?? null })
  }
  const observedAt = new Date().toISOString()
  snapshot = {
    schema: SNAPSHOT_SCHEMA, recordedAt: observedAt, sourceMode,
    midnight: { network: 'midnight-preview', finalizedHeight: collected.node.finalizedHeight },
    cardano: { network: 'preprod', magic: '1', anchoringAddress: manifest.anchoringAddress, tipHeight: tip.height },
    tenders, anchors: anchors.sort((x, y) => x.blockHeight - y.blockHeight || (x.txHash < y.txHash ? -1 : 1)),
    verification: { observedAt, sourceMode, midnightFinalizedHeight: collected.node.finalizedHeight, cardanoTipHeight: tip.height, requiredDepth: CONFIRMATION_DEPTH, unexpectedAnchors: [...index.byKey].filter(([k]) => !expected.has(k)).flatMap(([, l]) => l.map(x => x.hash)), results },
  }
} catch (error) {
  if (error instanceof ProviderUnavailable) { log({ stage: 'unavailable', provider: 'cardano-koios', reason: error.message.slice(0, 200) }); process.exit(3) }
  throw error
}

const { tenders: validated } = validateSnapshot(snapshot)
const counts = snapshot.verification.results.reduce((m, r) => ({ ...m, [r.verdict]: (m[r.verdict] ?? 0) + 1 }), {})
const text = JSON.stringify(snapshot, null, 2) + '\n'
await mkdir(`${root}tmp/m04`, { recursive: true })
const out = `${root}tmp/m04/snapshot-${snapshot.recordedAt.replace(/[:.]/g, '-')}.json`
await writeFile(out, text)
if (record) await writeFile(recordedSnapshotPath, text)
log({ stage: 'summary', sourceMode, tenders: tenders.length, actions: tenders.reduce((s, t) => s + t.actions.length, 0), events: built.length, anchors: snapshot.anchors.length, counts, referenceAgrees: validated.map(v => v.referenceAgrees), midnightFinalizedHeight: snapshot.midnight.finalizedHeight, cardanoTipHeight: snapshot.cardano.tipHeight, written: out.replace(root, ''), recorded: record })
