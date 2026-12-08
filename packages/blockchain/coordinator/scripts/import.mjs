// M04 evidence import (local operator command; read-only toward both chains, offline).
// 1. Validates the recorded public snapshot (every audit payload rebuilt with the M03 code) and
//    imports it into the non-authoritative PostgreSQL index, labelled RECORDED_DEMONSTRATION.
// 2. Imports the M03 file coordination journal (ignored, operator-only) into PostgreSQL; signed
//    transaction bytes go to the restricted vault, never the database. Nothing is submitted.
// Idempotent and restart-safe: a repeat changes nothing; conflicting data is refused.
//   --snapshot <path>  import another snapshot (e.g. a fresh tmp/m04 snapshot) instead of the recorded one
//   --live             label the snapshot as a LIVE observation (only for a snapshot produced now)
//   --no-journal       skip the coordination journal (CI, or machines without the M03 journal)
import { existsSync } from 'node:fs'
import { FileStore } from '../../cardano/dist/audit/store.js'
import { acquireDbWorkerLock, importSnapshot, importFileRecords, PrismaCoordinationStore, SignedTxVault } from '../dist/index.js'
import { journalDir, log, openDatabase, readSnapshot, root, vaultDir } from './lib.mjs'

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const live = process.argv.includes('--live')
const snapshotPath = arg('--snapshot')
const db = await openDatabase()
try {
  const snapshot = readSnapshot(snapshotPath)
  const result = await importSnapshot(db, snapshot, { evidenceClass: 'RECORDED_DEMONSTRATION', observationKind: live ? 'LIVE' : 'RECORDED' })
  log({ stage: 'snapshot', source: (snapshotPath ?? 'recorded-snapshot.v1.json').replace(root, ''), recordedAt: snapshot.recordedAt, sourceMode: snapshot.sourceMode, ...result })
  if (process.argv.includes('--no-journal')) log({ stage: 'journal', skipped: 'requested' })
  else if (!existsSync(journalDir)) log({ stage: 'journal', skipped: 'no local M03 journal' })
  else {
    const vault = new SignedTxVault(vaultDir); await vault.init()
    const files = new FileStore(journalDir); await files.init()
    // The journal import is a coordination writer: it holds the single worker lease, and every write is fenced by it.
    const lease = await acquireDbWorkerLock(db, 'cardano-anchor', 5 * 60_000)
    let imported
    try { imported = await importFileRecords(files, new PrismaCoordinationStore(db, vault, lease)) } finally { await lease.release() }
    const rows = await db.anchorCoordination.findMany({ select: { key: true, status: true, inclusion: true } })
    const anchored = new Set((await db.cardanoAnchor.findMany({ where: { classification: 'audit-v1' }, select: { txHash: true, eventKey: true } })).map(a => `${a.eventKey}:${a.txHash}`))
    const consistent = rows.filter(r => r.inclusion && anchored.has(`${r.key}:${r.inclusion.txHash}`)).length
    log({ stage: 'journal', ...imported, records: rows.length, statuses: rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}), inclusionMatchesIndexedAnchor: consistent, vaultEntries: (await vault.list()).length })
    if (imported.conflicts.length) process.exitCode = 1
  }
} finally { await db.$disconnect() }
