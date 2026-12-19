import type { Color, Seat, Square } from './types.ts';

export const SQUARES: readonly Square[] = Array.from({ length: 64 }, (_, s) => s);

export const fileOf = (square: Square): number => square & 7;
export const rankOf = (square: Square): number => square >> 3;
export const squareAt = (file: number, rank: number): Square => rank * 8 + file;
export const isSquare = (value: unknown): value is Square =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < 64;

/** Where a square lands when the board turns by 180 degrees. */
export const rotateSquare = (square: Square): Square => 63 - square;

export function squareName(square: Square): string {
  return 'abcdefgh'.charAt(fileOf(square)) + (rankOf(square) + 1);
}

export function parseSquare(name: string): Square {
  if (!/^[a-h][1-8]$/.test(name)) throw new RangeError(`Not a square: ${name}`);
  return squareAt(name.charCodeAt(0) - 97, Number(name.charAt(1)) - 1);
}

export const opponent = (seat: Seat): Seat => (seat === 'A' ? 'B' : 'A');
export const oppositeColor = (color: Color): Color => (color === 'white' ? 'black' : 'white');

/** +1 for White, who moves up the ranks, and -1 for Black. */
export const pawnDirection = (color: Color): 1 | -1 => (color === 'white' ? 1 : -1);

type Step = readonly [file: number, rank: number];

function destination(from: Square, [df, dr]: Step): Square | null {
  const file = fileOf(from) + df;
  const rank = rankOf(from) + dr;
  return file >= 0 && file < 8 && rank >= 0 && rank < 8 ? squareAt(file, rank) : null;
}

function leaps(steps: readonly Step[]): readonly (readonly Square[])[] {
  return SQUARES.map((from) =>
    steps.map((step) => destination(from, step)).filter((to) => to !== null),
  );
}

/** For each square, one list per direction, nearest square first. */
function rays(steps: readonly Step[]): readonly (readonly (readonly Square[])[])[] {
  return SQUARES.map((from) =>
    steps.map((step) => {
      const ray: Square[] = [];
      for (let to = destination(from, step); to !== null; to = destination(to, step)) ray.push(to);
      return ray;
    }),
  );
}

const STRAIGHT: readonly Step[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const DIAGONAL: readonly Step[] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];

export const ROOK_RAYS = rays(STRAIGHT);
export const BISHOP_RAYS = rays(DIAGONAL);
export const QUEEN_RAYS = rays([...STRAIGHT, ...DIAGONAL]);
export const KING_STEPS = leaps([...STRAIGHT, ...DIAGONAL]);
export const KNIGHT_STEPS = leaps([
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
]);

/** Squares a pawn of this colour attacks from each square. */
export const PAWN_ATTACKS: Readonly<Record<Color, readonly (readonly Square[])[]>> = {
  white: leaps([[-1, 1], [1, 1]]),
  black: leaps([[-1, -1], [1, -1]]),
};
