// M06-C Step 4A: evidence pinning for LIVE registration. Fixture-based; no network.
// FIXTURE: test-fixtures/m06b3-step3-registration-report.json is a byte copy of the accepted M06-C Step 3
// dry-run report (SHA-256 below). Mutated copies model divergent collections; most mutations are applied
// consistently (every occurrence), so the snapshot stays internally valid and only the pin can reject it.
// The registration flow runs with injected effects: "collect" returns the (mutated) fixture tender and the
// database/import functions are spies, so the tests prove that refusals happen before any database access.
// One case runs the real atomic import into an isolated PostgreSQL schema (never the application schema).
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { buildPayload, type SourceEvidence } from '@tendershield/cardano-feasibility/audit/schema'
import { validateAuditSources } from '@tendershield/cardano-feasibility/audit/sources'
import { importSnapshot } from './index-store.js'
import { deterministicSnapshot, evidenceDifferences, pinArgumentProblems, readPinnedReport, VOLATILE_FIELDS } from './registration-pin.js'
import { runRegistration, type RegistrationDatabase, type RegistrationDeps } from './registration-run.js'
import type { PublicIndexSnapshot, SnapshotTender } from './snapshot.js'
import { assertIsolated, createIsolatedDatabase, type IsolatedDatabase } from './test-support.js'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const FIXTURE = 'test-fixtures/m06b3-step3-registration-report.json'
const fixtureBytes = readFileSync(new URL(`../${FIXTURE}`, import.meta.url))
const ACCEPTED_SHA256 = '23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const report = () => JSON.parse(fixtureBytes.toString('utf8')) as PublicIndexSnapshot
const sources = validateAuditSources(read('../../cardano/evidence/m02-preview-sources.json'), read('../../cardano/evidence/m06-live-sources.json'))
const b3 = sources.sources.find(s => s.scenario === 'm06b3')!
const B2 = sources.excluded[0]!
const recordedSource = sources.sources.find(s => s.evidenceClass === 'RECORDED_DEMONSTRATION')!
const SUPPLIER = '41b59ae1a932bfe7d459c95891b1f0330e47e5cfd17ed08a9a3913ea22ed4917'
const base = ['--contract', b3.contract, '--deploy-tx', b3.deployTx, '--scenario', 'm06b3']
const pin = ['--expect', 'accepted.json', '--expect-sha256', ACCEPTED_SHA256]
const hex = (n: number) => n.toString(16).padStart(64, 'c')

type Tender = SnapshotTender
type Mutation = (t: Tender) => Tender
/** Replace a value at every occurrence in the tender (keeps actions, events and state mutually consistent). */
const everywhere = (from: string, to: string): Mutation => t => JSON.parse(JSON.stringify(t).split(from).join(to)) as Tender
const ev = (t: Tender, i: number) => t.events[i] as unknown as { source: { tx: string; blockHash: string } }

