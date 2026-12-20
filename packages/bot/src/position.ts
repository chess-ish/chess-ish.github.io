import { colorOf, findPiece, isPiece, ROTATION_INTERVAL } from '@chess-ish/engine';
import type { GameState, Move, PieceType, PromotionType } from '@chess-ish/engine';
import {
  B, BISHOP, BISHOP_RAYS, KEY_HI, KEY_LO, KING, KING_STEPS, KNIGHT, KNIGHT_STEPS, K_ACTIVE,
  K_DISABLED, K_EN_PASSANT, K_PIECE, K_PLY, K_RIGHTS, K_SWAPPED, K_TURN, PAWN, PAWN_ATTACKS, PHASE, QUEEN,
  QUEEN_RAYS, RIGHTS_KEPT, ROOK, ROOK_RAYS, SCORE_EG, SCORE_MG, SENTINEL,
} from './tables.ts';

/** A move packed into a number: from, to, promotion type and kind. */
export type PackedMove = number;
const CASTLE = 1 << 15;
const EN_PASSANT = 1 << 16;
export const from = (m: PackedMove): number => m & 63;
export const to = (m: PackedMove): number => (m >> 6) & 63;
export const promotion = (m: PackedMove): number => (m >> 12) & 7;
const pack = (a: number, b: number, promo = 0, kind = 0): PackedMove => a | (b << 6) | (promo << 12) | kind;

const TYPES: Readonly<Record<PieceType, number>> = {
  pawn: PAWN, knight: KNIGHT, bishop: BISHOP, rook: ROOK, queen: QUEEN, king: KING,
};
const PROMOTION_NAMES: Readonly<Record<number, PromotionType>> = {
  [QUEEN]: 'queen', [ROOK]: 'rook', [BISHOP]: 'bishop', [KNIGHT]: 'knight',
};
const PROMOTION_TYPES = [QUEEN, KNIGHT, ROOK, BISHOP];

const MAX_DEPTH = 256;
/** Fields saved before each move so that it can be taken back. */
const UNDO_FIELDS = 16;

/** Combines both hash halves into one exact number, for use in a Set. */
const exact = (lo: number, hi: number): number => (hi & 0x1fffff) * 4294967296 + (lo >>> 0);

/**
 * A position that is changed in place, for speed. It follows the same rules as
 * the engine, including the exchange of sides, but never draws random pieces:
 * the search handles chance itself. Tests compare its moves with the engine's.
 *
 * Pieces and the side to move are stored by colour. The players alternate, but
 * after an exchange the same colour moves twice, so the seat to move follows
 * from the move count, and `swapped` tells which seat plays which colour.
 */
export class Position {
  readonly board = new Uint8Array(64);
  /** The colour to move: 0 for White, 1 for Black. */
  turn = 0;
  /** 1 while seat B plays White. */
  swapped = 0;
  ply = 0;
  rights = 0;
  enPassant = -1;
  halfmoves = 0;
  sentinel = -1;
  active = 0;
  disabled = -1;
  disabledLeft = 0;
  readonly kings = [0, 0];
  lo = 0;
  hi = 0;
  /** Sums of SCORE_MG, SCORE_EG and PHASE over the board. */
  mg = 0;
  eg = 0;
  phase = 0;
  private readonly undo = new Int32Array(MAX_DEPTH * UNDO_FIELDS);
  private depth = 0;
  private readonly pathLo = new Int32Array(MAX_DEPTH);
  private readonly pathHi = new Int32Array(MAX_DEPTH);
  private readonly played = new Set<number>();

