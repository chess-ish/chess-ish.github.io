import { defineConfig, devices } from '@playwright/test';

/**
 * Plays the built app in real browsers against the local backend:
 *   npm run backend:start && npm run test:e2e
 */
export default defineConfig({
  testDir: 'e2e',
  // Only for the published site, see playwright.live.config.ts.
  testIgnore: 'live.spec.ts',
  outputDir: 'node_modules/.cache/e2e',
  fullyParallel: true,
  // Every test opens up to two browser windows.
  workers: 4,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
    { name: 'android', use: devices['Pixel 7'] },
    { name: 'iphone', use: devices['iPhone 15'] },
  ],
  webServer: {
    command: 'npm run build && npm run preview --workspace @chess-ish/web -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
  },
});
