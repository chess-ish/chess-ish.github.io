/**
 * The referee for moves in online games. It runs the same engine as the browser,
 * but on the stored position and with its own random numbers. The database then
 * checks turn and clock again while it saves the move (commit_move).
 */
import { applyMove, IllegalMoveError, moveNotation } from '@chess-ish/engine';
import type { GameState } from '@chess-ish/engine';
import { secureRandom } from '@chess-ish/engine/secure';
import { call, db, readFields, Refusal, reply, serve } from '../_shared/backend.ts';
import { parseMove, userOf, uuid } from '../_shared/game.ts';

interface StoredGame {
  readonly seat_a: string | null;
  readonly seat_b: string | null;
  readonly ply: number;
  readonly status: string;
  readonly state: GameState;
}

interface Committed {
  readonly error: string | null;
  readonly game: unknown;
}

serve(async (request) => {
  if (request.method !== 'POST') throw new Refusal('not_found', 404);
  const user = await userOf(request);
  const fields = await readFields(request);
  const gameId = uuid(fields.gameId);
  const clientMoveId = uuid(fields.clientMoveId);
  const move = parseMove(fields.move);

  const { data: game, error } = await db.from('games')
    .select('seat_a, seat_b, ply, status, state').eq('id', gameId).maybeSingle<StoredGame>();
  if (error) throw new Error(`Loading the game: ${error.message}`);
  // The same answer for a missing game and for one that belongs to others.
  if (!game || (user !== game.seat_a && user !== game.seat_b)) throw new Refusal('game_not_found', 404);

  // Moves are judged only in the position the player saw. A request that arrives
  // late or twice still reaches commit_move, which tells the two apart.
  const current = game.status === 'active' && game.ply === fields.ply
    && (game.state.turn === 'A' ? game.seat_a : game.seat_b) === user;
  let result = { state: game.state, events: [] as readonly unknown[], notation: '' };
  if (current) {
    try {
      const { state, events } = applyMove(game.state, move, secureRandom);
      result = { state, events, notation: moveNotation(game.state, move, state) };
    } catch (e) {
      if (e instanceof IllegalMoveError) throw new Refusal('illegal_move', 422);
      throw e;
    }
  }
  const committed = await call<Committed>('commit_move', {
    p_game: gameId, p_user: user, p_client_move_id: clientMoveId,
    // -1 matches no position, so an unjudged move can never be saved.
    p_ply: current ? game.ply : -1,
    p_move: move, p_events: result.events, p_notation: result.notation, p_state: result.state,
  });
  return reply(committed, committed.error ? 409 : 200);
});
