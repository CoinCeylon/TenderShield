import { expect, test } from '@playwright/test'

test('responsive landing and genuine frontend-to-API-to-database connectivity', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('bids stay private')
  await expect(page.getByText('Private bids. Transparent decisions.').first()).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'API' })).toHaveText('API connected')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  expect(errors).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('landing.png'), fullPage: true })
})

test('all portal navigation, refresh and back navigation', async ({ page }) => {
  await page.goto('/')
  const headings: Record<string, RegExp> = { Auditor: /Audit overview/, Buyer: /Buyer workspace/, Supplier: /Supplier workspace/ }
  for (const role of ['Auditor', 'Buyer', 'Supplier']) {
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    if (!(await nav.isVisible())) await page.getByRole('button', { name: 'Menu' }).click()
    // M07-UX: Buyer and Supplier are grouped under the Workspace menu (a role view, not a sign-in).
    const link = nav.getByRole('link', { name: role, exact: true })
    if (!(await link.isVisible())) await nav.getByRole('button', { name: 'Workspace' }).click()
    await link.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(headings[role]!)
    await expect(page.locator('#main-navigation a', { hasText: new RegExp(`^${role}$`) })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(headings[role]!)
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Overview' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('bids stay private')
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(headings[role]!)
  }
})

test('not-found recovery and keyboard skip navigation', async ({ page }) => {
  await page.goto('/not-a-page')
  await expect(page.getByRole('heading', { name: 'This page isn’t here.' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to overview' }).click()
  await page.getByRole('link', { name: 'Skip to content' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
})

test('honest unavailable state if the health request cannot reach the service', async ({ page }) => {
  // Explicit transport fault injection, not simulated blockchain functionality.
  await page.route('**/api/health', route => route.abort())
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: 'API' })).toHaveText('API unavailable')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})
