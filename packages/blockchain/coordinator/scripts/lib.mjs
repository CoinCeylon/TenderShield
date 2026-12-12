// Shared helpers for the M04 operator scripts (local, read-only toward both chains).
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rulesDigest } from '../../cardano/dist/audit/schema.js'
import { publicState, stateSha256 } from '../dist/snapshot.js'
import { loadAuditSources } from '../../../contracts/midnight/src/procurement/audit-sources.mjs'

export const root = fileURLToPath(new URL('../../../../', import.meta.url))
export const manifest = JSON.parse(readFileSync(`${root}packages/blockchain/cardano/evidence/m02-preview-sources.json`, 'utf8'))
/** Validated recorded + approved live audit sources (M06-C1); the recorded manifest above is unchanged. */
export const sources = loadAuditSources()
export const recordedSnapshotPath = `${root}packages/blockchain/coordinator/evidence/recorded-snapshot.v1.json`
/** M03 file journal (ignored, operator-only) and the restricted signed-transaction store (ignored, 0700). */
export const journalDir = `${root}wallets/m01-cardano-preprod/audit`
export const vaultDir = `${root}wallets/m01-cardano-preprod/signed`
export const log = entry => console.log(JSON.stringify(entry))

/** Open the local database from DATABASE_URL (root .env when unset). The URL is never logged. */
export async function openDatabase() {
  if (!process.env.DATABASE_URL && existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`)
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured')
  const { createDatabase } = await import('@tendershield/database')
  return createDatabase(process.env.DATABASE_URL)
}
export function readSnapshot(path = recordedSnapshotPath) { return JSON.parse(readFileSync(path, 'utf8')) }

const label = scenario => `M02 Midnight Preview demonstration tender (${scenario})`
// Live sources carry their approved label (configuration); recorded tenders keep the historical M02 label.
/** Allowlisted public snapshot tender from one verified `collectTenders` result (no state bytes, no private fields). */
export function toSnapshotTender(t) {
  const pub = publicState(t.final)
  const actions = t.verified.map((a, sequence) => {
    const f = t.facts.get(a.tx)
    return { tx: a.tx, actionPosition: a.actionPosition, txPosition: a.txPosition, blockHeight: a.height, blockHash: a.blockHash, kind: a.kind, entryPoint: a.entryPoint, operation: a.operation, sequence, stateSha256: stateSha256(a.state), status: f.status, rawVerified: f.rawVerified, stateBound: f.stateBound }
  })
  const last = actions.at(-1)
  return {
    scenario: t.scenario, label: t.label ?? label(t.scenario), contract: t.contract, deployTx: t.deployTx, deployHeight: actions[0].blockHeight,
    tenderId: pub.tenderId, rulesDigest: rulesDigest(pub.tenderId, pub.rules, pub.registry), rules: pub.rules, registryCount: pub.registryCount, registry: pub.registry,
    phase: pub.phase, nextIndex: pub.nextIndex, slots: pub.slots, outcome: pub.outcome,
    latestActionTx: last.tx, latestActionHeight: last.blockHeight, actions, events: t.events,
  }
}
