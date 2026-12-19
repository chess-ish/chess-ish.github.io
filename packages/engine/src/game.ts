import { opponent, parseSquare } from './geometry.ts';
import {
  boardAfter, captureSquare, castleSide, explainIllegal, hasLegalMove, legalMoves,
} from './moves.ts';
import type { IllegalReason } from './moves.ts';
import { castlingSquares, frozenSquares, isInCheck, isPiece } from './position.ts';
import { pick } from './random.ts';
import type { RandomSource } from './random.ts';
import { positionKey } from './repetition.ts';
import { rotate } from './rotation.ts';
import { SENTINEL } from './types.ts';
import type {
  CastlingRights, GameEvent, GameState, Move, MoveResult, Occupant, Outcome, Piece, PieceType,
  Seat, Square,
} from './types.ts';

export const ROTATION_INTERVAL = 5;
export const DISABLE_INTERVAL = 10;
export const DISABLE_DURATION = 2;
export const SENTINEL_START_SQUARES: readonly Square[] = ['d4', 'e4', 'd5', 'e5'].map(parseSquare);

export class IllegalMoveError extends Error {
  readonly reason: IllegalReason;
  constructor(reason: IllegalReason) {
    super(`Illegal move: ${reason}`);
    this.name = 'IllegalMoveError';
    this.reason = reason;
  }
}

const BACK_RANK: readonly PieceType[] = [
  'rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook',
];

export function createGame(options: { readonly sentinelSquare: Square }): GameState {
  if (!SENTINEL_START_SQUARES.includes(options.sentinelSquare)) {
    throw new RangeError('The Sentinel must start on d4, d5, e4 or e5');
  }
  const board: (Occupant | null)[] = Array<Occupant | null>(64).fill(null);
  for (let file = 0; file < 8; file++) {
    const name = 'abcdefgh'.charAt(file);
    const type = BACK_RANK[file]!;
    board[file] = { id: `A-${type}-${name}`, type, owner: 'A', color: 'white' };
    board[8 + file] = { id: `A-pawn-${name}`, type: 'pawn', owner: 'A', color: 'white' };
    board[48 + file] = { id: `B-pawn-${name}`, type: 'pawn', owner: 'B', color: 'black' };
    board[56 + file] = { id: `B-${type}-${name}`, type, owner: 'B', color: 'black' };
  }
  board[options.sentinelSquare] = SENTINEL;
  const state: GameState = {
    schema: 1,
    board,
    seats: { white: 'A', black: 'B' },
    turn: 'A',
    ply: 0,
    castling: { A: { short: true, long: true }, B: { short: true, long: true } },
    enPassant: null,
    halfmoveClock: 0,
    sentinelActive: false,
    disabled: null,
    captured: [],
    repetition: {},
    outcome: null,
  };
  return { ...state, repetition: { [positionKey(state)]: 1 } };
}

export const randomSentinelSquare = (random: RandomSource): Square =>
  pick(SENTINEL_START_SQUARES, random);

function rightsAfter(state: GameState, seat: Seat, move: Move): CastlingRights {
  const touched = (square: Square): boolean => move.from === square || move.to === square;
  const keeps = (side: 'short' | 'long'): boolean => {
    const { kingFrom, rookFrom } = castlingSquares(state, seat, side);
    return state.castling[seat][side] && !touched(kingFrom) && !touched(rookFrom);
  };
  return { short: keeps('short'), long: keeps('long') };
}

/**
 * Steps 2 to 5 of RULES.md section 2: the move itself, without rotation, random
 * events or end-of-game checks. The move must already be known to be legal.
 */
export function playMove(state: GameState, move: Move): MoveResult {
  const { from, to } = move;
  const piece = state.board[from]!;
  const capturedAt = captureSquare(state.board, move);
  const captured = capturedAt === null ? null : (state.board[capturedAt] as Piece);
  const pawnMove = isPiece(piece) && piece.type === 'pawn';
  const irreversible = pawnMove || captured !== null;
  const activates = piece === SENTINEL && !state.sentinelActive;

  const events: GameEvent[] = [{
    type: 'moved', seat: state.turn, piece, from, to,
    castle: castleSide(state, piece, move), promotion: move.promotion ?? null,
  }];
  if (captured && capturedAt !== null) {
    events.push({ type: 'captured', piece: captured, square: capturedAt, enPassant: capturedAt !== to });
  }
  if (activates) events.push({ type: 'sentinelActivated', seat: state.turn });

  let { disabled } = state;
  if (disabled && disabled.pieceId === captured?.id) disabled = null;
  else if (disabled?.movesLeft === 2) disabled = { ...disabled, movesLeft: 1 };
  else if (disabled) {
    events.push({ type: 'released', pieceId: disabled.pieceId });
    disabled = null;
  }

  const next: GameState = {
    ...state,
    board: boardAfter(state, move),
    turn: opponent(state.turn),
    ply: state.ply + 1,
    castling: { A: rightsAfter(state, 'A', move), B: rightsAfter(state, 'B', move) },
    enPassant: pawnMove && Math.abs(to - from) === 16 ? (from + to) / 2 : null,
    halfmoveClock: irreversible ? 0 : state.halfmoveClock + 1,
    sentinelActive: state.sentinelActive || activates,
    disabled,
    captured: captured ? [...state.captured, captured] : state.captured,
    // Positions from before a capture or pawn move can never occur again.
    repetition: irreversible ? {} : state.repetition,
  };

  const before = frozenIds(state);
  const after = frozenIds(next);
  const frozen = after.filter((id) => !before.includes(id));
  const thawed = before.filter((id) => !after.includes(id) && id !== captured?.id);
  if (frozen.length || thawed.length) events.push({ type: 'freezeChanged', frozen, thawed });
  return { state: next, events };
}

