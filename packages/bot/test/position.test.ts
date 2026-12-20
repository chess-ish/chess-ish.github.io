import { applyMove, isInCheck } from '@chess-ish/engine';
import type { GameState, Move } from '@chess-ish/engine';
import { expect, it } from 'vitest';
import { Position } from '../src/position.ts';
import { randomGames, seeded, text } from './helpers.ts';

const FIELDS = [
  'turn', 'swapped', 'ply', 'rights', 'enPassant', 'halfmoves', 'sentinel', 'active', 'disabled',
  'disabledLeft', 'lo', 'hi', 'mg', 'eg', 'phase',
] as const;
const snapshot = (p: Position) => [String(p.board), String(p.kings), ...FIELDS.map((f) => p[f])];

it('has the same moves, results and repetitions as the engine in every position', () => {
  const seen = { positions: 0, disabled: 0, frozen: 0, castling: 0, enPassant: 0, promotion: 0, repeated: 0 };
  const random = seeded(99);
  randomGames(150, 220, (state: GameState, moves: readonly Move[]) => {
    const p = Position.from(state);
    const before = snapshot(p);
    const packed = p.legalMoves();
    expect(packed.map((m) => text(p.toMove(m))).toSorted()).toEqual(moves.map(text).toSorted());
    expect(snapshot(p)).toEqual(before);
    expect(p.inCheck()).toBe(isInCheck(state));

    // Following one move must give the same position as reading the engine's result.
    const m = packed[random.int(packed.length)]!;
    const after = applyMove(state, p.toMove(m), random).state;
    p.make(m);
    const fresh = Position.from(after);
    if (after.disabled && after.ply % 10 === 0) p.disable(fresh.disabled, 2);
    expect(snapshot(p)).toEqual(snapshot(fresh));

    seen.positions++;
    seen.disabled += Number(state.disabled !== null);
    seen.frozen += Number(p.frozen().length > 0);
    seen.enPassant += Number(state.enPassant !== null && moves.some((n) => n.to === state.enPassant));
    seen.promotion += Number(moves.some((n) => n.promotion));
    seen.castling += Number(Object.values(state.castling).some((c) => c.short || c.long));
  });
  expect(seen.positions).toBeGreaterThan(15_000);
  for (const kind of ['disabled', 'frozen', 'castling', 'enPassant', 'promotion'] as const) {
    expect(seen[kind], kind).toBeGreaterThan(50);
  }
});

it('recognises a position that occurred earlier in the game', () => {
  let found = 0;
  randomGames(60, 120, (state, moves) => {
    const p = Position.from(state);
    for (const m of p.legalMoves()) {
      const { state: after } = applyMove(state, p.toMove(m), { int: () => 0 });
      if (after.ply % 10 === 0) continue;
      // The current position is the one whose count just went up.
      const key = Object.entries(after.repetition).find(([k, n]) => n > 1 && n > (state.repetition[k] ?? 0));
      p.make(m);
      expect(p.isRepeated()).toBe(key !== undefined);
      found += Number(key !== undefined);
      p.unmake();
    }
    expect(moves.length).toBeGreaterThan(0);
  });
  expect(found).toBeGreaterThan(20);
});
