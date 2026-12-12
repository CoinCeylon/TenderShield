// M06-C Step 7A: event-level verification coverage and timestamp semantics of the public read model (F2, F5),
// exercised against the compiled API read model on real PostgreSQL. Deterministic and offline: two temporary
// schemas (ts_test_<hex>) are created and dropped; the application schema is never touched and no blockchain
// provider is contacted. Every run and result below is a synthetic fixture inserted only into those schemas.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createIsolatedDatabase } from '../../packages/blockchain/coordinator/dist/test-support.js'
import { createPrismaPublicIndex } from '../../apps/api/dist/public-index.js'

assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required')
const DAY = 86400
const page = { limit: 100, offset: 0 }
const hex = s => createHash('sha256').update(s).digest('hex')
const at = s => new Date(s)
const index = (db, now) => createPrismaPublicIndex(db, { staleAfterSeconds: DAY, anchoringAddress: null, now: () => at(now) })
const counts = (o = {}) => ({ VERIFIED: 0, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0, ...o })
const run = (db, id, status, startedAt, completedAt = status === 'COMPLETED' ? startedAt : null) => db.verificationRun.create({ data: { id, kind: 'LIVE', status, sourceMode: 'fresh', startedAt: at(startedAt), completedAt: completedAt && at(completedAt), midnightFinalizedHeight: status === 'COMPLETED' ? 1 : null, cardanoTipHeight: status === 'COMPLETED' ? 2 : null, requiredDepth: 10, summary: {}, reason: status === 'COMPLETED' ? null : 'synthetic test attempt' } })
const results = (db, runId, rows) => db.eventVerification.createMany({ data: rows.map(([key, verdict]) => ({ runId, key, verdict, detail: `synthetic ${verdict.toLowerCase()} result`, anchorTxs: [], depth: null, observedAt: at('2026-12-01T00:00:00Z') })) })
const strip = ({ createdAt: _createdAt, updatedAt: _updatedAt, ...rest }) => rest
let checks = 0
const check = (cond, message) => { assert.ok(cond, message); checks++ }

