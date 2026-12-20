import { findPiece, legalMoves, squareName } from '@chess-ish/engine';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { advance, LESSONS, parseMove } from '../src/features/tutorial/lessons.ts';
import { useProgress } from '../src/features/tutorial/progress.ts';

const steps = LESSONS.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step })));
const step = (lesson: string, number: number) => LESSONS.find((l) => l.id === lesson)!.steps[number - 1]!;

describe('lessons', () => {
  it.each(steps)('$name works on the real engine', ({ step: { start, task, demo } }) => {
    expect(start.outcome).toBeNull();
    let state = start;
    for (const text of demo ?? []) state = advance(state, parseMove(state, text)).state;
    if (!task) return;
    expect(start.turn).toBe('A');
    const move = parseMove(start, task.solution);
    const result = advance(start, move);
    expect(task.goal(result, move)).toBe(true);
    // The opponent's answer must be possible whatever the learner chose.
    for (const choice of task.reply ? legalMoves(start) : []) {
      const played = advance(start, choice);
      if (task.goal(played, choice)) expect(() => parseMove(played.state, task.reply!)).not.toThrow();
    }
  });

  it('only accept moves that practise the point', () => {
    const accepted = (lesson: string, number: number) => {
      const { start, task } = step(lesson, number);
      return legalMoves(start).filter((m) => task!.goal(advance(start, m), m)).map((m) => squareName(m.from) + squareName(m.to));
    };
    expect(accepted('chess', 9)).toEqual(['a1a8']);
    expect(accepted('kings', 1)).toEqual(['a4e4']);
    expect(accepted('kings', 3)).toEqual(['d6f7']);
    expect(accepted('freezing', 1)).toEqual(['h4d4']);
    expect(accepted('sentinel', 3).every((m) => m[2] === 'e')).toBe(true);
    expect(legalMoves(step('freezing', 3).start).some((m) => squareName(m.from) === 'd1')).toBe(false);
  });

  it('show the events their texts describe', () => {
    const solved = (lesson: string, number: number) => {
      const { start, task } = step(lesson, number);
      const first = advance(start, parseMove(start, task!.solution));
      return task!.reply ? advance(first.state, parseMove(first.state, task!.reply)) : first;
    };
    expect(solved('rotation', 1).state.seats.white).toBe('B');
    const { state } = solved('disabling', 1);
    expect(squareName(findPiece(state.board, state.disabled!.pieceId)!)).toBe('c1');
    expect(state).toEqual(step('disabling', 2).start);
    expect(solved('disabling', 2).state.disabled).toBeNull();
    expect(solved('disabling', 2).events.map((e) => e.type)).toContain('released');
    const stalemate = step('chess', 10);
    expect(advance(stalemate.start, parseMove(stalemate.start, stalemate.demo![0]!)).state.outcome?.reason).toBe('stalemate');
  });
});

describe('tutorial pages', () => {
  beforeEach(() => { vi.useFakeTimers(); useProgress.setState({ finished: [] }); });
  afterEach(() => { vi.useRealTimers(); });
  const open = (path: string) => {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const square = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
  const tap = (...names: string[]) => names.forEach((n) => fireEvent.click(square(n)));

  it('explain a wrong move without playing it, and continue after the right one', () => {
    open('/tutorial/chess');
    tap('d2', 'd4');
    expect(screen.getByText(/not the one for this exercise/)).toBeTruthy();
    expect(square('d2').getAttribute('aria-label')).toContain('pawn');
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
    tap('e2', 'e4');
    expect(screen.getByText(/A good first move/)).toBeTruthy();
    tap('e7', 'e5');
    expect(screen.queryByText(/not the one for this exercise/)).toBeNull();
    expect(square('e7').getAttribute('aria-label')).toContain('pawn');
    press('Next');
    expect(screen.getByText('Step 2 of 10')).toBeTruthy();
    press('Back');
    expect(square('e2').getAttribute('aria-label')).toContain('pawn');
  });

  it('play the opponent\'s answer and let the learner feel the disabled piece', () => {
    open('/tutorial/disabling');
    press('Show me');
    expect(screen.queryByText(/is now disabled/)).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText(/is now disabled/)).toBeTruthy();
    expect(square('c1').getAttribute('aria-label')).toContain('disabled, 2 moves left');
    press('Next');
    tap('c1');
    expect(screen.getByText(/That piece is disabled for now/)).toBeTruthy();
    tap('f3', 'e5');
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText(/your bishop can move again/)).toBeTruthy();
  });

  it('show demonstrations, also more than once', () => {
    open('/tutorial/chess');
    for (let i = 0; i < 9; i++) press('Skip');
    press('Watch the move');
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText(/^Stalemate\./)).toBeTruthy();
    press('Watch again');
    expect(square('f2').getAttribute('aria-label')).toContain('queen');
  });

  it('remember finished lessons and lead through all of them', () => {
    const router = open('/tutorial');
    for (const lesson of LESSONS) {
      fireEvent.click(screen.getByRole('link', { name: new RegExp(lesson.title) }));
      expect(router.state.location.pathname).toBe(`/tutorial/${lesson.id}`);
      for (let i = 1; i < lesson.steps.length; i++) fireEvent.click(screen.getByRole('button', { name: /^(Skip|Next)$/ }));
      press('Finish lesson');
    }
    expect(screen.getAllByText('Finished')).toHaveLength(6);
    expect(screen.getByText(/finished every lesson/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('chess-ish.tutorial')!).state.finished).toHaveLength(6);
  });
});
