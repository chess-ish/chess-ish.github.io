import {
  BISHOP_RAYS, KING_STEPS, KNIGHT_STEPS, PAWN_ATTACKS, QUEEN_RAYS, ROOK_RAYS, SQUARES,
  fileOf, isSquare, oppositeColor, pawnDirection, rankOf,
} from './geometry.ts';
import {
  castlingSquares, colorOf, findPiece, frozenSquares, isAttacked, isInCheck, isKingAttacked, isPiece,
} from './position.ts';
import { SENTINEL } from './types.ts';
import type {
  Board, CastleSide, CastlingRights, GameState, Move, Occupant, Piece, PromotionType, Seat, Square,
} from './types.ts';

/** The players exchange sides after every this many moves. */
export const ROTATION_INTERVAL = 5;

export const PROMOTIONS: readonly PromotionType[] = ['queen', 'rook', 'bishop', 'knight'];
const CASTLE_SIDES: readonly CastleSide[] = ['short', 'long'];

export type IllegalReason =
  | 'game-over'
  | 'invalid-square'
  | 'empty-square'
  | 'not-your-piece'
  | 'disabled'
  | 'frozen'
  | 'sentinel-cannot-capture'
  | 'sentinel-cannot-be-captured'
  | 'castling-not-allowed'
  | 'invalid-movement'
  | 'promotion-required'
  | 'promotion-not-allowed'
  | 'does-not-resolve-check'
  | 'exposes-king'
  | 'sentinel-gives-check'
  | 'check-before-swap';

/** Squares whose pieces may not move this turn. */
function immobileSquares(state: GameState): ReadonlySet<Square> {
  const squares = new Set(frozenSquares(state));
  if (state.disabled) {
    const square = findPiece(state.board, state.disabled.pieceId);
    if (square !== null) squares.add(square);
  }
  return squares;
}

/** Which side a king's move castles on, or null for any other move. */
export function castleSide(state: GameState, piece: Occupant, move: Move): CastleSide | null {
  if (!isPiece(piece) || piece.type !== 'king') return null;
  if (Math.abs(fileOf(move.from) - fileOf(move.to)) !== 2) return null;
  return (
    CASTLE_SIDES.find((side) => castlingSquares(state, piece.owner, side).kingTo === move.to) ?? null
  );
}

/** The square a move captures on, or null. En passant captures beside the target. */
export function captureSquare(board: Board, move: Move): Square | null {
  if (board[move.to] != null) return move.to;
  const piece = board[move.from];
  const enPassant = isPiece(piece) && piece.type === 'pawn' && fileOf(move.from) !== fileOf(move.to);
  return enPassant ? move.to - 8 * pawnDirection(piece.color) : null;
}

/** The board after a move: capture, castling rook and promotion included. */
export function boardAfter(state: GameState, move: Move): (Occupant | null)[] {
  const board = state.board.slice();
  const piece = board[move.from]!;
  const captured = captureSquare(state.board, move);
  if (captured !== null) board[captured] = null;
  board[move.from] = null;
  board[move.to] =
    move.promotion && isPiece(piece) ? { ...piece, type: move.promotion } : piece;
  const side = castleSide(state, piece, move);
  if (side) {
    const { rookFrom, rookTo } = castlingSquares(state, (piece as Piece).owner, side);
    board[rookTo] = board[rookFrom]!;
    board[rookFrom] = null;
  }
  return board;
}

