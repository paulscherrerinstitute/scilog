import { defineConfig, devices } from '@playwright/test';
import liveConfig from './e2e/live-config.json';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.live.spec.ts',
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  outputDir: 'test-results/live',
  use: {
    baseURL: process.env.SCILOG_FRONTEND_URL ?? liveConfig.frontendBaseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium-live', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox-live', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit-live', use: { ...devices['Desktop Safari'] } },
  ],
});
