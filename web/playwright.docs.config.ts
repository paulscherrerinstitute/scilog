import { defineConfig, devices } from '@playwright/test';
import config from './e2e/docs-config.json';

export default defineConfig({
  testDir: './e2e/docs',
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  outputDir: 'test-results/docs',
  use: {
    baseURL: config.frontendBaseURL,
    actionTimeout: 15_000,
    locale: 'en-GB',
    timezoneId: 'Europe/Zurich',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      grep: /desktop documentation/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
    {
      name: 'iphone-17',
      grep: /iPhone 17 documentation/,
      use: { ...devices['iPhone 17'], browserName: 'webkit' },
    },
  ],
});
