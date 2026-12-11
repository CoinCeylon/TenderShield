// M06-C Step 7A regression tests for the five pre-release corrections (F1-F5). Every response is a controlled
// fixture derived from the sanitized captures in docs/api-examples, so results never depend on the age of the
// local index, on the active database or on any blockchain provider. States such as STALE, UNAVAILABLE or
// FAILED below are simulated fixtures, not observed network conditions.
import { expect, test, type Page } from '@playwright/test'
import { fixtures, mockApi, noHorizontalOverflow, ok, PRIMARY } from './fixtures.js'

const LIVE = 'b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612'
const RUN_AT = '2026-12-08T11:53:14.374Z' // the fixture run's completion time
const RUN_TEXT = '8 Dec 2026, 11:53 UTC'
const ATTEMPT_AT = '2026-12-10T21:43:43.882Z'
const ATTEMPT_TEXT = '10 Dec 2026, 21:43 UTC'

type Freshness = 'FRESH' | 'STALE' | 'UNAVAILABLE' | 'RECORDED' | 'NEVER_VERIFIED'
function freshness(status: Freshness, attempt: 'COMPLETED' | 'UNAVAILABLE' | 'FAILED' = status === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'COMPLETED', completed = true) {
  const f = fixtures.summary().freshness
  return {
    ...f, status,
    lastSuccessfulAt: completed ? RUN_AT : null, lastSuccessfulKind: completed ? (status === 'RECORDED' ? 'RECORDED' : 'LIVE') : null,
    lastAttemptAt: attempt === 'COMPLETED' ? (completed ? RUN_AT : null) : ATTEMPT_AT, lastAttemptStatus: attempt === 'COMPLETED' ? (completed ? 'COMPLETED' : null) : attempt,
    midnightFinalizedHeight: completed ? f.midnightFinalizedHeight : null, cardanoTipHeight: completed ? f.cardanoTipHeight : null,
  }
}

/** Mixed index: the four recorded fixture tenders plus one LIVE tender (synthetic copy of the primary). */
function mixedTenders(f: ReturnType<typeof freshness>) {
  const t = fixtures.tenders()
  const live = structuredClone(t.items[0])
  Object.assign(live, { contract: LIVE, scenario: 'm06b3', label: 'M06-B3 live synthetic demonstration (2026-12-10)', evidenceClass: 'LIVE' })
  live.audit.events = 4
  t.items.push(live)
  t.page.total = 5
  for (const item of t.items) item.audit.freshness = f
  return t
}
function summary(f: ReturnType<typeof freshness>, counts: Record<string, number> = { VERIFIED: 33, PENDING_ANCHOR: 1, MISMATCH: 1, UNAVAILABLE: 1, DUPLICATE: 1 }) {
  const s = fixtures.summary()
  s.freshness = f
  s.tenders.total = 5; s.tenders.byEvidenceClass = { RECORDED_DEMONSTRATION: 4, LIVE: 1 }
  s.events.total = 37
  s.verification.counts = counts
  return s
}
async function at320(page: Page) { await page.setViewportSize({ width: 320, height: 740 }) }
const auditTab = async (page: Page, contract = PRIMARY) => { await page.goto(`/auditor/tenders/${contract}`); await page.getByRole('tab', { name: /^Audit evidence/ }).click() }

test.describe('F1: 320 px auditor with long freshness and verdict labels', () => {
  for (const status of ['FRESH', 'STALE', 'UNAVAILABLE'] as const) {
    test(`${status}: no horizontal overflow on auditor pages, labels stay visible`, async ({ page }) => {
      const f = freshness(status)
      const v = fixtures.verification(); v.freshness = f
      await mockApi(page, { summary: ok(summary(f)), tenders: ok(mixedTenders(f)), verification: ok(v) })
      await at320(page)
      await page.goto('/auditor')
      await expect(page.getByRole('heading', { name: 'Audit overview' })).toBeVisible()
      const prefix = status === 'FRESH' ? '' : status === 'STALE' ? 'Last run (stale): ' : 'Last completed run: '
      // Long verdict badges are present and readable (not clipped away) in the verdict table.
      for (const label of ['Verified', 'Pending anchor', 'Mismatch', 'Unavailable', 'Duplicate']) await expect(page.locator('table.data .badge', { hasText: `${prefix}${label}` }).first()).toBeVisible()
      expect(await noHorizontalOverflow(page), '/auditor').toBe(true)
      // Navigation to and within the auditor portal at 320 px.
      await page.getByRole('link', { name: 'Browse tenders' }).click()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tenders')
      expect(await noHorizontalOverflow(page), '/auditor/tenders').toBe(true)
      await page.getByRole('link', { name: 'M02 Midnight Preview demonstration tender (primary)' }).click()
      await page.getByRole('tab', { name: /^Audit evidence/ }).click()
      await expect(page.getByRole('heading', { name: 'Audit evidence timeline' })).toBeVisible()
      expect(await noHorizontalOverflow(page), 'tender audit evidence').toBe(true)
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Auditor' }).click()
      await expect(page.getByRole('heading', { name: 'Audit overview' })).toBeVisible()
      expect(await noHorizontalOverflow(page), '/auditor (back)').toBe(true)
    })
  }
})

