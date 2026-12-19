import type { Position } from './position.ts';
import {
  BISHOP, BISHOP_RAYS, DISTANCE, KING, KNIGHT, KNIGHT_STEPS, PAWN, QUEEN, QUEEN_RAYS, ROOK,
  ROOK_RAYS, SENTINEL,
} from './tables.ts';

/** Cost of having a piece frozen, by type. Either player can end it by moving the Sentinel. */
const FROZEN = [0, 6, 22, 22, 30, 45, 40, 0];
/** Cost of having a piece disabled, by type. It lasts for one turn only. */
const DISABLED = [0, 2, 10, 10, 14, 22, 0, 0];
/** Bonus for a passed pawn by the number of ranks it has advanced. */
const PASSED = [0, 5, 10, 20, 40, 75, 120, 0];
const MOBILITY = [0, 0, 4, 4, 2, 1, 0, 0];

const pawnsOnFile = [new Uint8Array(10), new Uint8Array(10)] as const;
/** Furthest advanced and least advanced pawn per file, as ranks seen from seat A. */
const highest = [new Int8Array(10), new Int8Array(10)] as const;
const lowest = [new Int8Array(10), new Int8Array(10)] as const;

/** Material and placement only: what a beginner looks at. */
export function evaluateSimply(p: Position): number {
  const phase = Math.min(24, p.phase);
  const score = (p.mg * phase + p.eg * (24 - phase)) / 24;
  return Math.round(p.turn === 0 ? score : -score);
}

/** How good the position is for the seat to move, in hundredths of a pawn. */
export function evaluate(p: Position): number {
  const { board } = p;
  const phase = Math.min(24, p.phase);
  let score = 0; // both phases, from seat A's side
  let middlegame = 0;
  let endgame = 0;
  for (const seat of [0, 1] as const) {
    pawnsOnFile[seat].fill(0);
    highest[seat].fill(-1);
    lowest[seat].fill(8);
  }
  for (let s = 8; s < 56; s++) {
    const piece = board[s]!;
    if ((piece & 7) !== PAWN) continue;
    const seat = piece >> 3 as 0 | 1;
    const file = (s & 7) + 1;
    pawnsOnFile[seat][file]!++;
    highest[seat][file] = Math.max(highest[seat][file]!, s >> 3);
    lowest[seat][file] = Math.min(lowest[seat][file]!, s >> 3);
  }

  const bishops = [0, 0];
  const pieces = [0, 0];
  const danger = [0, 0];
  for (let s = 0; s < 64; s++) {
    const piece = board[s]!;
    if (piece === 0 || piece === SENTINEL) continue;
    const type = piece & 7;
    const seat = piece >> 3 as 0 | 1;
    const foe = seat === 0 ? 1 : 0;
    const sign = seat === 0 ? 1 : -1;
    const file = (s & 7) + 1;
    const rank = s >> 3;
    if (type !== KING) pieces[seat]!++;

    if (type === PAWN) {
      const supported = pawnsOnFile[seat][file - 1]! + pawnsOnFile[seat][file + 1]! > 0;
      if (!supported) score -= sign * 12;
      if (pawnsOnFile[seat][file]! > 1) score -= sign * 8;
      const passed = seat === 0
        ? Math.max(highest[1][file - 1]!, highest[1][file]!, highest[1][file + 1]!) <= rank
        : Math.min(lowest[0][file - 1]!, lowest[0][file]!, lowest[0][file + 1]!) >= rank;
      if (passed) {
        const bonus = PASSED[seat === 0 ? rank : 7 - rank]!;
        middlegame += sign * bonus * 0.5;
        endgame += sign * bonus;
        // A pawn the enemy king cannot reach, or that its own king escorts, is worth more.
        endgame += sign * (DISTANCE[s * 64 + p.kings[foe]!]! - DISTANCE[s * 64 + p.kings[seat]!]!) * 5;
      }
      continue;
    }
    if (type === KING) {
      // Pawns in front of the king, while there are pieces that could attack it.
      const ahead = seat === 0 ? 8 : -8;
      for (let d = -1; d <= 1; d++) {
        const f = (s & 7) + d;
        if (f < 0 || f > 7) continue;
        const near = board[s + ahead + d];
        const far = board[s + 2 * ahead + d];
        const pawn = PAWN | (seat << 3);
        middlegame += sign * (near === pawn ? 10 : far === pawn ? 5 : -8);
      }
      continue;
    }
    if (type === BISHOP) bishops[seat]!++;
    if (type === ROOK && pawnsOnFile[seat][file] === 0) score += sign * (pawnsOnFile[foe][file] === 0 ? 20 : 10);

    const target = p.kings[foe]! * 64;
    let reach = 0;
    let near = 0;
    if (type === KNIGHT) {
      for (const t of KNIGHT_STEPS[s]!) {
        const o = board[t]!;
        if (o === 0 || (o !== SENTINEL && o >> 3 === foe)) reach++;
        if (DISTANCE[target + t]! <= 1) near++;
      }
    } else {
      for (const ray of type === QUEEN ? QUEEN_RAYS[s]! : type === ROOK ? ROOK_RAYS[s]! : BISHOP_RAYS[s]!) {
        for (const t of ray) {
          if (DISTANCE[target + t]! <= 1) near++;
          if (board[t] !== 0) break;
          reach++;
        }
      }
    }
    score += sign * MOBILITY[type]! * (reach - (type === KNIGHT ? 4 : 6));
    if (near) danger[foe]! += near * (type === QUEEN ? 5 : type === ROOK ? 3 : 2) + 4;
  }
  if (pieces[0] === 0 && pieces[1] === 0) return 0; // two bare kings are a draw

  for (const seat of [0, 1] as const) {
    const sign = seat === 0 ? 1 : -1;
    if (bishops[seat]! >= 2) score += sign * 30;
    const d = Math.min(danger[seat]!, 60);
    middlegame -= sign * (d * d) / 12;
  }
  for (const s of p.frozen()) {
    const piece = board[s]!;
    score -= (piece >> 3 ? -1 : 1) * FROZEN[piece & 7]!;
  }
  if (p.disabled >= 0) {
    const piece = board[p.disabled]!;
    score -= (piece >> 3 ? -1 : 1) * DISABLED[piece & 7]!;
  }

  endgame += p.eg;
  middlegame += p.mg;
  // To win a won endgame, drive the bare king to the edge and bring one's own king closer.
  for (const weak of [0, 1] as const) {
    if (pieces[weak] !== 0) continue;
    const k = p.kings[weak]!;
    const edge = Math.abs((k & 7) - 3.5) + Math.abs((k >> 3) - 3.5);
    const bonus = edge * 14 + (7 - DISTANCE[k * 64 + p.kings[weak ^ 1]!]!) * 8;
    endgame += weak === 0 ? -bonus : bonus;
  }
  const total = score + (middlegame * phase + endgame * (24 - phase)) / 24;
  return Math.round(p.turn === 0 ? total : -total) + 8;
}
