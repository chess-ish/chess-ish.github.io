import type { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { admin, newPlayer, visitor } from './local.ts';
import type { Player } from './local.ts';

interface Entry { id: string; player: string }
interface Friends {
  friends: { id: string; username: string; avatar: string; rating: number; online: boolean }[];
  received: Entry[];
  sent: Entry[];
}

async function rpc<T = null>(who: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await who.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const list = (p: Player) => rpc<Friends>(p.client, 'get_friends');
const ask = (from: Player, to: Player) => rpc<string>(from.client, 'send_friend_request', { p_username: to.name });
const answer = (p: Player, id: string, accept: boolean) =>
  rpc(p.client, 'respond_friend_request', { p_request: id, p_accept: accept });
const players = (n: number) => Promise.all(Array.from({ length: n }, newPlayer));
async function befriend(a: Player, b: Player): Promise<void> {
  await ask(a, b);
  expect(await ask(b, a)).toBe('friends');
}
const names = async (p: Player) => (await list(p)).friends.map((f) => f.username);

describe('friend requests', () => {
  it('are seen by both, and accepting makes both friends', async () => {
    const [a, b] = await players(2) as [Player, Player];
    expect(await ask(a, b)).toBe('sent');
    expect((await list(a)).sent.map((r) => r.player)).toEqual([b.name]);
    const [request] = (await list(b)).received;
    expect(request!.player).toBe(a.name);
    expect(await names(a)).toEqual([]);
    await answer(b, request!.id, true);
    await answer(b, request!.id, true); // a repeated request is harmless
    expect(await list(a)).toMatchObject({ friends: [{ id: b.id, username: b.name, rating: 1200 }], received: [], sent: [] });
    expect(await list(b)).toMatchObject({ friends: [{ id: a.id, username: a.name }], received: [], sent: [] });
    await expect(ask(a, b)).rejects.toThrow('already_friends');
    await expect(ask(b, a)).rejects.toThrow('already_friends');
  });

  it('declining keeps them apart and stops repeated asking for a day, in that direction only', async () => {
    const [a, b] = await players(2) as [Player, Player];
    await ask(a, b);
    const id = (await list(b)).received[0]!.id;
    await answer(b, id, false);
    expect(await list(a)).toEqual({ friends: [], received: [], sent: [] });
    await expect(answer(b, id, true)).rejects.toThrow('request_gone');
    await expect(ask(a, b)).rejects.toThrow('asked_recently');
    await admin.from('friend_requests').update({ responded_at: new Date(Date.now() - 25 * 3600_000).toISOString() }).eq('id', id);
    expect(await ask(a, b)).toBe('sent');
    expect(await ask(b, a)).toBe('friends');
  });

  it('can be cancelled by the sender only', async () => {
    const [a, b] = await players(2) as [Player, Player];
    await ask(a, b);
    const id = (await list(a)).sent[0]!.id;
    await expect(rpc(b.client, 'cancel_friend_request', { p_request: id })).rejects.toThrow('request_gone');
    await rpc(a.client, 'cancel_friend_request', { p_request: id });
    expect((await list(b)).received).toEqual([]);
    await expect(answer(b, id, true)).rejects.toThrow('request_gone');
    expect(await ask(a, b)).toBe('sent');
  });

  it('cannot be answered by strangers or by the sender', async () => {
    const [a, b, c] = await players(3) as [Player, Player, Player];
    await ask(a, b);
    const id = (await list(a)).sent[0]!.id;
    await expect(answer(a, id, true)).rejects.toThrow('request_gone');
    await expect(answer(c, id, true)).rejects.toThrow('request_gone');
    expect(await names(a)).toEqual([]);
  });

  it('refuse oneself, unknown players and a second request', async () => {
    const [a, b] = await players(2) as [Player, Player];
    await expect(ask(a, a)).rejects.toThrow('cannot_befriend_yourself');
    await expect(rpc(a.client, 'send_friend_request', { p_username: 'nobody_at_all' })).rejects.toThrow('player_not_found');
    await ask(a, b);
    await expect(ask(a, b)).rejects.toThrow('already_requested');
    expect(await rpc<string>(b.client, 'send_friend_request', { p_username: ` ${a.name.toUpperCase()} ` })).toBe('friends');
  });

  it('crossing at the same moment makes exactly one friendship', async () => {
    const pairs = await Promise.all(Array.from({ length: 6 }, () => players(2) as Promise<[Player, Player]>));
    await Promise.all(pairs.map(async ([a, b]) => {
      expect((await Promise.all([ask(a, b), ask(b, a)])).toSorted()).toEqual(['friends', 'sent']);
      expect(await list(a)).toMatchObject({ friends: [{ id: b.id }], received: [], sent: [] });
      expect(await list(b)).toMatchObject({ friends: [{ id: a.id }], received: [], sent: [] });
    }));
  });

  it('are limited per hour', async () => {
    const [a, b] = await players(2) as [Player, Player];
    for (let i = 0; i < 30; i++) {
      await ask(a, b);
      await rpc(a.client, 'cancel_friend_request', { p_request: (await list(a)).sent[0]!.id });
    }
    await expect(ask(a, b)).rejects.toThrow('too_many_attempts');
  });
});

describe('friends', () => {
  it('can be removed by either side, and only that friendship ends', async () => {
    const [a, b, c] = await players(3) as [Player, Player, Player];
    await befriend(a, b);
    await befriend(a, c);
    await rpc(a.client, 'remove_friend', { p_friend: b.id });
    await rpc(a.client, 'remove_friend', { p_friend: b.id }); // harmless
    expect(await names(a)).toEqual([c.name]);
    expect(await names(b)).toEqual([]);
    expect(await names(c)).toEqual([a.name]);
    await rpc(c.client, 'remove_friend', { p_friend: a.id });
    expect(await names(a)).toEqual([]);
    expect(await ask(a, b)).toBe('sent');
  });

  it('see who is online; strangers cannot', async () => {
    const [a, b, c] = await players(3) as [Player, Player, Player];
    await befriend(a, b);
    const online = async () => (await list(a)).friends[0]!.online;
    await rpc(b.client, 'report_online');
    expect(await online()).toBe(true);
    await admin.from('user_activity').update({ last_seen: new Date(Date.now() - 101_000).toISOString() }).eq('user_id', b.id);
    expect(await online()).toBe(false);
    await rpc(b.client, 'report_online');
    expect(await online()).toBe(true);
    await rpc(b.client, 'report_offline');
    expect(await online()).toBe(false);
    const seen = async (p: Player) => (await p.client.from('user_activity').select('*').eq('user_id', b.id)).data!.length;
    expect([await seen(a), await seen(c)]).toEqual([1, 0]);
    await rpc(a.client, 'remove_friend', { p_friend: b.id });
    expect(await seen(a)).toBe(0);
  });

  it('can invite each other to a game', async () => {
    const [a, b] = await players(2) as [Player, Player];
    await befriend(a, b);
    const invitation = await rpc<string>(a.client, 'send_invitation', { p_username: b.name });
    const game = await rpc<string>(b.client, 'respond_invitation', { p_invitation: invitation, p_accept: true });
    const { players: seats } = await rpc<{ players: Record<'A' | 'B', { id: string }> }>(a.client, 'get_game', { p_game: game });
    expect([seats.A.id, seats.B.id].toSorted()).toEqual([a.id, b.id].toSorted());
  });

  it('hear about every change at once', async () => {
    const [a, b] = await players(2) as [Player, Player];
    let heard = 0;
    await b.client.realtime.setAuth();
    await new Promise<void>((ready) => {
      b.client.channel(`user:${b.id}`, { config: { private: true } })
        .on('broadcast', { event: 'lobby' }, () => { heard++; })
        .subscribe((status) => { if (status === 'SUBSCRIBED') ready(); });
    });
    const next = async (action: () => Promise<unknown>) => {
      const before = heard;
      await action();
      await expect.poll(() => heard, { timeout: 5000 }).toBeGreaterThan(before);
    };
    await next(() => ask(a, b));
    await next(async () => rpc(a.client, 'cancel_friend_request', { p_request: (await list(a)).sent[0]!.id }));
    await ask(b, a);
    await next(async () => answer(a, (await list(a)).received[0]!.id, true));
    await next(() => rpc(a.client, 'remove_friend', { p_friend: b.id }));
    await b.client.removeAllChannels();
  });
});

describe('search', () => {
  it('finds names by their beginning, without the caller', async () => {
    const tag = `s${randomBytes(4).toString('hex')}`;
    const group = await players(4) as [Player, Player, Player, Player];
    // Underscores are ordinary characters in names, not placeholders.
    const wanted = [`${tag}_me`, `${tag}_b`, `${tag}_A`, `${tag}xd`];
    await Promise.all(group.map((p, i) => admin.from('profiles').update({ username: wanted[i] }).eq('id', p.id)));
    const find = async (q: string) =>
      (await rpc<{ username: string }[]>(group[0].client, 'search_users', { p_query: q })).map((u) => u.username);
    expect(await find(`${tag}_`)).toEqual([`${tag}_A`, `${tag}_b`]);
    expect(await find(` ${tag.toUpperCase()}X`)).toEqual([`${tag}xd`]);
    for (const nothing of ['', 's', '%%', '__', `${tag}_%`, 'x'.repeat(21)]) expect(await find(nothing), nothing).toEqual([]);
    expect(await rpc(group[0].client, 'search_users', { p_query: `${tag}x` }))
      .toEqual([{ id: group[3].id, username: `${tag}xd`, avatar: 'pawn', rating: 1200 }]);
  });

  it('shows ten players at most and is limited per minute', async () => {
    const [a] = await players(1) as [Player];
    expect((await rpc<unknown[]>(a.client, 'search_users', { p_query: 't_' })).length).toBe(10);
    const results = await Promise.allSettled(Array.from({ length: 65 }, () => rpc(a.client, 'search_users', { p_query: 't_' })));
    expect(results.filter((r) => r.status === 'rejected').length).toBe(6);
  });
});

it('none of it works without an account', async () => {
  const calls: [string, Record<string, unknown>][] = [
    ['get_friends', {}], ['report_online', {}], ['report_offline', {}], ['search_users', { p_query: 'abc' }],
    ['send_friend_request', { p_username: 'abc' }], ['remove_friend', { p_friend: randomUUID() }],
    ['cancel_friend_request', { p_request: randomUUID() }], ['respond_friend_request', { p_request: randomUUID(), p_accept: true }],
  ];
  for (const [name, args] of calls) expect((await visitor().rpc(name, args)).error?.code, name).toBe('42501');
});
