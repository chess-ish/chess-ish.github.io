import { parseSquare, squareName } from './geometry.ts';
import type { GameState, Occupant, PieceType } from './types.ts';

const TYPES: Readonly<Record<string, PieceType>> = {
  k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn',
};

/**
 * Builds a position from FEN in which seat A is White. `S` in the board field is
 * an active Sentinel and `s` an inactive one. Piece ids are "<seat><type>@<square>".
 */
export function fromFen(fen: string, overrides: Partial<GameState> = {}): GameState {
  const [placement = '', turn = 'w', castling = '-', ep = '-', halfmove = '0'] = fen.split(' ');
  const board: (Occupant | null)[] = Array<Occupant | null>(64).fill(null);
  placement.split('/').forEach((row, i) => {
    let square = (7 - i) * 8;
    for (const c of row) {
      if (/\d/.test(c)) { square += Number(c); continue; }
      if (c === 'S' || c === 's') board[square] = 'sentinel';
      else {
        const white = c !== c.toLowerCase();
        const type = TYPES[c.toLowerCase()]!;
        const owner = white ? 'A' : 'B';
        board[square] = {
          id: `${owner}${type}@${squareName(square)}`, type, owner, color: white ? 'white' : 'black',
        };
      }
      square++;
    }
  });
  return {
    schema: 1, board,
    seats: { white: 'A', black: 'B' },
    turn: turn === 'w' ? 'A' : 'B',
    ply: turn === 'w' ? 0 : 1,
    castling: {
      A: { short: castling.includes('K'), long: castling.includes('Q') },
      B: { short: castling.includes('k'), long: castling.includes('q') },
    },
    enPassant: ep === '-' ? null : parseSquare(ep),
    halfmoveClock: Number(halfmove),
    sentinelActive: placement.includes('S'),
    disabled: null, captured: [], repetition: {}, outcome: null,
    ...overrides,
  };
}
