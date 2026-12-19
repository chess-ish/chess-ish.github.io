import { createGame, parseSquare } from '@chess-ish/engine';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { admin, newPlayer, visitor } from './local.ts';
import type { Player } from './local.ts';

interface Game {
  id: string; mode: string; seat: 'A' | 'B'; opponent: string | null; level: string | null;
  result: string; reason: string; ply: number; durationMs: number; endedAt: string; delta: number | null;
}
interface Profile {
  id: string; username: string; rating: number; ratedGames: number;
  stats: { mode: string; wins: number; losses: number; draws: number; durationMs: number }[];
}

async function rpc<T>(who: Player, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await who.client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const history = (p: Player, after?: Game) =>
  rpc<Game[]>(p, 'get_history', after && { p_before: after.endedAt, p_before_id: after.id });
const two = () => Promise.all([newPlayer(), newPlayer()]);

/** A running game in which some moves have been made. */
async function startGame(a: Player, b: Player, mode: 'random' | 'friend', ply: number): Promise<string> {
  const { data, error } = await admin.from('games').insert({
    mode, rated: mode === 'random', seat_a: a.id, seat_b: b.id, seat_a_name: a.name, seat_b_name: b.name,
    state: { ...createGame({ sentinelSquare: parseSquare('d4') }), ply }, ply, engine_version: '1',
    initial_ms: 600_000, increment_ms: 0, seat_a_ms: 600_000, seat_b_ms: 600_000,
    created_at: new Date(Date.now() - 90_000).toISOString(),
  }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
const botGame = (p: Player, i: number, at: string) => ({
  id: randomUUID(), user_id: p.id, level: 'hard', user_seat: 'b', result: ['seat_a', 'seat_b', 'draw'][i % 3],
  reason: 'checkmate', record: {}, ply: i, duration_ms: 1000 * i, created_at: at,
});

it('lists finished online games from each player\'s side', async () => {
  const [a, b] = await two();
  const game = await startGame(a, b, 'random', 6);
  expect(await history(a)).toEqual([]);
  await rpc(b, 'resign_game', { p_game: game });
  const [won] = await history(a);
  const [lost] = await history(b);
  expect(won).toMatchObject({ id: game, mode: 'random', seat: 'A', opponent: b.name, level: null, result: 'win', reason: 'resignation', ply: 6 });
  expect(lost).toMatchObject({ id: game, seat: 'B', opponent: a.name, result: 'loss' });
  expect(won!.durationMs).toBeGreaterThanOrEqual(90_000);
  expect(won!.durationMs).toBeLessThan(120_000);
  expect(won!.delta).toBeGreaterThan(0);
  expect(lost!.delta).toBe(-won!.delta!);
});

it('leaves out games that were called off, and games of others', async () => {
  const [[a, b], c] = await Promise.all([two(), newPlayer()]);
  await rpc(a, 'resign_game', { p_game: await startGame(a, b, 'friend', 1) });
  expect(await history(a)).toEqual([]);
  await rpc(a, 'resign_game', { p_game: await startGame(a, b, 'friend', 2) });
  expect(await history(a)).toHaveLength(1);
  expect(await history(c)).toEqual([]);
});

it('gives every game exactly once, page by page, even when several ended together', async () => {
  const [a, b] = await two();
  const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, Math.floor(i / 7))).toISOString();
  const games = Array.from({ length: 45 }, (_, i) => botGame(a, i, at(i)));
  expect((await admin.from('bot_games').insert([...games, botGame(b, 1, at(1))])).error).toBeNull();
  const pages = [await history(a)];
  while (pages.at(-1)!.length) pages.push(await history(a, pages.at(-1)!.at(-1)));
  expect(pages.map((p) => p.length)).toEqual([20, 20, 5, 0]);
  const all = pages.flat();
  expect(all.map((g) => g.id).toSorted()).toEqual(games.map((g) => g.id).toSorted());
  expect(all.map((g) => Date.parse(g.endedAt))).toEqual(all.map((g) => Date.parse(g.endedAt)).toSorted((x, y) => y - x));
  for (const g of all) {
    expect(g).toMatchObject({ mode: 'bot', seat: 'B', level: 'hard', opponent: null, delta: null, durationMs: g.ply * 1000, result: ['loss', 'win', 'draw'][g.ply % 3] });
  }
});

it('shows profiles whose statistics match the recorded games', async () => {
  const [a, b] = await two();
  await rpc(b, 'resign_game', { p_game: await startGame(a, b, 'random', 4) });
  await rpc(b, 'resign_game', { p_game: await startGame(a, b, 'friend', 4) });
  await rpc(a, 'resign_game', { p_game: await startGame(a, b, 'friend', 4) });
  const own = await rpc<Profile>(a, 'get_profile');
  const games = await history(a);
  expect(own).toMatchObject({ id: a.id, username: a.name, ratedGames: 1 });
  expect(own.stats.map((s) => s.mode)).toEqual(['friend', 'random']);
  for (const s of own.stats) {
    const of = (result: string) => games.filter((g) => g.mode === s.mode && g.result === result).length;
    expect([s.wins, s.losses, s.draws]).toEqual([of('win'), of('loss'), of('draw')]);
    expect(s.durationMs).toBe(games.filter((g) => g.mode === s.mode).reduce((sum, g) => sum + g.durationMs, 0));
  }
  expect(await rpc(b, 'get_profile', { p_username: ` ${a.name.toUpperCase()} ` })).toEqual(own);
  expect(await rpc(b, 'get_profile', { p_username: 'nobody_at_all' })).toBeNull();
  expect((await rpc<Profile>(await newPlayer(), 'get_profile')).stats).toEqual([]);
});

it('needs an account', async () => {
  for (const name of ['get_history', 'get_profile']) expect((await visitor().rpc(name)).error?.code, name).toBe('42501');
});
