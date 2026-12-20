import { legalMoves } from '@chess-ish/engine';
import type { GameState } from '@chess-ish/engine';
import type { Page } from '@playwright/test';
import { admin } from '../supabase/tests/local.ts';
import { expect, move, showsPosition, test } from './helpers.ts';
import type { Enter, Seat } from './helpers.ts';

interface Match {
  readonly id: string;
  readonly seats: Readonly<Record<'A' | 'B', Seat>>;
}

const stateOf = async (id: string): Promise<GameState> => {
  const { data, error } = await admin.from('games').select('state').eq('id', id).single();
  if (error) throw error;
  return data.state as GameState;
};

/** The move list as both players should see it: number, first seat, second seat. */
async function expectedList(id: string): Promise<string[][]> {
  const { data, error } = await admin.from('game_moves').select('notation').eq('game_id', id).order('ply');
  if (error) throw error;
  const rows: string[][] = [];
  data.forEach(({ notation }, i) => (i % 2 ? rows.at(-1)!.push(notation as string) : rows.push([notation as string])));
  return rows;
}
const list = (page: Page): Promise<string[][]> =>
  page.getByRole('table').locator('tbody tr').evaluateAll((rows) => rows.map((row) =>
    // Without the labels "turn" and "disable" behind a move.
    [...row.querySelectorAll('td')].map((cell) => cell.firstChild?.textContent ?? '').filter(Boolean)));

async function seated(id: string, one: Seat, two: Seat): Promise<Match> {
  const { data } = await admin.from('games').select('seat_a').eq('id', id).single();
  return { id, seats: data!.seat_a === one.id ? { A: one, B: two } : { A: two, B: one } };
}

/** Two friends in a game, without clicking through the invitation. */
async function match(enter: Enter): Promise<Match> {
  const [one, two] = await Promise.all([enter(), enter()]);
  const sent = await one.client.rpc('send_invitation', { p_username: two.name });
  const { data: id } = await two.client.rpc('respond_invitation', { p_invitation: sent.data, p_accept: true });
  await Promise.all([one, two].map((p) => p.page.goto(`/#/game/${id}`)));
  return seated(id as string, one, two);
}

/** Makes a legal move in the window of the player whose turn it is. */
async function step({ id, seats }: Match, choose: number): Promise<void> {
  const state = await stateOf(id);
  const moves = legalMoves(state).filter((m) => !m.promotion);
  // Moves of the Sentinel come first, so that pieces are really frozen.
  const sentinel = moves.filter((m) => state.board[m.from] === 'sentinel');
  const options = choose % 3 === 0 && sentinel.length > 0 ? sentinel : moves;
  const { page } = seats[state.turn];
  await showsPosition(page, state);
  await move(page, options[(choose * 7) % options.length]!);
  await expect.poll(async () => (await stateOf(id)).ply).toBe(state.ply + 1);
}

test('a long game looks the same to both players and to the server', async ({ enter }) => {
  test.setTimeout(150_000);
  const game = await match(enter);
  for (let i = 1; i <= 22 && !(await stateOf(game.id)).outcome; i++) {
    await step(game, i);
    const state = await stateOf(game.id);
    // Far quicker than the regular check every ten seconds, so moves really arrive live.
    await Promise.all([showsPosition(game.seats.A.page, state, 5_000), showsPosition(game.seats.B.page, state, 5_000)]);
    const moves = await expectedList(game.id);
    await Promise.all([game.seats.A, game.seats.B].map(({ page }) => expect.poll(() => list(page)).toEqual(moves)));
  }
  const { A, B } = game.seats;
  if (!(await stateOf(game.id)).outcome) {
    await A.page.getByRole('button', { name: 'Resign' }).click();
    await A.page.getByRole('button', { name: 'Resign' }).click();
    await expect(B.page.getByText(`${B.name} wins. Resignation.`)).toBeVisible();
  }
  await expect(A.page.getByRole('link', { name: 'Play again' })).toBeVisible();
  await expect(B.page.getByRole('link', { name: 'Play again' })).toBeVisible();

  // The finished game can be watched again, from the profile.
  await B.page.goto('/#/profile');
  await B.page.getByRole('link', { name: `Watch the game against ${A.name}` }).click();
  await B.page.getByRole('slider').fill('1000');
  const { board } = await stateOf(game.id);
  await expect(B.page.locator('[data-figure]')).toHaveCount(board.filter(Boolean).length);
});