const a = await createIsolatedDatabase(process.env.DATABASE_URL)
const b = await createIsolatedDatabase(process.env.DATABASE_URL)
try {
  // Recorded evidence: 4 recorded tenders, 33 events, 34 anchors, one RECORDED run covering every event.
  execFileSync(process.execPath, ['packages/blockchain/coordinator/scripts/import.mjs', '--no-journal'], { env: { ...process.env, DATABASE_URL: a.url }, encoding: 'utf8' })
  const recordedRun = await a.db.verificationRun.findFirstOrThrow({ where: { status: 'COMPLETED' } })
  const primary = await a.db.tender.findUniqueOrThrow({ where: { scenario: 'primary' } })
  const primaryEvents = await a.db.auditEvent.findMany({ where: { contract: primary.contract }, orderBy: { sequence: 'asc' } })
  const NOW = '2026-12-11T12:00:00.000Z'

  // 4. A completed run covering every indexed event: every event covered, observation = that run's time.
  let v = await index(a.db, NOW).getVerification(primary.contract, page)
  check(v.items.length === 7 && v.items.every(i => i.covered === true && i.verdict === 'VERIFIED' && i.observation.observedAt === recordedRun.completedAt.toISOString()), 'case 4: full coverage by the recorded run')

  // 13. Mixed LIVE and RECORDED tenders, and 1. a tender with no indexed audit events.
  const liveContract = hex('step7a-live'), emptyContract = hex('step7a-empty')
  const copy = (contract, scenario, evidenceClass, observedAt) => a.db.tender.create({ data: { ...strip(primary), contract, scenario, label: `synthetic ${scenario}`, evidenceClass, deployTx: hex(`${scenario}-deploy`), observationKind: 'LIVE', sourceMode: 'fresh', observedAt: at(observedAt) } })
  await copy(liveContract, 'synthetic-live', 'LIVE', '2026-12-10T17:36:00.000Z')
  await copy(emptyContract, 'synthetic-empty', 'LIVE', '2026-12-10T17:36:00.000Z')
  const list = await index(a.db, NOW).listTenders(page)
  check(list.items.filter(t => t.evidenceClass === 'RECORDED_DEMONSTRATION').length === 4 && list.items.filter(t => t.evidenceClass === 'LIVE').length === 2, 'case 13: mixed classes listed with their own class')
  const empty = list.items.find(t => t.contract === emptyContract)
  check(empty.audit.events === 0 && Object.values(empty.audit.counts).every(n => n === 0), 'case 1: no audit events, no counts')
  check((await index(a.db, NOW).getVerification(emptyContract, page)).items.length === 0, 'case 1: no verification items')

  // 6. Events inserted after the latest completed run: not covered, placeholder verdict, no run time.
  const liveKeys = primaryEvents.slice(0, 4).map((e, i) => hex(`step7a-live-event-${i}`))
  await a.db.auditEvent.createMany({ data: primaryEvents.slice(0, 4).map((e, i) => ({ ...strip(e), key: liveKeys[i], contract: liveContract, sequence: i, digest: hex(`step7a-digest-${i}`) })) })
  v = await index(a.db, NOW).getVerification(liveContract, page)
  check(v.items.length === 4 && v.items.every(i => i.covered === false && i.verdict === 'UNAVAILABLE' && i.detail === 'not covered by the last completed verification run'), 'case 6: uncovered events flagged')
  check(v.items.every(i => i.observation.observedAt === '2026-12-10T17:36:00.000Z' && i.observation.observedAt !== recordedRun.completedAt.toISOString()), 'case 6: no run timestamp on uncovered events')
  const liveSummary = (await index(a.db, NOW).listTenders(page)).items.find(t => t.contract === liveContract)
  check(liveSummary.audit.events === 4 && Object.values(liveSummary.audit.counts).every(n => n === 0), 'case 6: tender has events but no results')

  // 5, 7, 10. A later completed run covering only some events, one with an unsuccessful verdict. Older
  // results never fill the gaps: events the latest run omitted are uncovered even though an earlier run
  // verified them.
  const RUN2 = '2026-12-11T10:00:00.000Z'
  await run(a.db, 'step7a-run2', 'COMPLETED', RUN2)
  await results(a.db, 'step7a-run2', [[primaryEvents[0].key, 'VERIFIED'], [primaryEvents[1].key, 'VERIFIED'], [primaryEvents[2].key, 'MISMATCH'], [liveKeys[0], 'VERIFIED']])
  v = await index(a.db, NOW).getVerification(primary.contract, page)
  const by = new Map(v.items.map(i => [i.sequence, i]))
  check(by.get(0).covered && by.get(0).verdict === 'VERIFIED' && by.get(0).observation.observedAt === RUN2, 'case 10: latest completed run selected, with its own time')
  check(by.get(2).covered === true && by.get(2).verdict === 'MISMATCH', 'case 7: covered unsuccessful verdict kept')
  // Omitted events fall back to the tender's own index observation (in this import it coincides with the
  // recorded snapshot time), never to the latest run's time and never to the earlier run's verdict.
  check([3, 4, 5, 6].every(s => by.get(s).covered === false && by.get(s).verdict === 'UNAVAILABLE' && by.get(s).detail === 'not covered by the last completed verification run' && by.get(s).observation.observedAt === primary.observedAt.toISOString() && by.get(s).observation.kind === primary.observationKind && by.get(s).observation.observedAt !== RUN2), 'case 5/10: omitted events uncovered, no older verdict or time borrowed')
  const s2 = (await index(a.db, NOW).listTenders(page)).items.find(t => t.contract === primary.contract)
  check(s2.audit.events === 7 && JSON.stringify(s2.audit.counts) === JSON.stringify(counts({ VERIFIED: 2, MISMATCH: 1 })), 'case 5: partial counts for the tender')
  const lv = await index(a.db, NOW).getVerification(liveContract, page)
  check(lv.items.filter(i => i.covered).length === 1 && lv.items.filter(i => !i.covered).length === 3, 'case 5: partial coverage of the LIVE tender')
  const sum = await index(a.db, NOW).getSummary()
  check(JSON.stringify(sum.verification.counts) === JSON.stringify(counts({ VERIFIED: 3, MISMATCH: 1 })) && sum.events.total === 37, 'case 5: summary counts are the latest run only')

  // 12 / 11. Fresh and stale completed results (freshness threshold unchanged at 24 h).
  check((await index(a.db, NOW).getSummary()).freshness.status === 'FRESH', 'case 12: fresh')
  const stale = await index(a.db, '2026-12-12T10:00:01.000Z').getVerification(primary.contract, page)
  check(stale.freshness.status === 'STALE' && stale.items[0].observation.observedAt === RUN2 && stale.items[0].covered, 'case 11: stale keeps results and their time')

  // 8. A completed run followed by an UNAVAILABLE attempt; 9. then a FAILED attempt.
  for (const [i, status] of [[0, 'UNAVAILABLE'], [1, 'FAILED']]) {
    const attempt = `2026-12-11T11:0${i}:00.000Z`
    await run(a.db, `step7a-attempt-${status}`, status, attempt, attempt)
    const r = await index(a.db, NOW).getVerification(primary.contract, page)
    check(r.freshness.status === 'UNAVAILABLE' && r.freshness.lastAttemptStatus === status && r.freshness.lastAttemptAt === attempt && r.freshness.lastSuccessfulAt === RUN2, `case ${8 + i}: ${status} attempt shown separately from the last completed run`)
    check(r.items.filter(x => x.covered).every(x => x.observation.observedAt === RUN2) && r.items.filter(x => x.covered).length === 3, `case ${8 + i}: earlier results retained with their own time`)
    check(r.items.every(x => x.observation.observedAt !== attempt), `case ${8 + i}: the failed attempt's time is never an event's time`)
  }

  // 2. Events with no verification run at all; 3. only an UNAVAILABLE run (second temporary schema).
  await b.db.tender.create({ data: strip(primary) })
  await b.db.auditEvent.createMany({ data: primaryEvents.map(strip) })
  let n = await index(b.db, NOW).getVerification(primary.contract, page)
  check(n.freshness.status === 'NEVER_VERIFIED' && n.freshness.lastSuccessfulAt === null, 'case 2: never verified')
  check(n.items.length === 7 && n.items.every(i => i.covered === false && i.verdict === 'UNAVAILABLE' && i.detail === 'no completed verification run recorded for this event' && i.observation.observedAt === primary.observedAt.toISOString()), 'case 2: no coverage, tender observation only')
  await run(b.db, 'step7a-only-unavailable', 'UNAVAILABLE', '2026-12-11T09:00:00.000Z', '2026-12-11T09:00:00.000Z')
  n = await index(b.db, NOW).getVerification(primary.contract, page)
  check(n.freshness.status === 'UNAVAILABLE' && n.freshness.lastSuccessfulAt === null && n.freshness.lastAttemptStatus === 'UNAVAILABLE', 'case 3: only an UNAVAILABLE attempt')
  check(n.items.every(i => i.covered === false && i.observation.observedAt !== '2026-12-11T09:00:00.000Z'), 'case 3: nothing covered, no attempt time on events')
  const t3 = (await index(b.db, NOW).listTenders(page)).items[0]
  check(t3.audit.events === 7 && Object.values(t3.audit.counts).every(x => x === 0), 'case 3: tender counts empty')
  console.info(`Verification coverage: ${checks} checks over cases 1-13 (isolated schemas ${a.schema}, ${b.schema}); covered flag, uncovered timestamps, partial runs, unsuccessful verdicts, failed attempts verified.`)
} finally {
  await a.drop()
  await b.drop()
}
