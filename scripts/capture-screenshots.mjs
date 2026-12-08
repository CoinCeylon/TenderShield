// Captures sanitized screenshots of the running local application (pnpm dev) for docs/M05_EVIDENCE.md.
// Public data only: the vault page is captured in its initial (no vault) state; no secrets are typed.
// Usage: node scripts/capture-screenshots.mjs [baseUrl] [outDir]
import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const base = process.argv[2] ?? 'http://127.0.0.1:5173'
const out = process.argv[3] ?? 'docs/screenshots/m05'
const primary = '4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6'
const pages = [
  ['home', '/'],
  ['auditor-overview', '/auditor'],
  ['auditor-tenders', '/auditor/tenders'],
  ['tender-rules', `/auditor/tenders/${primary}`],
  ['tender-bids', `/auditor/tenders/${primary}`, 'Bids'],
  ['tender-outcome', `/auditor/tenders/${primary}`, 'Outcome'],
  ['tender-evidence', `/auditor/tenders/${primary}`, 'Audit evidence', 'Recompute digests in this browser'],
  ['buyer', '/buyer'],
  ['buyer-draft', '/buyer/drafts/new'],
  ['supplier', '/supplier'],
  ['supplier-vault', '/supplier/vault'],
  ['demo-evaluation', '/demo', null, null, 'Deterministic evaluation'],
  ['wallet', '/wallet'],
]
const viewports = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } }
const only = process.env.ONLY?.split(',')

await mkdir(out, { recursive: true })
const browser = await chromium.launch()
for (const [vpName, viewport] of Object.entries(viewports)) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  for (const [name, path, tab, button, step] of pages) {
    if (only && !only.includes(name)) continue
    await page.goto(base + path, { waitUntil: 'networkidle' })
    if (tab) await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
    if (button) await page.getByRole('button', { name: button }).click()
    if (step) await page.getByRole('button', { name: new RegExp(step) }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${name}-${vpName}.png`, fullPage: true })
    console.log(`${out}/${name}-${vpName}.png`)
  }
  await context.close()
}
await browser.close()