  static from(state: GameState): Position {
    const p = new Position();
    state.board.forEach((o, s) => {
      if (o === null) return;
      p.put(s, isPiece(o) ? TYPES[o.type] | (o.color === 'black' ? B : 0) : SENTINEL);
    });
    p.turn = colorOf(state, state.turn) === 'white' ? 0 : 1;
    p.swapped = state.seats.white === 'B' ? 1 : 0;
    p.ply = state.ply;
    const white = state.castling[state.seats.white];
    const black = state.castling[state.seats.black];
    p.rights = Number(white.short) | (Number(white.long) << 1) | (Number(black.short) << 2) | (Number(black.long) << 3);
    p.enPassant = state.enPassant ?? -1;
    p.halfmoves = state.halfmoveClock;
    p.active = Number(state.sentinelActive);
    if (p.turn) p.toggle(K_TURN);
    if (p.swapped) p.toggle(K_SWAPPED);
    if (p.active) p.toggle(K_ACTIVE);
    p.toggle(K_RIGHTS + p.rights);
    p.toggleEnPassant();
    if (state.disabled) {
      p.disable(findPiece(state.board, state.disabled.pieceId)!, state.disabled.movesLeft);
    }
    for (const key of Object.keys(state.repetition)) p.played.add(hashOfKey(key));
    return p;
  }

  /** The engine's form of a packed move. */
  toMove(m: PackedMove): Move {
    const type = PROMOTION_NAMES[promotion(m)];
    return { from: from(m), to: to(m), ...(type && { promotion: type }) };
  }

  /** Whether the next move is the last before the players exchange sides. */
  beforeSwap(): boolean {
    return (this.ply + 1) % ROTATION_INTERVAL === 0;
  }

  private toggle(key: number): void {
    this.lo ^= KEY_LO[key]!;
    this.hi ^= KEY_HI[key]!;
  }

  private put(square: number, piece: number): void {
    this.board[square] = piece;
    this.toggle(K_PIECE + piece * 64 + square);
    if (piece === SENTINEL) {
      this.sentinel = square;
      return;
    }
    this.mg += SCORE_MG[piece * 64 + square]!;
    this.eg += SCORE_EG[piece * 64 + square]!;
    this.phase += PHASE[piece & 7]!;
    if ((piece & 7) === KING) this.kings[piece >> 3] = square;
  }

  private take(square: number): void {
    const piece = this.board[square]!;
    this.board[square] = 0;
    this.toggle(K_PIECE + piece * 64 + square);
    if (piece === SENTINEL) return;
    this.mg -= SCORE_MG[piece * 64 + square]!;
    this.eg -= SCORE_EG[piece * 64 + square]!;
    this.phase -= PHASE[piece & 7]!;
  }

  /** The en passant square matters only if a pawn stands ready to use it. */
  private toggleEnPassant(): void {
    if (this.enPassant < 0) return;
    const pawn = PAWN | (this.turn << 3);
    for (const s of PAWN_ATTACKS[this.turn ^ 1]![this.enPassant]!) {
      if (this.board[s] === pawn) {
        this.toggle(K_EN_PASSANT + this.enPassant);
        return;
      }
    }
  }

  /** Marks a piece as disabled, or none with -1. Taking back the last move restores the old mark. */
  disable(square: number, movesLeft: number): void {
    if (this.disabled >= 0) this.toggle(K_DISABLED + this.disabledLeft * 64 - 64 + this.disabled);
    this.disabled = square;
    this.disabledLeft = movesLeft;
    if (square >= 0) this.toggle(K_DISABLED + movesLeft * 64 - 64 + square);
  }

  isAttacked(square: number, by: number): boolean {
    const { board } = this;
    const side = by << 3;
    for (const s of PAWN_ATTACKS[by ^ 1]![square]!) if (board[s] === (PAWN | side)) return true;
    for (const s of KNIGHT_STEPS[square]!) if (board[s] === (KNIGHT | side)) return true;
    for (const s of KING_STEPS[square]!) if (board[s] === (KING | side)) return true;
    const queen = QUEEN | side;
    for (const ray of ROOK_RAYS[square]!) {
      for (const s of ray) {
        const p = board[s]!;
        if (p === 0) continue;
        if (p === queen || p === (ROOK | side)) return true;
        break;
      }
    }
    for (const ray of BISHOP_RAYS[square]!) {
      for (const s of ray) {
        const p = board[s]!;
        if (p === 0) continue;
        if (p === queen || p === (BISHOP | side)) return true;
        break;
      }
    }
    return false;
  }

  inCheck(seat = this.turn): boolean {
    return this.isAttacked(this.kings[seat]!, seat ^ 1);
  }