interface Options { mutate?: Mutation; finalizedHeight?: number; now?: string; files?: Record<string, Uint8Array>; existing?: { evidenceClass: string } | null; collectError?: Error; failure?: 'binding' | 'unavailable' | 'other' }
async function run(argv: string[], o: Options = {}) {
  const calls = { collect: [] as { requireTerminal: boolean }[], read: [] as string[], written: [] as { name: string; content: string }[], opened: 0, disconnected: 0, imported: [] as PublicIndexSnapshot[], logs: [] as Record<string, unknown>[] }
  const db: RegistrationDatabase = { tender: { findUnique: async () => o.existing ?? null }, $disconnect: async () => { calls.disconnected++ } }
  const deps: RegistrationDeps = {
    sources,
    collect: async (_s, options) => {
      calls.collect.push(options)
      if (o.collectError) throw o.collectError
      const r = report()
      return { node: { finalizedHeight: o.finalizedHeight ?? r.midnight.finalizedHeight }, tenders: [(o.mutate ?? (t => t))(r.tenders[0]!)] }
    },
    toSnapshotTender: t => t as Tender,
    collectionFailure: async () => o.failure ?? 'other',
    readExpected: async path => { calls.read.push(path); const files: Record<string, Uint8Array> = o.files ?? { 'accepted.json': fixtureBytes }; const f = files[path]; if (!f) throw new Error('ENOENT'); return f },
    writeReport: async (name, content) => { calls.written.push({ name, content }); return `tmp/m06/registrations/${name}` },
    openDatabase: async () => { calls.opened++; return db },
    importSnapshot: async (_db, s) => { calls.imported.push(s); return { tenders: { created: 1 } } },
    log: e => { calls.logs.push(e) },
    now: () => new Date(o.now ?? '2026-12-10T15:00:00.000Z'),
    cacheDir: '/nonexistent/cache',
  }
  const code = await runRegistration(argv, deps)
  const refused = calls.logs.find(l => l.stage === 'refused') as { reason: string; problems?: string[]; differences?: string[]; error?: string } | undefined
  return { code, refused, ...calls }
}
/** A modified report with its own (correct) SHA-256, served as accepted.json. */
function modifiedReport(change: (r: PublicIndexSnapshot) => void) {
  const r = report(); change(r)
  const bytes = Buffer.from(JSON.stringify(r, null, 2) + '\n')
  return { files: { 'accepted.json': bytes }, argv: [...base, '--apply', '--expect', 'accepted.json', '--expect-sha256', sha(bytes)] }
}
const noDatabase = (r: Awaited<ReturnType<typeof run>>) => { expect(r.opened).toBe(0); expect(r.imported).toHaveLength(0) }
const comparisonRefusal = (r: Awaited<ReturnType<typeof run>>) => {
  expect(r.code).toBe(2); noDatabase(r)
  expect(r.refused?.reason).toBe('fresh collection differs from the pinned accepted report')
  expect(r.written.map(w => w.name)).toEqual([expect.stringMatching(/\.rejected\.json$/)])
  return r.refused!.differences!
}

describe('fixture', () => {
  it('is a byte copy of the accepted M06-C Step 3 report and a valid pinned report', () => {
    expect(sha(fixtureBytes)).toBe(ACCEPTED_SHA256)
    const r = readPinnedReport(fixtureBytes, ACCEPTED_SHA256)
    expect(r.tenders[0]!.contract).toBe(b3.contract)
    expect(r.tenders[0]!.events.map(e => buildPayload(e).digest)).toEqual([
      'b06a69ececea78d36df330c178ea4a179a14e41bf9e7b3a8f1718315db940682', 'f9609c20c2f3a007dd29783d284e815dd90b644f4d0452adf9948cf9ee5ec2f2',
      '75b67913a0d4b7d7bdf862470c9851a6898cc90d07605bbe8622c1db0f045325', 'da5e6b8bd8793ad44aee8ed79c868d218ae6123d128fac7d3a627cab5efcf30e'])
  })
  it('excludes exactly the declared volatile fields from the comparison', () => {
    expect(VOLATILE_FIELDS).toEqual(['recordedAt', 'midnight.finalizedHeight'])
    const d = deterministicSnapshot(report())
    expect(Object.keys(d).sort()).toEqual(['anchors', 'cardano', 'midnight', 'schema', 'sourceMode', 'tenders', 'verification'])
    expect(d.midnight).toEqual({ network: 'midnight-preview' })
  })
})

