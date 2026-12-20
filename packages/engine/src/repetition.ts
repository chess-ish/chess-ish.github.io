import { captureSquare, legalMoves } from './moves.ts';
import { colorOf, findPiece, isPiece } from './position.ts';
import type { GameState, Piece } from './types.ts';

const LETTER: Readonly<Record<Piece['type'], string>> = {
  king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p',
};

/**
 * Identifies a position for the repetition rule (RULES.md 6): the pieces by
 * colour, the colour to move, which player plays White, castling rights by
 * colour, a usable en passant square and the disabled piece.
 */
export function positionKey(state: GameState): string {
  let board = '';
  for (let s = 0; s < 64; s++) {
    const p = state.board[s];
    if (p == null) board += '.';
    else if (!isPiece(p)) board += state.sentinelActive ? '*' : '+';
    else board += p.color === 'white' ? LETTER[p.type].toUpperCase() : LETTER[p.type];
  }
  const { white, black } = state.seats;
  const rights = [white, black]
    .map((seat) => `${Number(state.castling[seat].short)}${Number(state.castling[seat].long)}`)
    .join('');
  const ep = state.enPassant !== null && canCaptureEnPassant(state) ? String(state.enPassant) : '-';
  const { disabled } = state;
  const square = disabled && findPiece(state.board, disabled.pieceId);
  const dis = disabled && square !== null ? `${square}:${disabled.movesLeft}` : '-';
  return [board, colorOf(state, state.turn) === 'white' ? 'w' : 'b', white, rights, ep, dis].join('|');
}

function canCaptureEnPassant(state: GameState): boolean {
  return legalMoves(state).some(
    (move) => move.to === state.enPassant && captureSquare(state.board, move) !== null,
  );
}