/** Moves that follow piece movement and immobility but may still leave a king in check. */
function candidateMoves(state: GameState, from: Square, immobile: ReadonlySet<Square>): Move[] {
  const piece = state.board[from];
  if (piece == null) return [];
  if (piece === SENTINEL) {
    return ROOK_RAYS[from]!.flatMap((ray) => {
      const blocker = ray.findIndex((to) => state.board[to] != null);
      return (blocker < 0 ? ray : ray.slice(0, blocker)).map((to) => ({ from, to }));
    });
  }
  if (piece.owner !== state.turn || immobile.has(from)) return [];
  switch (piece.type) {
    case 'pawn': return pawnMoves(state, piece, from);
    case 'knight': return stepMoves(state.board, piece, from, KNIGHT_STEPS[from]!);
    case 'bishop': return slideMoves(state.board, piece, from, BISHOP_RAYS[from]!);
    case 'rook': return slideMoves(state.board, piece, from, ROOK_RAYS[from]!);
    case 'queen': return slideMoves(state.board, piece, from, QUEEN_RAYS[from]!);
    case 'king': return [
      ...stepMoves(state.board, piece, from, KING_STEPS[from]!),
      ...castlingMoves(state, piece, from, immobile),
    ];
  }
}

const isEnemy = (occupant: Occupant | null | undefined, piece: Piece): boolean =>
  isPiece(occupant) && occupant.owner !== piece.owner;

function stepMoves(board: Board, piece: Piece, from: Square, steps: readonly Square[]): Move[] {
  return steps
    .filter((to) => board[to] == null || isEnemy(board[to], piece))
    .map((to) => ({ from, to }));
}

function slideMoves(
  board: Board, piece: Piece, from: Square, rays: readonly (readonly Square[])[],
): Move[] {
  const moves: Move[] = [];
  for (const ray of rays) {
    for (const to of ray) {
      if (board[to] == null) {
        moves.push({ from, to });
        continue;
      }
      if (isEnemy(board[to], piece)) moves.push({ from, to });
      break;
    }
  }
  return moves;
}

function pawnMoves(state: GameState, piece: Piece, from: Square): Move[] {
  const { board } = state;
  const step = 8 * pawnDirection(piece.color);
  const startRank = piece.color === 'white' ? 1 : 6;
  const lastRank = piece.color === 'white' ? 7 : 0;
  const targets: Square[] = [];
  if (board[from + step] == null) {
    targets.push(from + step);
    if (rankOf(from) === startRank && board[from + 2 * step] == null) targets.push(from + 2 * step);
  }
  for (const to of PAWN_ATTACKS[piece.color][from]!) {
    if (isEnemy(board[to], piece) || to === state.enPassant) targets.push(to);
  }
  return targets.flatMap((to): Move[] =>
    rankOf(to) === lastRank
      ? PROMOTIONS.map((promotion) => ({ from, to, promotion }))
      : [{ from, to }],
  );
}

function castlingMoves(
  state: GameState, king: Piece, from: Square, immobile: ReadonlySet<Square>,
): Move[] {
  const rights = state.castling[king.owner];
  const enemy = oppositeColor(king.color);
  return CASTLE_SIDES.filter((side) => {
    if (!rights[side]) return false;
    const { kingTo, rookFrom } = castlingSquares(state, king.owner, side);
    if (immobile.has(rookFrom)) return false;
    const toRook = Math.sign(rookFrom - from);
    for (let s = from + toRook; s !== rookFrom; s += toRook) {
      if (state.board[s] != null) return false;
    }
    for (let s = from; s !== kingTo + toRook; s += toRook) {
      if (isAttacked(state.board, s, enemy)) return false;
    }
    return true;
  }).map((side) => ({ from, to: castlingSquares(state, king.owner, side).kingTo }));
}

function rightsAfter(state: GameState, seat: Seat, move: Move): CastlingRights {
  const touched = (square: Square): boolean => move.from === square || move.to === square;
  const keeps = (side: CastleSide): boolean => {
    const { kingFrom, rookFrom } = castlingSquares(state, seat, side);
    return state.castling[seat][side] && !touched(kingFrom) && !touched(rookFrom);
  };
  return { short: keeps('short'), long: keeps('long') };
}

/**
 * The position right after a legal move, before any exchange of sides, random
 * event or end of the game (RULES.md section 2, steps 2 to 5).
 */
