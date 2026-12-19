import {
  BISHOP_RAYS, KING_STEPS, KNIGHT_STEPS, PAWN_ATTACKS, ROOK_RAYS, oppositeColor, squareAt,
} from './geometry.ts';
import { SENTINEL } from './types.ts';
import type { Board, CastleSide, Color, GameState, Occupant, Piece, Seat, Square } from './types.ts';

/** Read-only questions about a position. */

export const isPiece = (occupant: Occupant | null | undefined): occupant is Piece =>
  occupant != null && occupant !== SENTINEL;

export const colorOf = (state: GameState, seat: Seat): Color =>
  state.seats.white === seat ? 'white' : 'black';

export function kingSquare(board: Board, color: Color): Square {
  const square = board.findIndex((p) => isPiece(p) && p.type === 'king' && p.color === color);
  if (square < 0) throw new Error(`No ${color} king on the board`);
  return square;
}

export function findPiece(board: Board, id: string): Square | null {
  const square = board.findIndex((p) => isPiece(p) && p.id === id);
  return square < 0 ? null : square;
}

export function sentinelSquare(board: Board): Square | null {
  const square = board.indexOf(SENTINEL);
  return square < 0 ? null : square;
}

/**
 * Whether a colour attacks a square.
 *
 * Frozen and disabled pieces are deliberately not excluded: like a pinned piece
 * they keep attacking (RULES.md 5.3). The Sentinel attacks nothing, but it does
 * block lines.
 */
export function isAttacked(board: Board, square: Square, by: Color): boolean {
  const holds = (from: Square, type: Piece['type']): boolean => {
    const p = board[from];
    return isPiece(p) && p.color === by && p.type === type;
  };
  // A pawn attacks `square` from wherever an opposing pawn on `square` would attack.
  if (PAWN_ATTACKS[oppositeColor(by)][square]!.some((from) => holds(from, 'pawn'))) return true;
  if (KNIGHT_STEPS[square]!.some((from) => holds(from, 'knight'))) return true;
  if (KING_STEPS[square]!.some((from) => holds(from, 'king'))) return true;
  return (
    lineAttack(board, ROOK_RAYS[square]!, by, 'rook') ||
    lineAttack(board, BISHOP_RAYS[square]!, by, 'bishop')
  );
}

function lineAttack(
  board: Board, rays: readonly (readonly Square[])[], by: Color, slider: 'rook' | 'bishop',
): boolean {
  for (const ray of rays) {
    for (const from of ray) {
      const p = board[from];
      if (p == null) continue;
      if (isPiece(p) && p.color === by && (p.type === slider || p.type === 'queen')) return true;
      break;
    }
  }
  return false;
}

export const isKingAttacked = (board: Board, color: Color): boolean =>
  isAttacked(board, kingSquare(board, color), oppositeColor(color));

export const isInCheck = (state: GameState, seat: Seat = state.turn): boolean =>
  isKingAttacked(state.board, colorOf(state, seat));

/**
 * Squares of every frozen piece: the first ordinary piece in each of the active
 * Sentinel's four directions. Always calculated, never stored.
 */
export function frozenSquares(state: Pick<GameState, 'board' | 'sentinelActive'>): Square[] {
  if (!state.sentinelActive) return [];
  const from = sentinelSquare(state.board);
  if (from === null) return [];
  const frozen: Square[] = [];
  for (const ray of ROOK_RAYS[from]!) {
    const seen = ray.find((square) => state.board[square] != null);
    if (seen !== undefined) frozen.push(seen);
  }
  return frozen;
}

export interface CastlingSquares {
  readonly kingFrom: Square;
  readonly kingTo: Square;
  readonly rookFrom: Square;
  readonly rookTo: Square;
}

/**
 * Castling squares for a seat. Kings start on the e-file; after an odd number of
 * rotations they stand on the d-file and everything is mirrored (RULES.md 3.2).
 */
export function castlingSquares(
  state: Pick<GameState, 'seats'>, seat: Seat, side: CastleSide,
): CastlingSquares {
  const rank = state.seats.white === seat ? 0 : 7;
  const mirrored = state.seats.white !== 'A';
  const at = (file: number): Square => squareAt(mirrored ? 7 - file : file, rank);
  return side === 'short'
    ? { kingFrom: at(4), kingTo: at(6), rookFrom: at(7), rookTo: at(5) }
    : { kingFrom: at(4), kingTo: at(2), rookFrom: at(0), rookTo: at(3) };
}
