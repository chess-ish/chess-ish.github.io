import { legalMoves } from '../src/moves.ts';
import { applyMove, createGame, playMove } from '../src/game.ts';
import { parseSquare, squareName } from '../src/geometry.ts';
import { rotate } from '../src/rotation.ts';
export { fromFen } from '../src/fen.ts';
import type { RandomSource } from '../src/random.ts';
import type {
  Color, GameEvent, GameState, Move, Occupant, PromotionType, Square,
} from '../src/types.ts';

export const sq = parseSquare;

const PROMOTION: Readonly<Record<string, PromotionType>> = {
  q: 'queen', r: 'rook', b: 'bishop', n: 'knight',
};

/** "e2e4" or "a7a8q" */
export function mv(text: string): Move {
  const move = { from: sq(text.slice(0, 2)), to: sq(text.slice(2, 4)) };
  const promotion = PROMOTION[text.charAt(4)];
  return promotion ? { ...move, promotion } : move;
}

const show = (m: Move): string =>
  squareName(m.from) + squareName(m.to) +
  (m.promotion ? (m.promotion === 'knight' ? 'n' : m.promotion.charAt(0)) : '');

export const names = (moves: readonly Move[]): string[] => moves.map(show).sort();
export const movesFrom = (state: GameState, square: string): string[] =>
  names(legalMoves(state, sq(square))).map((m) => m.slice(2));

/** Always picks the first option. */
export const first: RandomSource = { int: () => 0 };

/** Deterministic pseudo-random numbers (mulberry32). */
export function seeded(seed: number): RandomSource {
  let a = seed >>> 0;
  return {
    int(limit) {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * limit);
    },
  };
}

export function play(
  state: GameState, moves: string, random: RandomSource = first,
): { state: GameState; events: readonly GameEvent[] } {
  let events: readonly GameEvent[] = [];
  for (const move of moves.split(' ')) ({ state, events } = applyMove(state, mv(move), random));
  return { state, events };
}

export const newGame = (sentinel = 'd4'): GameState => createGame({ sentinelSquare: sq(sentinel) });

/** Counts move sequences. `rotateAt` turns the board after that many moves on the way. */
export function perft(state: GameState, depth: number, rotateAt = -1): number {
  const moves = legalMoves(state);
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const move of moves) {
    const next = playMove(state, move).state;
    nodes += perft(rotateAt === 1 ? rotate(next) : next, depth - 1, rotateAt - 1);
  }
  return nodes;
}

export const seatColor = (state: GameState, seat: 'A' | 'B'): Color =>
  state.seats.white === seat ? 'white' : 'black';
export const at = (state: GameState, square: string): Occupant | null => state.board[sq(square) as Square]!;
