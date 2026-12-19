import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { admin, newPlayer, visitor } from './local.ts';
import type { Player } from './local.ts';

/** Who may see and change what, tested through the same API the browser uses. */
let alice: Player;
let bob: Player;
let carol: Player;
let game: string;

const DENIED = '42501';
const count = async (who: SupabaseClient, table: string): Promise<number | string> => {
  const { data, error } = await who.from(table).select('*');
  return error ? error.code : data.length;
};
async function must<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

beforeAll(async () => {
  [alice, bob, carol] = await Promise.all([newPlayer(), newPlayer(), newPlayer()]);
  const [low, high] = [alice.id, bob.id].toSorted();
  await must(admin.from('friendships').insert({ user_low: low, user_high: high }));
  const created = await must(admin.from('games').insert({
    mode: 'random', rated: true, seat_a: alice.id, seat_b: bob.id,
    seat_a_name: alice.name, seat_b_name: bob.name, state: {}, engine_version: 'test',
    initial_ms: 1, increment_ms: 0, seat_a_ms: 1, seat_b_ms: 1,
  }).select('id').single());
  game = created!.id as string;
  await must(admin.from('game_moves').insert({
    game_id: game, ply: 1, client_move_id: crypto.randomUUID(), move: {}, events: [], notation: 'e4', spent_ms: 1,
  }));
  await must(admin.from('friend_requests').insert({ from_user: alice.id, to_user: carol.id }));
  await must(admin.from('game_invitations').insert({ from_user: alice.id, to_user: bob.id }));
  await must(admin.from('matchmaking_queue').insert({ user_id: alice.id, rating: 1200 }));
  await must(admin.from('bot_games').insert({
    id: crypto.randomUUID(), user_id: alice.id, level: 'easy', user_seat: 'a', result: 'seat_a',
    reason: 'checkmate', record: {}, ply: 1, duration_ms: 1,
  }));
});

describe('reading', () => {
  it.each([
    ['games', 1, 1, 0], ['game_moves', 1, 1, 0], ['friendships', 1, 1, 0], ['friend_requests', 1, 0, 1],
    ['game_invitations', 1, 1, 0], ['matchmaking_queue', 1, 0, 0], ['bot_games', 1, 0, 0],
    ['user_settings', 1, 1, 1], ['user_activity', 2, 2, 1],
  ] as const)('%s: alice %i, bob %i, carol %i', async (table, a, b, c) => {
    expect([await count(alice.client, table), await count(bob.client, table), await count(carol.client, table)])
      .toEqual([a, b, c]);
  });
  it('visitors without an account see nothing', async () => {
    for (const table of ['profiles', 'games', 'game_moves', 'friendships', 'user_activity', 'player_stats', 'bot_games']) {
      expect(await count(visitor(), table), table).toBe(DENIED);
    }
  });
});

describe('writing', () => {
  const codeOf = async (query: PromiseLike<{ error: { code: string } | null }>) => (await query).error?.code;
  it('nobody can forge games, moves, friendships, results or activity', async () => {
    const c = alice.client;
    expect(await codeOf(c.from('games').update({ state: { hacked: true } }).eq('id', game))).toBe(DENIED);
    expect(await codeOf(c.from('games').delete().eq('id', game))).toBe(DENIED);
    expect(await codeOf(c.from('game_moves').insert({ game_id: game, ply: 2 }))).toBe(DENIED);
    expect(await codeOf(c.from('friendships').insert({ user_low: alice.id, user_high: carol.id }))).toBe(DENIED);
    expect(await codeOf(c.from('friend_requests').update({ status: 'accepted' }).eq('from_user', alice.id))).toBe(DENIED);
    expect(await codeOf(c.from('player_stats').insert({ user_id: alice.id, mode: 'random', wins: 99 }))).toBe(DENIED);
    expect(await codeOf(c.from('bot_games').insert({ user_id: alice.id }))).toBe(DENIED);
    expect(await codeOf(c.from('matchmaking_queue').update({ rating: 100 }).eq('user_id', alice.id))).toBe(DENIED);
  });
  it('a player can change their own figure, but not rating or name', async () => {
    const own = alice.client.from('profiles');
    expect(await codeOf(own.update({ avatar: 'rook' }).eq('id', alice.id))).toBeUndefined();
    expect(await codeOf(own.update({ rating: 3000 }).eq('id', alice.id))).toBe(DENIED);
    expect(await codeOf(own.update({ username: 'stolen' }).eq('id', alice.id))).toBe(DENIED);
    await own.update({ avatar: 'king' }).eq('id', bob.id);
    const { data } = await own.select('id, avatar').in('id', [alice.id, bob.id]);
    expect(new Map(data!.map((p) => [p.id, p.avatar]))).toEqual(new Map([[alice.id, 'rook'], [bob.id, 'pawn']]));
  });
  it('a player can save their own settings only', async () => {
    const settings = alice.client.from('user_settings');
    expect(await codeOf(settings.update({ settings: { sound: true } }).eq('user_id', alice.id))).toBeUndefined();
    await settings.update({ settings: { hacked: true } }).eq('user_id', bob.id);
    const { data } = await bob.client.from('user_settings').select('settings').single();
    expect(data!.settings).toEqual({});
  });
  it('figures outside the list are refused', async () => {
    expect(await codeOf(alice.client.from('profiles').update({ avatar: '<script>' }).eq('id', alice.id))).toBe('23514');
  });
});

describe('realtime', () => {
  async function join(who: Player, topic: string): Promise<string> {
    await who.client.realtime.setAuth();
    const channel = who.client.channel(topic, { config: { private: true } });
    const status = await new Promise<string>((resolve) => {
      channel.subscribe((s) => { if (s !== 'CLOSED') resolve(s); });
    });
    await who.client.removeChannel(channel);
    return status;
  }
  it('players can join their game and their own topic', async () => {
    expect(await join(alice, `game:${game}`)).toBe('SUBSCRIBED');
    expect(await join(bob, `user:${bob.id}`)).toBe('SUBSCRIBED');
  });
  it('others cannot', async () => {
    expect(await join(carol, `game:${game}`)).toBe('CHANNEL_ERROR');
    expect(await join(carol, `user:${alice.id}`)).toBe('CHANNEL_ERROR');
  });
  it('a message sent by a player reaches nobody', async () => {
    await Promise.all([alice.client.realtime.setAuth(), bob.client.realtime.setAuth()]);
    const topic = `game:${game}`;
    const received: unknown[] = [];
    const listen = bob.client.channel(topic, { config: { private: true } })
      .on('broadcast', { event: '*' }, (m) => { received.push(m.payload); });
    const speak = alice.client.channel(topic, { config: { private: true } });
    await Promise.all([listen, speak].map((c) => new Promise<void>((resolve) => {
      c.subscribe((s) => { if (s === 'SUBSCRIBED') resolve(); });
    })));
    await speak.send({ type: 'broadcast', event: 'move', payload: { forged: true } });
    // A genuine server message sent afterwards marks the moment by which the forged one would have come.
    const arrived = new Promise<void>((resolve) => {
      listen.on('broadcast', { event: 'genuine' }, () => resolve());
    });
    await admin.channel(topic, { config: { private: true } }).httpSend('genuine', { ok: true });
    await arrived;
    expect(received.filter((p) => (p as { forged?: boolean }).forged)).toEqual([]);
    await Promise.all([alice.client.removeAllChannels(), bob.client.removeAllChannels()]);
  });
});
