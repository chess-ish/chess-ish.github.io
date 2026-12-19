import { describe, expect, it } from 'vitest';
import {
  abandon, agreeDraw, applyMove, createGame, disableCandidates, disableTarget, IllegalMoveError, resign,
  resolveMove, SENTINEL_START_SQUARES, timeOut,
} from '../src/game.ts';
import { explainIllegal, legalMoves } from '../src/moves.ts';
import { moveNotation } from '../src/notation.ts';
import { findPiece, frozenSquares, isInCheck } from '../src/position.ts';
import { positionKey } from '../src/repetition.ts';
import { rotate } from '../src/rotation.ts';
import { squareName } from '../src/geometry.ts';
import type { GameState } from '../src/types.ts';
import { at, first, fromFen, movesFrom, mv, names, newGame, play, sq } from './helpers.ts';

const frozen = (state: GameState): string[] => frozenSquares(state).map(squareName).sort();
const types = (events: readonly { type: string }[]): string[] => events.map((e) => e.type);

describe('setup', () => {
  it('starts with the Sentinel inactive on any of the four centre squares', () => {
    expect(SENTINEL_START_SQUARES.map(squareName).sort()).toEqual(['d4', 'd5', 'e4', 'e5']);
    for (const square of ['d4', 'd5', 'e4', 'e5']) {
      const state = newGame(square);
      expect(at(state, square)).toBe('sentinel');
      expect(frozenSquares(state)).toEqual([]);
    }
    expect(() => createGame({ sentinelSquare: sq('a3') })).toThrow(RangeError);
  });
});

describe('rotation', () => {
  it('moves every piece, flips colours and exchanges seats after move 5', () => {
    const four = play(newGame('d4'), 'g1f3 g8f6 b1c3 b8c6').state;
    expect(four.seats.white).toBe('A');
    const { state, events } = play(four, 'a2a3');
    expect(types(events)).toEqual(['moved', 'rotated']);
    expect(state.seats).toEqual({ white: 'B', black: 'A' });
    expect(state.turn).toBe('B');
    expect(at(state, 'd8')).toMatchObject({ id: 'A-king-e', owner: 'A', color: 'black' });
    expect(at(state, 'd1')).toMatchObject({ id: 'B-king-e', owner: 'B', color: 'white' });
    expect(at(state, 'h6')).toMatchObject({ id: 'A-pawn-a', color: 'black' });
    expect(at(state, 'e5')).toBe('sentinel');
    expect(state.sentinelActive).toBe(false);
    // Pawns advance the right way for their new colour.
    expect(movesFrom(state, 'a2')).toEqual(['a3', 'a4']);
  });
  it('happens after moves 5, 10, 15 and 20 only', () => {
    let state = newGame('d4');
    const rotatedAt: number[] = [];
    for (let i = 1; i <= 24; i++) {
      const result = applyMove(state, legalMoves(state).find((m) => state.board[m.from] !== 'sentinel')!, first);
      state = result.state;
      if (types(result.events).includes('rotated')) rotatedAt.push(i);
    }
    expect(rotatedAt).toEqual([5, 10, 15, 20]);
  });
  it('keeps en passant available across the rotation', () => {
    const before = fromFen('4k3/8/8/8/3p4/8/4P3/4K3 w', { ply: 4 });
    const { state } = play(before, 'e2e4');
    expect(state.seats.white).toBe('B');
    // e3 and d4 become d6 and e5; the capture now goes up the board.
    expect(movesFrom(state, 'e5')).toContain('d6');
    const after = play(state, 'e5d6').state;
    expect(after.captured).toMatchObject([{ id: 'Apawn@e2', color: 'black' }]);
    expect(at(after, 'd5')).toBeNull();
  });
  it('carries a check across, for the same player', () => {
    const { state, events } = play(fromFen('4k3/8/8/8/8/8/8/R5K1 w', { ply: 4 }), 'a1a8');
    expect(types(events)).toEqual(['moved', 'rotated', 'check']);
    expect(state.turn).toBe('B');
    expect(isInCheck(state, 'B')).toBe(true);
    expect(isInCheck(state, 'A')).toBe(false);
  });
  it('is skipped when the move ends the game', () => {
    const { state, events } = play(fromFen('6k1/5ppp/8/8/8/8/8/R6K w', { ply: 4 }), 'a1a8');
    expect(types(events)).not.toContain('rotated');
    expect(state.outcome).toEqual({ winner: 'A', reason: 'checkmate' });
  });
  it('undoes itself when applied twice', () => {
    const { state } = play(newGame('e5'), 'e2e4 d7d5 e4d5 d8d5');
    expect(rotate(rotate(state))).toEqual(state);
  });
  it('refuses castling rights to the wrong side', () => {
    // Only the short side is allowed; after rotation that is toward the a-file.
    const state = rotate(fromFen('4k3/8/8/8/8/8/8/R3K2R w K'));
    expect(movesFrom(state, 'd8')).toContain('b8');
    expect(movesFrom(state, 'd8')).not.toContain('f8');
  });
});

