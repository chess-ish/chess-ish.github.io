import { oppositeColor, rotateSquare } from './geometry.ts';
import { isPiece } from './position.ts';
import type { GameState, Occupant, Piece } from './types.ts';

const recolor = (piece: Piece): Piece => ({ ...piece, color: oppositeColor(piece.color) });
const recolorOccupant = (o: Occupant | null): Occupant | null => (isPiece(o) ? recolor(o) : o);

/**
 * Turns the position by 180 degrees and exchanges the players' colours, as one
 * complete new state (RULES.md 3.1). Everything that belongs to a seat or a
 * piece (turn, castling rights, disabled piece, clocks) is untouched.
 */
export function rotate(state: GameState): GameState {
  return {
    ...state,
    board: state.board.map(recolorOccupant).reverse(),
    seats: { white: state.seats.black, black: state.seats.white },
    enPassant: state.enPassant === null ? null : rotateSquare(state.enPassant),
    captured: state.captured.map(recolor),
  };
}