describe('evidence comparison', () => {
  const differences = (m: Mutation) => { const c = report(); c.tenders[0] = m(c.tenders[0]!); return evidenceDifferences(report(), c) }
  it('identical evidence has no differences', () => expect(differences(t => t)).toEqual([]))
  it('a changed event digest (same key) is reported', () => {
    const d = differences(t => { ev(t, 3).source.blockHash = hex(1); return t })
    expect(d).toContain('tenders[0].events[3].source.blockHash: differs'); expect(d).toContain('derived.events[0][3].digest: differs')
    expect(d).not.toContain('derived.events[0][3].key: differs')
  })
  it('a changed event key is reported', () => {
    const d = differences(t => { ev(t, 1).source.tx = hex(2); return t })
    expect(d).toContain('derived.events[0][1].key: differs'); expect(d).toContain('derived.events[0][1].digest: differs')
  })
  it('additional, missing and reordered actions are reported', () => {
    expect(differences(t => ({ ...t, actions: [...t.actions, { ...t.actions[7]!, tx: hex(3), sequence: 8 }] }))).toContain('tenders[0].actions: 8 expected, 9 collected')
    expect(differences(t => ({ ...t, actions: t.actions.filter((_, i) => i !== 4) }))).toContain('tenders[0].actions: 8 expected, 7 collected')
    const swapped = differences(t => ({ ...t, actions: [...t.actions.slice(0, 4), t.actions[5]!, t.actions[4]!, ...t.actions.slice(6)] }))
    expect(swapped).toEqual(expect.arrayContaining(['tenders[0].actions[4].tx: differs', 'tenders[0].actions[5].operation: differs']))
  })
  it('missing and unexpected fields are reported, values never', () => {
    const d = differences(t => { const c = { ...t, extra: 'x' } as Tender & { extra: string }; delete (c as Partial<Tender>).rulesDigest; return c })
    expect(d).toEqual(expect.arrayContaining(['tenders[0].rulesDigest: missing from the collection', 'tenders[0].extra: not in the pinned report']))
    expect(differences(everywhere(SUPPLIER, hex(4))).join()).not.toContain(hex(4))
  })
  it('a newer finalized head and a new collection time are not differences; an older head is', () => {
    const c = report(); c.recordedAt = '2027-01-01T00:00:00.000Z'; c.midnight.finalizedHeight += 9000
    expect(evidenceDifferences(report(), c)).toEqual([])
    c.midnight.finalizedHeight = report().midnight.finalizedHeight - 1
    expect(evidenceDifferences(report(), c)).toEqual(['midnight.finalizedHeight: observed finalized head is older than the pinned report'])
  })
})

describe('pinning arguments', () => {
  it('requires both arguments together, and both for --apply', () => {
    const p = (apply: boolean, expect_?: string, sha256?: string, duplicated: string[] = []) => pinArgumentProblems({ apply, expect: expect_, expectSha256: sha256, duplicated })
    expect(p(false)).toEqual([])
    expect(p(true, 'r.json', ACCEPTED_SHA256)).toEqual([])
    expect(p(true)).toEqual(['LIVE registration with --apply requires --expect <accepted report> and --expect-sha256 <sha256>'])
    expect(p(true, 'r.json')).toEqual(['--expect and --expect-sha256 must be given together'])
    expect(p(false, undefined, ACCEPTED_SHA256)).toEqual(['--expect and --expect-sha256 must be given together'])
    expect(p(true, 'r.json', ACCEPTED_SHA256.toUpperCase())).toEqual(['--expect-sha256 must be 64 lowercase hexadecimal characters'])
    expect(p(true, '--apply', 'abc')).toHaveLength(2)
    expect(p(true, 'r.json', ACCEPTED_SHA256, ['--expect'])).toEqual(['--expect may be given only once'])
  })
})

