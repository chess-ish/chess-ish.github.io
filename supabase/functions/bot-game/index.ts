/**
 * Saves a finished game against the bot. The game was played in the browser, so
 * the server replays it and derives the result itself. It cannot know who chose
 * the moves or whether the random outcomes were honest. Bot games therefore
 * never affect the rating.
 */
import { findPiece, replay, resign } from '@chess-ish/engine';
import type { GameRecord, GameState, Piece, RecordedMove, Seat } from '@chess-ish/engine';
import { call, readFields, Refusal, reply, serve } from '../_shared/backend.ts';
import { parseMove, userOf, uuid } from '../_shared/game.ts';

const ownerOf = (state: GameState, id: string): Seat | undefined =>
  (state.board[findPiece(state.board, id) ?? -1] as Piece | undefined)?.owner;

const LEVELS: readonly unknown[] = ['easy', 'medium', 'hard', 'expert'];
/** Room for about 4000 moves. */
const MAX_BODY = 256 * 1024;
const DAY = 24 * 60 * 60 * 1000;

/** Copies only known fields, so nothing else from the request is ever stored. */
function parseRecord(value: unknown): GameRecord {
  const { sentinelSquare, moves } = (value ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(sentinelSquare) || !Array.isArray(moves)) throw new Refusal('invalid_request', 400);
  return {
    sentinelSquare: sentinelSquare as number,
    moves: moves.map((item: unknown): RecordedMove => {
      const { move, disabledPieceId: id } = (item ?? {}) as Record<string, unknown>;
      if (id === undefined) return { move: parseMove(move) };
      if (id !== null && typeof id !== 'string') throw new Refusal('invalid_request', 400);
      return { move: parseMove(move), disabledPieceId: id };
    }),
  };
}

serve(async (request) => {
  if (request.method !== 'POST') throw new Refusal('not_found', 404);
  const user = await userOf(request);
  const fields = await readFields(request, MAX_BODY);
  const id = uuid(fields.id);
  const { level, resigned, durationMs } = fields;
  const seat = fields.seat as Seat;
  if (!LEVELS.includes(level) || (seat !== 'A' && seat !== 'B') || typeof resigned !== 'boolean'
    || !Number.isInteger(durationMs) || (durationMs as number) < 0) {
    throw new Refusal('invalid_request', 400);
  }
  const record = parseRecord(fields.record);

  // The same meanings as private.count_stats() for online games.
  const counts = { sentinelMoves: 0, frozen: 0, disabled: 0 };
  let state: GameState;
  try {
    state = replay(record, ({ before, events }) => {
      for (const event of events) {
        if (event.type === 'disabled' && event.owner === seat) counts.disabled++;
        if (before.turn !== seat) continue;
        if (event.type === 'moved' && event.piece === 'sentinel') counts.sentinelMoves++;
        // Pieces change owner when the players exchange sides, so look at who held each one.
        if (event.type === 'freezeChanged') counts.frozen += event.frozen.filter((id) => ownerOf(before, id) !== seat).length;
      }
    });
    if (resigned) state = resign(state, seat);
  } catch {
    throw new Refusal('invalid_game', 422);
  }
  // As online, a game counts once both sides have moved.
  if (!state.outcome || state.ply < 2) throw new Refusal('invalid_game', 422);

  const refused = await call<string | null>('save_bot_game', {
    p_id: id, p_user: user, p_level: level, p_seat: seat,
    p_winner: state.outcome.winner, p_reason: state.outcome.reason,
    p_record: record, p_ply: state.ply, p_duration_ms: Math.min(durationMs as number, DAY),
    p_sentinel_moves: counts.sentinelMoves, p_pieces_frozen: counts.frozen, p_pieces_disabled: counts.disabled,
  });
  if (refused) throw new Refusal(refused, refused === 'too_many_attempts' ? 429 : 409);
  return reply({ saved: true });
});
