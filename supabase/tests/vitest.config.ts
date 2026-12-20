import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { root: import.meta.dirname, include: ['*.test.ts'], globalSetup: ['warm-up.ts'],
    // All files share one matchmaking queue.
    fileParallelism: false, testTimeout: 20_000, hookTimeout: 30_000 },
});