  /** Squares of frozen pieces, as a list of up to four. */
  frozen(): number[] {
    const result: number[] = [];
    if (!this.active) return result;
    for (const ray of ROOK_RAYS[this.sentinel]!) {
      for (const s of ray) {
        if (this.board[s] !== 0) {
          result.push(s);
          break;
        }
      }
    }
    return result;
  }

  /**
   * Moves that may still leave a king in check: `make` finds that out.
   * With `forcing`, only captures and promotions to a queen.
   */
  generate(forcing: boolean): PackedMove[] {
    const { board, turn, disabled } = this;
    const moves: PackedMove[] = [];
    const frozen = this.frozen();
    const enemy = turn ^ 1;
    const add = (a: number, b: number): void => {
      const target = board[b]!;
      if (target === 0 ? !forcing : target !== SENTINEL && target >> 3 === enemy) moves.push(pack(a, b));
    };
    for (let a = 0; a < 64; a++) {
      const piece = board[a]!;
      if (piece === 0 || piece === SENTINEL || piece >> 3 !== turn || a === disabled || frozen.includes(a)) continue;
      switch (piece & 7) {
        case PAWN: this.pawnMoves(a, forcing, moves); break;
        case KNIGHT: for (const b of KNIGHT_STEPS[a]!) add(a, b); break;
        case KING:
          for (const b of KING_STEPS[a]!) add(a, b);
          if (!forcing) this.castlingMoves(a, frozen, moves);
          break;
        default: {
          const type = piece & 7;
          for (const ray of type === QUEEN ? QUEEN_RAYS[a]! : type === ROOK ? ROOK_RAYS[a]! : BISHOP_RAYS[a]!) {
            for (const b of ray) {
              add(a, b);
              if (board[b] !== 0) break;
            }
          }
        }
      }
    }
    if (!forcing) {
      for (const ray of ROOK_RAYS[this.sentinel]!) {
        for (const b of ray) {
          if (board[b] !== 0) break;
          moves.push(pack(this.sentinel, b));
        }
      }
    }
    return moves;
  }

  private pawnMoves(a: number, forcing: boolean, moves: PackedMove[]): void {
    const { board, turn } = this;
    const step = turn === 0 ? 8 : -8;
    const beforeLast = turn === 0 ? 6 : 1;
    const start = turn === 0 ? 1 : 6;
    const rank = a >> 3;
    const add = (b: number): void => {
      if (rank !== beforeLast) moves.push(pack(a, b));
      else for (const type of PROMOTION_TYPES) if (!forcing || type === QUEEN) moves.push(pack(a, b, type));
    };
    if (board[a + step] === 0) {
      if (!forcing || rank === beforeLast) add(a + step);
      if (!forcing && rank === start && board[a + 2 * step] === 0) moves.push(pack(a, a + 2 * step));
    }
    for (const b of PAWN_ATTACKS[turn]![a]!) {
      const target = board[b]!;
      if (target !== 0 && target !== SENTINEL && target >> 3 !== turn) add(b);
      else if (b === this.enPassant) moves.push(pack(a, b, 0, EN_PASSANT));
    }
  }

  private castlingMoves(king: number, frozen: readonly number[], moves: PackedMove[]): void {
    const { board, turn, disabled } = this;
    const rights = this.rights >> (turn * 2);
    if (!(rights & 3) || frozen.includes(king)) return;
    const foe = turn ^ 1;
    const free = (rook: number): boolean => rook !== disabled && !frozen.includes(rook);
    if (rights & 1 && board[king + 1] === 0 && board[king + 2] === 0 && free(king + 3)
      && !this.isAttacked(king, foe) && !this.isAttacked(king + 1, foe) && !this.isAttacked(king + 2, foe)) {
      moves.push(pack(king, king + 2, 0, CASTLE));
    }
    if (rights & 2 && board[king - 1] === 0 && board[king - 2] === 0 && board[king - 3] === 0 && free(king - 4)
      && !this.isAttacked(king, foe) && !this.isAttacked(king - 1, foe) && !this.isAttacked(king - 2, foe)) {
      moves.push(pack(king, king - 2, 0, CASTLE));
    }
  }

