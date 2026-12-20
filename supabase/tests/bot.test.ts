import { applyMove, createGame, findPiece, legalMoves, parseSquare, recordMove, resign } from '@chess-ish/engine';
import type { GameRecord, GameState, Piece, RecordedMove, Seat } from '@chess-ish/engine';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { admin, newPlayer, publicKey, url } from './local.ts';
import type { Player } from './local.ts';

let one: Player;
let two: Player;
beforeAll(async () => { [one, two] = await Promise.all([newPlayer(), newPlayer()]); });

async function save(who: Player | null, body: unknown): Promise<{ status: number; body: unknown }> {
  const token = who ? (await who.client.auth.getSession()).data.session!.access_token : null;
  const response = await fetch(`${url}/functions/v1/bot-game`, {
    method: 'POST',
    headers: { apikey: publicKey, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const statsOf = async (who: Player) =>
  (await admin.from('player_stats').select('*').eq('user_id', who.id).eq('mode', 'bot').maybeSingle()).data;
const ratingOf = async (who: Player) =>
  (await admin.from('profiles').select('rating').eq('id', who.id).single()).data!.rating as number;
const gamesOf = async (who: Player) =>
  (await admin.from('bot_games').select('*').eq('user_id', who.id)).data!;

const at = (text: string) => ({ move: { from: parseSquare(text.slice(0, 2)), to: parseSquare(text.slice(2)) } });
/** Black mates on move 4. */
const MATE: GameRecord = { sentinelSquare: parseSquare('d4'), moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map(at) };
const request = (change: Record<string, unknown> = {}) =>
  ({ id: randomUUID(), level: 'hard', seat: 'B', resigned: false, durationMs: 60_000, record: MATE, ...change });

/** A random game with the statistics counted here, independently of the function. */
function randomGame(plies: number, seat: Seat) {
  let state: GameState = createGame({ sentinelSquare: parseSquare('e4') });
  const moves: RecordedMove[] = [];
  const expected = { sentinel_moves: 0, pieces_frozen: 0, pieces_disabled: 0 };
  for (let i = 0; i < plies; i++) {
    const options = legalMoves(state);
    const sentinel = options.filter((m) => state.board[m.from] === 'sentinel');
    const pool = i % 4 < 2 && sentinel.length ? sentinel : options;
    const move = pool[(i * 13 + 5) % pool.length]!;
    const result = applyMove(state, move, { int: (n) => (i * 7) % n });
    const own = state.turn === seat;
    for (const e of result.events) {
      if (e.type === 'moved' && e.piece === 'sentinel' && own) expected.sentinel_moves++;
      // Owners change at each exchange of sides, so read them from the board.
      const owner = (s: GameState, id: string) => (s.board[findPiece(s.board, id)!] as Piece).owner;
      if (e.type === 'freezeChanged' && own) expected.pieces_frozen += e.frozen.filter((id) => owner(state, id) !== seat).length;
      if (e.type === 'disabled' && owner(result.state, e.pieceId) === seat) expected.pieces_disabled++;
    }
    moves.push(recordMove(move, result.events));
    state = result.state;
    if (state.outcome) throw new Error('The sample game ended too early');
  }
  return { record: { sentinelSquare: parseSquare('e4'), moves }, state, expected };
}

describe('saving a bot game', () => {
  it('stores the result the server worked out, and counts it once', async () => {
    const rating = await ratingOf(one);
    const game = request();
    const answers = await Promise.all([save(one, game), save(one, game), save(one, game)]);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    const games = await gamesOf(one);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      id: game.id, level: 'hard', user_seat: 'b', result: 'seat_b', reason: 'checkmate', ply: 4, duration_ms: 60_000, record: MATE,
    });
    expect(await statsOf(one)).toMatchObject({ wins: 1, losses: 0, draws: 0, total_duration_ms: 60_000 });
    await save(one, request({ seat: 'A', level: 'easy' }));
    expect(await statsOf(one)).toMatchObject({ wins: 1, losses: 1, draws: 0, total_duration_ms: 120_000 });
    expect(await ratingOf(one)).toBe(rating);
  });

  it.each(['A', 'B'] as const)('counts Sentinel moves, freezes and disables of seat %s', async (seat) => {
    const player = await newPlayer();
    const { record, state, expected } = randomGame(45, seat);
    expect(Math.min(...Object.values(expected))).toBeGreaterThan(0);
    expect(resign(state, seat).outcome).toMatchObject({ reason: 'resignation' });
    expect((await save(player, request({ seat, record, resigned: true }))).status).toBe(200);
    expect(await statsOf(player)).toMatchObject({ wins: 0, losses: 1, draws: 0, ...expected });
  });

  it('refuses games that are unfinished, impossible or badly formed', async () => {
    const before = (await gamesOf(two)).length;
    const short = { ...MATE, moves: MATE.moves.slice(0, 3) };
    const refused: [Record<string, unknown>, number][] = [
      [{ record: short }, 422],
      [{ record: { ...MATE, moves: MATE.moves.slice(0, 1) }, resigned: true }, 422],
      [{ record: { ...MATE, moves: [...MATE.moves, at('a2a3')] } }, 422],
      [{ record: { ...MATE, moves: [at('e2e5')] }, resigned: true }, 422],
      [{ record: { ...MATE, moves: [{ ...at('f2f3'), disabledPieceId: 'Bq' }, ...MATE.moves.slice(1)] } }, 422],
      [{ record: { ...MATE, sentinelSquare: 0 } }, 422],
      [{ resigned: true }, 422],
      [{ level: 'grandmaster' }, 400], [{ seat: 'C' }, 400], [{ id: 'x' }, 400], [{ durationMs: -1 }, 400],
      [{ durationMs: 1.5 }, 400], [{ record: null }, 400], [{ record: { ...MATE, moves: [null] } }, 400],
      [{ resigned: 'yes' }, 400], [{ padding: 'x'.repeat(300_000) }, 413],
    ];
    for (const [change, status] of refused) {
      expect((await save(two, request(change))).status, JSON.stringify(change).slice(0, 80)).toBe(status);
    }
    expect((await gamesOf(two)).length).toBe(before);
    expect(await statsOf(two)).toBeNull();
  });

  it('needs an account, and one player cannot touch another\'s game', async () => {
    expect((await save(null, request())).status).toBe(401);
    const game = request();
    expect((await save(one, game)).status).toBe(200);
    expect((await save(two, game)).status).toBe(409);
    expect(await statsOf(two)).toBeNull();
    const { error } = await one.client.rpc('save_bot_game', {
      p_id: randomUUID(), p_user: one.id, p_level: 'expert', p_seat: 'A', p_winner: 'A', p_reason: 'checkmate',
      p_record: {}, p_ply: 10, p_duration_ms: 1, p_sentinel_moves: 0, p_pieces_frozen: 0, p_pieces_disabled: 0,
    });
    expect(error?.code).toBe('42501');
  });

  it('limits games per day, but still confirms one that is already saved', async () => {
    const player = await newPlayer();
    const game = request();
    expect((await save(player, game)).status).toBe(200);
    const rows = Array.from({ length: 99 }, () => ({
      id: randomUUID(), user_id: player.id, level: 'easy', user_seat: 'a', result: 'draw', reason: 'stalemate', record: {}, ply: 2, duration_ms: 1,
    }));
    expect((await admin.from('bot_games').insert(rows)).error).toBeNull();
    expect((await save(player, request())).status).toBe(429);
    expect((await save(player, game)).status).toBe(200);
  });
});
