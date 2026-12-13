import { expect, test } from '@playwright/test'
import { err, fixtures, mockApi, noHorizontalOverflow, ok, PRIMARY, PRIMARY_REGISTRY_IDENTITY } from './fixtures.js'

test.describe('Auditor portal (recorded evidence fixtures)', () => {
  test('overview shows API-derived totals, verification, providers and the separate M01 anchor', async ({ page }) => {
    await mockApi(page)
    await page.goto('/auditor')
    await expect(page.getByRole('heading', { name: 'Audit overview' })).toBeVisible()
    const stats = page.locator('.stat')
    await expect(stats.filter({ hasText: 'Tenders indexed' })).toContainText('4')
    await expect(stats.filter({ hasText: 'Audit events' })).toContainText('33')
    await expect(stats.filter({ hasText: 'Cardano anchors indexed' })).toContainText('1 M01 feasibility')
    await expect(page.getByText('Recorded testnet demonstration.').first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Trust model' })).toBeVisible()
    // M07-UX: the M01 anchor and the EX-01/EX-02 exception text sit in expandable panels; both stay one click away.
    await page.getByText('Technical details', { exact: true }).click()
    await expect(page.getByRole('heading', { name: 'M01 feasibility anchor' })).toBeVisible()
    await expect(page.locator('[data-full="4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a"]')).toBeVisible()
    await page.getByText(/^Approved exceptions remain/).click()
    await expect(page.getByText('EX-01: standalone verification')).toBeVisible()
    expect(await noHorizontalOverflow(page)).toBe(true)
  })

  test('tender list filters retrieved data and links to the detail', async ({ page }) => {
    await mockApi(page)
    await page.goto('/auditor/tenders')
    const table = page.getByRole('table', { name: 'Tenders in the public index' })
    await expect(table.locator('a.cell-title')).toHaveCount(4)
    await page.getByLabel('Lifecycle').selectOption('NO_AWARD')
    await expect(table.locator('a.cell-title')).toHaveCount(2)
    await page.getByLabel('Lifecycle').selectOption('ALL')
    await page.getByLabel('Search retrieved tenders').fill('primary')
    await expect(table.locator('a.cell-title')).toHaveCount(1)
    await table.getByRole('link', { name: /primary/ }).click()
    await expect(page).toHaveURL(new RegExp(`/auditor/tenders/${PRIMARY}$`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('M02 Midnight Preview demonstration tender (primary)')
  })

  test('tender detail: rules, registry, bids, outcome and actions', async ({ page }) => {
    await mockApi(page)
    await page.goto(`/auditor/tenders/${PRIMARY}`)
    await expect(page.locator(`[data-full="${PRIMARY}"]`).first()).toBeVisible()
    await expect(page.getByText('LKR 20,000,000.00')).toBeVisible()
    await expect(page.getByText('7 Dec 2026, 10:49 UTC').first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Approved supplier registry (4)' })).toBeVisible()
    await expect(page.getByText('synthetic-org-1').first()).toBeVisible()
    await page.getByRole('tab', { name: /^Bids/ }).click()
    const bids = page.getByRole('table', { name: 'Public bid slots in submission order' })
    await expect(bids.locator('tbody tr')).toHaveCount(4)
    await expect(bids).toContainText('Private (not revealed)')
    await expect(bids).toContainText('LKR 16,500,000.00')
    await expect(bids.getByText('Contract-selected')).toHaveCount(1)
    await page.getByRole('tab', { name: 'Outcome' }).click()
    await expect(page.getByRole('heading', { name: 'Outcome verification' })).toBeVisible()
    await expect(page.locator('.badge', { hasText: 'Agreement' })).toBeVisible()
    await expect(page.getByText('On-chain contract outcome')).toBeVisible()
    // Keyboard tab navigation
    await page.getByRole('tab', { name: 'Outcome' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name: /^Audit evidence/ })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: /^Midnight actions/ }).click()
    await expect(page.getByRole('table', { name: 'Midnight contract actions' })).toContainText('ContractDeploy')
  })

  test('audit timeline: anchors with supplied explorer URLs, coordination and browser digest recomputation', async ({ page }) => {
    await mockApi(page)
    await page.goto(`/auditor/tenders/${PRIMARY}`)
    await page.getByRole('tab', { name: /^Audit evidence/ }).click()
    const v = fixtures.verification()
    const anchor = v.items[0].anchors[0]
    // M07-UX: each event's evidence fields sit under "Evidence details"; one click shows all of them.
    await page.getByText('Evidence details', { exact: true }).first().click()
    await expect(page.locator(`a[href="${anchor.explorerUrl}"]`)).toBeVisible()
    await expect(page.getByText('Coordination: Confirmed').first()).toBeVisible()
    await expect(page.getByText('Showing 1–2 of 7 audit events')).toBeVisible()
    await page.getByRole('button', { name: 'Recompute digests in this browser' }).click()
    await expect(page.getByText('2 of 2', { exact: false })).toBeVisible()
    await expect(page.getByText('Digest recomputed: match')).toHaveCount(2)
    await expect(page.getByText(/not zero-knowledge proof verification/)).toBeVisible()
    await page.getByText('Canonical payload').first().click()
    await expect(page.locator('details.payload pre').first()).toContainText('TenderShield.audit.v1')
  })

  test('a tampered payload is reported as a digest mismatch', async ({ page }) => {
    const events = fixtures.events()
    events.items[1].payload.event = 'TENDER_AWARDED'
    await mockApi(page, { events: ok(events) })
    await page.goto(`/auditor/tenders/${PRIMARY}`)
    await page.getByRole('tab', { name: /^Audit evidence/ }).click()
    await page.getByRole('button', { name: 'Recompute digests in this browser' }).click()
    await expect(page.getByText('Digest recomputed: mismatch')).toHaveCount(1)
    await expect(page.getByText('1 of 2', { exact: false })).toBeVisible()
  })
})

test.describe('verification, freshness and provider states', () => {
  test('provider outage: UNAVAILABLE is prominent and earlier results keep their timestamps', async ({ page }) => {
    const v = fixtures.verification()
    v.freshness = { ...v.freshness, status: 'UNAVAILABLE', lastAttemptAt: '2026-12-09T08:00:00.000Z', lastAttemptStatus: 'UNAVAILABLE' }
    const s = fixtures.summary()
    s.freshness = v.freshness
    s.providers[2] = { provider: 'cardano-koios', status: 'UNAVAILABLE', checkedAt: '2026-12-09T08:00:00.000Z', detail: 'provider refused the request (HTTP 403)' }
    await mockApi(page, { verification: ok(v), summary: ok(s) })
    await page.goto(`/auditor/tenders/${PRIMARY}`)
    await page.getByRole('tab', { name: /^Audit evidence/ }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'Verification unavailable' })
    await expect(alert).toContainText('9 Dec 2026, 08:00 UTC')
    await expect(alert).toContainText('8 Dec 2026, 11:53 UTC')
    await expect(alert).toContainText('not current confirmation')
    // Historical VERIFIED results are labelled as such and never shown in the success tone.
    const historical = page.locator('.timeline .badge', { hasText: 'Last completed run: Verified' })
    await expect(historical.first()).toBeVisible()
    await expect(page.locator('.timeline .badge.tone-positive', { hasText: 'Verified' })).toHaveCount(0)
    await page.goto('/auditor')
    await expect(page.getByText('Provider unavailable')).toBeVisible()
    await expect(page.getByText(/rate limit/i)).toHaveCount(0)
  })

  test('RECORDED, STALE and NEVER_VERIFIED freshness and every verdict render with text labels', async ({ page }) => {
    const v = fixtures.verification()
    v.freshness = { ...v.freshness, status: 'RECORDED', lastSuccessfulKind: 'RECORDED' }
    v.items[0].verdict = 'MISMATCH'
    v.items[1].verdict = 'PENDING_ANCHOR'
    await mockApi(page, { verification: ok(v) })
    await page.goto(`/auditor/tenders/${PRIMARY}`)
    await page.getByRole('tab', { name: /^Audit evidence/ }).click()
    await expect(page.getByText('Recorded.', { exact: true })).toBeVisible()
    await expect(page.locator('.badge', { hasText: 'Mismatch' })).toBeVisible()
    await expect(page.locator('.badge', { hasText: 'Pending anchor' })).toBeVisible()
    const t = fixtures.tenders()
    t.items[0].audit.freshness.status = 'STALE'
    t.items[1].audit.freshness.status = 'NEVER_VERIFIED'
    t.items[2].audit.counts = { VERIFIED: 1, PENDING_ANCHOR: 0, MISMATCH: 0, UNAVAILABLE: 1, DUPLICATE: 1 }
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await mockApi(page, { tenders: ok(t) })
    await page.goto('/auditor/tenders')
    await expect(page.getByText('Freshness: Stale')).toBeVisible()
    await expect(page.getByText('Freshness: Never verified')).toBeVisible()
    await expect(page.getByText('1 unavailable')).toBeVisible()
    await expect(page.getByText('1 duplicate')).toBeVisible()
  })

  test('loading, empty, 404, 503 and invalid-response states', async ({ page }) => {
    await mockApi(page, { tenders: { ...ok({ items: [], page: { limit: 20, offset: 0, total: 0 } }), delayMs: 600 } })
    await page.goto('/auditor/tenders')
    await expect(page.getByRole('status').filter({ hasText: 'Loading tenders' })).toBeAttached()
    await expect(page.getByRole('heading', { name: 'No tenders indexed' })).toBeVisible()
    await page.goto(`/auditor/tenders/${'0'.repeat(64)}`)
    await expect(page.getByRole('heading', { name: 'Not found in the public index' })).toBeVisible()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await mockApi(page, { summary: err(503, 'INDEX_UNAVAILABLE'), tenders: { body: { ok: true, data: { items: 'oops' } } } })
    await page.goto('/auditor')
    await expect(page.getByRole('heading', { name: 'Index unavailable' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Response rejected' })).toBeVisible()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await mockApi(page, { tenders: { abort: true } })
    await page.goto('/auditor/tenders')
    await expect(page.getByRole('heading', { name: 'API unavailable' })).toBeVisible()
  })
})

test.describe('Buyer portal', () => {
  test('public tender view with disabled, explained write controls and no winner override', async ({ page }) => {
    await mockApi(page)
    await page.goto(`/buyer/tenders/${PRIMARY}`)
    await expect(page.getByRole('heading', { name: 'Publication verification' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Verify on Midnight Preview' })).toBeEnabled()
    await expect(page.getByRole('heading', { name: 'Buyer operations' })).toBeVisible()
    for (const op of ['publish', 'evaluate', 'award']) {
      const card = page.locator(`[data-operation="${op}"]`)
      await expect(card.getByRole('button', { name: 'Prepare and prove locally' })).toBeDisabled()
      await expect(card.getByRole('button', { name: 'Balance and submit with wallet' })).toBeDisabled()
    }
    await expect(page.getByText('Run publication verification first: every operation depends on it.')).toBeVisible()
    await expect(page.getByText(/\(terminal\) in the public index/)).toBeVisible()
    await expect(page.getByRole('button', { name: /override/i })).toHaveCount(0)
  })

  test('local draft preparation validates, converts money and saves without network writes', async ({ page }) => {
    const requests = await mockApi(page)
    const sent: string[] = []
    page.on('request', r => { if (r.method() !== 'GET') sent.push(r.url()) })
    await page.goto('/buyer/drafts/new')
    await expect(page.getByText('Local draft preparation.')).toBeVisible()
    await page.getByRole('button', { name: 'Validate and save local draft' }).click()
    await expect(page.getByText('Give the draft a descriptive title.')).toBeVisible()
    await expect(page.getByLabel(/Tender title/)).toHaveAttribute('aria-invalid', 'true')
    await page.getByLabel(/Tender title/).fill('Synthetic laptop tender')
    await page.getByLabel(/Budget ceiling/).fill('20,000,000.50')
    const fmt = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    await page.getByLabel(/Submission deadline/).fill(fmt(new Date(Date.now() + 2 * 3600_000)))
    await page.getByLabel(/Reveal deadline/).fill(fmt(new Date(Date.now() + 4 * 3600_000)))
    await page.getByLabel(/Minimum experience/).fill('3')
    await page.getByLabel(/Minimum warranty/).fill('2')
    await page.getByLabel(/Supplier identity/).fill('a'.repeat(64))
    await page.getByLabel(/Organisation identifier/).fill('synthetic-org-1')
    await page.getByLabel(/Experience ceiling/).fill('10')
    await page.getByLabel(/Warranty ceiling/).fill('5')
    await page.getByLabel(/Test attestation reference/).fill('test-evidence-1')
    await expect(page.getByText('2000000050 cents')).toBeVisible()
    await page.getByRole('button', { name: 'Validate and save local draft' }).click()
    await expect(page.getByText('Local draft saved.')).toBeVisible()
    // Deployment preparation sits behind the encrypted vault; nothing is deployed or submitted.
    await expect(page.getByRole('heading', { name: 'Create your private vault' })).toBeVisible()
    expect(sent).toEqual([])
    expect(requests.every(r => !r.includes('20000') && !r.includes('synthetic'))).toBe(true)
    await page.goto('/buyer')
    await expect(page.getByRole('table', { name: 'Local tender drafts' })).toContainText('Synthetic laptop tender')
    await page.getByRole('button', { name: 'Discard local draft' }).click()
    await expect(page.getByRole('table', { name: 'Local tender drafts' })).toHaveCount(0)
  })
})

test.describe('Supplier portal and encrypted vault', () => {
  test.slow()
  test('vault lifecycle: create, prepare bid, lock, wrong passphrase, unlock, reveal preparation, backup and restore', async ({ page, browser }) => {
    // The vault-generated supplier identity is enrolled into the primary fixture's registry
    // (in place of the recorded identity) once it exists.
    let enrolled: string | null = null
    const requests = await mockApi(page, { tender: c => {
      if (c !== PRIMARY) return err(404, 'NOT_FOUND')
      const d = fixtures.primary()
      if (!enrolled) return ok(d)
      return ok({ ...d, registry: (d.registry as { identity: string }[]).map(r => r.identity === PRIMARY_REGISTRY_IDENTITY ? { ...r, identity: enrolled! } : r) })
    } })
    const bodies: string[] = []
    page.on('request', r => { bodies.push(r.url() + (r.postData() ?? '')) })
    await page.goto('/supplier')
    await expect(page.getByRole('heading', { name: 'Supplier workspace' })).toBeVisible()
    await page.getByRole('link', { name: 'Open private vault' }).click()
    const PASS = 'synthetic vault passphrase'
    await page.getByLabel('Passphrase', { exact: true }).fill(PASS)
    await page.getByLabel('Confirm passphrase').fill(PASS)
    await page.getByRole('button', { name: 'Create vault' }).click()
    await expect(page.getByText('Unlocked (key in memory)')).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: 'Generate and store supplier identity' }).click()
    const identity = (await page.locator('section[aria-labelledby="supplier-identity-h"] .hash').first().getAttribute('data-full'))!
    expect(identity).toMatch(/^[0-9a-f]{64}$/)
    await page.getByLabel('Tender', { exact: true }).selectOption(PRIMARY)
    await expect(page.getByText('Practice only.')).toBeVisible()
    await page.getByLabel('Your supplier identity').selectOption(identity)
    await page.getByLabel(/Bid amount/).fill('15,500,000.25')
    await page.getByLabel(/Experience claim/).fill('11')
    await page.getByLabel(/Warranty promise/).fill('3')
    await page.getByRole('button', { name: 'Encrypt and save to vault' }).click()
    await expect(page.getByText(/not in the tender's approved registry/)).toBeVisible()
    enrolled = identity
    await page.getByLabel('Tender', { exact: true }).selectOption('')
    await page.getByLabel('Tender', { exact: true }).selectOption(PRIMARY)
    await expect(page.getByLabel('Your supplier identity').locator('option', { hasText: '(in registry)' })).toHaveCount(1)
    await page.getByRole('button', { name: 'Encrypt and save to vault' }).click()
    await expect(page.getByText('Above your approved ceiling of 10 years.')).toBeVisible()
    await page.getByLabel(/Experience claim/).fill('4')
    await page.getByRole('button', { name: 'Encrypt and save to vault' }).click()
    await expect(page.getByText(/no blockchain commitment exists/)).toBeVisible({ timeout: 20000 })
    await expect(page.getByText(/v2 commitment computed in this browser/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Submit commitment' })).toBeDisabled()
    await expect(page.getByRole('table', { name: 'Prepared bids in the vault' }).locator('tbody tr')).toHaveCount(1)

    // No plaintext persistence: inspect every browser store for the amount and claims.
    const persisted = await page.evaluate(async () => {
      const dump: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, location.href]
      const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('tendershield-vault'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
      for (const store of ['meta', 'records']) dump.push(JSON.stringify(await new Promise(res => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => res(r.result) })))
      return dump.join('\n')
    })
    for (const plain of ['1550000025', '15,500,000.25', PASS]) expect(persisted).not.toContain(plain)
    expect(persisted).toContain('TenderShield.bid-record.v1')
    // No private input reached any network request.
    for (const plain of ['1550000025', '15,500,000', PASS]) expect(bodies.join('\n')).not.toContain(plain)
    expect(requests.every(r => !/amount|secret|nonce|warranty|experience/i.test(r))).toBe(true)

    // Backup export (download stays local to the test).
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export encrypted backup' }).click()])
    const backupPath = test.info().outputPath('vault-backup.json')
    await download.saveAs(backupPath)

    await page.getByRole('button', { name: 'Lock vault' }).click()
    await page.getByLabel('Passphrase', { exact: true }).fill('wrong synthetic passphrase')
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'The passphrase is incorrect.' })).toBeVisible({ timeout: 20000 })
    await page.getByLabel('Passphrase', { exact: true }).fill(PASS)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await page.getByRole('button', { name: 'Prepare reveal' }).click()
    await expect(page.getByText('Reveal preparation (decrypted in memory)')).toBeVisible({ timeout: 20000 })
    await expect(page.getByText('LKR 15,500,000.25')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reveal bid' })).toBeDisabled()
    await page.getByRole('button', { name: 'Hide and clear' }).click()
    await expect(page.getByText('LKR 15,500,000.25')).toHaveCount(0)

    // Restore on a fresh browser profile.
    const context = await browser.newContext()
    const fresh = await context.newPage()
    await mockApi(fresh)
    await fresh.goto('/supplier/vault')
    await fresh.getByLabel('Restore from backup file').setInputFiles(backupPath)
    await fresh.getByLabel('Backup passphrase').fill('wrong synthetic passphrase')
    await fresh.getByRole('button', { name: 'Restore backup' }).click()
    await expect(fresh.getByRole('alert').filter({ hasText: 'incorrect' })).toBeVisible({ timeout: 20000 })
    await fresh.getByLabel('Backup passphrase').fill(PASS)
    await fresh.getByRole('button', { name: 'Restore backup' }).click()
    // The backup holds the prepared bid and the supplier identity record.
    await expect(fresh.getByText(/Restored 2 vault records/)).toBeVisible({ timeout: 20000 })
    await expect(fresh.getByRole('table', { name: 'Prepared bids in the vault' }).locator('tbody tr')).toHaveCount(1)
    await context.close()
  })
})

test.describe('Recorded demonstration and wallet', () => {
  test('guided demonstration walks the real primary scenario and stays labelled as recorded', async ({ page }) => {
    await mockApi(page)
    await page.goto('/demo')
    await expect(page.getByText('Recorded testnet demonstration.')).toBeVisible()
    await expect(page.getByText('Historical evidence · 7 Dec 2026 · Not a live run.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Tender publication' })).toBeVisible()
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.getByRole('heading', { name: 'Deterministic evaluation' })).toBeVisible()
    // M07-UX: the contract outcome is a prominent card; it still names its source as authoritative.
    const outcome = page.locator('.outcome-card').filter({ hasText: 'On-chain contract outcome' })
    await expect(outcome).toContainText('Authoritative')
    await expect(outcome).toContainText('LKR 16,500,000.00')
    await expect(outcome).toContainText('Winning bid #1')
    await expect(page.locator('.badge', { hasText: 'Agreement' })).toBeVisible()
    await page.getByRole('button', { name: /Cardano audit anchoring/ }).click()
    await expect(page.getByRole('table', { name: 'Audit anchors' })).toContainText('Verified')
    await expect(page.getByText(/not Midnight proof verification/)).toBeVisible()
  })

  test('wallet capability: unavailable without a connector, wrong network with a mocked 4.x connector', async ({ page }) => {
    await page.goto('/wallet')
    await expect(page.locator('.badge', { hasText: 'Wallet unavailable' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'No Midnight wallet detected' })).toBeVisible()
    // Deterministic test double of the documented connector shape; never used by the application build.
    await page.addInitScript(() => {
      (window as unknown as { midnight: unknown }).midnight = { test: { name: 'Test double', rdns: 'test.double', icon: '', apiVersion: '4.1.0',
        connect: async () => ({ getConnectionStatus: async () => ({ status: 'connected', networkId: 'undeployed' }), getProvingProvider: async () => ({}) }) } }
    })
    await page.reload()
    await expect(page.locator('.badge', { hasText: 'Wallet disconnected' })).toBeVisible()
    await page.getByRole('button', { name: 'Connect on Preview' }).click()
    await expect(page.getByRole('alert')).toContainText('switch it to Midnight Preview')
    await expect(page.locator('.badge', { hasText: 'Wallet disconnected' })).toBeVisible()
  })

  test('wallet on Preview: ready to prepare, submission still not authorized, wallet is not identity', async ({ page }) => {
    await page.addInitScript(() => {
      const config = { networkId: 'preview', indexerUri: 'https://indexer.preview.midnight.network/api/v4/graphql', indexerWsUri: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws', substrateNodeUri: 'https://rpc.preview.midnight.network', proverServerUri: 'http://localhost:6300' }
      const api = { getConnectionStatus: async () => ({ status: 'connected', networkId: 'preview' }), getConfiguration: async () => config, getProvingProvider: async () => ({}),
        balanceUnsealedTransaction: async () => { throw new Error('must not be called') }, submitTransaction: async () => { throw new Error('must not be called') }, getDustBalance: async () => ({ balance: 0n, cap: 0n }),
        getUnshieldedAddress: async () => ({ unshieldedAddress: 'mn_addr_preview1' + 'q'.repeat(58) }) }
      ;(window as unknown as { midnight: unknown }).midnight = { test: { name: 'Test double', rdns: 'test.double', icon: '', apiVersion: '4.1.0', connect: async () => api } }
    })
    await page.goto('/wallet')
    await page.getByRole('button', { name: 'Connect on Preview' }).click()
    await expect(page.locator('.badge', { hasText: 'Connected on Preview' })).toBeVisible()
    await expect(page.getByText('All used methods present (7)')).toBeVisible()
    await expect(page.getByText(/Public submission is not authorized here/).first()).toBeVisible()
    await expect(page.getByText(/does not identify you as a buyer or supplier/)).toBeVisible()
    await page.getByRole('button', { name: 'Forget connection' }).click()
    await expect(page.locator('.badge', { hasText: 'Wallet disconnected' })).toBeVisible()
  })
})

test('live demonstration: submission disabled by default, synthetic scenario only, no wallet call', async ({ page }) => {
  await mockApi(page)
  await page.addInitScript(() => {
    const fail = async () => { throw new Error('must not be called') }
    const api = { getConnectionStatus: async () => ({ status: 'connected', networkId: 'preview' }), getConfiguration: async () => ({ networkId: 'preview', indexerUri: 'https://indexer.preview.midnight.network/api/v4/graphql', indexerWsUri: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws', substrateNodeUri: 'https://rpc.preview.midnight.network' }),
      getProvingProvider: async () => ({}), balanceUnsealedTransaction: fail, submitTransaction: fail, getDustBalance: async () => ({ balance: 0n, cap: 0n }), getUnshieldedAddress: async () => ({ unshieldedAddress: 'mn_addr_preview1' + 'q'.repeat(58) }) }
    ;(window as unknown as { midnight: unknown }).midnight = { test: { name: 'Test double', rdns: 'test.double', icon: '', apiVersion: '4.1.0', connect: async () => api } }
  })
  await page.goto('/demonstration')
  await expect(page.getByRole('heading', { name: 'Live demonstration' })).toBeVisible()
  await expect(page.getByText('Submission is disabled in this build.')).toBeVisible()
  await page.getByLabel('Passphrase', { exact: true }).fill('synthetic passphrase 1')
  await page.getByLabel('Confirm passphrase').fill('synthetic passphrase 1')
  await page.getByRole('button', { name: 'Create vault' }).click()
  await page.getByRole('button', { name: 'Create synthetic scenario' }).click()
  await expect(page.locator('.badge', { hasText: /^m06b-demo-/ })).toBeVisible()
  await expect(page.locator('.badge', { hasText: 'Disabled in this build' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve demonstration grant' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Balance with wallet and review' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Why submission is blocked' })).toContainText('disabled in this build')
  await expect(page.locator('tr[data-step="deploy"]')).toContainText('Not started')
  await expect(page.locator('tr[data-step="cancel"]')).toHaveCount(0)
})

test('responsive layout: no horizontal overflow and a working mobile menu', async ({ page }) => {
  await mockApi(page)
  for (const path of ['/', '/auditor', '/auditor/tenders', `/auditor/tenders/${PRIMARY}`, '/buyer', '/buyer/drafts/new', '/supplier', '/supplier/vault', '/demo', '/demonstration', '/wallet']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    expect(await noHorizontalOverflow(page), path).toBe(true)
  }
  const menu = page.getByRole('button', { name: 'Menu' })
  if (await menu.isVisible()) {
    await menu.click()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Auditor' }).click()
    await expect(page.getByRole('heading', { name: 'Audit overview' })).toBeVisible()
  }
})
