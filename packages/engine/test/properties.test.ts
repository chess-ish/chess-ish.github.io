import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyMove, disableTarget, SENTINEL_START_SQUARES } from '../src/game.ts';
import { explainIllegal, hasLegalMove, legalMoves } from '../src/moves.ts';
import { createGame } from '../src/game.ts';
import { colorOf, findPiece, frozenSquares, isInCheck, isPiece } from '../src/position.ts';
import { recordMove, replay } from '../src/replay.ts';
import type { RecordedMove } from '../src/replay.ts';
import { rotate } from '../src/rotation.ts';
import { opponent } from '../src/geometry.ts';
import { InvalidStateError, validateState } from '../src/validate.ts';
import type { GameState, Move, Piece } from '../src/types.ts';
import { fromFen, names, newGame, play, seeded } from './helpers.ts';
import { oracleMoves } from './oracle.ts';

/**
 * A random game. Half the moves favour captures, so that endgames, promotions
 * and checks are reached within the length limit.
 */
function randomGame(seed: number, limit: number, visit: (state: GameState, moves: Move[]) => void) {
  const random = seeded(seed);
  const sentinelSquare = SENTINEL_START_SQUARES[random.int(4)]!;
  let state = createGame({ sentinelSquare });
  const moves: RecordedMove[] = [];
  while (!state.outcome && state.ply < limit) {
    const legal = legalMoves(state);
    visit(state, legal);
    const captures = legal.filter((m) => state.board[m.to] != null);
    const pool = captures.length && random.int(2) ? captures : legal;
    const move = pool[random.int(pool.length)]!;
    const result = applyMove(state, move, random);
    moves.push(recordMove(move, result.events));
    state = result.state;
  }
  return { state, record: { sentinelSquare, moves } };
}

describe('random complete games', () => {
  it('satisfy every invariant and match the independent rules', () => {
    const seen = { beforeExchange: 0, positions: 0, checks: 0, frozenKings: 0, disabledA: 0, disabledB: 0, promotions: 0, castles: 0, enPassant: 0 };
    const endings: Record<string, number> = {};
    for (let seed = 0; seed < 220; seed++) {
      const { state, record } = randomGame(seed, 400, (s, legal) => {
        validateState(s);
        expect(names(legal)).toEqual(names(oracleMoves(s)));
        expect(hasLegalMove(s)).toBe(legal.length > 0);

        // After an exchange, the other player has exactly the same moves with the same army.
        const r = { ...rotate(s), turn: opponent(s.turn), enPassant: s.enPassant };
        expect(names(legalMoves(r))).toEqual(names(legal));
        expect([isInCheck(r, 'A'), isInCheck(r, 'B')]).toEqual([isInCheck(s, 'B'), isInCheck(s, 'A')]);
        expect(rotate(rotate(s))).toEqual({ ...s, enPassant: null });
        if (s.ply % 5 === 4 && legal.length) seen.beforeExchange++;

        const mobile = { ...s, sentinelActive: false, disabled: null };
        expect(isInCheck(mobile)).toBe(isInCheck(s));

        seen.positions++;
        if (isInCheck(s)) seen.checks++;
        if (s.disabled) {
          const owner = (s.board[findPiece(s.board, s.disabled.pieceId)!] as Piece).owner;
          expect(owner).toBe(disableTarget(s.ply));
          seen[`disabled${owner}`]++;
        }
        for (const f of frozenSquares(s)) {
          const p = s.board[f];
          if (isPiece(p) && p.type === 'king') seen.frozenKings++;
        }
        for (const m of legal) {
          const p = s.board[m.from];
          if (m.promotion) seen.promotions++;
          if (isPiece(p) && p.type === 'king' && Math.abs(m.from - m.to) === 2) seen.castles++;
          if (isPiece(p) && p.type === 'pawn' && m.to === s.enPassant) seen.enPassant++;
        }
      });
      validateState(state);
      // Chance never decides a game: without the disable, the ending is the same.
      if (state.outcome?.reason === 'checkmate' || state.outcome?.reason === 'stalemate') {
        expect(hasLegalMove({ ...state, disabled: null })).toBe(false);
      }
      expect(replay(record)).toEqual(state);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      endings[state.outcome?.reason ?? 'unfinished'] = (endings[state.outcome?.reason ?? 'unfinished'] ?? 0) + 1;
    }
    console.info(JSON.stringify({ ...seen, endings }));
    // Guard against a generator that never reaches the interesting cases.
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(20);
  });

  it('explainIllegal agrees with legalMoves for every pair of squares', () => {
    for (let seed = 500; seed < 510; seed++) {
      randomGame(seed, 120, (s, legal) => {
        if (s.ply % 7 !== 0) return;
        const allowed = new Set(names(legal));
        for (let from = 0; from < 64; from++) {
          for (let to = 0; to < 64; to++) {
            for (const move of [{ from, to }, { from, to, promotion: 'queen' } as const]) {
              expect(explainIllegal(s, move) === null).toBe(allowed.has(names([move])[0]!));
            }
          }
        }
      });
    }
  });

  it('hold for any sequence of choices (fast-check)', () => {
    const choices = fc.array(fc.nat(), { maxLength: 80, size: 'max' });
    fc.assert(fc.property(fc.constantFrom(...SENTINEL_START_SQUARES), choices, (sentinelSquare, list) => {
      let state = createGame({ sentinelSquare });
      for (const n of list) {
        if (state.outcome) break;
        const legal = legalMoves(state);
        const before = state;
        state = applyMove(state, legal[n % legal.length]!, { int: (limit) => n % limit }).state;
        validateState(state);
        expect(colorOf(state, before.turn) === 'white').toBe(state.seats.white === before.turn);
        if (state.disabled && state.ply % 10 === 0) expect(hasLegalMove(state)).toBe(true);
      }
    }), { numRuns: 150 });
  });
});