test.describe('F2: verification coverage wording in tender lists', () => {
  test('distinguishes no events, not verified, partial, unsuccessful and complete coverage', async ({ page }) => {
    const f = freshness('FRESH')
    const t = mixedTenders(f)
    const zero = { VERIFIED: 0, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 }
    t.items[0].audit = { ...t.items[0].audit, events: 7, counts: { ...zero, VERIFIED: 7 } } // complete
    t.items[1].audit = { ...t.items[1].audit, events: 19, counts: { ...zero, VERIFIED: 11 } } // partial
    t.items[2].audit = { ...t.items[2].audit, events: 0, counts: zero } // genuinely no events
    t.items[3].audit = { ...t.items[3].audit, events: 4, counts: zero, freshness: freshness('NEVER_VERIFIED', 'COMPLETED', false) } // events, no run
    t.items[4].audit = { ...t.items[4].audit, events: 4, counts: { ...zero, VERIFIED: 3, MISMATCH: 1 } } // covered, one unsuccessful
    await mockApi(page, { tenders: ok(t) })
    await page.goto('/auditor/tenders')
    const row = (label: RegExp) => page.locator('tbody tr', { has: page.getByRole('link', { name: label }) }).locator('td[data-label="Audit verification"]')
    await expect(row(/\(primary\)/)).toContainText('7 verified')
    await expect(row(/\(primary\)/)).toContainText('7 events covered by the last completed run')
    await expect(row(/\(capacity\)/)).toContainText('11 verified')
    await expect(row(/\(capacity\)/)).toContainText('11 of 19 events covered by the last completed run')
    await expect(row(/\(capacity\)/)).toContainText('(8 not covered)')
    await expect(row(/\(empty\)/)).toContainText('No audit events')
    await expect(row(/\(withheld\)/)).toContainText('Not yet verified')
    await expect(row(/\(withheld\)/)).toContainText('4 events')
    await expect(row(/M06-B3/)).toContainText('1 mismatch')
    await expect(row(/M06-B3/)).toContainText('3 verified')
    await expect(row(/M06-B3/)).toContainText('4 events covered by the last completed run')
    await expect(row(/M06-B3/)).not.toContainText('Not yet verified')
    await expect(page.getByText('No events', { exact: true })).toHaveCount(0)
  })
})

