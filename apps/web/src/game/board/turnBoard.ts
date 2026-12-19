import { toScreen } from './boardView.ts';
import { keyOf } from './change.ts';
import type { Shown } from './change.ts';

/** The whole turn, including the time in which the move itself is seen. */
const LENGTH = 1500;
const MOVE = 0.22;

/**
 * Turns the board half way round. The page already shows the new position, so the
 * animation starts from its upside-down image, which is the old position, and the
 * figures are turned against it to stay upright.
 */
export function turnBoard(board: HTMLElement, { state, from, flipped }: Shown): void {
  if (typeof board.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const turn = (element: Element, sign: 1 | -1, small: number): Animation => element.animate([
    { transform: `rotate(${-180 * sign}deg)`, offset: 0 },
    { transform: `rotate(${-180 * sign}deg)`, offset: MOVE, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
    // The corners of a turned square need more room than its sides.
    { transform: `rotate(${-90 * sign}deg) scale(${small})`, offset: (1 + MOVE) / 2, easing: 'cubic-bezier(0.2, 0.4, 0.4, 1)' },
    { transform: 'rotate(0deg)', offset: 1 },
  ], { duration: LENGTH });

  // Clicks would land on squares that are still on their way.
  board.style.pointerEvents = 'none';
  const done = (): void => { board.style.pointerEvents = ''; };
  turn(board, 1, 0.68).finished.then(done, done);
  for (const figure of board.querySelectorAll('[data-upright]')) turn(figure, -1, 1);

  state.board.forEach((occupant, square) => {
    if (!occupant) return;
    const before = from.get(keyOf(occupant));
    if (before === undefined || before === square) return;
    const a = toScreen(before, flipped);
    const b = toScreen(square, flipped);
    board.querySelector(`[data-figure="${keyOf(occupant)}"]`)?.animate(
      [{ translate: `${(a.column - b.column) * 100}% ${(a.row - b.row) * 100}%` }, { translate: '0 0' }],
      { duration: LENGTH * MOVE, easing: 'ease-in-out' },
    );
  });
}
