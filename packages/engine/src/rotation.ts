import { opponent } from './geometry.ts';
import { isPiece } from './position.ts';
import type { GameState, Occupant, Piece } from './types.ts';

const handOver = (piece: Piece): Piece => ({ ...piece, owner: opponent(piece.owner) });
const handOverOccupant = (o: Occupant | null): Occupant | null => (isPiece(o) ? handOver(o) : o);

/**
 * The players exchange sides (RULES.md 3.1): each takes over the other's army,
 * with its colour, its place on the board and its castling rights. Nothing on
 * the board moves. En passant lapses, because the army that has just moved
 * moves again. One complete new state, so nothing ever half agrees.
 */
export function rotate(state: GameState): GameState {
  return {
    ...state,
    board: state.board.map(handOverOccupant),
    seats: { white: state.seats.black, black: state.seats.white },
    castling: { A: state.castling.B, B: state.castling.A },
    enPassant: null,
    captured: state.captured.map(handOver),
  };
}
