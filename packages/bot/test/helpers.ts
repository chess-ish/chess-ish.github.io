import { applyMove, createGame, legalMoves, parseSquare, randomSentinelSquare, validateState } from '@chess-ish/engine';
import type { GameState, Move, Piece, RandomSource, Seat } from '@chess-ish/engine';

/** Repeatable random numbers. */
export function seeded(seed: number): RandomSource {
  let a = seed | 0;
  return {
    int(limit) {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * limit);
    },
  };
}

/** Calls `visit` for every position of random games. */
export function randomGames(count: number, maxPly: number, visit: (state: GameState, moves: readonly Move[]) => void): void {
  for (let seed = 1; seed <= count; seed++) {
    const random = seeded(seed);
    let state = createGame({ sentinelSquare: randomSentinelSquare(random) });
    while (!state.outcome && state.ply < maxPly) {
      const moves = legalMoves(state);
      visit(state, moves);
      state = applyMove(state, moves[random.int(moves.length)]!, random).state;
    }
  }
}

export const named = (text: string): Move => ({ from: parseSquare(text.slice(0, 2)), to: parseSquare(text.slice(2, 4)) });
export const text = ({ from, to, promotion }: Move): string => `${from}-${to}${promotion ?? ''}`;

const LETTERS = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' } as const;

/**
 * A position from pieces such as "Ke1 kg8 Ra1 Se5": capitals belong to seat A,
 * S is the Sentinel. Pieces not mentioned have been captured.
 */
export function setUp(pieces: string, change: Partial<GameState> = {}): GameState {
  const start = createGame({ sentinelSquare: parseSquare('e5') });
  const unused = start.board.filter((p): p is Piece => p !== null && p !== 'sentinel');
  const board: GameState['board'][number][] = Array(64).fill(null);
  for (const item of pieces.split(' ')) {
    const square = parseSquare(item.slice(1));
    if (item.startsWith('S')) {
      board[square] = 'sentinel';
      continue;
    }
    const letter = item.charAt(0);
    const owner: Seat = letter === letter.toUpperCase() ? 'A' : 'B';
    const type = LETTERS[letter.toLowerCase() as keyof typeof LETTERS];
    const i = unused.findIndex((p) => p.owner === owner && p.type === type);
    board[square] = unused.splice(i, 1)[0]!;
  }
  const none = { short: false, long: false };
  return validateState({
    ...start, board, captured: unused, castling: { A: none, B: none }, sentinelActive: true, repetition: {}, ...change,
  });
}
