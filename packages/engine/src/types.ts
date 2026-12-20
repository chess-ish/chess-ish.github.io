/** A person in the game. Never changes; only the colour a seat plays changes. */
export type Seat = 'A' | 'B';
export type Color = 'white' | 'black';

/** 0 = a1, 1 = b1, ... 63 = h8. */
export type Square = number;

export type PieceType = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';
export type PromotionType = 'queen' | 'rook' | 'bishop' | 'knight';

export interface Piece {
  /** Stable for the whole game, including through promotion. Starts with the first owner. */
  readonly id: string;
  readonly type: PieceType;
  /** The player controlling the piece now. Changes when the players exchange sides. */
  readonly owner: Seat;
  /** Never changes. */
  readonly color: Color;
}

/** The Sentinel is neutral: it has no owner and no colour. */
export const SENTINEL = 'sentinel';
export type Occupant = Piece | typeof SENTINEL;
export type Board = readonly (Occupant | null)[];

export interface Move {
  readonly from: Square;
  readonly to: Square;
  readonly promotion?: PromotionType;
}

export interface CastlingRights {
  readonly short: boolean;
  readonly long: boolean;
}

export interface DisabledPiece {
  readonly pieceId: string;
  readonly movesLeft: 1 | 2;
}

export type EndReason =
  | 'checkmate'
  | 'stalemate'
  | 'dead_position'
  | 'fifty_move'
  | 'repetition'
  | 'agreement'
  | 'resignation'
  | 'timeout'
  | 'abandonment';

export interface Outcome {
  /** null means a draw. */
  readonly winner: Seat | null;
  readonly reason: EndReason;
}

/** Immutable and JSON-safe. See docs/RULES.md for the meaning of each field. */
export interface GameState {
  readonly schema: 1;
  readonly board: Board;
  readonly seats: { readonly white: Seat; readonly black: Seat };
  readonly turn: Seat;
  /** Completed moves. */
  readonly ply: number;
  readonly castling: Readonly<Record<Seat, CastlingRights>>;
  /** The square a pawn just passed over, for the next move only. */
  readonly enPassant: Square | null;
  readonly halfmoveClock: number;
  readonly sentinelActive: boolean;
  readonly disabled: DisabledPiece | null;
  readonly captured: readonly Piece[];
  /** Position key to number of occurrences since the last capture or pawn move. */
  readonly repetition: Readonly<Record<string, number>>;
  readonly outcome: Outcome | null;
}

export type CastleSide = 'short' | 'long';

/** `rotated` means the players exchanged sides; `white` and `black` are the new seats. */
export type GameEvent =
  | {
      readonly type: 'moved';
      readonly seat: Seat;
      readonly piece: Occupant;
      readonly from: Square;
      readonly to: Square;
      readonly castle: CastleSide | null;
      readonly promotion: PromotionType | null;
    }
  | {
      readonly type: 'captured';
      readonly piece: Piece;
      readonly square: Square;
      readonly enPassant: boolean;
    }
  | { readonly type: 'sentinelActivated'; readonly seat: Seat }
  | {
      readonly type: 'freezeChanged';
      readonly frozen: readonly string[];
      readonly thawed: readonly string[];
    }
  | { readonly type: 'released'; readonly pieceId: string }
  | { readonly type: 'rotated'; readonly white: Seat; readonly black: Seat }
  | { readonly type: 'disabled'; readonly pieceId: string; readonly owner: Seat }
  | { readonly type: 'disableSkipped' }
  | { readonly type: 'check'; readonly seat: Seat }
  | { readonly type: 'ended'; readonly outcome: Outcome };

export interface MoveResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}
