import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run against a running backend that serves the built frontend
 * (see README → Testing). Use a dedicated test database and test admin account.
 *   E2E_BASE_URL (default http://localhost:4000), E2E_EMAIL, E2E_PASSWORD
 *   CHROME_PATH (optional) — use an installed Chrome instead of Playwright's browser.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:4000',
    screenshot: 'only-on-failure',
    viewport: { width: 1366, height: 900 },
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
});
