import { applyMove, createGame, parseSquare } from '@chess-ish/engine';
import type { GameState } from '@chess-ish/engine';
import { describe, expect, it } from 'vitest';
import { chooseMove, LEVELS } from '../src/index.ts';
import type { Level } from '../src/index.ts';
import { named, randomGames, seeded, setUp, text } from './helpers.ts';

const pick = (state: GameState, level: Level = 'hard') => chooseMove(state, level, { random: seeded(1) });
/** Re8 would be mate if the rook on d8 could not take. */
const BACK_RANK = 'Kg1 Pf2 Pg2 Ph2 Re1 kg8 pf7 pg7 ph7 rd8';
const careful = ['hard', 'expert'] as const;

describe('every level', () => {
  it.each(LEVELS)('%s plays only legal moves, in any kind of position', (level) => {
    const random = seeded(3);
    let i = 0;
    let seen = 0;
    const every = { easy: 3, medium: 20, hard: 40, expert: 1500 }[level];
    randomGames(40, 200, (state, moves) => {
      if (i++ % every) return;
      const { move } = chooseMove(state, level, { random });
      expect(moves.map(text)).toContain(text(move));
      seen++;
    });
    expect(seen).toBeGreaterThan(3);
  });
  it.each(LEVELS)('%s still answers with a legal move if there is no time at all', (level) => {
    randomGames(3, 60, (state, moves) => {
      const { move } = chooseMove(state, level, { random: seeded(1), outOfTime: () => true });
      expect(moves.map(text)).toContain(text(move));
    });
  });
  it('depends only on the position and its own random numbers', () => {
    const state = createGame({ sentinelSquare: parseSquare('d4') });
    for (const level of ['easy', 'medium', 'hard'] as const) expect(pick(state, level)).toEqual(pick(state, level));
  });
});

describe('understands the Sentinel', () => {
  it.each(careful)('%s mates a frozen king with a lone knight', (level) => {
    // RULES.md 5.5: the king on h8 is frozen and nothing can take the knight on f7.
    const choice = pick(setUp('Ke1 kh8 Nd8 Sh5'), level);
    expect(choice.move).toEqual(named('d8f7'));
    expect(choice.score).toBeGreaterThan(29_000);
  });
  it.each(careful)('%s sees that a frozen defender cannot stop a mate', (level) => {
    expect(pick(setUp(`${BACK_RANK} Sd3`), level).move).toEqual(named('e1e8'));
    expect(pick(setUp(`${BACK_RANK} Sa4`), level).move).not.toEqual(named('e1e8'));
  });
  it.each([['Se3 pe6 ra8', 'e3d3'], ['Sa4 rd8', 'a4d4']])(
    'does not take a piece if the Sentinel would freeze the taker (%s)', (pieces, refutation) => {
      // The knight looks free, but Black then freezes the queen and takes it.
      const state = setUp(`Kg1 Pf2 Pg2 Ph2 Qd1 kg8 pf7 pg7 ph7 nd5 ${pieces}`);
      const rook = state.board[parseSquare('d8')];
      const position: GameState = typeof rook === 'object' && rook
        ? { ...state, disabled: { pieceId: rook.id, movesLeft: 2 } } : state;
      for (const level of careful) expect(pick(position, level).move).not.toEqual(named('d1d5'));
      const taken = applyMove(position, named('d1d5'), seeded(1)).state;
      for (const level of careful) expect(pick(taken, level).move).toEqual(named(refutation));
    });
});

it.each(careful)('%s sees that a disabled defender cannot stop a mate', (level) => {
  const state = setUp(`${BACK_RANK} Sa4`);
  const rook = state.board[parseSquare('d8')];
  if (typeof rook !== 'object' || !rook) throw new Error('No rook');
  expect(pick({ ...state, disabled: { pieceId: rook.id, movesLeft: 2 } }, level).move).toEqual(named('e1e8'));
});

it('does not repeat the position when it is winning', () => {
  let state = setUp('Kg1 Pf2 Pg2 Ph2 Qd2 kg8 pf7 pg7 ph7 Sa4');
  const random = seeded(4);
  while (!state.outcome) state = applyMove(state, pick(state).move, random).state;
  expect(state.outcome).toEqual({ winner: 'A', reason: 'checkmate' });
});

it('a mate it announces arrives exactly on time', () => {
  // White's rooks drive the king to the edge. Nothing random happens before move 10.
  let state = setUp('Kg1 Ra5 Rb4 kf6 Sh2');
  const { score } = pick(state, 'expert');
  expect(score).toBeGreaterThan(29_000);
  const due = 30_000 - score;
  expect(due).toBeGreaterThanOrEqual(5);
  for (let left = due; left > 0; left--) {
    const choice = pick(state, 'expert');
    expect(Math.abs(choice.score)).toBe(30_000 - left);
    state = applyMove(state, choice.move, seeded(1)).state;
  }
  expect(state.outcome).toEqual({ winner: 'A', reason: 'checkmate' });
});
