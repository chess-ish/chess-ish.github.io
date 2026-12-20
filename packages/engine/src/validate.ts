import { SENTINEL_START_SQUARES, createGame, disableTarget } from './game.ts';
import { isSquare, opponent, pawnDirection, rankOf } from './geometry.ts';
import { castlingSquares, colorOf, findPiece, isInCheck, isPiece } from './position.ts';
import type { CastleSide, EndReason, GameState, Outcome, Piece, Seat } from './types.ts';

export class InvalidStateError extends Error {
  constructor(problem: string) {
    super(`Invalid game state: ${problem}`);
    this.name = 'InvalidStateError';
  }
}

function require(condition: boolean, problem: string): asserts condition {
  if (!condition) throw new InvalidStateError(problem);
}

type Fields = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isSeat = (value: unknown): value is Seat => value === 'A' || value === 'B';

const ALL_PIECES: ReadonlyMap<string, Piece> = new Map(
  createGame({ sentinelSquare: SENTINEL_START_SQUARES[0]! })
    .board.filter(isPiece).map((p) => [p.id, p]),
);
const PROMOTED = ['queen', 'rook', 'bishop', 'knight'];

const END_REASONS: Readonly<Record<EndReason, 'win' | 'draw' | 'either'>> = {
  checkmate: 'win', resignation: 'win', abandonment: 'win', timeout: 'either',
  stalemate: 'draw', dead_position: 'draw', fifty_move: 'draw', repetition: 'draw', agreement: 'draw',
};
/** These end the game before a due exchange of sides takes place. */
const ENDS_BEFORE_ROTATION: readonly EndReason[] =
  ['checkmate', 'stalemate', 'dead_position', 'fifty_move'];

/**
 * Checks untrusted data, such as a stored game, against the shape of GameState
 * and the invariants in RULES.md section 7. Returns the same value, typed.
 */
export function validateState(value: unknown): GameState {
  checkShape(value);
  checkInvariants(value);
  return value;
}

function checkPiece(value: unknown): asserts value is Piece {
  require(isObject(value), 'malformed piece');
  const original = typeof value.id === 'string' ? ALL_PIECES.get(value.id) : undefined;
  require(original !== undefined, `unknown piece ${String(value.id)}`);
  require(isSeat(value.owner), `${original.id} has no owner`);
  require(value.color === original.color, `${original.id} has the wrong colour`);
  const promoted = original.type === 'pawn' && PROMOTED.includes(value.type as string);
  require(value.type === original.type || promoted, `${original.id} has the wrong type`);
}

function checkOutcome(value: unknown): asserts value is Outcome | null {
  if (value === null) return;
  require(isObject(value), 'malformed outcome');
  const { winner, reason } = value;
  require(typeof reason === 'string' && Object.hasOwn(END_REASONS, reason), 'unknown end reason');
  require(winner === null || isSeat(winner), 'unknown winner');
  const kind = END_REASONS[reason as EndReason];
  require(kind === 'either' || (kind === 'draw') === (winner === null), 'winner contradicts reason');
}

function checkShape(value: unknown): asserts value is GameState {
  require(isObject(value), 'not an object');
  require(value.schema === 1, 'unsupported schema');
  const { board, seats, castling, disabled, captured, repetition } = value;
  require(Array.isArray(board) && board.length === 64, 'board must have 64 squares');
  for (const occupant of board) {
    if (occupant !== null && occupant !== 'sentinel') checkPiece(occupant);
  }
  require(isObject(seats) && isSeat(seats.white) && seats.black === opponent(seats.white), 'bad seats');
  require(isSeat(value.turn), 'bad turn');
  require(isCount(value.ply), 'bad ply');
  require(isCount(value.halfmoveClock) && value.halfmoveClock <= value.ply, 'bad halfmove clock');
  require(isObject(castling), 'bad castling rights');
  for (const seat of ['A', 'B']) {
    const rights = castling[seat];
    require(
      isObject(rights) && typeof rights.short === 'boolean' && typeof rights.long === 'boolean',
      'bad castling rights',
    );
  }
  require(value.enPassant === null || isSquare(value.enPassant), 'bad en passant square');
  require(typeof value.sentinelActive === 'boolean', 'bad Sentinel status');
  require(
    disabled === null || (isObject(disabled) && typeof disabled.pieceId === 'string' &&
      (disabled.movesLeft === 1 || disabled.movesLeft === 2)),
    'bad disabled piece',
  );
  require(Array.isArray(captured), 'bad captured list');
  captured.forEach(checkPiece);
  require(
    isObject(repetition) && Object.values(repetition).every((n) => isCount(n) && n >= 1 && n <= 3),
    'bad repetition record',
  );
  checkOutcome(value.outcome);
}