describe('LIVE registration with an evidence pin', () => {
  it('imports exactly the compared snapshot when the fresh collection matches the accepted report', async () => {
    const r = await run([...base, '--apply', ...pin])
    expect(r.code).toBe(0); expect(r.refused).toBeUndefined()
    expect(r.collect).toEqual([{ requireTerminal: true, cacheDir: undefined }])
    expect(r.read).toEqual(['accepted.json']); expect(r.opened).toBe(1); expect(r.disconnected).toBe(1)
    expect(r.imported).toHaveLength(1)
    const imported = r.imported[0]!
    expect(Object.isFrozen(imported) && Object.isFrozen(imported.tenders[0]!.actions[7])).toBe(true)
    expect(r.written).toHaveLength(1); expect(r.written[0]!.name).toMatch(/^b16b5e16.*\.json$/); expect(r.written[0]!.name).not.toMatch(/rejected/)
    expect(imported).toEqual(JSON.parse(r.written[0]!.content))
    expect(evidenceDifferences(report(), imported)).toEqual([])
    const t = imported.tenders[0]!
    expect([t.label, t.phase, t.actions.length, t.events.length, t.outcome]).toEqual(['M06-B3 live synthetic demonstration (2026-12-10)', 4, 8, 4, { present: true, supplier: SUPPLIER, index: 0, amountCents: '1650000000' }])
    expect(r.logs.at(-1)).toMatchObject({ stage: 'imported', terminalChainRequired: true, pinned: { sha256: ACCEPTED_SHA256, deterministicEvidence: 'identical' } })
  })
  it('accepts a newer finalized head with identical deterministic evidence', async () => {
    const r = await run([...base, '--apply', ...pin], { finalizedHeight: 490000 })
    expect(r.code).toBe(0); expect(r.imported[0]!.midnight.finalizedHeight).toBe(490000)
  })
  it('accepts a different collection time with identical deterministic evidence', async () => {
    const r = await run([...base, '--apply', ...pin], { now: '2027-03-01T08:00:00.000Z' })
    expect(r.code).toBe(0); expect(r.imported[0]!.recordedAt).toBe('2027-03-01T08:00:00.000Z')
  })
  it('refuses an older finalized head', async () => {
    const r = await run([...base, '--apply', ...pin], { finalizedHeight: 481640 })
    expect(comparisonRefusal(r)).toEqual(['midnight.finalizedHeight: observed finalized head is older than the pinned report'])
  })
  it('refuses a changed event digest', async () => {
    const d = comparisonRefusal(await run([...base, '--apply', ...pin], { mutate: t => { t.actions[7]!.blockHash = hex(5); ev(t, 3).source.blockHash = hex(5); return t } }))
    expect(d).toContain('derived.events[0][3].digest: differs'); expect(d).not.toContain('derived.events[0][3].key: differs')
  })
  it('refuses a changed event key', async () => {
    const d = comparisonRefusal(await run([...base, '--apply', ...pin], { mutate: everywhere('20d8348ce11a74e048074441520d05d0de8793681f6ccc37852283c00d7973cc', hex(6)) }))
    expect(d).toContain('derived.events[0][3].key: differs'); expect(d).toContain('tenders[0].latestActionTx: differs')
  })
  it('refuses an additional contract action inside an otherwise valid chain', async () => {
    const extra: Mutation = t => {
      const reveal = t.actions[5]!
      const added = { ...reveal, tx: hex(7), blockHeight: reveal.blockHeight + 10, blockHash: hex(8) }
      return { ...t, actions: [...t.actions.slice(0, 6), added, ...t.actions.slice(6)].map((a, i) => ({ ...a, sequence: i })) }
    }
    const d = comparisonRefusal(await run([...base, '--apply', ...pin], { mutate: extra }))
    expect(d).toEqual(expect.arrayContaining(['tenders[0].actions: 8 expected, 9 collected', 'tenders[0].actions[6].tx: differs']))
  })
  it('refuses an unexpected post-award action (the award must remain the latest action)', async () => {
    const extra: Mutation = t => {
      const award = t.actions[7]!
      const next = { ...award, tx: hex(7), blockHeight: award.blockHeight + 10, blockHash: hex(8), sequence: 8 }
      return { ...t, actions: [...t.actions, next], latestActionTx: next.tx, latestActionHeight: next.blockHeight }
    }
    const r = await run([...base, '--apply', ...pin], { mutate: extra })
    expect([r.code, r.refused?.reason]).toEqual([2, 'collected snapshot is invalid']); noDatabase(r)
    expect(r.refused?.error).toMatch(/not bound to its audit evidence/)
    // The comparison alone would also reject it.
    const c = report(); c.tenders[0] = extra(c.tenders[0]!)
    expect(evidenceDifferences(report(), c)).toEqual(expect.arrayContaining(['tenders[0].actions: 8 expected, 9 collected', 'tenders[0].latestActionTx: differs']))
  })
  it('refuses when the collector rejects a post-award action or an incomplete terminal chain', async () => {
    const after = await run([...base, '--apply', ...pin], { collectError: new Error('action after terminal state') })
    expect([after.code, after.refused?.reason, after.collect[0]?.requireTerminal]).toEqual([2, 'verified collection failed', true]); noDatabase(after)
    const incomplete = await run([...base, '--apply', ...pin], { collectError: new Error('m06b3: event chain is incomplete for a terminal tender'), failure: 'binding' })
    expect([incomplete.code, incomplete.refused?.reason]).toEqual([2, 'source binding']); noDatabase(incomplete)
    expect(after.written).toHaveLength(0)
  })
  it('refuses a missing contract action', async () => {
    const r = await run([...base, '--apply', ...pin], { mutate: t => ({ ...t, actions: t.actions.filter((_, i) => i !== 4).map((a, i) => ({ ...a, sequence: i })) }) })
    expect(comparisonRefusal(r)).toEqual(expect.arrayContaining(['tenders[0].actions: 8 expected, 7 collected', 'tenders[0].actions[4].operation: differs']))
  })
  it('refuses an incorrect action ordering', async () => {
    const r = await run([...base, '--apply', ...pin], { mutate: t => ({ ...t, actions: [...t.actions.slice(0, 4), t.actions[5]!, t.actions[4]!, ...t.actions.slice(6)].map((a, i) => ({ ...a, sequence: i })) }) })
    expect([r.code, r.refused?.reason]).toEqual([2, 'collected snapshot is invalid']); noDatabase(r)
  })
  it('refuses changed procurement rules', async () => {
    const d = comparisonRefusal(await run([...base, '--apply', ...pin], { mutate: everywhere('"budgetCents":"2000000000"', '"budgetCents":"2000000001"') }))
    expect(d).toContain('tenders[0].rules.budgetCents: differs'); expect(d).toContain('derived.events[0][0].digest: differs')
  })
  it('refuses a changed winning supplier or amount', async () => {
    const amount = comparisonRefusal(await run([...base, '--apply', ...pin], { mutate: everywhere('"1650000000"', '"1650000001"') }))
    expect(amount).toEqual(expect.arrayContaining(['tenders[0].outcome.amountCents: differs', 'derived.events[0][3].digest: differs']))
    const supplier = comparisonRefusal(await run([...base, '--apply', ...pin], { mutate: everywhere(SUPPLIER, hex(9)) }))
    expect(supplier).toEqual(expect.arrayContaining(['tenders[0].outcome.supplier: differs', 'derived.events[0][1].digest: differs']))
  })
  it('refuses an unexpected final phase', async () => {
    const r = await run([...base, '--apply', ...pin], { mutate: t => ({ ...t, phase: 3 }) })
    expect([r.code, r.refused?.reason]).toEqual([2, 'collected snapshot is invalid']); noDatabase(r)
    expect(r.refused?.error).toMatch(/phase is not implied by the closing evidence/); expect(r.refused?.error).not.toContain('\n')
  })
})

