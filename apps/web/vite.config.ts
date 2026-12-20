import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Lets the built page run scripts only from its own address, and talk only to
 * its own backend. GitHub Pages cannot send this as a header.
 */
function contentSecurityPolicy(backend: string | undefined): string {
  const servers = backend ? [new URL(backend).origin, new URL(backend).origin.replace(/^http/, 'ws')] : [];
  return [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self' data:",
    `connect-src ${["'self'", ...servers].join(' ')}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'none'",
  ].join('; ');
}

export default defineConfig(({ mode }) => ({
  // Relative paths work under any GitHub Pages repository name.
  base: './',
  plugins: [react(), {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: contentSecurityPolicy(loadEnv(mode, import.meta.dirname).VITE_SUPABASE_URL),
      },
      injectTo: 'head-prepend' as const,
    }],
  }],
  server: { port: 5173, strictPort: true },
  // One file on purpose: compressed it is 195 kB, and a slow phone shows the menu after 1.5 seconds.
  build: { chunkSizeWarningLimit: 700 },
  test: {
    environment: 'jsdom',
    // Tests never contact a real server, whatever .env.local says.
    env: { VITE_SUPABASE_URL: 'http://supabase.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'test-key' },
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
  },
}));
