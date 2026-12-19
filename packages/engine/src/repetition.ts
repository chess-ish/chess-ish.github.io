import { rotateSquare } from './geometry.ts';
import { captureSquare, legalMoves } from './moves.ts';
import { findPiece, isPiece } from './position.ts';
import type { GameState, Piece, Square } from './types.ts';

const LETTER: Readonly<Record<Piece['type'], string>> = {
  king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p',
};

/**
 * Identifies a position for the repetition rule (RULES.md 6). Rotations are
 * undone first, so a position and its rotated twin share a key.
 */
export function positionKey(state: GameState): string {
  const upright = state.seats.white === 'A';
  const normal = (square: Square): Square => (upright ? square : rotateSquare(square));
  let board = '';
  for (let s = 0; s < 64; s++) {
    const p = state.board[normal(s)];
    if (p == null) board += '.';
    else if (!isPiece(p)) board += state.sentinelActive ? '*' : '+';
    else board += p.owner === 'A' ? LETTER[p.type].toUpperCase() : LETTER[p.type];
  }
  const rights = (['A', 'B'] as const)
    .map((seat) => `${Number(state.castling[seat].short)}${Number(state.castling[seat].long)}`)
    .join('');
  const ep = state.enPassant !== null && canCaptureEnPassant(state) ? normal(state.enPassant) : '-';
  const { disabled } = state;
  const square = disabled && findPiece(state.board, disabled.pieceId);
  const dis = disabled && square !== null ? `${normal(square)}:${disabled.movesLeft}` : '-';
  return [board, state.turn, rights, ep, dis].join('|');
}

function canCaptureEnPassant(state: GameState): boolean {
  return legalMoves(state).some(
    (move) => move.to === state.enPassant && captureSquare(state.board, move) !== null,
  );
}