describe('temporary disabling', () => {
  const pieces = '4k3/pp6/8/8/8/8/6PP/4K2R';
  /** Nine moves played, B to move; A is affected after move 10. */
  const before = (fen = pieces, extra: Partial<GameState> = {}): GameState =>
    rotate(fromFen(`${fen} b K`, { ply: 9, ...extra }));
  // From the rotated board B's pawn a7 is on h2.
  const tenth = 'h2h3';

  it('affects a random piece of the starting player after move 10', () => {
    const { state, events } = play(before(), tenth);
    expect(types(events)).toEqual(['moved', 'rotated', 'disabled']);
    expect(state.turn).toBe('A');
    expect(state.disabled).toEqual({ pieceId: 'Arook@h1', movesLeft: 2 });
  });
  it('affects the other player after move 20, on their next turn', () => {
    const { state: twenty, events } = play(before(pieces, { ply: 19 }), tenth);
    expect(types(events)).toEqual(['moved', 'rotated', 'disabled']);
    expect(twenty.turn).toBe('A');
    expect(twenty.disabled).toEqual({ pieceId: 'Bpawn@a7', movesLeft: 2 });
    const one = play(twenty, 'g2g3').state;
    expect(explainIllegal(one, mv('a6a5'))).toBe('disabled');
    expect(explainIllegal(one, mv('b7b6'))).toBeNull();
    const two = play(one, 'b7b6').state;
    expect(two.disabled).toBeNull();
    expect(explainIllegal(play(two, 'g3g4').state, mv('a6a5'))).toBeNull();
  });
  it('alternates between the players', () => {
    expect([10, 11, 20, 21, 30, 40, 50, 60].map(disableTarget))
      .toEqual(['A', 'A', 'B', 'B', 'A', 'B', 'A', 'B']);
  });
  it('never lets the opponent mate only because of the event', () => {
    // After Ra8+ only the rook can save B, by going to b8.
    const state = fromFen('6k1/5ppp/8/8/8/1r6/8/R6K w', { ply: 20 });
    expect(disableCandidates(state).map((p) => p.id).sort())
      .toEqual(['Bpawn@f7', 'Bpawn@g7', 'Bpawn@h7']);
    // Here Ra8 is mate whatever happens, so the event changes nothing.
    expect(disableCandidates(fromFen('6k1/5ppp/8/8/8/8/8/R6K w', { ply: 20 }))).toHaveLength(3);
  });
  it('never lets the opponent stalemate only because of the event', () => {
    expect(disableCandidates(fromFen('7k/p7/5K2/8/8/8/8/6Q1 w', { ply: 20 }))).toEqual([]);
  });
  it('can choose every ordinary piece except the king', () => {
    const chosen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      chosen.add(applyMove(before(), mv(tenth), { int: () => i }).state.disabled!.pieceId);
    }
    expect([...chosen].sort()).toEqual(['Apawn@g2', 'Apawn@h2', 'Arook@h1']);
    expect(() => applyMove(before(), mv(tenth), { int: () => 3 })).toThrow(RangeError);
  });
  it('lasts for two moves and then releases the piece', () => {
    const ten = play(before(), tenth).state;
    expect(explainIllegal(ten, mv('h1g1'))).toBe('disabled');
    expect(explainIllegal(ten, mv('e1g1'))).toBe('castling-not-allowed');
    const eleven = play(ten, 'g2g3').state;
    expect(eleven.disabled?.movesLeft).toBe(1);
    expect(legalMoves(eleven).length).toBeGreaterThan(0);
    const { state: twelve, events } = play(eleven, 'b7b6');
    expect(twelve.disabled).toBeNull();
    expect(events).toContainEqual({ type: 'released', pieceId: 'Arook@h1' });
    expect(explainIllegal(twelve, mv('h1g1'))).toBeNull();
    expect(explainIllegal(twelve, mv('e1g1'))).toBeNull();
  });
  it('ends when the piece is captured', () => {
    const state = fromFen('4k2r/8/8/8/8/8/6P1/4K2R b', {
      ply: 11, disabled: { pieceId: 'Arook@h1', movesLeft: 1 },
    });
    const { state: after, events } = play(state, 'h8h1');
    expect(after.disabled).toBeNull();
    expect(after.captured.map((p) => p.id)).toEqual(['Arook@h1']);
    expect(types(events)).not.toContain('released');
  });
  it('leaves the piece able to give check', () => {
    const state = fromFen('4k3/8/8/8/8/8/8/K3R3 b', { ply: 11, disabled: { pieceId: 'Arook@e1', movesLeft: 1 } });
    expect(isInCheck(state, 'B')).toBe(true);
  });
  it('is skipped, not broken, when nobody is eligible', () => {
    const { state, events } = play(before('4k3/pp6/8/8/8/8/8/4K3'), tenth);
    expect(types(events)).toEqual(['moved', 'rotated', 'disableSkipped']);
    expect(state.disabled).toBeNull();
    expect(state.outcome).toBeNull();
  });
  it('never disables the only piece that can answer a check', () => {
    // Black's rook on e1 mates unless White's rook takes it.
    const state = fromFen('7k/8/8/8/8/8/5PPP/R3r1K1 w', { ply: 10 });
    expect(names(legalMoves(state))).toEqual(['a1e1']);
    expect(disableCandidates(state).map((p) => p.id)).not.toContain('Arook@a1');
    expect(disableCandidates(state)).toHaveLength(3);
  });
  it('never causes stalemate', () => {
    const state = fromFen('7k/8/8/8/8/1q6/7P/K7 w', { ply: 10 });
    expect(names(legalMoves(state))).toEqual(['h2h3', 'h2h4']);
    expect(disableCandidates(state)).toEqual([]);
  });
  it('can pick a frozen piece', () => {
    const state = fromFen('4k3/8/8/8/8/8/7P/S3R2K w', { ply: 10 });
    expect(frozen(state)).toContain('e1');
    expect(disableCandidates(state).map((p) => p.id)).toContain('Arook@e1');
  });
});