  isCapture(m: PackedMove): boolean {
    return this.board[to(m)] !== 0 || (m & EN_PASSANT) !== 0;
  }

  /** Plays a move. If it was not legal, takes it back and returns false. */
  make(m: PackedMove): boolean {
    const { board, turn } = this;
    const a = from(m);
    const b = to(m);
    const piece = board[a]!;
    const capturedAt = m & EN_PASSANT ? b + (turn === 0 ? -8 : 8) : b;
    const captured = board[capturedAt]!;
    this.save(m, piece, captured);
    this.toggleEnPassant();

    if (captured) this.take(capturedAt);
    this.take(a);
    const promo = promotion(m);
    this.put(b, promo ? promo | (turn << 3) : piece);
    if (m & CASTLE) {
      const rookFrom = b > a ? a + 3 : a - 4;
      const rook = board[rookFrom]!;
      this.take(rookFrom);
      this.put((a + b) / 2, rook);
    }
    const rights = this.rights & RIGHTS_KEPT[a]! & RIGHTS_KEPT[b]!;
    if (rights !== this.rights) {
      this.toggle(K_RIGHTS + this.rights);
      this.toggle(K_RIGHTS + rights);
      this.rights = rights;
    }
    if (piece === SENTINEL && !this.active) {
      this.active = 1;
      this.toggle(K_ACTIVE);
    }
    if (this.disabled >= 0) {
      const gone = this.disabledLeft === 1 || (captured !== 0 && capturedAt === this.disabled);
      this.disable(gone ? -1 : this.disabled, gone ? 0 : 1);
    }
    const pawn = (piece & 7) === PAWN;
    this.halfmoves = pawn || captured ? 0 : this.halfmoves + 1;
    this.enPassant = pawn && Math.abs(b - a) === 16 ? (a + b) / 2 : -1;
    this.turn = turn ^ 1;
    this.toggle(K_TURN);
    this.toggleEnPassant();
    this.ply++;

    if (this.inCheck(turn) || (piece === SENTINEL && this.inCheck(turn ^ 1))) {
      this.unmake();
      return false;
    }
    if (this.ply % ROTATION_INTERVAL === 0) {
      // As in the engine: the game ends before the exchange if the opponent cannot
      // move, and a check just before it is allowed only as mate.
      const replies = this.hasLegalMove();
      if (this.inCheck(turn ^ 1)) {
        if (replies) {
          this.unmake();
          return false;
        }
      } else if (replies) this.swap();
    }
    return true;
  }

  /** The players exchange sides: the colour that just moved moves again. */
  private swap(): void {
    this.toggleEnPassant();
    this.enPassant = -1;
    this.turn ^= 1;
    this.toggle(K_TURN);
    this.swapped ^= 1;
    this.toggle(K_SWAPPED);
  }

  private hasLegalMove(): boolean {
    for (const m of this.generate(false)) {
      if (this.make(m)) {
        this.unmake();
        return true;
      }
    }
    return false;
  }

  /** Lets the turn pass, as if the player had done nothing. Only used to judge threats. */
  pass(): void {
    this.save(0, 0, 0);
    this.toggleEnPassant();
    this.enPassant = -1;
    if (this.disabled >= 0) this.disable(this.disabledLeft === 1 ? -1 : this.disabled, this.disabledLeft - 1);
    this.turn ^= 1;
    this.toggle(K_TURN);
    this.ply++;
    this.halfmoves = 0;
  }

  private save(m: PackedMove, piece: number, captured: number): void {
    const { undo } = this;
    this.pathLo[this.depth] = this.lo;
    this.pathHi[this.depth] = this.hi;
    const i = this.depth++ * UNDO_FIELDS;
    undo[i] = m;
    undo[i + 1] = piece;
    undo[i + 2] = captured;
    undo[i + 3] = this.rights;
    undo[i + 4] = this.enPassant;
    undo[i + 5] = this.halfmoves;
    undo[i + 6] = this.active;
    undo[i + 7] = this.disabled;
    undo[i + 8] = this.disabledLeft;
    undo[i + 9] = this.mg;
    undo[i + 10] = this.eg;
    undo[i + 11] = this.phase;
    undo[i + 12] = this.lo;
    undo[i + 13] = this.hi;
    undo[i + 14] = this.turn;
    undo[i + 15] = this.swapped;
  }

