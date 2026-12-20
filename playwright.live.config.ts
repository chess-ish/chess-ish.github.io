import { defineConfig } from '@playwright/test';
import local from './playwright.config.ts';

const { webServer: _, ...shared } = local;

/**
 * Checks the published site:
 *   npm run test:live                    what works without an account
 *   node scripts/setup-hosted.mjs live   accounts and online play
 */
export default defineConfig({
  ...shared,
  testIgnore: [],
  testMatch: ['live.spec.ts', 'offline.spec.ts', 'pages.spec.ts'],
  // These two prepare their players in the local database.
  grepInvert: /saved and listed|with an account/,
  use: { baseURL: process.env.LIVE_URL ?? 'https://chess-ish.github.io' },
});
