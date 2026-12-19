import { fileOf, rankOf, squareName } from './geometry.ts';
import { captureSquare, castleSide, legalMoves } from './moves.ts';
import { isInCheck, isPiece } from './position.ts';
import type { GameState, Move, Piece } from './types.ts';

const LETTER: Readonly<Record<Piece['type'], string>> = {
  king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: '',
};

/**
 * Standard algebraic notation, with S for the Sentinel. Squares are those on the
 * board when the move was made, before any rotation it triggered.
 */
export function moveNotation(before: GameState, move: Move, after: GameState): string {
  const suffix =
    after.outcome?.reason === 'checkmate' ? '#' : isInCheck(after) ? '+' : '';
  const piece = before.board[move.from];
  if (piece == null) throw new Error('No piece on the starting square');
  const target = squareName(move.to);
  if (!isPiece(piece)) return `S${target}${suffix}`;

  const castle = castleSide(before, piece, move);
  if (castle) return (castle === 'short' ? 'O-O' : 'O-O-O') + suffix;

  const captures = captureSquare(before.board, move) !== null ? 'x' : '';
  if (piece.type === 'pawn') {
    const origin = captures ? squareName(move.from).charAt(0) : '';
    const promotion = move.promotion ? `=${LETTER[move.promotion]}` : '';
    return origin + captures + target + promotion + suffix;
  }
  return LETTER[piece.type] + disambiguation(before, move, piece) + captures + target + suffix;
}

function disambiguation(state: GameState, move: Move, piece: Piece): string {
  const rivals = legalMoves(state).filter((m) => {
    const other = state.board[m.from];
    return m.to === move.to && m.from !== move.from && isPiece(other) && other.type === piece.type;
  });
  if (rivals.length === 0) return '';
  const name = squareName(move.from);
  if (rivals.every((m) => fileOf(m.from) !== fileOf(move.from))) return name.charAt(0);
  if (rivals.every((m) => rankOf(m.from) !== rankOf(move.from))) return name.charAt(1);
  return name;
}
