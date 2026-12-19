import type { GameState, Move, RandomSource } from '@chess-ish/engine';
import { Position } from './position.ts';
import { Search } from './search.ts';

export type Level = 'easy' | 'medium' | 'hard' | 'expert';
export const LEVELS: readonly Level[] = ['easy', 'medium', 'hard', 'expert'];

export interface Strength {
  readonly depth: number;
  /** Positions to examine at most. The same on every device, unlike time. */
  readonly nodes: number;
  /** Judges only material and placement. */
  readonly simple: boolean;
  /** Random error when comparing moves, in hundredths of a pawn. */
  readonly error: number;
  /** How much worse than an equal position a draw seems, in hundredths of a pawn. */
  readonly contempt: number;
}

export const STRENGTH: Readonly<Record<Level, Strength>> = {
  easy: { depth: 1, nodes: 50_000, simple: true, error: 100, contempt: 50 },
  medium: { depth: 2, nodes: 100_000, simple: false, error: 50, contempt: 50 },
  hard: { depth: 3, nodes: 40_000, simple: false, error: 0, contempt: 50 },
  expert: { depth: 40, nodes: 500_000, simple: false, error: 0, contempt: 50 },
};

export interface Thinking {
  readonly random: RandomSource;
  /** Returns true once the bot should answer. Without it, only the level decides. */
  readonly outOfTime?: () => boolean;
}

export interface Choice {
  readonly move: Move;
  /** For the bot, in hundredths of a pawn. */
  readonly score: number;
  readonly depth: number;
  readonly nodes: number;
}

/**
 * Chooses a move for the seat to move. The bot sees only the position, as any
 * player does; future random events are unknown to it.
 */
export function chooseMove(state: GameState, level: Level, thinking: Thinking): Choice {
  return chooseWith(state, STRENGTH[level], thinking);
}

export function chooseWith(state: GameState, strength: Strength, { random, outOfTime }: Thinking): Choice {
  const { depth, nodes, simple, error, contempt } = strength;
  const position = Position.from(state);
  const order = shuffle(position.legalMoves(), random);
  if (order.length === 0) throw new Error('There is no legal move');
  const search = new Search(position, { depth, nodes, contempt, ...(outOfTime && { outOfTime }) }, simple);
  const result = search.run(error > 0, order);
  let best = result.moves[0]!;
  if (error > 0) {
    let top = -Infinity;
    for (const candidate of result.moves) {
      const felt = candidate.score + error * bell(random);
      if (felt > top) {
        top = felt;
        best = candidate;
      }
    }
  }
  return { move: position.toMove(best.move), score: best.score, depth: result.depth, nodes: result.nodes };
}

/** Roughly normally distributed, with mean 0 and deviation 1. */
function bell(random: RandomSource): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += random.int(1_000_000) / 1_000_000;
  return sum - 6;
}

/** Equally good moves are then chosen at random, so games differ. */
function shuffle<T>(items: T[], random: RandomSource): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random.int(i + 1);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}