  /** Takes back the last `make` or `pass`. */
  unmake(): void {
    const { undo, board } = this;
    const i = --this.depth * UNDO_FIELDS;
    const m = undo[i]!;
    const piece = undo[i + 1]!;
    this.turn = undo[i + 14]!;
    this.swapped = undo[i + 15]!;
    this.ply--;
    if (piece) {
      const a = from(m);
      const b = to(m);
      const captured = undo[i + 2]!;
      board[b] = 0;
      board[a] = piece;
      if (captured) board[m & EN_PASSANT ? b + (this.turn === 0 ? -8 : 8) : b] = captured;
      if (m & CASTLE) {
        const middle = (a + b) / 2;
        board[b > a ? a + 3 : a - 4] = board[middle]!;
        board[middle] = 0;
      }
      if (piece === SENTINEL) this.sentinel = a;
      else if ((piece & 7) === KING) this.kings[piece >> 3] = a;
    }
    this.rights = undo[i + 3]!;
    this.enPassant = undo[i + 4]!;
    this.halfmoves = undo[i + 5]!;
    this.active = undo[i + 6]!;
    this.disabled = undo[i + 7]!;
    this.disabledLeft = undo[i + 8]!;
    this.mg = undo[i + 9]!;
    this.eg = undo[i + 10]!;
    this.phase = undo[i + 11]!;
    this.lo = undo[i + 12]!;
    this.hi = undo[i + 13]!;
  }

  /** Whether this position occurred before, in the game or in the line being examined. */
  isRepeated(): boolean {
    // Two moves are enough: one player moves the Sentinel and the other moves it back.
    if (this.halfmoves < 2) return false;
    const earliest = Math.max(0, this.depth - this.halfmoves);
    for (let d = this.depth - 2; d >= earliest; d -= 2) {
      if (this.pathLo[d] === this.lo && this.pathHi[d] === this.hi) return true;
    }
    return this.halfmoves >= this.depth && this.played.has(exact(this.lo, this.hi));
  }

  /** Identifies the position together with its distance from the next random event. */
  searchLo(): number { return this.lo ^ KEY_LO[K_PLY + (this.ply % 20)]!; }
  searchHi(): number { return this.hi ^ KEY_HI[K_PLY + (this.ply % 20)]!; }

  legalMoves(): PackedMove[] {
    return this.generate(false).filter((m) => {
      if (!this.make(m)) return false;
      this.unmake();
      return true;
    });
  }
}

const KEY_PIECES: Readonly<Record<string, number>> = {
  P: PAWN, N: KNIGHT, B: BISHOP, R: ROOK, Q: QUEEN, K: KING,
  p: PAWN | B, n: KNIGHT | B, b: BISHOP | B, r: ROOK | B, q: QUEEN | B, k: KING | B,
  '+': SENTINEL, '*': SENTINEL,
};

/** The hash of a position from the engine's repetition record. */
function hashOfKey(key: string): number {
  const [board = '', turn, white, rights = '', enPassant = '-', disabled = '-'] = key.split('|');
  let lo = 0;
  let hi = 0;
  const toggle = (k: number): void => {
    lo ^= KEY_LO[k]!;
    hi ^= KEY_HI[k]!;
  };
  for (let s = 0; s < 64; s++) {
    const piece = KEY_PIECES[board.charAt(s)];
    if (piece) toggle(K_PIECE + piece * 64 + s);
  }
  if (board.includes('*')) toggle(K_ACTIVE);
  if (turn === 'b') toggle(K_TURN);
  if (white === 'B') toggle(K_SWAPPED);
  toggle(K_RIGHTS + [...rights].reduce((sum, bit, i) => sum + (bit === '1' ? 1 << i : 0), 0));
  if (enPassant !== '-') toggle(K_EN_PASSANT + Number(enPassant));
  if (disabled !== '-') {
    const [square, left] = disabled.split(':').map(Number);
    toggle(K_DISABLED + left! * 64 - 64 + square!);
  }
  return exact(lo, hi);
}