test.describe('F3: indexed tenders heading with mixed LIVE and RECORDED tenders', () => {
  test('overview lists all five as indexed tenders with their classification; the guided demo stays recorded-only', async ({ page }) => {
    const f = freshness('FRESH')
    await mockApi(page, { summary: ok(summary(f, { VERIFIED: 37, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 })), tenders: ok(mixedTenders(f)) })
    await page.goto('/auditor')
    await expect(page.getByRole('heading', { name: 'Indexed tenders' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Recorded tenders' })).toHaveCount(0)
    const table = page.getByRole('table', { name: 'Indexed tenders' })
    await expect(table.locator('tbody tr')).toHaveCount(5)
    await expect(table.locator('td[data-label="Evidence"]', { hasText: 'Recorded demonstration' })).toHaveCount(4)
    await expect(table.locator('td[data-label="Evidence"]', { hasText: /^Live/ })).toHaveCount(1)
    await expect(page.locator('.stat', { hasText: 'Tenders indexed' })).toContainText('4 recorded demonstration · 1 live')
    await page.goto('/demo')
    await expect(page.locator('option[value="primary"]')).toHaveCount(1)
    expect(await page.locator('select option').evaluateAll(o => o.map(x => (x as HTMLOptionElement).value))).toEqual(['primary', 'capacity', 'empty', 'withheld'])
    await expect(page.getByText(/m06b3|M06-B3/)).toHaveCount(0)
  })
})

test.describe('F4: lifecycle stepper labels describe contract progress, not provenance', () => {
  const stepper = (page: Page) => page.getByRole('list', { name: 'Contract lifecycle' })
  test('recorded and LIVE awarded tenders: steps read Completed; the evidence class stays visible', async ({ page }) => {
    await mockApi(page, { tender: c => c === LIVE ? ok({ ...fixtures.primary(), contract: LIVE, scenario: 'm06b3', label: 'M06-B3 live synthetic demonstration (2026-12-10)', evidenceClass: 'LIVE' }) : ok(fixtures.primary()) })
    for (const [contract, evidence] of [[PRIMARY, 'Recorded demonstration'], [LIVE, 'Live']] as const) {
      await page.goto(`/auditor/tenders/${contract}`)
      await expect(stepper(page).getByText('Completed', { exact: true })).toHaveCount(5)
      await expect(stepper(page).getByText('Recorded', { exact: true })).toHaveCount(0)
      await expect(stepper(page)).toContainText('Awarded')
      await expect(page.locator('.badge', { hasText: evidence }).first()).toBeVisible()
    }
    await expect(page.getByRole('list', { name: 'Recorded lifecycle' })).toHaveCount(0)
  })
  test('a tender in REVEAL: only earlier phases are Completed', async ({ page }) => {
    const d = fixtures.primary()
    d.lifecycle = { ...d.lifecycle, phase: 'REVEAL', phaseCode: 2 }
    d.outcome = { evaluated: false, outcome: null }
    await mockApi(page, { tender: () => ok(d) })
    await page.goto(`/auditor/tenders/${PRIMARY}`)
    await expect(stepper(page).getByText('Completed', { exact: true })).toHaveCount(2)
    await expect(stepper(page).getByText('Current', { exact: true })).toHaveCount(1)
    await expect(stepper(page).getByText('Not reached', { exact: true })).toHaveCount(2)
  })
})

test.describe('F5: event coverage, verdicts and timestamps', () => {
  const item = (page: Page, sequence: number) => page.locator('.timeline > li').nth(sequence)

  test('an uncovered event is "Not yet verified" without the run timestamp; a covered one keeps its result and time', async ({ page }) => {
    const v = fixtures.verification()
    v.items[0].covered = true
    Object.assign(v.items[1], { covered: false, verdict: 'UNAVAILABLE', detail: 'not covered by the last completed verification run', observation: { kind: 'LIVE', observedAt: '2026-12-10T17:36:00.000Z', sourceMode: 'fresh' } })
    await mockApi(page, { verification: ok(v) })
    await auditTab(page)
    await expect(item(page, 0).locator('.timeline-head .badge').first()).toHaveText('Verified')
    await expect(item(page, 0)).toContainText(`Result of the run completed ${RUN_TEXT}`)
    const uncovered = item(page, 1)
    await expect(uncovered.locator('.timeline-head .badge').first()).toHaveText('Not yet verified')
    await expect(uncovered).toContainText('Not yet verified: the last completed verification run has no result for this event.')
    await expect(uncovered).not.toContainText(RUN_TEXT)
    await expect(uncovered).not.toContainText('No anchor recorded in the last completed run')
    await expect(uncovered).not.toContainText('Unavailable')
    await expect(uncovered).toContainText('Cardano anchor (indexed, not checked by a completed run)')
    await expect(uncovered).toContainText('Not checked for this event by a completed run.')
  })

  test('a covered event with an unsuccessful verdict keeps that verdict', async ({ page }) => {
    const v = fixtures.verification()
    Object.assign(v.items[0], { covered: true, verdict: 'MISMATCH', detail: 'anchored digest differs from the rebuilt evidence' })
    Object.assign(v.items[1], { covered: true, verdict: 'PENDING_ANCHOR', detail: 'no anchor at the required depth', anchors: [] })
    await mockApi(page, { verification: ok(v) })
    await auditTab(page)
    await expect(item(page, 0).locator('.timeline-head .badge').first()).toHaveText('Mismatch')
    await expect(item(page, 1).locator('.timeline-head .badge').first()).toHaveText('Pending anchor')
    await expect(item(page, 1)).toContainText('No anchor recorded in the last completed run')
    await expect(page.getByText('Not yet verified')).toHaveCount(0)
  })

  test('no completed run (only an UNAVAILABLE attempt): nothing is shown as verified, no completed time is claimed', async ({ page }) => {
    const f = freshness('UNAVAILABLE', 'UNAVAILABLE', false)
    const v = fixtures.verification(); v.freshness = f
    for (const i of v.items) Object.assign(i, { covered: false, verdict: 'UNAVAILABLE', detail: 'no completed verification run recorded for this event', observation: { kind: 'LIVE', observedAt: '2026-12-08T11:48:55.761Z', sourceMode: 'incremental' } })
    await mockApi(page, { verification: ok(v), summary: ok(summary(f, { VERIFIED: 0, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 })) })
    await auditTab(page)
    const alert = page.getByRole('alert').filter({ hasText: 'Verification unavailable' })
    await expect(alert).toContainText(`The latest attempt at ${ATTEMPT_TEXT} ended unavailable`)
    await expect(alert).toContainText('No verification run has completed')
    await expect(alert).not.toContainText('Not recorded')
    await expect(page.locator('.timeline-head .badge', { hasText: 'Not yet verified' })).toHaveCount(2)
    await page.goto('/')
    const facts = page.locator('.hero-facts')
    await expect(facts.locator('div', { hasText: 'Latest verification attempt' })).toContainText(`${ATTEMPT_TEXT} (unavailable)`)
    await expect(facts.locator('div', { hasText: 'Last completed verification' })).toContainText('None completed')
  })

  for (const attempt of ['UNAVAILABLE', 'FAILED'] as const) {
    test(`completed run followed by a ${attempt} attempt: earlier results keep their own time, the attempt is shown separately`, async ({ page }) => {
      const f = freshness('UNAVAILABLE', attempt)
      const v = fixtures.verification(); v.freshness = f
      for (const i of v.items) i.covered = true
      await mockApi(page, { verification: ok(v), summary: ok(summary(f, { VERIFIED: 33, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 })) })
      await auditTab(page)
      const alert = page.getByRole('alert').filter({ hasText: 'Verification unavailable' })
      await expect(alert).toContainText(`The latest attempt at ${ATTEMPT_TEXT} ended ${attempt.toLowerCase()}`)
      await expect(alert).toContainText(`last completed run at ${RUN_TEXT}`)
      await expect(item(page, 0).locator('.timeline-head .badge').first()).toHaveText('Last completed run: Verified')
      await expect(item(page, 0)).toContainText(`Result of the run completed ${RUN_TEXT}`)
      await expect(item(page, 0)).not.toContainText(ATTEMPT_TEXT)
      await page.goto('/auditor')
      const kv = page.locator('section', { has: page.getByRole('heading', { name: /Verification breakdown/ }) })
      await expect(kv.locator('dd', { hasText: `${RUN_TEXT} (live)` })).toBeVisible()
      await expect(kv.locator('dd', { hasText: `${ATTEMPT_TEXT} (${attempt.toLowerCase()})` })).toBeVisible()
      await page.goto('/')
      const facts = page.locator('.hero-facts')
      await expect(facts.locator('div', { hasText: 'Verified at last completed run' })).toContainText('33 of 37')
      await expect(facts.locator('div', { hasText: 'Last completed verification' })).toContainText(RUN_TEXT)
      await expect(facts.locator('div', { hasText: 'Latest verification attempt' })).toContainText(`${ATTEMPT_TEXT} (${attempt.toLowerCase()})`)
    })
  }

  test('fresh and stale completed results: the stale prefix appears only when stale, timestamps unchanged', async ({ page }) => {
    for (const status of ['FRESH', 'STALE'] as const) {
      const v = fixtures.verification(); v.freshness = freshness(status)
      for (const i of v.items) i.covered = true
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await mockApi(page, { verification: ok(v) })
      await auditTab(page)
      await expect(item(page, 0).locator('.timeline-head .badge').first()).toHaveText(status === 'FRESH' ? 'Verified' : 'Last run (stale): Verified')
      await expect(item(page, 0)).toContainText(`Result of the run completed ${RUN_TEXT}`)
      await expect(page.locator('.timeline-head .badge', { hasText: 'Not yet verified' })).toHaveCount(0)
    }
  })

  test('auditor overview states how many events the last completed run covered', async ({ page }) => {
    const f = freshness('FRESH')
    await mockApi(page, { summary: ok(summary(f, { VERIFIED: 33, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 0, DUPLICATE: 0 })), tenders: ok(mixedTenders(f)) })
    await page.goto('/auditor')
    const kv = page.locator('section', { has: page.getByRole('heading', { name: /Verification breakdown/ }) })
    await expect(kv.locator('dd', { hasText: '33 of 37 events covered by the last completed run' })).toBeVisible()
  })
})