describe('the Sentinel: movement', () => {
  it('slides like a rook, for either player, and uses the turn', () => {
    const start = newGame('d4');
    const expected = ['a4', 'b4', 'c4', 'd3', 'd5', 'd6', 'e4', 'f4', 'g4', 'h4'];
    expect(movesFrom(start, 'd4')).toEqual(expected);
    const reply = play(start, 'a2a3').state;
    expect(movesFrom(reply, 'd4')).toEqual(expected);
    const after = play(start, 'd4d5').state;
    expect(after.turn).toBe('B');
    expect(after.halfmoveClock).toBe(1);
  });
  it('cannot capture or be captured', () => {
    const state = fromFen('4k3/8/8/p2s3p/4P3/8/8/R2RK3 w');
    expect(explainIllegal(state, mv('d5a5'))).toBe('sentinel-cannot-capture');
    expect(explainIllegal(state, mv('d1d5'))).toBe('sentinel-cannot-be-captured');
    expect(explainIllegal(state, mv('e4d5'))).toBe('sentinel-cannot-be-captured');
    expect(movesFrom(state, 'd1')).toEqual(['b1', 'c1', 'd2', 'd3', 'd4']);
  });
  it('blocks pawns and castling', () => {
    expect(movesFrom(newGame('e4'), 'e2')).toEqual(['e3']);
    const state = fromFen('4k3/8/8/8/8/8/8/4K1sR w K');
    expect(movesFrom(state, 'e1')).not.toContain('g1');
  });
  it('may not uncover a check on either king', () => {
    const theirs = fromFen('4k3/8/8/4s3/8/8/8/K3R3 w');
    expect(explainIllegal(theirs, mv('e5d5'))).toBe('sentinel-gives-check');
    expect(explainIllegal(theirs, mv('e5e6'))).toBeNull(); // still blocks the line
    const own = fromFen('k3r3/8/8/4s3/8/8/8/4K3 w');
    expect(explainIllegal(own, mv('e5d5'))).toBe('exposes-king');
  });
});

