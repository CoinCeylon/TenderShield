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
//   --expect <report> --expect-sha256 <sha256>
//                  M06-C Step 4A evidence pin, required with --apply: an accepted registration report and its
//                  SHA-256. The fresh collection must then form a complete terminal chain and its deterministic
//                  evidence must equal the report's, or nothing is imported (src/registration-pin.ts).
//   --cache        reuse the verified finalized-block cache (tmp/m03/indexer-blocks) for the scan
// Exit 2: invalid input or refused registration. Exit 3: provider unavailable (nothing written).
// The flow itself is src/registration-run.ts; this file only supplies the real collector, files and database.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { collectAuditSources, SourceBindingError } from '../../../contracts/midnight/src/procurement/audit-sources.mjs'
import { importSnapshot, runRegistration } from '../dist/index.js'
import { log, openDatabase, root, sources, toSnapshotTender } from './lib.mjs'

const reports = `${root}tmp/m06/registrations`
const code = await runRegistration(process.argv.slice(2), {
  sources,
  collect: (selected, { requireTerminal, cacheDir }) => collectAuditSources(selected, { log, cacheDir, requireTerminal }),
  toSnapshotTender,
  // The M03 adapter (and the generated Compact contract it needs) is loaded only after a collection was attempted.
  collectionFailure: async error => {
    if (error instanceof SourceBindingError) return 'binding'
    try {
      const { SourceUnavailable } = await import('../../../contracts/midnight/src/procurement/audit-source.mjs')
      return error instanceof SourceUnavailable ? 'unavailable' : 'other'
    } catch { return 'other' }
  },
  readExpected: path => readFile(isAbsolute(path) ? path : resolve(process.cwd(), path)),
  writeReport: async (name, content) => {
    await mkdir(reports, { recursive: true })
    await writeFile(`${reports}/${name}`, content, { flag: 'wx' }) // never overwrites an existing report
    return `tmp/m06/registrations/${name}`
  },
  openDatabase,
  importSnapshot,
  log,
  now: () => new Date(),
  cacheDir: `${root}tmp/m03/indexer-blocks`,
})
process.exit(code)