describe('refusals before any collection', () => {
  const beforeCollection = (r: Awaited<ReturnType<typeof run>>, reason: string) => { expect([r.code, r.refused?.reason]).toEqual([2, reason]); expect(r.collect).toHaveLength(0); expect(r.written).toHaveLength(0); noDatabase(r) }
  it('LIVE --apply without evidence pinning', async () => beforeCollection(await run([...base, '--apply']), 'evidence pinning'))
  it('either pinning argument alone (also in a dry run)', async () => {
    beforeCollection(await run([...base, '--apply', '--expect', 'accepted.json']), 'evidence pinning')
    beforeCollection(await run([...base, '--apply', '--expect-sha256', ACCEPTED_SHA256]), 'evidence pinning')
    beforeCollection(await run([...base, '--expect', 'accepted.json']), 'evidence pinning')
    beforeCollection(await run([...base, '--apply', ...pin, '--expect', 'other.json']), 'evidence pinning')
  })
  it('a wrong report SHA-256', async () => {
    const r = await run([...base, '--apply', '--expect', 'accepted.json', '--expect-sha256', hex(10)])
    beforeCollection(r, 'expected report rejected'); expect(r.refused?.error).toMatch(/SHA-256 mismatch/)
  })
  it('a missing report', async () => {
    const r = await run([...base, '--apply', '--expect', 'missing.json', '--expect-sha256', ACCEPTED_SHA256])
    beforeCollection(r, 'expected report could not be read'); expect(r.logs.at(-1)).toMatchObject({ expect: 'missing.json', code: 'unknown' })
  })
  it('malformed or unsupported reports (with matching SHA-256)', async () => {
    for (const bytes of [Buffer.from('not json'), Buffer.from('{}'), Buffer.from('[]'), Buffer.from([0xff, 0xfe, 0x7b])]) {
      beforeCollection(await run([...base, '--apply', '--expect', 'bad.json', '--expect-sha256', sha(bytes)], { files: { 'bad.json': bytes } }), 'expected report rejected')
    }
    const cached = modifiedReport(r => { r.sourceMode = 'verified-cache' })
    const r = await run(cached.argv, { files: cached.files }); beforeCollection(r, 'expected report rejected'); expect(r.refused?.error).toMatch(/source mode is not fresh/)
  })
  it('a report for another contract, network, scenario, deployment, tender or label', async () => {
    // Bound by the approved source (the report itself is internally valid):
    const unrelated: [(r: PublicIndexSnapshot) => void, string][] = [
      [r => { r.tenders[0]!.deployTx = hex(12); r.tenders[0]!.actions[0]!.tx = hex(12) }, 'deployment transaction differs from the approved source'],
      [r => { r.tenders[0]!.scenario = 'm06b2' }, 'scenario differs from the approved source'],
      [r => { r.tenders[0]!.label = 'another label' }, 'label differs from the approved source'],
    ]
    for (const [change, problem] of unrelated) {
      const m = modifiedReport(change); const r = await run(m.argv, { files: m.files })
      beforeCollection(r, 'expected report does not belong to this registration'); expect(r.refused?.problems).toContain(problem)
    }
    // Rejected as invalid snapshots (contract, tender identity and network are bound inside the evidence):
    for (const [change, error] of [
      [r => { r.tenders[0]!.contract = hex(11) }, /event for another contract/],
      [r => { r.tenders[0]!.tenderId = hex(13) }, /not bound to its audit evidence/],
      [r => { (r.midnight as { network: string }).network = 'midnight-mainnet' }, /strictly equal/],
    ] as [(r: PublicIndexSnapshot) => void, RegExp][]) {
      const m = modifiedReport(change); const r = await run(m.argv, { files: m.files })
      beforeCollection(r, 'expected report rejected'); expect(r.refused?.error).toMatch(error); expect(r.refused?.error).not.toContain('\n')
    }
  })
  it('wrong contract, scenario or deployment on the command line', async () => {
    beforeCollection(await run(['--contract', hex(14), '--deploy-tx', b3.deployTx, '--scenario', 'm06b3', '--apply', ...pin]), 'contract is not an approved live source (m06-live-sources.json)')
    beforeCollection(await run(['--contract', b3.contract, '--deploy-tx', hex(15), '--scenario', 'm06b3', '--apply', ...pin]), 'deployment or scenario conflicts with the approved live source')
    beforeCollection(await run(['--contract', b3.contract, '--deploy-tx', b3.deployTx, '--scenario', 'm06b2', '--apply', ...pin]), 'deployment or scenario conflicts with the approved live source')
  })
  it('M06-B2 exclusion', async () => beforeCollection(await run(['--contract', B2.contract, '--deploy-tx', B2.deployTx, '--scenario', 'm06b2', '--apply', ...pin]), 'contract is on the exclusion list of the approved live sources'))
  it('recorded sources are never registered', async () => beforeCollection(await run(['--contract', recordedSource.contract, '--deploy-tx', recordedSource.deployTx, '--scenario', recordedSource.scenario, '--apply', ...pin]), 'contract is a recorded source; registration does not relabel recorded evidence'))
})