describe('the Sentinel: freezing', () => {
  it('does nothing until either player first moves it', () => {
    const start = newGame('d4');
    expect(movesFrom(start, 'd2')).toEqual(['d3']);
    const { state, events } = play(start, 'd4d5');
    expect(events).toContainEqual({ type: 'sentinelActivated', seat: 'A' });
    expect(state.sentinelActive).toBe(true);
    expect(frozen(state)).toEqual(['d2', 'd7']);
    const byB = play(start, 'a2a3 d4d5');
    expect(byB.events).toContainEqual({ type: 'sentinelActivated', seat: 'B' });
    const again = play(state, 'd5d4');
    expect(types(again.events)).not.toContain('sentinelActivated');
  });
  it('affects the first piece in each direction, of either colour, kings included', () => {
    const state = fromFen('8/3r4/3k4/8/1PnS2K1/8/3q4/3R4 w');
    expect(frozen(state)).toEqual(['c4', 'd2', 'd6', 'g4']);
    expect(explainIllegal(state, mv('g4g5'))).toBe('frozen');
    expect(explainIllegal(state, mv('b4b5'))).toBeNull(); // hidden behind c4
  });
  it('follows its line of sight when the Sentinel or another piece moves', () => {
    const state = fromFen('4k3/8/8/8/S1P4r/8/2N5/4K3 b');
    expect(frozen(state)).toEqual(['c4']);
    const { state: taken, events } = play(state, 'h4c4');
    expect(frozen(taken)).toEqual(['c4']);
    expect(events).toContainEqual({ type: 'freezeChanged', frozen: ['Brook@h4'], thawed: [] });
    const { state: moved, events: second } = play(taken, 'a4a5');
    expect(frozen(moved)).toEqual([]);
    expect(second).toContainEqual({ type: 'freezeChanged', frozen: [], thawed: ['Brook@h4'] });
  });
  it('keeps working after a rotation', () => {
    const { state } = play(newGame('d4'), 'd4d5 a7a6 a2a3 b7b6 b2b3');
    expect(at(state, 'e4')).toBe('sentinel');
    expect(frozen(state)).toEqual(['e2', 'e7']);
  });
  it('lets a frozen piece be captured', () => {
    const state = fromFen('4k3/8/8/r2S4/8/8/8/R3K3 w');
    expect(frozen(state)).toEqual(['a5']);
    expect(movesFrom(state, 'a1')).toContain('a5');
  });
  it('stops a frozen pawn from capturing en passant', () => {
    const state = fromFen('4k3/8/8/3pP2S/8/8/8/4K3 w - d6');
    expect(explainIllegal(state, mv('e5d6'))).toBe('frozen');
  });
  it('captures a frozen pawn en passant', () => {
    // The Sentinel on d1 sees the pawn that has just arrived on d5.
    const state = fromFen('4k3/8/8/3pP3/8/8/4K3/3S4 w - d6');
    expect(frozen(state)).toEqual(['d5']);
    expect(at(play(state, 'e5d6').state, 'd5')).toBeNull();
  });
  it('stops castling when the king or that rook is frozen', () => {
    expect(movesFrom(fromFen('4k3/8/8/8/7S/8/8/R3K2R w KQ'), 'e1')).toContain('c1');
    expect(movesFrom(fromFen('4k3/8/8/8/7S/8/8/R3K2R w KQ'), 'e1')).not.toContain('g1');
    expect(movesFrom(fromFen('k7/8/8/8/4S3/8/8/R3K2R w KQ'), 'e1')).toEqual([]);
  });
});