const frozenIds = (state: GameState): string[] =>
  frozenSquares(state).map((square) => (state.board[square] as Piece).id);

/** Endings that depend only on the position (RULES.md section 2, step 6). */
function positionOutcome(state: GameState): Outcome | null {
  if (!hasLegalMove(state)) {
    return isInCheck(state)
      ? { winner: opponent(state.turn), reason: 'checkmate' }
      : { winner: null, reason: 'stalemate' };
  }
  // With a frozen king even a lone knight can mate, so only bare kings are dead.
  if (hasOnlyKing(state, 'A') && hasOnlyKing(state, 'B')) {
    return { winner: null, reason: 'dead_position' };
  }
  if (state.halfmoveClock >= 100) return { winner: null, reason: 'fifty_move' };
  return null;
}

const hasOnlyKing = (state: GameState, seat: Seat): boolean =>
  state.board.every((p) => !isPiece(p) || p.owner !== seat || p.type === 'king');

/**
 * The seat whose piece is disabled by the most recent event: A after move 10,
 * B after move 20, and so on. Taking "the player to move" instead would always
 * mean seat A, because every event follows an even number of moves.
 */
export const disableTarget = (ply: number): Seat =>
  Math.floor(ply / DISABLE_INTERVAL) % 2 === 1 ? 'A' : 'B';

/**
 * Pieces the random event may disable. Excludes any piece whose loss could turn
 * into checkmate or stalemate before its owner's next move, so that chance never
 * decides a game (RULES.md 4).
 */
export function disableCandidates(state: GameState): Piece[] {
  const target = disableTarget(state.ply);
  // Positions in which the target may have to move without the piece. Those with
  // no legal move anyway are ignored: the disable makes no difference there.
  const turns = target === state.turn
    ? [state]
    : legalMoves(state).map((move) => playMove(state, move).state).filter(hasLegalMove);
  return state.board.filter((p): p is Piece =>
    isPiece(p) && p.owner === target && p.type !== 'king' &&
    turns.every((turn) => hasLegalMove({ ...turn, disabled: { pieceId: p.id, movesLeft: 1 } })),
  );
}

type ChooseDisabled = (candidates: readonly Piece[]) => Piece | null;

/** The whole move, in the order fixed by RULES.md section 2. */
export function resolveMove(state: GameState, move: Move, choose: ChooseDisabled): MoveResult {
  const reason = explainIllegal(state, move);
  if (reason) throw new IllegalMoveError(reason);

  const played = playMove(state, move);
  let next = played.state;
  const events = [...played.events];
  const finish = (outcome: Outcome | null): MoveResult => {
    if (isInCheck(next)) events.push({ type: 'check', seat: next.turn });
    if (outcome) events.push({ type: 'ended', outcome });
    return { state: { ...next, outcome }, events };
  };

  const outcome = positionOutcome(next);
  if (outcome) return finish(outcome);

  if (next.ply % ROTATION_INTERVAL === 0) {
    next = rotate(next);
    events.push({ type: 'rotated', ...next.seats });
  }
  if (next.ply % DISABLE_INTERVAL === 0) {
    const chosen = choose(disableCandidates(next));
    if (chosen) {
      next = { ...next, disabled: { pieceId: chosen.id, movesLeft: DISABLE_DURATION } };
      events.push({ type: 'disabled', pieceId: chosen.id, owner: chosen.owner });
    } else {
      events.push({ type: 'disableSkipped' });
    }
  }

  const key = positionKey(next);
  const count = (next.repetition[key] ?? 0) + 1;
  next = { ...next, repetition: { ...next.repetition, [key]: count } };
  return finish(count >= 3 ? { winner: null, reason: 'repetition' } : null);
}

/** Plays a move. Throws IllegalMoveError if it is not legal. */
export function applyMove(state: GameState, move: Move, random: RandomSource): MoveResult {
  return resolveMove(state, move, (pieces) => (pieces.length ? pick(pieces, random) : null));
}

/** Endings that do not come from a move. */

function end(state: GameState, outcome: Outcome): GameState {
  if (state.outcome) throw new Error('The game is already over');
  return { ...state, outcome };
}

export const resign = (state: GameState, seat: Seat): GameState =>
  end(state, { winner: opponent(seat), reason: 'resignation' });

export const agreeDraw = (state: GameState): GameState =>
  end(state, { winner: null, reason: 'agreement' });

export const abandon = (state: GameState, seat: Seat): GameState =>
  end(state, { winner: opponent(seat), reason: 'abandonment' });

/** A player out of time loses, unless the opponent has only a king. */
export const timeOut = (state: GameState, seat: Seat): GameState =>
  end(state, {
    winner: hasOnlyKing(state, opponent(seat)) ? null : opponent(seat),
    reason: 'timeout',
  });
