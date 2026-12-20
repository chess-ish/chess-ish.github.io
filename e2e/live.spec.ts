import { legalMoves } from '@chess-ish/engine';
import type { GameState } from '@chess-ish/engine';
import { devices } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { expect, move, play, showsPosition, test } from './helpers.ts';

const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
const MOVES = 12;

test('two temporary accounts: register, log in, befriend, play, statistics, bot', async ({ browser, watch }, { project }) => {
  test.skip(!SUPABASE_SECRET_KEY || project.name !== 'chromium', 'Run node scripts/setup-hosted.mjs live');
  test.setTimeout(300_000);
  const admin = createClient(SUPABASE_URL!, SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const password = randomBytes(16).toString('hex');
  const names = [0, 1].map(() => `check_${randomBytes(6).toString('hex')}`);
  const ids = async (): Promise<string[]> => {
    const { data, error } = await admin.from('profiles').select('id').in('username', names);
    if (error) throw error;
    return data.map((p) => p.id as string);
  };
  // One player on a computer, the other on a phone.
  const windows = [await browser.newContext(), await browser.newContext(devices['Pixel 7'])];

  try {
    const pages = await Promise.all(windows.map((w) => w.newPage()));
    pages.forEach(watch);
    const [one, two] = pages as [Page, Page];

    await Promise.all(pages.map(async (page, i) => {
      await page.goto('/#/register');
      await page.getByLabel('Username').fill(names[i]!);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Create account' }).click();
      await page.getByLabel('I have saved these codes').check();
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByRole('heading', { name: names[i]! })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: names[i]! })).toBeVisible();
    }));

    await one.getByRole('button', { name: 'Log out', exact: true }).click();
    await one.getByLabel('Username').fill(names[0]!);
    await one.getByLabel('Password', { exact: true }).fill(password);
    await one.getByRole('button', { name: 'Log in' }).click();
    await expect(one.getByRole('heading', { name: names[0]! })).toBeVisible();

    await Promise.all(pages.map((page) => page.goto('/#/friends')));
    await one.getByLabel('Username').fill(names[1]!);
    await one.getByRole('button', { name: 'Search' }).click();
    await one.getByRole('button', { name: `Add ${names[1]} as a friend` }).click();
    await two.getByRole('button', { name: `Accept ${names[0]}'s friend request` }).click();
    await expect(one.getByRole('list', { name: 'Friends' }).getByText('Online')).toBeVisible();
    await one.getByRole('button', { name: `Invite ${names[1]} to a game` }).click();
    await two.getByRole('button', { name: `Accept ${names[0]}'s invitation` }).click();
    for (const page of pages) await expect(page).toHaveURL(/#\/game\//);

    const game = one.url().split('/').at(-1)!;
    const read = async () => {
      const { data, error } = await admin.from('games').select('seat_a, state').eq('id', game).single();
      if (error) throw error;
      return { a: data.seat_a as string, state: data.state as GameState };
    };
    const { data: first } = await admin.from('profiles').select('id').eq('username', names[0]!).single();
    const { a } = await read();
    const seats = a === first!.id ? { A: one, B: two } : { A: two, B: one };
    const delays: number[] = [];
    // Past the first exchanges of sides and the first disabled piece.
    for (let i = 1; i <= MOVES; i++) {
      const before = (await read()).state;
      if (before.outcome) break;
      const moves = legalMoves(before).filter((m) => !m.promotion);
      await showsPosition(seats[before.turn], before);
      const started = Date.now();
      await move(seats[before.turn], moves[(i * 7) % moves.length]!);
      await expect.poll(async () => (await read()).state.ply).toBe(before.ply + 1);
      const { state } = await read();
      // The regular check comes every ten seconds, so this arrives live.
      await showsPosition(seats[state.turn], state, 5_000);
      delays.push(Date.now() - started);
      await showsPosition(seats[before.turn], state, 5_000);
    }
    console.log(`Until the opponent saw a move, at most: ${delays.toSorted((x, y) => x - y).join(', ')} ms`);
    if (!(await read()).state.outcome) {
      await one.getByRole('button', { name: 'Resign' }).click();
      await one.getByRole('button', { name: 'Resign' }).click();
      await expect(two.getByText(`${names[1]} wins. Resignation.`)).toBeVisible();
    }
    await two.goto('/#/profile');
    await expect(two.getByRole('link', { name: `Watch the game against ${names[0]}` })).toHaveCount(1);

    await one.goto('/#/play/bot');
    await one.getByRole('radio', { name: /Easy/ }).check();
    await one.getByRole('button', { name: 'Start game' }).click();
    await play(one, 'a2a3');
    await expect(one.getByText(/to move \(white\)/)).toBeVisible();
    await one.getByRole('button', { name: 'Resign' }).click();
    await one.getByRole('button', { name: 'Resign' }).click();
    await expect(one.getByText('Saved in your bot statistics.')).toBeVisible();
  } finally {
    await Promise.all(windows.map((w) => w.close()));
    // Nothing of this check may stay on the real server.
    const players = await ids();
    for (const id of players) {
      await admin.from('games').delete().or(`seat_a.eq.${id},seat_b.eq.${id}`);
      await admin.auth.admin.deleteUser(id);
    }
    expect(await ids(), 'The temporary accounts were not deleted').toEqual([]);
    console.log(`Deleted ${players.length} temporary accounts`);
  }
});