describe('the Sentinel: kings and check', () => {
  it('leaves frozen pieces able to give check and guard squares', () => {
    const state = fromFen('4k3/8/8/8/4R2S/8/8/K7 b');
    expect(frozen(state)).toEqual(['e4']);
    expect(isInCheck(state)).toBe(true);
    expect(movesFrom(state, 'e8')).toEqual(['d7', 'd8', 'f7', 'f8']);
  });
  it('does not accept freezing the checking piece as an answer to check', () => {
    const state = fromFen('4k3/8/8/8/4R3/8/8/K6S b');
    expect(isInCheck(state)).toBe(true);
    expect(explainIllegal(state, mv('h1h4'))).toBe('does-not-resolve-check');
  });
  it('can block a check', () => {
    const state = fromFen('4k3/8/7S/8/8/8/8/K3R3 b');
    expect(explainIllegal(state, mv('h6e6'))).toBeNull();
    const after = play(state, 'h6e6').state;
    expect(isInCheck(after, 'B')).toBe(false);
    expect(frozen(after)).toEqual(['e1', 'e8']);
  });
  it('lets a frozen king be saved by another piece', () => {
    const state = fromFen('4k2S/8/8/8/r7/8/8/K3R3 b');
    expect(movesFrom(state, 'e8')).toEqual([]);
    expect(movesFrom(state, 'a4')).toEqual(['e4']); // only the block helps
  });
  it('checkmates a frozen king with a lone knight', () => {
    const { state } = play(fromFen('7k/8/3N4/7S/8/8/8/K7 w'), 'd6f7');
    expect(state.outcome).toEqual({ winner: 'A', reason: 'checkmate' });
    // Without the Sentinel it is only a check.
    expect(play(fromFen('7k/8/3N4/8/8/8/8/K7 w'), 'd6f7').state.outcome).toBeNull();
  });
  it('does not call it checkmate while the Sentinel can block', () => {
    const block = fromFen('R5k1/5ppp/3S4/8/8/8/8/K7 b');
    expect(names(legalMoves(block))).toEqual(['d6d8']);
  });
  it('counts Sentinel moves when deciding stalemate', () => {
    const { state } = play(fromFen('7k/8/5K2/8/8/8/s7/6Q1 w'), 'g1g6');
    expect(state.outcome).toBeNull();
    expect(new Set(legalMoves(state).map((m) => m.from))).toEqual(new Set([sq('a2')]));
  });
});

describe('repetition', () => {
  const shuffle = 'g1f3 g8f6 f3g1 f6g8';
  it('draws on the third occurrence, seen through a rotation', () => {
    let state = newGame('d4');
    state = play(state, shuffle).state;
    // The board turns after the fifth move, so the same shuffle continues mirrored.
    const { state: end } = play(state, 'g1f3 b1c3 c6b8 c3b1');
    expect(end.ply).toBe(8);
    expect(end.outcome).toEqual({ winner: null, reason: 'repetition' });
  });
  it('gives a position and its rotation the same key', () => {
    const state = play(newGame('d4'), 'd4d5 e7e5 e2e4').state;
    expect(positionKey(rotate(state))).toBe(positionKey(state));
  });
  it('tells apart castling, Sentinel activity, usable en passant and disabling', () => {
    const base = fromFen('r3k3/8/8/3Pp3/8/8/7s/4K2R w K');
    const variants = [
      base,
      { ...base, castling: fromFen('8/8/8/8/8/8/8/8').castling },
      { ...base, sentinelActive: true },
      { ...base, enPassant: sq('e6') },
      { ...base, disabled: { pieceId: 'Arook@h1', movesLeft: 2 as const } },
      { ...base, disabled: { pieceId: 'Arook@h1', movesLeft: 1 as const } },
    ];
    expect(new Set(variants.map(positionKey)).size).toBe(variants.length);
    const useless = fromFen('4k3/8/8/4p3/8/8/8/4K3 w');
    expect(positionKey({ ...useless, enPassant: sq('e6') })).toBe(positionKey(useless));
  });
});

