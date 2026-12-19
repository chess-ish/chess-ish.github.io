import type { GameEvent, GameState, Move, Seat } from '@chess-ish/engine';

export interface HistoryEntry {
  readonly ply: number;
  readonly seat: Seat;
  readonly move: Move;
  readonly notation: string;
  readonly events: readonly GameEvent[];
}

export interface Clocks {
  /** Milliseconds left for each seat at the moment `at`, on this page's own clock. */
  readonly left: Readonly<Record<Seat, number>>;
  readonly at: number;
  readonly running: Seat | null;
}

/**
 * Everything the game screen needs, whoever the opponent is. Local, online and
 * bot games all provide it.
 */
export interface GameSession {
  readonly state: GameState;
  readonly history: readonly HistoryEntry[];
  readonly names: Readonly<Record<Seat, string>>;
  /** The seat this screen belongs to, which decides the starting side of the board. */
  readonly viewer: Seat;
  /** Seats that may be moved from this screen. Both in a local game. */
  readonly controls: readonly Seat[];
  play(move: Move): void;
  readonly clocks?: Clocks;
  /** Short remarks beside a player's name, such as a rating. */
  readonly notes?: Readonly<Record<Seat, string>>;
  /** The game was called off before it properly began. */
  readonly aborted?: boolean;
}