describe('validateState rejects tampering', () => {
  const good = play(newGame('d4'), 'd4d5 a7a6 g1f3 b8c6 a2a3 b1c3').state;
  const disabledGame = randomGame(3, 10, () => {}).state;
  const board = (change: (b: unknown[]) => void): unknown => {
    const b: unknown[] = [...good.board];
    change(b);
    return { ...good, board: b };
  };
  it('accepts the originals', () => {
    expect(validateState(good)).toBe(good);
    expect(validateState(disabledGame)).toBe(disabledGame);
  });
  it.each<[string, unknown]>([
    ['not an object', null],
    ['schema', { ...good, schema: 2 }],
    ['short board', { ...good, board: good.board.slice(1) }],
    ['missing piece', board((b) => { b[b.findIndex((p) => isPiece(p as never))] = null; })],
    ['missing Sentinel', board((b) => { b[b.indexOf('sentinel')] = null; })],
    ['second Sentinel', board((b) => { b[b.indexOf(null)] = 'sentinel'; })],
    ['recoloured piece', board((b) => { const i = b.findIndex((p) => isPiece(p as never)); b[i] = { ...(b[i] as object), color: 'black' }; })],
    ['stolen piece', board((b) => { const i = b.findIndex((p) => isPiece(p as never)); b[i] = { ...(b[i] as object), owner: 'A' }; })],
    ['upgraded rook', board((b) => { const i = b.findIndex((p) => isPiece(p as never) && (p as { type: string }).type === 'rook'); b[i] = { ...(b[i] as object), type: 'queen' }; })],
    ['swapped seats', { ...good, seats: { white: 'A', black: 'B' } }],
    ['both seats the same', { ...good, seats: { white: 'B', black: 'B' } }],
    ['wrong turn', { ...good, turn: 'B' }],
    ['ply', { ...good, ply: 7 }],
    ['negative ply', { ...good, ply: -1 }],
    ['halfmove clock', { ...good, halfmoveClock: 99 }],
    ['deactivated Sentinel after a move', { ...play(newGame('d4'), 'd4a4').state, sentinelActive: false }],
    ['castling after the king moved', { ...play(newGame('d4'), 'e2e3 a7a6 e1e2').state, castling: good.castling }],
    ['en passant without a pawn', { ...good, enPassant: 40 }],
    ['en passant out of range', { ...good, enPassant: 99 }],
    ['disabled at the wrong time', { ...good, disabled: { pieceId: 'A-pawn-a', movesLeft: 2 } }],
    ['the wrong player disabled', { ...disabledGame, disabled: { pieceId: 'B-pawn-a', movesLeft: 2 } }],
    ['disabled forever', { ...good, disabled: { pieceId: 'A-pawn-a', movesLeft: 9 } }],
    ['unknown ending', { ...good, outcome: { winner: 'A', reason: 'bribery' } }],
    ['stalemate with a winner', { ...good, outcome: { winner: 'A', reason: 'stalemate' } }],
    ['repetition count', { ...good, repetition: { x: 7 } }],
  ])('%s', (_, value) => expect(() => validateState(value)).toThrow(InvalidStateError));
});

describe('replay rejects impossible records', () => {
  const { record } = randomGame(3, 14, () => {});
  const alter = (index: number, disabledPieceId: string | null) => ({
    ...record, moves: record.moves.map((m, i) => (i === index ? { ...m, disabledPieceId } : m)),
  });
  it('accepts the original', () => expect(() => replay(record)).not.toThrow());
  it('a disabled king', () => expect(() => replay(alter(9, 'A-king-e'))).toThrow('Impossible'));
  it('an opponent piece', () => expect(() => replay(alter(9, 'B-pawn-a'))).toThrow('Impossible'));
  it('a skipped event', () => expect(() => replay(alter(9, null))).toThrow('Impossible'));
  it('an event at the wrong time', () => expect(() => replay(alter(4, 'A-pawn-a'))).toThrow('Unexpected'));
  it('a missing event', () => {
    const moves = record.moves.map(({ move }) => ({ move }));
    expect(() => replay({ ...record, moves })).toThrow('Impossible');
  });
});

it('positions without a Sentinel still work, for reference tests', () => {
  expect(frozenSquares(fromFen('4k3/8/8/8/8/8/8/4K3 w'))).toEqual([]);
});