describe('other endings', () => {
  const state = newGame();
  it('resignation, agreement and abandonment', () => {
    expect(resign(state, 'A').outcome).toEqual({ winner: 'B', reason: 'resignation' });
    expect(abandon(state, 'B').outcome).toEqual({ winner: 'A', reason: 'abandonment' });
    expect(agreeDraw(state).outcome).toEqual({ winner: null, reason: 'agreement' });
    expect(() => resign(resign(state, 'A'), 'B')).toThrow('already over');
  });
  it('timeout, with a draw against a bare king', () => {
    expect(timeOut(state, 'A').outcome).toEqual({ winner: 'B', reason: 'timeout' });
    const bare = fromFen('4k3/8/8/8/8/8/8/R3K3 w');
    expect(timeOut(bare, 'A').outcome).toEqual({ winner: null, reason: 'timeout' });
    expect(timeOut(bare, 'B').outcome).toEqual({ winner: 'A', reason: 'timeout' });
  });
});

describe('illegal input', () => {
  it('explains the reason and leaves the state alone', () => {
    const state = newGame('d4');
    const copy = structuredClone(state);
    const reasons = ['e7e5', 'e3e4', 'e2e5', 'e1e2', 'd4d2'].map((m) => explainIllegal(state, mv(m)));
    expect(reasons).toEqual([
      'not-your-piece', 'empty-square', 'invalid-movement', 'invalid-movement', 'sentinel-cannot-capture',
    ]);
    for (const bad of [-1, 64, 1.5, NaN, '12' as unknown as number]) {
      expect(explainIllegal(state, { from: bad, to: 0 })).toBe('invalid-square');
      expect(explainIllegal(state, { from: 12, to: bad })).toBe('invalid-square');
    }
    expect(() => applyMove(state, mv('e7e5'), first)).toThrow(IllegalMoveError);
    expect(state).toEqual(copy);
  });
  it('reports pins', () => {
    expect(explainIllegal(fromFen('4r1k1/8/8/8/8/8/4N3/4K3 w'), mv('e2c3'))).toBe('exposes-king');
  });
});

describe('notation', () => {
  const note = (state: GameState, move: string): string =>
    moveNotation(state, mv(move), resolveMove(state, mv(move), () => null).state);
  it.each([
    ['4k3/8/8/8/8/8/4P3/4K3 w', 'e2e4', 'e4'],
    ['4k3/8/8/3p4/4P3/8/8/4K3 w', 'e4d5', 'exd5'],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6', 'e5d6', 'exd6'],
    ['8/P6k/8/8/8/8/8/4K3 w', 'a7a8q', 'a8=Q'],
    ['4k3/8/8/8/8/8/8/4K2R w K', 'e1g1', 'O-O'],
    ['4k3/8/8/8/8/8/8/R3K3 w Q', 'e1c1', 'O-O-O'],
    ['6k1/5ppp/8/8/8/8/8/R6K w', 'a1a8', 'Ra8#'],
    ['7k/8/8/8/8/8/K7/R6R w', 'a1d1', 'Rad1'],
    ['R6k/6p1/8/8/8/8/7K/R7 w', 'a1a4', 'R1a4'],
    ['7k/8/8/8/Q6Q/8/8/K6Q w', 'h4e4', 'Qh4e4'],
    ['4k3/8/8/3s4/8/8/8/4K2R w', 'd5d6', 'Sd6'],
  ])('%s %s is %s', (fen, move, expected) => {
    expect(note(fromFen(fen), move).replace(/\+$/, '')).toBe(expected);
  });
  it('marks check, also when the board rotates', () => {
    expect(note(fromFen('4k3/8/8/8/8/8/8/R5K1 w', { ply: 4 }), 'a1a8')).toBe('Ra8+');
  });
});

it('keeps piece lookups by identity', () => {
  expect(findPiece(newGame().board, 'A-king-e')).toBe(sq('e1'));
  expect(findPiece(newGame().board, 'nobody')).toBeNull();
});
