import {
  createGame, findPiece, legalMoves, parseSquare, recordMove, replay, SENTINEL_START_SQUARES, squareName, validateState,
} from '@chess-ish/engine';
import type { GameEvent, GameState, Move, Piece, RecordedMove, Seat } from '@chess-ish/engine';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { admin, newPlayer, publicKey, url, visitor } from './local.ts';
import type { Player } from './local.ts';

interface Snapshot {
  id: string;
  version: number;
  status: 'active' | 'finished' | 'aborted';
  reason: string | null;
  rated: boolean;
  state: GameState;
  players: Record<Seat, { id: string; name: string; rating: number; delta: number | null }>;
  clocks: Record<Seat, number>;
  drawOfferBy: Seat | null;
  moves: { ply: number; move: Move; events: GameEvent[]; notation: string }[];
}

let one: Player;
let two: Player;
let stranger: Player;

beforeAll(async () => {
  [one, two, stranger] = await Promise.all([newPlayer(), newPlayer(), newPlayer()]);
});
beforeEach(async () => {
  await admin.from('matchmaking_queue').delete().not('user_id', 'is', null);
});

async function rpc<T>(who: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await who.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const read = (id: string, who: Player) => rpc<Snapshot>(who.client, 'get_game', { p_game: id });

/** A new friend game. Returns its players by seat. */
async function start(a?: Player, b?: Player): Promise<{ id: string; A: Player; B: Player }> {
  a ??= await newPlayer();
  b ??= await newPlayer();
  const invitation = await rpc<string>(a.client, 'send_invitation', { p_username: b.name });
  const id = await rpc<string>(b.client, 'respond_invitation', { p_invitation: invitation, p_accept: true });
  const { players } = await read(id, a);
  return players.A.id === a.id ? { id, A: a, B: b } : { id, A: b, B: a };
}

interface Answer { status: number; body: { error?: string | null; game?: Snapshot } }

async function send(who: Player | null, body: unknown): Promise<Answer> {
  const token = who ? (await who.client.auth.getSession()).data.session!.access_token : null;
  const response = await fetch(`${url}/functions/v1/game`, {
    method: 'POST',
    headers: {
      apikey: publicKey, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as Answer['body'] };
}
const named = (text: string): Move => ({ from: parseSquare(text.slice(0, 2)), to: parseSquare(text.slice(2)) });
const play = (who: Player, gameId: string, ply: number, move: Move, clientMoveId = randomUUID()) =>
  send(who, { gameId, ply, move, clientMoveId });

async function playAll(game: { id: string; A: Player; B: Player }, moves: string[]): Promise<void> {
  for (const [ply, move] of moves.entries()) {
    const { status, body } = await play(ply % 2 ? game.B : game.A, game.id, ply, named(move));
    expect([status, body.error], move).toEqual([200, null]);
  }
}
/** Sets a game's stored times, as if that much time had passed. */
const pretend = async (id: string, change: Record<string, unknown>) => {
  const { error } = await admin.from('games').update(change).eq('id', id);
  if (error) throw error;
};
const ago = (seconds: number): string => new Date(Date.now() - seconds * 1000).toISOString();

describe('starting position', () => {
  it('is the same as the engine\'s, with every Sentinel square used', async () => {
    const seen = new Set<string>();
    // New players each time, because invitations are limited per player.
    for (let round = 0; round < 4 || seen.size < 4; round++) {
      const pairs = await Promise.all(Array.from({ length: 5 }, async () =>
        start(...(await Promise.all([newPlayer(), newPlayer()])))));
      for (const { id, A } of pairs) {
        const { state } = await read(id, A);
        const square = state.board.indexOf('sentinel');
        expect(state).toEqual(createGame({ sentinelSquare: square }));
        seen.add(squareName(square));
      }
    }
    expect([...seen].toSorted()).toEqual(SENTINEL_START_SQUARES.map(squareName).toSorted());
  });
});

describe('playing', () => {
  it('a long game stays legal, identical for both players and replayable', async () => {
    const game = await start();
    let { state } = await read(game.id, game.A);
    const sentinelSquare = state.board.indexOf('sentinel');
    for (let ply = 0; ply < 32 && !state.outcome; ply++) {
      const moves = legalMoves(state);
      // Deterministic but varied choice.
      const { status, body } = await play(ply % 2 ? game.B : game.A, game.id, ply, moves[(ply * 7 + 3) % moves.length]!);
      expect(status).toBe(200);
      state = validateState(body.game!.state);
      expect(state.ply).toBe(ply + 1);
    }
    const [a, b] = [await read(game.id, game.A), await read(game.id, game.B)];
    expect(a.state).toEqual(state);
    expect(b.state).toEqual(state);
    expect(a.moves).toHaveLength(state.ply);
    expect(a.moves.flatMap((m) => m.events).some((e) => e.type === 'rotated')).toBe(true);
    const record: RecordedMove[] = a.moves.map(({ move, events }) => {
      const disabled = events.find((e) => e.type === 'disabled');
      const skipped = events.some((e) => e.type === 'disableSkipped');
      return { move, ...(disabled && { disabledPieceId: disabled.pieceId }), ...(skipped && { disabledPieceId: null }) };
    });
    expect(replay({ sentinelSquare, moves: record })).toEqual(state);
  });

  it('refuses wrong turns, illegal moves, strangers, visitors and nonsense', async () => {
    const game = await start();
    const before = await read(game.id, game.A);
    const gameId = game.id;
    expect((await play(game.B, gameId, 0, named('e7e6'))).body.error).toBe('out_of_date');
    expect((await play(game.B, gameId, 0, named('a2a3'))).body.error).toBe('out_of_date');
    expect((await play(game.A, gameId, 0, named('a2a5'))).body.error).toBe('illegal_move');
    expect((await play(game.A, gameId, 1, named('a2a3'))).body.error).toBe('out_of_date');
    expect((await play(stranger, gameId, 0, named('a2a3'))).body.error).toBe('game_not_found');
    expect((await send(null, { gameId, ply: 0, move: named('a2a3'), clientMoveId: randomUUID() })).status).toBe(401);
    for (const bad of [
      {}, { gameId }, { gameId: 'x', ply: 0, move: named('a2a3'), clientMoveId: randomUUID() },
      { gameId, ply: 0, clientMoveId: randomUUID(), move: { from: 8, to: 99 } },
      { gameId, ply: 0, clientMoveId: randomUUID(), move: { from: 8, to: 16, promotion: 'king' } },
      { gameId, ply: 0, clientMoveId: randomUUID(), move: null },
    ]) expect((await send(game.A, bad)).body.error).toBe('invalid_request');
    expect({ ...await read(gameId, game.A), clocks: null }).toEqual({ ...before, clocks: null });
  });

  it('accepts only one of two moves sent at once, and a repeated request once', async () => {
    const game = await start();
    const answers = await Promise.all(['a2a3', 'b2b3', 'c2c3', 'h2h3'].map((m) => play(game.A, game.id, 0, named(m))));
    expect(answers.map((a) => a.status).toSorted()).toEqual([200, 409, 409, 409]);
    const id = randomUUID();
    const repeated = await Promise.all([1, 2, 3].map(() => play(game.B, game.id, 1, named('a7a6'), id)));
    expect(repeated.map((a) => [a.status, a.body.error])).toEqual([[200, null], [200, null], [200, null]]);
    const { state, moves } = await read(game.id, game.A);
    expect([state.ply, moves.length]).toEqual([2, 2]);
  });

  it('keeps commit_move and private functions away from players', async () => {
    const game = await start();
    const args = {
      p_game: game.id, p_user: game.A.id, p_ply: 0, p_client_move_id: randomUUID(),
      p_move: {}, p_events: [], p_notation: '', p_state: {},
    };
    expect((await game.A.client.rpc('commit_move', args)).error?.code).toBe('42501');
    for (const fn of ['find_match', 'get_lobby', 'leave_queue']) {
      expect((await visitor().rpc(fn)).error?.code, fn).toBe('42501');
    }
    expect((await game.A.client.schema('private').rpc('sweep')).error).not.toBeNull();
  });
});

describe('endings', () => {
  it('checkmate ends the game and is final', async () => {
    const game = await start();
    await playAll(game, ['f2f3', 'e7e6', 'g2g4', 'd8h4']);
    const end = await read(game.id, game.A);
    expect(end).toMatchObject({ status: 'finished', reason: 'checkmate', state: { outcome: { winner: 'B' } } });
    expect((await play(game.A, game.id, 4, named('a2a3'))).body.error).toBe('game_over');
    for (const fn of ['resign_game', 'offer_draw', 'claim_abandoned']) {
      await expect(rpc(game.A.client, fn, { p_game: game.id }), fn).rejects.toThrow();
    }
    expect((await read(game.id, game.A)).version).toBe(end.version);
  });

  it('resignation gives the win to the opponent', async () => {
    const game = await start();
    await playAll(game, ['a2a3', 'a7a6']);
    await rpc(game.A.client, 'resign_game', { p_game: game.id });
    expect(await read(game.id, game.A)).toMatchObject({ status: 'finished', state: { outcome: { winner: 'B', reason: 'resignation' } } });
  });

  it('a game left before both have moved is void', async () => {
    const game = await start();
    await playAll(game, ['a2a3']);
    await rpc(game.B.client, 'resign_game', { p_game: game.id });
    expect(await read(game.id, game.A)).toMatchObject({ status: 'aborted', reason: 'aborted', state: { outcome: null } });
  });

  it('a draw needs both players, and a move declines it', async () => {
    const game = await start();
    const draw = (who: Player) => rpc(who.client, 'offer_draw', { p_game: game.id });
    await expect(draw(game.A)).rejects.toThrow('too_early');
    await playAll(game, ['a2a3', 'a7a6']);
    await draw(game.A);
    await draw(game.A); // asking twice is not an agreement
    expect(await read(game.id, game.A)).toMatchObject({ status: 'active', drawOfferBy: 'A' });
    await play(game.A, game.id, 2, named('b2b3'));
    expect((await read(game.id, game.A)).drawOfferBy).toBe('A'); // stays until the opponent answers
    await play(game.B, game.id, 3, named('b7b6'));
    expect((await read(game.id, game.A)).drawOfferBy).toBeNull();
    await draw(game.B);
    await rpc(game.A.client, 'decline_draw', { p_game: game.id });
    expect((await read(game.id, game.A)).drawOfferBy).toBeNull();
    await draw(game.B);
    await draw(game.A);
    expect(await read(game.id, game.A)).toMatchObject({ status: 'finished', state: { outcome: { winner: null, reason: 'agreement' } } });
  });

  it('strangers can do nothing to a game', async () => {
    const game = await start();
    for (const fn of ['resign_game', 'offer_draw', 'decline_draw', 'claim_abandoned', 'game_heartbeat']) {
      await expect(rpc(stranger.client, fn, { p_game: game.id }), fn).rejects.toThrow('game_not_found');
    }
    expect(await read(game.id, stranger)).toBeNull();
  });
});

describe('clocks and absence', () => {
  it('only the player to move loses time, and gets five seconds per move', async () => {
    const game = await start();
    await pretend(game.id, { turn_started_at: ago(60) });
    const { body } = await play(game.A, game.id, 0, named('a2a3'));
    expect(body.game!.clocks.A).toBeGreaterThan(543_000);
    expect(body.game!.clocks.A).toBeLessThanOrEqual(545_000);
    expect(body.game!.clocks.B).toBeGreaterThan(598_000);
  });

  it('a move after the time has run out loses', async () => {
    const game = await start();
    await playAll(game, ['a2a3', 'a7a6']);
    await pretend(game.id, { turn_started_at: ago(700) });
    const { status, body } = await play(game.A, game.id, 2, named('b2b3'));
    expect([status, body.error]).toEqual([409, 'out_of_time']);
    expect(body.game).toMatchObject({ status: 'finished', clocks: { A: 0 }, state: { ply: 2, outcome: { winner: 'B', reason: 'timeout' } } });
  });

  it('the opponent\'s heartbeat ends a game on time, but never early', async () => {
    const game = await start();
    await playAll(game, ['a2a3', 'a7a6']);
    await pretend(game.id, { turn_started_at: ago(590) });
    await rpc(game.B.client, 'game_heartbeat', { p_game: game.id });
    expect((await read(game.id, game.A)).status).toBe('active');
    await pretend(game.id, { turn_started_at: ago(610) });
    await rpc(game.B.client, 'game_heartbeat', { p_game: game.id });
    expect(await read(game.id, game.A)).toMatchObject({ status: 'finished', reason: 'timeout' });
  });

  it('running out of time against a bare king is a draw, as in the engine', async () => {
    const game = await start();
    await playAll(game, ['a2a3', 'a7a6']);
    const { state } = await read(game.id, game.A);
    const board = state.board.map((p) => (p && p !== 'sentinel' && p.owner === 'B' && p.type !== 'king' ? null : p));
    await pretend(game.id, { state: { ...state, board }, turn_started_at: ago(700) });
    await rpc(game.B.client, 'game_heartbeat', { p_game: game.id });
    expect((await read(game.id, game.A)).state.outcome).toEqual({ winner: null, reason: 'timeout' });
  });

  it('a win by absence can be claimed only after 90 seconds', async () => {
    const game = await start();
    await playAll(game, ['a2a3', 'a7a6']);
    const claim = () => rpc(game.B.client, 'claim_abandoned', { p_game: game.id });
    await pretend(game.id, { seat_a_seen: ago(80) });
    await expect(claim()).rejects.toThrow('opponent_present');
    const { opponentAwayMs } = await rpc<{ opponentAwayMs: number }>(game.B.client, 'game_heartbeat', { p_game: game.id });
    expect(opponentAwayMs).toBeGreaterThan(79_000);
    await pretend(game.id, { seat_a_seen: ago(95) });
    await rpc(game.A.client, 'game_heartbeat', { p_game: game.id }); // came back in time
    await expect(claim()).rejects.toThrow('opponent_present');
    await pretend(game.id, { seat_a_seen: ago(95) });
    await claim();
    expect((await read(game.id, game.A)).state.outcome).toEqual({ winner: 'B', reason: 'abandonment' });
  });
});

describe('matchmaking', () => {
  const find = (who: Player) => rpc<string | null>(who.client, 'find_match');
  const finish = async (id: string) => rpc(one.client, 'resign_game', { p_game: id });

  it('pairs two players once, whoever asks, and leads back to the game', async () => {
    expect(await find(one)).toBeNull();
    const id = await find(two);
    expect(id).not.toBeNull();
    expect(await find(one)).toBe(id);
    expect(await find(two)).toBe(id);
    expect((await read(id!, one)).rated).toBe(true);
    await finish(id!);
  });

  it('never gives a player two games, even when everyone asks at once', async () => {
    const players = [one, two, stranger, await newPlayer(), await newPlayer()];
    await Promise.all(players.flatMap((p) => [find(p), find(p), find(p)]));
    const ids = await Promise.all(players.map(find));
    const { data } = await admin.from('games').select('id, seat_a, seat_b').eq('status', 'active')
      .eq('mode', 'random').in('id', ids.filter((id) => id !== null));
    expect(data).toHaveLength(2);
    expect(new Set(data!.flatMap((g) => [g.seat_a, g.seat_b])).size).toBe(4);
    expect(ids.filter((id) => id === null)).toHaveLength(1);
    await Promise.all(data!.map(async (g) => {
      const seated = players.find((p) => p.id === g.seat_a)!;
      await rpc(seated.client, 'resign_game', { p_game: g.id });
    }));
  });

  it('can be cancelled and forgets players who left', async () => {
    await find(one);
    expect(await rpc(one.client, 'leave_queue')).toBeNull();
    expect(await find(two)).toBeNull();
    await admin.from('matchmaking_queue').update({ heartbeat_at: ago(20) }).eq('user_id', two.id);
    expect(await find(one)).toBeNull();
  });

  it('prefers similar ratings and widens the search with time', async () => {
    const strong = await newPlayer();
    await admin.from('profiles').update({ rating: 1700 }).eq('id', strong.id);
    const fresh = await newPlayer();
    expect(await find(strong)).toBeNull();
    expect(await find(fresh)).toBeNull(); // 500 points apart
    await admin.from('matchmaking_queue').update({ joined_at: ago(45) }).eq('user_id', strong.id);
    const id = await find(fresh);
    expect(id).not.toBeNull();
    await rpc(fresh.client, 'resign_game', { p_game: id });
  });

  it('changes ratings and statistics once, only for finished random games', async () => {
    const [x, y] = await Promise.all([newPlayer(), newPlayer()]);
    await find(x);
    const id = (await find(y))!;
    const { players } = await read(id, x);
    const game = { id, A: players.A.id === x.id ? x : y, B: players.A.id === x.id ? y : x };
    await playAll(game, ['f2f3', 'e7e6', 'g2g4', 'd8h4']);
    expect((await read(id, x)).players).toMatchObject({ A: { rating: 1200, delta: -20 }, B: { delta: 20 } });
    const { data } = await admin.from('profiles').select('id, rating, rated_games').in('id', [x.id, y.id]);
    expect(new Map(data!.map((p) => [p.id, [p.rating, p.rated_games]])))
      .toEqual(new Map([[game.A.id, [1180, 1]], [game.B.id, [1220, 1]]]));
    const { data: stats } = await x.client.from('player_stats').select('user_id, mode, wins, losses, draws').in('user_id', [x.id, y.id]);
    expect(stats!.toSorted((p, q) => p.wins - q.wins)).toEqual([
      { user_id: game.A.id, mode: 'random', wins: 0, losses: 1, draws: 0 },
      { user_id: game.B.id, mode: 'random', wins: 1, losses: 0, draws: 0 },
    ]);
    const friendly = await start(x, y);
    await playAll(friendly, ['f2f3', 'e7e6', 'g2g4', 'd8h4']);
    const after = await admin.from('profiles').select('rated_games').in('id', [x.id, y.id]);
    expect(after.data!.map((p) => p.rated_games)).toEqual([1, 1]);
  });
});

it('counts frozen pieces by who owned them, across exchanges of sides', async () => {
  const game = await start();
  const sentinelSquare = (await read(game.id, game.A)).state.board.indexOf('sentinel');
  for (let ply = 0; ply < 26; ply++) {
    const { state } = await read(game.id, game.A);
    const options = legalMoves(state);
    const sentinel = options.filter((m) => state.board[m.from] === 'sentinel');
    const pool = ply % 4 < 2 && sentinel.length ? sentinel : options;
    const { status, body } = await play(ply % 2 ? game.B : game.A, game.id, ply, pool[(ply * 13 + 5) % pool.length]!);
    expect([status, body.error]).toEqual([200, null]);
  }
  await rpc(game.A.client, 'resign_game', { p_game: game.id });
  const { moves, state: end } = await read(game.id, game.A);
  const expected = { A: { sentinel_moves: 0, pieces_frozen: 0 }, B: { sentinel_moves: 0, pieces_frozen: 0 } };
  replay({ sentinelSquare, moves: moves.map((m) => recordMove(m.move, m.events)) }, ({ before, events }) => {
    const mover = expected[before.turn];
    for (const e of events) {
      if (e.type === 'moved' && e.piece === 'sentinel') mover.sentinel_moves++;
      if (e.type === 'freezeChanged') {
        mover.pieces_frozen += e.frozen.filter((id) => (before.board[findPiece(before.board, id)!] as Piece).owner !== before.turn).length;
      }
    }
  });
  expect(end.seats.white).toBe('B'); // after five exchanges
  expect(end.outcome).toMatchObject({ winner: 'B', reason: 'resignation' });
  expect(expected.A.pieces_frozen + expected.B.pieces_frozen).toBeGreaterThan(0);
  const { data } = await admin.from('player_stats').select('user_id, sentinel_moves, pieces_frozen')
    .in('user_id', [game.A.id, game.B.id]);
  expect(new Map(data!.map((r) => [r.user_id, { sentinel_moves: r.sentinel_moves, pieces_frozen: r.pieces_frozen }])))
    .toEqual(new Map([[game.A.id, expected.A], [game.B.id, expected.B]]));
});

describe('invitations', () => {
  const invite = (from: Player, to: string) => rpc<string>(from.client, 'send_invitation', { p_username: to });
  const answer = (who: Player, id: string, accept: boolean) =>
    rpc<string | null>(who.client, 'respond_invitation', { p_invitation: id, p_accept: accept });

  it('can be declined or cancelled, and only by the right player', async () => {
    const [x, y] = await Promise.all([newPlayer(), newPlayer()]);
    const first = await invite(x, y.name.toUpperCase());
    expect(await rpc(y.client, 'get_lobby')).toEqual({ games: [], sent: [], received: [{ id: first, player: x.name }] });
    expect(await rpc(x.client, 'get_lobby')).toEqual({ games: [], received: [], sent: [{ id: first, player: y.name }] });
    await expect(answer(x, first, true)).rejects.toThrow('invitation_gone');
    await expect(answer(stranger, first, true)).rejects.toThrow('invitation_gone');
    await expect(rpc(y.client, 'cancel_invitation', { p_invitation: first })).rejects.toThrow('invitation_gone');
    expect(await answer(y, first, false)).toBeNull();
    await expect(answer(y, first, true)).rejects.toThrow('invitation_gone');
    const second = await invite(x, y.name);
    await rpc(x.client, 'cancel_invitation', { p_invitation: second });
    await expect(answer(y, second, true)).rejects.toThrow('invitation_gone');
  });

  it('start one game, however often accepted', async () => {
    const [x, y] = await Promise.all([newPlayer(), newPlayer()]);
    const id = await invite(x, y.name);
    const games = await Promise.all([answer(y, id, true), answer(y, id, true), answer(y, id, true)]);
    expect(new Set(games).size).toBe(1);
    expect(await rpc(x.client, 'get_lobby')).toMatchObject({ games: [{ id: games[0], opponent: y.name }] });
  });

  it('are refused with a reason', async () => {
    const [x, y] = await Promise.all([newPlayer(), newPlayer()]);
    await expect(invite(x, 'nobody_here_1')).rejects.toThrow('player_not_found');
    await expect(invite(x, x.name)).rejects.toThrow('cannot_invite_yourself');
    const id = await invite(x, y.name);
    await expect(invite(x, y.name)).rejects.toThrow('already_invited');
    await expect(invite(y, x.name)).rejects.toThrow('already_invited_you');
    await admin.from('game_invitations').update({ expires_at: ago(1) }).eq('id', id);
    await expect(answer(y, id, true)).rejects.toThrow('invitation_gone');
    await invite(y, x.name);
  });

  it('cannot be used to pester someone', async () => {
    const [x, y] = await Promise.all([newPlayer(), newPlayer()]);
    for (let i = 0; i < 20; i++) {
      await rpc(x.client, 'cancel_invitation', { p_invitation: await invite(x, y.name) });
    }
    await expect(invite(x, y.name)).rejects.toThrow('too_many_attempts');
  });
});

describe('realtime', () => {
  it('delivers each move with the new position to the opponent', async () => {
    const game = await start();
    await game.B.client.realtime.setAuth();
    const received: Snapshot[] = [];
    let done: () => void;
    const both = new Promise<void>((resolve) => { done = resolve; });
    const channel = game.B.client.channel(`game:${game.id}`, { config: { private: true } })
      .on('broadcast', { event: 'game' }, ({ payload }) => {
        received.push(payload as Snapshot);
        if (received.length === 2) done();
      });
    await new Promise<void>((resolve) => { channel.subscribe((s) => { if (s === 'SUBSCRIBED') resolve(); }); });
    await playAll(game, ['a2a3', 'a7a6']);
    await both;
    const { version, state } = await read(game.id, game.A);
    expect(received.map((s) => s.version)).toEqual([version - 1, version]);
    expect(received[1]!.state).toEqual(state);
    expect(received[1]).toMatchObject({ move: { ply: 2, notation: 'a6' } });
    await game.B.client.removeAllChannels();
  });
});
