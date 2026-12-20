import { findPiece, isPiece } from '@chess-ish/engine';
import type { GameState, Occupant, Piece, Square } from '@chess-ish/engine';

/** What the board showed before, as far as the animation of the next move needs it. */
export interface Shown {
  readonly state: GameState;
  readonly flipped: boolean;
  /**
   * The board turned on screen with this move, so it has to be animated as a whole.
   * That happens when the players exchange sides and the view follows the player's pieces.
   */
  readonly turned: boolean;
  /** Where each figure stood before the move. Empty unless turned. */
  readonly from: ReadonlyMap<string, Square>;
  readonly captured: { readonly piece: Piece; readonly square: Square } | null;
}

export const keyOf = (occupant: Occupant): string => (isPiece(occupant) ? occupant.id : 'sentinel');

const still = (state: GameState, flipped: boolean): Shown =>
  ({ state, flipped, turned: false, from: new Map(), captured: null });

export const firstShown = still;

/** Compares two positions. Only a step to the next move is animated in full. */
export function nextShown(before: Shown, state: GameState, flipped: boolean): Shown {
  if (state.ply !== before.state.ply + 1) return still(state, flipped);
  const turned = flipped !== before.flipped;
  const taken = state.captured.length > before.state.captured.length ? state.captured.at(-1)! : null;
  const takenAt = taken && findPiece(before.state.board, taken.id);
  return {
    state, flipped, turned,
    from: new Map(turned
      ? before.state.board.flatMap((o, square) => (o ? [[keyOf(o), square] as const] : []))
      : []),
    captured: taken && takenAt !== null ? { piece: taken, square: takenAt } : null,
  };
}
