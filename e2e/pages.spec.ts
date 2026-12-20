import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers.ts';

const PUBLIC = ['/', '/play/bot', '/play/local', '/play/online', '/friends', '/tutorial', '/tutorial/chess',
  '/settings', '/login', '/register', '/recover', '/nowhere'];
const SIGNED_IN = ['/', '/play/online', '/friends', '/profile', '/account', '/play/bot'];
const SIZES = [[320, 568], [375, 812], [812, 375], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]] as const;

async function check(page: Page, paths: readonly string[], isMobile: boolean): Promise<void> {
  for (const path of paths) {
    await page.goto(`/#${path}`);
    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(page.locator('main [role=status]').filter({ hasText: 'Loading' })).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect.soft(violations.map((v) => `${v.id}: ${v.nodes[0]!.html}`), path).toEqual([]);
    for (const [width, height] of isMobile ? [] : SIZES) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(overflow, `${path} at ${width}x${height}`).toBeLessThanOrEqual(0);
    }
    if (isMobile) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(overflow, path).toBeLessThanOrEqual(0);
    }
  }
}

test.describe('pages are accessible and fit every size', () => {
  // Entrances are over at once, so that nothing is judged half way.
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('without an account', ({ page, isMobile }) => check(page, PUBLIC, isMobile));
  test('with an account', async ({ enter, isMobile }) => {
    const { page } = await enter();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await check(page, SIGNED_IN, isMobile);
  });
});

test('the built page allows no foreign scripts', async ({ browser }) => {
  // Not watched, because the refusal is reported as a problem.
  const page = await browser.newPage();
  await page.goto('/');
  const policy = await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content');
  expect(policy).toContain("script-src 'self'");
  const ran = await page.evaluate(async () => {
    const script = document.createElement('script');
    script.textContent = 'window.foreign = true';
    document.head.append(script);
    return 'foreign' in window;
  }).catch(() => false);
  expect(ran).toBe(false);
  await page.close();
});
