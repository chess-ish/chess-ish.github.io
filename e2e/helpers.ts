import { test as base, expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { parseSquare, squareName } from '@chess-ish/engine';
import type { GameState, Move } from '@chess-ish/engine';
import { execFileSync } from 'node:child_process';
import { boardMarks, squareLabel } from '../apps/web/src/game/board/boardView.ts';
import type { Player } from '../supabase/tests/local.ts';

export { expect };

/** All browsers here share one address, so the limits per address have to be cleared. */
export function forgetAttempts(): void {
  execFileSync('docker', ['exec', 'supabase_db_chess-ish', 'psql', '-q', '-U', 'postgres', '-c',
    'delete from private.rate_limits']);
}

export interface Seat extends Player { readonly page: Page }
/** Opens a window of its own for a new player who is already logged in. */
export type Enter = (path?: string) => Promise<Seat>;

/** A script error or a blocked resource on any page fails the test. */
export const test = base.extend<{ watch: (page: Page) => void; enter: Enter }>({
  watch: [async ({ page }, provide) => {
    const problems: string[] = [];
    const watch = (p: Page): void => {
      p.on('pageerror', (e) => problems.push(e.message));
      p.on('console', (m) => {
        if (/content security policy/i.test(m.text())) problems.push(m.text());
      });
    };
    watch(page);
    await provide(watch);
    expect(problems).toEqual([]);
  }, { auto: true }],

  enter: async ({ browser, watch }, provide) => {
    const windows: BrowserContext[] = [];
    await provide(async (path = '/') => {
      // Only loaded when needed, because it requires the local backend.
      const { newPlayer } = await import('../supabase/tests/local.ts');
      const player = await newPlayer();
      const { data } = await player.client.auth.getSession();
      const context = await browser.newContext();
      windows.push(context);
      await context.addInitScript(([key, value]) => {
        if (!localStorage.getItem('e2e')) {
          localStorage.setItem('e2e', 'signed in');
          localStorage.setItem(key!, value!);
        }
      }, ['chess-ish.session', JSON.stringify(data.session)]);
      const page = await context.newPage();
      watch(page);
      await page.goto(`/#${path}`);
      return { ...player, page };
    });
    // Windows left open would slow down every later test.
    await Promise.all(windows.map((w) => w.close()));
  },
});

export const square = (page: Page, name: string) => page.locator(`button[data-square="${name}"]`);

export async function move(page: Page, { from, to }: Pick<Move, 'from' | 'to'>): Promise<void> {
  await square(page, squareName(from)).click();
  await square(page, squareName(to)).click();
}

export async function play(page: Page, moves: string): Promise<void> {
  for (const m of moves.split(' ')) {
    await move(page, { from: parseSquare(m.slice(0, 2)), to: parseSquare(m.slice(2)) });
  }
}

/** What the board tells a screen reader, square by square. */
export const labels = (page: Page): Promise<string[]> =>
  page.locator('button[data-square]').evaluateAll((all) =>
    all.map((b) => b.getAttribute('aria-label')!.replace(', legal move', '')).toSorted());

export const expectedLabels = (state: GameState): string[] => {
  const marks = boardMarks(state);
  return state.board.map((_, s) => squareLabel(state, s, marks, false)).toSorted();
};

export async function showsPosition(page: Page, state: GameState, timeout = 15_000): Promise<void> {
  await expect.poll(() => labels(page), { message: `position after ${state.ply} moves`, timeout }).toEqual(expectedLabels(state));
}