describe('existing behaviour', () => {
  it('an unpinned dry run is unchanged (no terminal requirement, report written, no database)', async () => {
    const r = await run(base)
    expect(r.code).toBe(0); expect(r.collect).toEqual([{ requireTerminal: false, cacheDir: undefined }]); noDatabase(r)
    expect(r.logs.at(-1)).toMatchObject({ stage: 'dry-run', pinned: null, note: 'verified; nothing imported (pass --apply to import)' })
  })
  it('a pinned dry run verifies without opening the database', async () => {
    const r = await run([...base, ...pin, '--cache'])
    expect(r.code).toBe(0); expect(r.collect).toEqual([{ requireTerminal: true, cacheDir: '/nonexistent/cache' }]); noDatabase(r)
  })
  it('a contract already indexed as recorded evidence is not relabelled', async () => {
    const r = await run([...base, '--apply', ...pin], { existing: { evidenceClass: 'RECORDED_DEMONSTRATION' } })
    expect([r.code, r.refused?.reason]).toEqual([2, 'already indexed as recorded demonstration evidence; registration does not relabel it'])
    expect(r.imported).toHaveLength(0); expect(r.disconnected).toBe(1)
  })
  it('an unavailable provider exits 3 without writing', async () => {
    const r = await run([...base, '--apply', ...pin], { collectError: new Error('HTTP 503'), failure: 'unavailable' })
    expect(r.code).toBe(3); expect(r.written).toHaveLength(0); noDatabase(r)
  })
})

