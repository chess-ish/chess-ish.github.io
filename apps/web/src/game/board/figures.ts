import type { PieceType } from '@chess-ish/engine';

/**
 * The figures, drawn for chess-ish on a 48 x 48 grid. All but the knight are
 * turned shapes: only the right half of the outline is written down, as distances
 * from the axis. The other half and the shaded side follow from it.
 */
export type Figure = PieceType | 'sentinel';

/** A point, or a curve given by two control points and its end. */
type Segment = readonly [number, number] | readonly [number, number, number, number, number, number];

const AXIS = 24;
/** How far the shadow reaches in from the right edge, as a share of the width. */
const SHADE = 0.42;

const at = (x: number): number => Math.round((AXIS + x) * 100) / 100;
const draw = (s: Segment, scale: number): string =>
  s.length === 2
    ? `L${at(s[0] * scale)} ${s[1]}`
    : `C${at(s[0] * scale)} ${s[1]} ${at(s[2] * scale)} ${s[3]} ${at(s[4] * scale)} ${s[5]}`;
const end = (s: Segment): readonly [number, number] => (s.length === 2 ? s : [s[4], s[5]]);

/** The same line walked upwards, ending where the profile starts. */
function back(profile: readonly Segment[], scale: number): string {
  return profile.slice(1).map((s, i) => {
    const [x, y] = end(profile[i]!);
    return draw(s.length === 2 ? [x, y] : [s[2], s[3], s[0], s[1], x, y], scale);
  }).toReversed().join('');
}

/**
 * Crowns and battlements have gaps, so their shadow starts below them, at the
 * point `from`, and its inner edge ends at the point `to`.
 */
function turned(profile: readonly Segment[], from = 0, to = from) {
  const [x, y] = end(profile[0]!);
  const [shadeX, shadeY] = end(profile[from]!);
  const [lastX, lastY] = end(profile.at(-1)!);
  const down = (first: number): string => profile.slice(first + 1).map((s) => draw(s, 1)).join('');
  return {
    outline: `M${at(x)} ${y}${down(0)}L${at(-lastX)} ${lastY}${back(profile, -1)}Z`,
    shade: `M${at(shadeX)} ${shadeY}${down(from)}L${at(lastX * SHADE)} ${lastY}${back(profile.slice(to), SHADE)}Z`,
  };
}

/** Every figure stands on the same foot. */
const FOOT: readonly Segment[] = [
  [9.6, 35.2], [9.6, 36.6], [10.2, 38, 13, 37.8, 13, 40.6], [13, 42.4], [12.9, 43.4, 12.2, 44, 11.2, 44],
];
const ball = (y: number, r: number): Segment[] => [
  [0, y - r], [r * 0.55, y - r, r, y - r * 0.55, r, y], [r, y + r * 0.4, r * 0.8, y + r * 0.7, r * 0.5, y + r * 0.87],
];

interface Drawing {
  readonly outline: string;
  readonly shade: string;
  /** Lines cut into the figure. */
  readonly cuts?: string;
}

export const FIGURES: Readonly<Record<Figure, Drawing>> = {
  pawn: turned([
    [0, 9], [3.8, 9, 6.9, 12.1, 6.9, 15.9], [6.9, 18.3, 5.8, 20.3, 4, 21.6],
    [6.6, 22.2], [7.4, 22.4, 7.4, 24.8, 6.6, 25], [4.2, 25.4], [4.4, 29.6, 6.4, 32.6, 8.6, 34.4], ...FOOT,
  ]),
  rook: {
    ...turned([
      [0, 8], [2.9, 8], [2.9, 11.2], [6.2, 11.2], [6.2, 8], [10.6, 8], [10.6, 15.4], [10.6, 17.4, 8.6, 18, 7.2, 19.4],
      [6.9, 25, 7.4, 30, 9, 34.2], ...FOOT,
    ], 3, 7),
    cuts: 'M15 15.6h18',
  },
  bishop: {
    ...turned([
      ...ball(5.8, 2.5), [1.2, 8.2], [5.4, 11.4, 8.6, 15.6, 8.4, 20], [8.2, 23, 6.4, 24.8, 4.4, 26],
      [7.2, 26.6], [8, 26.8, 8, 29.2, 7.2, 29.4], [4.6, 29.8], [5, 32, 6.6, 33.4, 8.6, 34.4], ...FOOT,
    ]),
    cuts: 'M28.8 12.6L24.6 19.4',
  },
  queen: {
    ...turned([
      ...ball(6.4, 2.3), [1.4, 8.4], [4.6, 17], [7.6, 9.6], [8.6, 7.8, 11, 9, 10.4, 10.8], [10, 17.4],
      [14, 13.2], [15.6, 12.2, 17, 14, 16, 15.4], [12.4, 20.4, 10, 23.4, 8.6, 27],
      [9.6, 27.6], [10.4, 28, 10.4, 30, 9.6, 30.4], [7.4, 31], [7.6, 32.6, 8.2, 33.6, 9, 34.4], ...FOOT,
    ], 4, 10),
    cuts: 'M15.8 27.1C20.6 25.8 27.4 25.8 32.2 27.1',
  },
  king: {
    ...turned([
      [0, 2.6], [1.9, 2.6], [1.9, 5.2], [4.6, 5.2], [4.6, 8.8], [1.9, 8.8], [1.9, 11.6],
      [4, 13.2], [8.6, 11.2, 14, 13.4, 13.6, 18.6], [13.2, 22.4, 9.6, 24, 8.4, 27.2],
      [9.6, 27.8], [10.4, 28.2, 10.4, 30.2, 9.6, 30.6], [7.4, 31.2], [7.6, 32.8, 8.2, 33.8, 9, 34.4], ...FOOT,
    ], 7),
    cuts: 'M24 13.6C20.4 17 20 21.4 21 25.8M24 13.6C27.6 17 28 21.4 27 25.8',
  },
  knight: {
    outline: 'M14.4 35.2C14.2 29.4 20.6 27.4 22.4 22.2C20 23.6 17.6 23.4 15.8 25.6C14.6 27 12.8 27.2 11.2 26C9 24.4 8.8 22.2 10.2 20C11.8 17.6 13.4 15.4 14.2 12.6C14.6 11 15.4 10 16.6 9.2L16.4 4.8C16.4 4 17.2 3.6 17.8 4.2L21.8 7.8C31 7.4 37.4 14.6 36.6 25.6C36.4 29.4 35 32.2 34 35.2L33.6 36.6C34.2 38 37 37.8 37 40.6L37 42.4C36.9 43.4 36.2 44 35.2 44L12.8 44C11.8 44 11.1 43.4 11 42.4L11 40.6C11 37.8 13.8 38 14.4 36.6Z',
    shade: 'M21.8 7.8C31 7.4 37.4 14.6 36.6 25.6C36.4 29.4 35 32.2 34 35.2L33.6 36.6C34.2 38 37 37.8 37 40.6L37 42.4C36.9 43.4 36.2 44 35.2 44L29 44C28.6 40 27.4 38 27.8 35C29.4 30 31.6 25 30 18.6C28.8 13.4 25.6 10 21.8 7.8Z',
    cuts: 'M26.2 12.6C29.6 16.4 30.4 21.4 28.6 26.4',
  },
  sentinel: {
    ...turned([
      [0, 2.4], [10.6, 13.4], [11, 13.8, 11, 14.6, 10.6, 15], [3.8, 22.2], [6.2, 22.8], [7, 23, 7, 25.4, 6.2, 25.6],
      [3.6, 26], [4, 30.4, 6, 33, 8.6, 34.4], ...FOOT,
    ]),
  },
};
