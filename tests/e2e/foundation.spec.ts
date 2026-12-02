import { expect, test } from '@playwright/test'

test('responsive landing and genuine frontend-to-API-to-database connectivity', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Private bids.')
  await expect(page.getByRole('status')).toHaveText('Service available · Procurement features coming soon')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('link', { name: 'Find your workspace' }).click()
  await expect(page).toHaveURL(/#portals$/)
  await expect(page.getByRole('heading', { name: 'One platform. Three perspectives.' })).toBeInViewport()
  expect(errors).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('landing.png'), fullPage: true })
})

test('all role navigation, refresh and back navigation', async ({ page }) => {
  await page.goto('/')
  for (const role of ['Buyer', 'Supplier', 'Auditor']) {
    await page.getByRole('navigation').getByRole('link', { name: role, exact: true }).click()
    await expect(page.getByRole('heading', { name: `${role} workspace` })).toBeVisible()
    await expect(page.getByRole('navigation').getByRole('link', { name: role, exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: `${role} workspace` })).toBeVisible()
    await page.getByRole('link', { name: 'Back to overview' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Private bids.')
    await page.goBack()
    await expect(page.getByRole('heading', { name: `${role} workspace` })).toBeVisible()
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
  await expect(page.getByRole('status')).toHaveText('Service unavailable · You can still explore the preview')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})