describe('atomic import of the matching snapshot (isolated schema)', () => {
  let iso: IsolatedDatabase | undefined
  afterAll(async () => { await iso?.drop() })
  it('inserts 1 tender, 8 actions and 4 events with the accepted digests; a repeat changes nothing', async () => {
    iso = await createIsolatedDatabase(); await assertIsolated(iso)
    const db = iso.db
    const r = await run([...base, '--apply', ...pin])
    expect(r.code).toBe(0)
    const first = await importSnapshot(db, r.imported[0]!, { evidenceClass: 'LIVE', observationKind: 'LIVE' })
    expect([first.tenders.created, first.actions.created, first.events.created, first.anchors.created, first.verificationRun]).toEqual([1, 8, 4, 0, null])
    const tender = await db.tender.findUniqueOrThrow({ where: { contract: b3.contract } })
    expect([tender.evidenceClass, tender.label, tender.phase]).toEqual(['LIVE', 'M06-B3 live synthetic demonstration (2026-12-10)', 4])
    const events = await db.auditEvent.findMany({ where: { contract: b3.contract }, orderBy: { sequence: 'asc' } })
    expect(events.map(e => e.digest)).toEqual(report().tenders[0]!.events.map(e => buildPayload(e as SourceEvidence).digest))
    expect((await db.indexerCursor.findFirstOrThrow()).height).toBe(478318)
    const again = await importSnapshot(db, r.imported[0]!, { evidenceClass: 'LIVE', observationKind: 'LIVE' })
    expect([again.tenders.created, again.actions.created, again.events.created]).toEqual([0, 0, 0])
    expect([await db.contractAction.count(), await db.auditEvent.count(), await db.cardanoAnchor.count(), await db.eventVerification.count()]).toEqual([8, 4, 0, 0])
  })
})

describe('command line (child process: no network, no database, no generated contract)', () => {
  const root = fileURLToPath(new URL('../../../../', import.meta.url))
  const hook = `import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  const r = next(specifier, context);
  if (r.url.includes('/contracts/midnight/generated/')) { const e = new Error('generated Compact contract unavailable (test)'); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; }
  return r;
} });
globalThis.fetch = () => { throw new Error('network access is not allowed in this test'); };`
  const cli = (args: string[]) => spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(hook)}`, 'packages/blockchain/coordinator/scripts/register.mjs', ...args], {
    cwd: root, encoding: 'utf8', timeout: 60000, env: { ...process.env, DATABASE_URL: 'postgresql://registration-test.invalid:1/none' },
  })
  const refusal = (r: ReturnType<typeof cli>) => JSON.parse(r.stdout.trim().split('\n').at(-1)!) as { stage: string; reason: string }
  const fixture = `packages/blockchain/coordinator/${FIXTURE}`
  it('refuses --apply without a pin, a wrong SHA-256 and M06-B2 before collection', () => {
    for (const [args, reason] of [
      [[...base, '--apply'], 'evidence pinning'],
      [[...base, '--apply', '--expect', fixture, '--expect-sha256', hex(16)], 'expected report rejected'],
      [['--contract', B2.contract, '--deploy-tx', B2.deployTx, '--scenario', 'm06b2', '--apply'], 'contract is on the exclusion list of the approved live sources'],
    ] as [string[], string][]) {
      const r = cli(args)
      expect(r.status).toBe(2); expect(refusal(r)).toMatchObject({ stage: 'refused', reason })
    }
  })
  it('accepts the real pinned report, then refuses because collection is impossible (never imports)', () => {
    const r = cli([...base, '--apply', '--expect', fixture, '--expect-sha256', ACCEPTED_SHA256])
    expect(r.status).toBe(2); expect(refusal(r)).toMatchObject({ stage: 'refused', reason: 'verified collection failed' })
  })
})
