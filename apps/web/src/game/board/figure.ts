import type { Color, Occupant, PieceType } from '@chess-ish/engine';

/** A figure for pictures outside a game. */
export const figure = (type: PieceType, color: Color = 'white'): Occupant =>
  ({ id: `${color}-${type}`, type, owner: color === 'white' ? 'A' : 'B', color });
