import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e-live',
  outputDir: process.env.BLOCKCERT_PLAYWRIGHT_OUTPUT_DIR || './node_modules/.cache/playwright-live-results',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  timeout: 45_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: 'http://127.0.0.1:4174',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    ...devices['Desktop Chrome'],
  },
  workers: 1,
});
