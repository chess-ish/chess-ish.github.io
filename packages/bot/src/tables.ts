/**
 * Lookup tables for the bot's own board. Squares are numbered as in the engine,
 * but always as seat A sees them at the start: A's pawns go up the ranks.
 */
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
/** Seat B's pieces have this bit set. */
export const B = 8;
export const SENTINEL = 7;

type Step = readonly [number, number];
const STRAIGHT: readonly Step[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const DIAGONAL: readonly Step[] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];

const squares = Array.from({ length: 64 }, (_, s) => s);
function walk(from: number, [df, dr]: Step, limit: number): number[] {
  const result: number[] = [];
  let file = (from & 7) + df;
  let rank = (from >> 3) + dr;
  while (result.length < limit && file >= 0 && file < 8 && rank >= 0 && rank < 8) {
    result.push(rank * 8 + file);
    file += df;
    rank += dr;
  }
  return result;
}
const rays = (steps: readonly Step[]) => squares.map((s) => steps.map((d) => walk(s, d, 7)).filter((r) => r.length));
const leaps = (steps: readonly Step[]) => squares.map((s) => steps.flatMap((d) => walk(s, d, 1)));

export const ROOK_RAYS = rays(STRAIGHT);
export const BISHOP_RAYS = rays(DIAGONAL);
export const QUEEN_RAYS = rays([...STRAIGHT, ...DIAGONAL]);
export const KING_STEPS = leaps([...STRAIGHT, ...DIAGONAL]);
export const KNIGHT_STEPS = leaps([[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]);
/** Squares attacked by a pawn of seat A (0) and seat B (1). */
export const PAWN_ATTACKS = [leaps([[-1, 1], [1, 1]]), leaps([[-1, -1], [1, -1]])] as const;

/** King steps between two squares. */
export const DISTANCE = new Uint8Array(4096);
for (const a of squares) {
  for (const b of squares) {
    DISTANCE[a * 64 + b] = Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  }
}

/** Castling rights that remain after a move touches a square: A short, A long, B short, B long. */
export const RIGHTS_KEPT = new Uint8Array(64).fill(15);
RIGHTS_KEPT[4] = 12;
RIGHTS_KEPT[7] = 14;
RIGHTS_KEPT[0] = 13;
RIGHTS_KEPT[60] = 3;
RIGHTS_KEPT[63] = 11;
RIGHTS_KEPT[56] = 7;

/** Fixed pseudo-random numbers that identify positions (Zobrist hashing), in two halves. */
let seed = 0x9e3779b9;
function next(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
}
const numbers = (count: number): Int32Array => Int32Array.from({ length: count }, next);

/** Offsets into KEY_LO and KEY_HI. */
export const K_PIECE = 0; // piece * 64 + square
export const K_TURN = 1024;
export const K_RIGHTS = 1025;
export const K_EN_PASSANT = 1041;
export const K_ACTIVE = 1105;
export const K_DISABLED = 1106; // movesLeft * 64 + square, movesLeft 1 or 2
export const K_PLY = 1298;
/** Seat B plays White. */
export const K_SWAPPED = 1318;
export const KEY_LO = numbers(1319);
export const KEY_HI = numbers(1319);

// ---------- piece values ----------

/** Middlegame and endgame value by piece type, in hundredths of a pawn. */
export const VALUE_MG = [0, 85, 325, 340, 480, 980, 0, 0];
export const VALUE_EG = [0, 110, 300, 320, 530, 960, 0, 0];
/** How much each type counts towards "middlegame"; 24 at the start. */
export const PHASE = [0, 0, 1, 1, 2, 4, 0, 0];

/** Value of each piece on each square, positive for White and negative for Black. */
export const SCORE_MG = new Int16Array(1024);
export const SCORE_EG = new Int16Array(1024);

function placement(type: number, file: number, rank: number): [number, number] {
  const fileCentre = 3.5 - Math.abs(file - 3.5);
  const centre = fileCentre + (3.5 - Math.abs(rank - 3.5)); // 0 in the corner, 6 in the middle
  switch (type) {
    case PAWN: {
      const inner = file >= 2 && file <= 5 ? 1 : 0;
      const advance = rank - 1;
      return [inner * [0, 4, 14, 24, 28, 34, 0, 0][rank]! + advance * 4 + (rank === 1 && (file === 3 || file === 4) ? -14 : 0), advance * advance * 4];
    }
    case KNIGHT: return [centre * 9 - 34 - (rank === 0 ? 8 : 0), centre * 8 - 32];
    case BISHOP: return [centre * 4 - 12 - (rank === 0 ? 10 : 0), centre * 4 - 12];
    case ROOK: return [(rank === 6 ? 18 : 0) + fileCentre * 2 - 3, rank === 6 ? 14 : 0];
    case QUEEN: return [centre * 2 - 6 - (rank > 1 && rank < 4 ? 4 : 0), centre * 6 - 18];
    case KING: {
      const home = rank === 0 ? ([18, 34, 12, -10, -4, -10, 34, 20][file]!) : -18 - rank * 14;
      return [home, centre * 11 - 34];
    }
    default: return [0, 0];
  }
}
for (let type = PAWN; type <= KING; type++) {
  for (const s of squares) {
    const [mg, eg] = placement(type, s & 7, s >> 3);
    SCORE_MG[type * 64 + s] = Math.round(VALUE_MG[type]! + mg);
    SCORE_EG[type * 64 + s] = Math.round(VALUE_EG[type]! + eg);
    const mirrored = s ^ 56;
    SCORE_MG[(type | B) * 64 + mirrored] = -SCORE_MG[type * 64 + s]!;
    SCORE_EG[(type | B) * 64 + mirrored] = -SCORE_EG[type * 64 + s]!;
  }
}
