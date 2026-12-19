import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { explainIllegal, hasLegalMove, legalMoves } from '../src/moves.ts';
import { playMove } from '../src/game.ts';
import { isInCheck } from '../src/position.ts';
import { rotate } from '../src/rotation.ts';
import { fromFen, movesFrom, mv, names, perft, play, seeded } from './helpers.ts';

// Published move counts: https://www.chessprogramming.org/Perft_Results
const POSITIONS: readonly (readonly [name: string, fen: string, counts: readonly number[]])[] = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotion', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['promotion with check', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['middlegame', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
];

describe('published move counts', () => {
  for (const [name, fen, counts] of POSITIONS) {
    it(`${name}: normal board`, () => {
      expect(counts.map((_, i) => perft(fromFen(fen), i + 1))).toEqual(counts);
    });
    it(`${name}: rotated board`, () => {
      const state = rotate(fromFen(fen));
      expect(counts.map((_, i) => perft(state, i + 1))).toEqual(counts);
    });
    it(`${name}: rotation part-way through`, () => {
      const depth = Math.min(counts.length, 3);
      for (let when = 1; when < depth; when++) {
        expect(perft(fromFen(fen), depth, when)).toBe(counts[depth - 1]);
      }
    });
  }
});

it('agrees with chess.js throughout random games', () => {
  let positions = 0;
  for (let game = 0; game < 60; game++) {
    const random = seeded(game);
    const reference = new Chess();
    let state = fromFen(reference.fen());
    for (let i = 0; i < 150; i++) {
      const theirs = [...new Set(reference.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? '')))];
      expect(names(legalMoves(state))).toEqual(theirs.sort());
      expect(isInCheck(state)).toBe(reference.inCheck());
      positions++;
      if (theirs.length === 0) break;
      const choice = theirs[random.int(theirs.length)]!;
      reference.move({ from: choice.slice(0, 2), to: choice.slice(2, 4), ...(choice[4] && { promotion: choice[4] }) });
      state = playMove(state, mv(choice)).state;
    }
  }
  expect(positions).toBeGreaterThan(5000);
});

describe('castling', () => {
  const open = 'r3k2r/8/8/8/8/8/8/R3K2R';
  it('moves both king and rook, either side', () => {
    const short = playMove(fromFen(`${open} w KQkq`), mv('e1g1')).state;
    expect([short.board[6], short.board[5], short.board[4], short.board[7]])
      .toMatchObject([{ type: 'king' }, { type: 'rook' }, null, null]);
    expect(short.castling).toEqual({ A: { short: false, long: false }, B: { short: true, long: true } });
    const long = playMove(fromFen(`${open} w KQkq`), mv('e1c1')).state;
    expect([long.board[2], long.board[3]]).toMatchObject([{ type: 'king' }, { type: 'rook' }]);
  });
  it('uses the d-file after a rotation', () => {
    const state = rotate(fromFen(`${open} b KQkq`));
    expect(movesFrom(state, 'd1')).toEqual(expect.arrayContaining(['b1', 'f1']));
    const short = playMove(state, mv('d1b1')).state;
    expect([short.board[1], short.board[2]]).toMatchObject([{ type: 'king' }, { type: 'rook' }]);
    const long = playMove(state, mv('d1f1')).state;
    expect([long.board[5], long.board[4]]).toMatchObject([{ type: 'king' }, { type: 'rook' }]);
  });
  it('is refused out of, through and into check', () => {
    for (const rook of ['4r3', '5r2', '6r1']) {
      const state = fromFen(`4k3/${rook}/8/8/8/8/8/4K2R w K`);
      expect(explainIllegal(state, mv('e1g1'))).toBe('castling-not-allowed');
    }
  });
  it('allows the long-side rook to pass an attacked square', () => {
    expect(movesFrom(fromFen('1r2k3/8/8/8/8/8/8/R3K3 w Q'), 'e1')).toContain('c1');
  });
  it('is lost when the rook is captured', () => {
    const state = playMove(fromFen('4k2r/8/8/8/8/8/8/R3K2R w KQk'), mv('h1h8')).state;
    expect(state.castling).toEqual({ A: { short: false, long: true }, B: { short: false, long: false } });
  });
});

describe('en passant', () => {
  it('lasts for one move only', () => {
    const { state } = play(fromFen('4k3/3p4/8/4P3/8/8/8/4K3 b - -'), 'd7d5');
    expect(movesFrom(state, 'e5')).toEqual(['d6', 'e6']);
    const later = play(state, 'e1e2 e8e7').state;
    expect(movesFrom(later, 'e5')).toEqual(['e6']);
  });
});

describe('promotion', () => {
  const state = fromFen('7k/P7/8/8/8/8/8/K7 w');
  it('needs a chosen piece', () => {
    expect(explainIllegal(state, mv('a7a8'))).toBe('promotion-required');
    expect(explainIllegal(state, { ...mv('a1a2'), promotion: 'queen' })).toBe('promotion-not-allowed');
  });
  it('keeps the identity of the pawn', () => {
    for (const [letter, type] of [['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight']]) {
      expect(playMove(state, mv(`a7a8${letter}`)).state.board[56]).toMatchObject({ id: 'Apawn@a7', type });
    }
  });
});

describe('endings', () => {
  it('checkmate', () => {
    const { state, events } = play(fromFen('6k1/5ppp/8/8/8/8/8/R6K w'), 'a1a8');
    expect(state.outcome).toEqual({ winner: 'A', reason: 'checkmate' });
    expect(events.map((e) => e.type)).toEqual(['moved', 'check', 'ended']);
    expect(legalMoves(state)).toEqual([]);
    expect(explainIllegal(state, mv('g8f8'))).toBe('game-over');
  });
  it('stalemate', () => {
    const { state } = play(fromFen('7k/8/5K2/8/8/8/8/6Q1 w'), 'g1g6');
    expect(state.outcome).toEqual({ winner: null, reason: 'stalemate' });
    expect(hasLegalMove(state)).toBe(false);
  });
  it('bare kings', () => {
    const { state } = play(fromFen('7k/8/8/8/8/8/1p6/K7 w'), 'a1b2');
    expect(state.outcome?.reason).toBe('dead_position');
  });
  it('50 moves by each player, unless the last one is checkmate', () => {
    expect(play(fromFen('7k/8/8/8/8/8/8/R6K w - - 99'), 'a1a2').state.outcome?.reason).toBe('fifty_move');
    expect(play(fromFen('7k/8/8/8/8/8/8/R6K w - - 98'), 'a1a2').state.outcome).toBeNull();
    expect(play(fromFen('6k1/5ppp/8/8/8/8/8/R6K w - - 99'), 'a1a8').state.outcome?.reason).toBe('checkmate');
  });
});