test('a player who loses the connection or reloads catches up', async ({ enter }) => {
  const game = await match(enter);
  await step(game, 1);
  await step(game, 2);
  const { A, B } = game.seats;

  await B.page.context().setOffline(true);
  await expect(B.page.getByText('Connection lost. Reconnecting…')).toBeVisible({ timeout: 30_000 });
  await step(game, 4);
  await B.page.context().setOffline(false);
  await showsPosition(B.page, await stateOf(game.id));
  await expect(B.page.getByText('Connection lost. Reconnecting…')).toBeHidden();

  // A move made without a connection arrives later, and only once.
  await B.page.context().setOffline(true);
  const before = await stateOf(game.id);
  const own = legalMoves(before).find((m) => before.board[m.from] !== 'sentinel' && !m.promotion)!;
  await move(B.page, own);
  await B.page.context().setOffline(false);
  await expect.poll(async () => (await stateOf(game.id)).ply, { timeout: 30_000 }).toBe(before.ply + 1);

  await A.page.reload();
  await B.page.reload();
  const state = await stateOf(game.id);
  expect(state.ply).toBe(before.ply + 1);
  await Promise.all([showsPosition(A.page, state), showsPosition(B.page, state)]);
  await step(game, 5);
});

test('offer, decline and accept a draw', async ({ enter }) => {
  const game = await match(enter);
  await step(game, 1);
  await step(game, 2);
  const { A, B } = game.seats;
  await A.page.getByRole('button', { name: 'Offer draw' }).click();
  await B.page.getByRole('button', { name: 'Decline' }).click();
  await B.page.getByRole('button', { name: 'Offer draw' }).click();
  await A.page.getByRole('button', { name: 'Accept' }).click();
  for (const { page } of [A, B]) await expect(page.getByText(/^Draw\b/)).toBeVisible();
});

test('an opponent who left can be beaten by claiming the win', async ({ enter }) => {
  const game = await match(enter);
  await step(game, 1);
  await step(game, 2);
  const { A, B } = game.seats;
  await B.page.close();
  // Instead of waiting for 90 seconds.
  await admin.from('games').update({ seat_b_seen: new Date(Date.now() - 100_000).toISOString() }).eq('id', game.id);
  await A.page.getByRole('button', { name: 'Claim the win' }).click({ timeout: 30_000 });
  await expect(A.page.getByText(new RegExp(`^${A.name} wins`))).toBeVisible();
});

test('two waiting players are brought together', async ({ enter }, { project }) => {
  // Far apart, so that browsers tested at the same time do not meet each other.
  const rating = 300 + 750 * ['chromium', 'firefox', 'webkit', 'android', 'iphone'].indexOf(project.name);
  const players = await Promise.all([enter(), enter()]);
  for (const { id, page } of players) {
    await admin.from('profiles').update({ rating }).eq('id', id);
    await page.goto('/#/play/online');
    await page.getByRole('button', { name: 'Find an opponent' }).click();
  }
  for (const { page } of players) await expect(page).toHaveURL(/#\/game\//);
  const ids = players.map(({ page }) => page.url().split('/').at(-1));
  expect(ids[0]).toBe(ids[1]);
  await step(await seated(ids[0]!, players[0]!, players[1]!), 1);
});

test('friends: search, request, accept, invite and play', async ({ enter }) => {
  const [one, two] = await Promise.all([enter('/friends'), enter('/friends')]);
  await one.page.getByLabel('Username').fill(two.name);
  await one.page.getByRole('button', { name: 'Search' }).click();
  await one.page.getByRole('button', { name: `Add ${two.name} as a friend` }).click();
  await two.page.getByRole('button', { name: `Accept ${one.name}'s friend request` }).click();
  await expect(one.page.getByRole('list', { name: 'Friends' }).getByText('Online')).toBeVisible();
  await one.page.getByRole('button', { name: `Invite ${two.name} to a game` }).click();
  await two.page.getByRole('button', { name: `Accept ${one.name}'s invitation` }).click();
  for (const { page } of [one, two]) await expect(page).toHaveURL(/#\/game\//);
  await step(await seated(one.page.url().split('/').at(-1)!, one, two), 1);
});
