import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests against the production build: `npm run build && npm run test:e2e`.
 * Run `npx playwright install chromium` once, or point PLAYWRIGHT_CHROMIUM at an existing Chrome/Chromium.
 */
const PORT = 4179;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 3,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    actionTimeout: 8_000,
    viewport: { width: 1366, height: 768 },
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined },
  },
  webServer: {
    command: `npm run preview -- --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