export function positionAfter(state: GameState, move: Move): GameState {
  const { from, to } = move;
  const piece = state.board[from]!;
  const capturedAt = captureSquare(state.board, move);
  const captured = capturedAt === null ? null : (state.board[capturedAt] as Piece);
  const pawnMove = isPiece(piece) && piece.type === 'pawn';
  const irreversible = pawnMove || captured !== null;
  const { disabled } = state;
  return {
    ...state,
    board: boardAfter(state, move),
    turn: state.turn === 'A' ? 'B' : 'A',
    ply: state.ply + 1,
    castling: { A: rightsAfter(state, 'A', move), B: rightsAfter(state, 'B', move) },
    enPassant: pawnMove && Math.abs(to - from) === 16 ? (from + to) / 2 : null,
    halfmoveClock: irreversible ? 0 : state.halfmoveClock + 1,
    sentinelActive: state.sentinelActive || piece === SENTINEL,
    disabled: !disabled || disabled.pieceId === captured?.id || disabled.movesLeft === 1
      ? null
      : { ...disabled, movesLeft: 1 },
    captured: captured ? [...state.captured, captured] : state.captured,
    // Positions from before a capture or pawn move can never occur again.
    repetition: irreversible ? {} : state.repetition,
  };
}

/** Why a move that is otherwise well formed breaks king safety, or null. */
function kingSafetyProblem(state: GameState, move: Move): IllegalReason | null {
  const board = boardAfter(state, move);
  const own = colorOf(state, state.turn);
  if (isKingAttacked(board, own)) {
    return isInCheck(state) ? 'does-not-resolve-check' : 'exposes-king';
  }
  const sentinel = state.board[move.from] === SENTINEL;
  const beforeSwap = (state.ply + 1) % ROTATION_INTERVAL === 0;
  if (!(sentinel || beforeSwap) || !isKingAttacked(board, oppositeColor(own))) return null;
  // The Sentinel may not uncover a check on the opponent either (RULES.md 5.1).
  if (sentinel) return 'sentinel-gives-check';
  // After the exchange this army would move again and take the king, so a check
  // just before it is allowed only as mate (RULES.md 3.2).
  return hasLegalMove(positionAfter(state, move)) ? 'check-before-swap' : null;
}

/** Every legal move for the seat to move, optionally from one square only. */
export function legalMoves(state: GameState, from?: Square): Move[] {
  if (state.outcome) return [];
  const immobile = immobileSquares(state);
  return (from === undefined ? SQUARES : [from])
    .flatMap((square) => candidateMoves(state, square, immobile))
    .filter((move) => kingSafetyProblem(state, move) === null);
}

/** Like `legalMoves(state).length > 0`, but stops at the first one found. */
export function hasLegalMove(state: GameState): boolean {
  const immobile = immobileSquares(state);
  return SQUARES.some((square) =>
    candidateMoves(state, square, immobile).some((move) => kingSafetyProblem(state, move) === null),
  );
}

/** null if the move is legal, otherwise the most helpful reason it is not. */
export function explainIllegal(state: GameState, move: Move): IllegalReason | null {
  if (state.outcome) return 'game-over';
  const { from, to, promotion } = move;
  if (!isSquare(from) || !isSquare(to)) return 'invalid-square';
  const piece = state.board[from];
  if (piece == null) return 'empty-square';
  if (isPiece(piece)) {
    if (piece.owner !== state.turn) return 'not-your-piece';
    if (state.disabled?.pieceId === piece.id) return 'disabled';
    if (frozenSquares(state).includes(from)) return 'frozen';
    if (state.board[to] === SENTINEL) return 'sentinel-cannot-be-captured';
  } else if (to !== from && state.board[to] != null) {
    return 'sentinel-cannot-capture';
  }
  const candidates = candidateMoves(state, from, immobileSquares(state)).filter((m) => m.to === to);
  if (candidates.length === 0) {
    return castleSide(state, piece, move) ? 'castling-not-allowed' : 'invalid-movement';
  }
  const match = candidates.find((m) => m.promotion === promotion);
  if (!match) return candidates[0]!.promotion ? 'promotion-required' : 'promotion-not-allowed';
  return kingSafetyProblem(state, match);
}
