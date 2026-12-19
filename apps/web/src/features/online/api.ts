import type { GameEvent, GameState, Move, Seat } from '@chess-ish/engine';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { backend } from '../../services/supabase.ts';

export interface StoredMove {
  readonly ply: number;
  readonly move: Move;
  readonly events: readonly GameEvent[];
  readonly notation: string;
}

export interface OnlinePlayer {
  readonly id: string | null;
  readonly name: string;
  readonly rating: number | null;
  /** Rating change, once a rated game has ended. */
  readonly delta: number | null;
}

/** A game as the server describes it (private.game_json in the database). */
export interface Snapshot {
  readonly id: string;
  /** Grows with every change, so a newer description is always recognisable. */
  readonly version: number;
  readonly mode: 'random' | 'friend';
  readonly rated: boolean;
  readonly status: 'active' | 'finished' | 'aborted';
  readonly state: GameState;
  readonly players: Readonly<Record<Seat, OnlinePlayer>>;
  readonly clocks: Readonly<Record<Seat, number>>;
  readonly drawOfferBy: Seat | null;
  /** The latest move, in messages caused by a move. */
  readonly move?: StoredMove;
  /** All moves, only when the whole game is loaded. */
  readonly moves?: readonly StoredMove[];
}

export interface Heartbeat {
  readonly version: number;
  readonly opponentAwayMs: number;
}

export interface MoveRequest {
  readonly ply: number;
  readonly move: Move;
  /** The same for every attempt to send one move, so it is never played twice. */
  readonly clientMoveId: string;
}

const MESSAGES: Readonly<Record<string, string>> = {
  already_friends: 'You are already friends.',
  already_invited: 'You have already invited this player.',
  already_invited_you: 'This player has already invited you. Accept their invitation instead.',
  already_requested: 'You have already asked this player.',
  asked_recently: 'This player declined your request. You can ask again after a day.',
  cannot_befriend_yourself: 'That is your own username.',
  cannot_invite_yourself: 'You cannot invite yourself.',
  game_not_found: 'This game does not exist, or you are not one of its players.',
  game_over: 'The game is already over.',
  illegal_move: 'The server did not accept that move.',
  invitation_gone: 'This invitation is no longer open.',
  not_signed_in: 'Please log in again.',
  opponent_present: 'Your opponent is back.',
  out_of_date: 'The position had already changed.',
  out_of_time: 'Your time ran out before the move arrived.',
  player_not_found: 'No player has that username.',
  request_gone: 'This request is no longer open.',
  too_early: 'You can offer a draw once both players have moved.',
  too_many_attempts: 'That was too often. Please wait a few minutes.',
};

/** The server understood the request and said no. Any other error means it may not have arrived. */
export class RefusedError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(MESSAGES[code] ?? 'That is not possible right now.');
    this.code = code;
  }
}

export const errorText = (error: unknown): string =>
  error instanceof RefusedError ? error.message : 'The server could not be reached. Please try again.';

/** The code of exceptions raised on purpose by our database functions. */
const RAISED = 'P0001';

export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await backend().rpc(name, args);
  if (!error) return data as T;
  if (error.code === RAISED) throw new RefusedError(error.message);
  if (error.code === '42501') throw new RefusedError('not_signed_in');
  throw new Error(error.message);
}

/** Receives private broadcasts. `onLive` reports whether the connection stands. */
export function listen(
  topic: string, event: string, onMessage: (payload: unknown) => void, onLive: (live: boolean) => void,
): () => void {
  const client = backend();
  let stopped = false;
  let leave = (): void => {};
  // Private channels need the session's token before they can be joined.
  void client.realtime.setAuth().then(() => {
    if (stopped) return;
    const channel = client.channel(topic, { config: { private: true } })
      .on('broadcast', { event }, (message) => onMessage(message.payload));
    channel.subscribe((status) => { if (!stopped) onLive(status === 'SUBSCRIBED'); });
    leave = () => void client.removeChannel(channel);
  });
  return () => {
    stopped = true;
    leave();
  };
}

export type GameCommand = 'resign_game' | 'offer_draw' | 'decline_draw' | 'claim_abandoned';

/** The server as seen by one game. Tests replace it. */
export interface GameServer {
  load(): Promise<Snapshot | null>;
  move(request: MoveRequest): Promise<{ readonly error: string | null; readonly game: Snapshot }>;
  heartbeat(): Promise<Heartbeat>;
  command(name: GameCommand): Promise<void>;
  listen(onGame: (game: Snapshot) => void, onLive: (live: boolean) => void): () => void;
}

export const gameServer = (gameId: string): GameServer => ({
  load: () => rpc('get_game', { p_game: gameId }),
  heartbeat: () => rpc('game_heartbeat', { p_game: gameId }),
  command: (name) => rpc(name, { p_game: gameId }),
  listen: (onGame, onLive) => listen(`game:${gameId}`, 'game', (p) => onGame(p as Snapshot), onLive),
  async move(request) {
    const { data, error } = await backend().functions.invoke<{ error: null; game: Snapshot }>('game', {
      body: { ...request, gameId },
    });
    if (data) return data;
    if (error instanceof FunctionsHttpError) {
      const reply = await (error.context as Response).json().catch(() => null) as
        { error?: string; game?: Snapshot } | null;
      if (reply?.error && reply.game) return { error: reply.error, game: reply.game };
      if (reply?.error && reply.error !== 'server_error') throw new RefusedError(reply.error);
    }
    throw new Error('The move may not have arrived');
  },
});
