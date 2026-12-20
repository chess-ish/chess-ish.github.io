import { applyMove, createGame, parseSquare, SENTINEL_START_SQUARES } from '@chess-ish/engine';
import type { GameState, Move } from '@chess-ish/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadGame, useLocalGame } from '../src/features/local-game/localGameStore.ts';
import { boardMarks, fromScreen, pickUpProblem, squareLabel, toScreen } from '../src/game/board/boardView.ts';
import { secureRandom } from '@chess-ish/engine/secure';
import { countdowns, isFlipped, lastMoveSquares } from '../src/game/text.ts';

const sq = parseSquare;
const mv = (text: string): Move => ({ from: sq(text.slice(0, 2)), to: sq(text.slice(2)) });
const first = { int: () => 0 };
const after = (...moves: string[]): GameState =>
  moves.reduce((s, m) => applyMove(s, mv(m), first).state, createGame({ sentinelSquare: sq('d4') }));
const game = () => useLocalGame.getState();

describe('screen coordinates', () => {
  it('convert both ways for either orientation', () => {
    expect(toScreen(sq('a1'), false)).toEqual({ column: 0, row: 7 });
    expect(toScreen(sq('a1'), true)).toEqual({ column: 7, row: 0 });
    for (const flipped of [false, true]) {
      for (let s = 0; s < 64; s++) {
        const { column, row } = toScreen(s, flipped);
        expect(fromScreen(column, row, flipped)).toBe(s);
      }
    }
    expect(fromScreen(-1, 0, false)).toBeNull();
    expect(fromScreen(0, 8, true)).toBeNull();
  });
  it('follow the player only when asked to', () => {
    const rotated = after('g1f3', 'g8f6', 'b1c3', 'b8c6', 'a2a3');
    expect(isFlipped(rotated, 'A', false)).toBe(false);
    expect(isFlipped(rotated, 'A', true)).toBe(true);
    expect(isFlipped(rotated, 'B', false)).toBe(true);
    expect(isFlipped(rotated, 'B', true)).toBe(false);
  });
});

describe('board information', () => {
  it('marks frozen pieces and says why they cannot move', () => {
    const state = after('d4d5');
    expect([...boardMarks(state).frozen].toSorted((a, b) => a - b)).toEqual([sq('d2'), sq('d7')]);
    expect(pickUpProblem(state, sq('d7'))).toBe('frozen');
    expect(pickUpProblem(state, sq('e7'))).toBeNull();
    expect(pickUpProblem(state, sq('e2'))).toBe('not-your-piece');
    expect(pickUpProblem(state, sq('d5'))).toBeNull(); // either player may pick up the Sentinel
    expect(squareLabel(state, sq('d7'), boardMarks(state), false)).toBe('d7, black pawn, frozen');
    expect(squareLabel(state, sq('d5'), boardMarks(state), false)).toBe('d5, Sentinel, awake');
  });
  it('counts down to events and names the player affected', () => {
    expect(countdowns(0)).toEqual({ rotation: 5, disable: 10, disableSeat: 'A' });
    expect(countdowns(4)).toEqual({ rotation: 1, disable: 6, disableSeat: 'A' });
    expect(countdowns(10)).toEqual({ rotation: 5, disable: 10, disableSeat: 'B' });
    expect(countdowns(29)).toEqual({ rotation: 1, disable: 1, disableSeat: 'A' });
  });
});

describe('secure random source', () => {
  it('stays in range, reaches every value and rejects bad limits', () => {
    const seen = new Set(Array.from({ length: 400 }, () => secureRandom.int(6)));
    expect([...seen].toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(() => secureRandom.int(0)).toThrow(RangeError);
  });
});

describe('local game', () => {
  beforeEach(() => {
    useLocalGame.setState({ game: null });
    game().start();
  });
  const playFirstLegal = (count: number): void => {
    // Knights out and back never depend on where the Sentinel starts.
    const shuffle = ['g1f3', 'g8f6', 'b1c3', 'b8c6', 'a2a3'];
    for (const move of shuffle.slice(0, count)) game().play(mv(move));
  };

  it('starts with the Sentinel in the centre', () => {
    expect(SENTINEL_START_SQUARES).toContain(game().game!.record.sentinelSquare);
  });
  it('survives a reload exactly, through an exchange of sides', () => {
    playFirstLegal(5);
    const current = game().game!;
    expect(current.state.seats.white).toBe('B');
    expect(loadGame(localStorage)).toEqual(current);
    expect(current.history.map((h) => h.notation)).toEqual(['Nf3', 'Nf6', 'Nc3', 'Nc6', 'a3']);
    expect(lastMoveSquares(current.history.at(-1))).toEqual([sq('a2'), sq('a3')]);
  });
  it('remembers a resignation', () => {
    playFirstLegal(1);
    game().finish({ type: 'resign', seat: 'B' });
    expect(loadGame(localStorage)!.state.outcome).toEqual({ winner: 'A', reason: 'resignation' });
    game().finish({ type: 'draw' });
    expect(game().game!.state.outcome?.reason).toBe('resignation');
  });
  it('ignores damaged saves', () => {
    const key = 'chess-ish.local-game.v2';
    playFirstLegal(2);
    const saved = JSON.parse(localStorage.getItem(key)!);
    for (const bad of [
      'not json', '{}', 'null',
      JSON.stringify({ ...saved, history: [] }),
      JSON.stringify({ ...saved, record: { ...saved.record, moves: [{ move: mv('e2e7') }] } }),
    ]) {
      localStorage.setItem(key, bad);
      expect(loadGame(localStorage)).toBeNull();
    }
  });
});