function checkInvariants(state: GameState): void {
  const { board, ply, outcome, disabled, enPassant } = state;
  const pieces = board.filter(isPiece);
  const all = [...pieces, ...state.captured];
  require(all.length === 32 && new Set(all.map((p) => p.id)).size === 32, 'pieces missing or duplicated');
  require(board.filter((o) => o === 'sentinel').length === 1, 'there must be exactly one Sentinel');
  require(!state.captured.some((p) => p.type === 'king'), 'a king was captured');
  require(all.every((p) => p.color === colorOf(state, p.owner)), 'a piece has the wrong owner');
  require(
    board.every((p, s) => !isPiece(p) || p.type !== 'pawn' || (rankOf(s) > 0 && rankOf(s) < 7)),
    'a pawn stands on the last rank',
  );

  const boundary = ply > 0 && ply % 5 === 0;
  const unrotated = boundary && outcome !== null && ENDS_BEFORE_ROTATION.includes(outcome.reason);
  const rotations = Math.floor(ply / 5) - Number(unrotated);
  // A stalemate may also come right after the exchange (RULES.md 3.2).
  const either = boundary && outcome?.reason === 'stalemate';
  require(either || state.seats.white === (rotations % 2 === 0 ? 'A' : 'B'), 'colours do not match the move count');
  require(state.turn === (ply % 2 === 0 ? 'A' : 'B'), 'turn does not match the move count');
  require(!isInCheck(state, opponent(state.turn)), 'the player who just moved is in check');

  require(
    state.sentinelActive || SENTINEL_START_SQUARES.includes(board.indexOf('sentinel')),
    'the Sentinel moved without being activated',
  );
  for (const seat of ['A', 'B'] as const) {
    for (const side of ['short', 'long'] as const) {
      if (state.castling[seat][side]) checkCastling(state, seat, side);
    }
  }
  if (enPassant !== null) {
    // The pawn that just moved belongs to the seat not to move.
    const direction = pawnDirection(colorOf(state, opponent(state.turn)));
    const pawn = board[enPassant + 8 * direction];
    require(
      rankOf(enPassant) === (direction === 1 ? 2 : 5) && board[enPassant] === null &&
        board[enPassant - 8 * direction] === null &&
        isPiece(pawn) && pawn.type === 'pawn' && pawn.owner !== state.turn,
      'en passant square has no matching pawn',
    );
  }
  if (disabled) {
    const square = findPiece(board, disabled.pieceId);
    const piece = square === null ? null : board[square];
    require(isPiece(piece) && piece.type !== 'king', 'disabled piece is missing or a king');
    require(ply >= 10 && ply % 10 === 2 - disabled.movesLeft, 'disable does not match the move count');
    require(piece.owner === disableTarget(ply), 'wrong player has a disabled piece');
  }
}

function checkCastling(state: GameState, seat: Seat, side: CastleSide): void {
  const { kingFrom, rookFrom } = castlingSquares(state, seat, side);
  const first = colorOf(state, seat) === 'white' ? 'A' : 'B';
  const king = state.board[kingFrom];
  const rook = state.board[rookFrom];
  require(
    // Ids start with the first owner of the army, which is White's for seat A.
    isPiece(king) && king.id === `${first}-king-e` &&
      isPiece(rook) && rook.id === `${first}-rook-${side === 'short' ? 'h' : 'a'}`,
    'castling right without king and rook at home',
  );
}
