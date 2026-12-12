import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { browserName: 'chromium', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    { name: 'narrow', use: { browserName: 'chromium', viewport: { width: 320, height: 740 } } },
  ],
  webServer: [
    { command: 'pnpm start:api', url: 'http://127.0.0.1:4000/api/health', reuseExistingServer: false, timeout: 60000 },
    { command: 'pnpm --filter @tendershield/web preview', url: 'http://127.0.0.1:5173', reuseExistingServer: false, timeout: 60000 },
  ],
})
