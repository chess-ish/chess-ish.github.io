import {
  explainIllegal, fileOf, findPiece, frozenSquares, isInCheck, isPiece, kingSquare, rankOf,
  squareAt, squareName, colorOf,
} from '@chess-ish/engine';
import type { GameState, IllegalReason, Square } from '@chess-ish/engine';
import { occupantName } from '../text.ts';

/** Column and row on screen, counted from the top left. */
export const toScreen = (square: Square, flipped: boolean): { column: number; row: number } =>
  flipped
    ? { column: 7 - fileOf(square), row: rankOf(square) }
    : { column: fileOf(square), row: 7 - rankOf(square) };

export function fromScreen(column: number, row: number, flipped: boolean): Square | null {
  if (column < 0 || column > 7 || row < 0 || row > 7) return null;
  return flipped ? squareAt(7 - column, row) : squareAt(column, 7 - row);
}

export interface Marks {
  readonly frozen: ReadonlySet<Square>;
  readonly disabled: { readonly square: Square; readonly movesLeft: number } | null;
  readonly check: Square | null;
}

export function boardMarks(state: GameState): Marks {
  const disabled = state.disabled && findPiece(state.board, state.disabled.pieceId);
  return {
    frozen: new Set(frozenSquares(state)),
    disabled: state.disabled && disabled !== null
      ? { square: disabled, movesLeft: state.disabled.movesLeft } : null,
    check: isInCheck(state) ? kingSquare(state.board, colorOf(state, state.turn)) : null,
  };
}

/** Why the piece on a square cannot be picked up at all, or null if it can. */
export function pickUpProblem(state: GameState, from: Square): IllegalReason | null {
  const reason = explainIllegal(state, { from, to: from });
  const blocking: readonly IllegalReason[] =
    ['game-over', 'empty-square', 'not-your-piece', 'disabled', 'frozen'];
  return reason && blocking.includes(reason) ? reason : null;
}

/** Spoken description of a square. */
export function squareLabel(state: GameState, square: Square, marks: Marks, isTarget: boolean): string {
  const occupant = state.board[square];
  const parts = [squareName(square), occupant ? occupantName(occupant) : 'empty'];
  if (marks.frozen.has(square)) parts.push('frozen');
  if (marks.disabled?.square === square) parts.push(`disabled, ${marks.disabled.movesLeft} moves left`);
  if (marks.check === square) parts.push('in check');
  if (!isPiece(occupant) && occupant) parts.push(state.sentinelActive ? 'awake' : 'asleep');
  if (isTarget) parts.push('legal move');
  return parts.join(', ');
}
