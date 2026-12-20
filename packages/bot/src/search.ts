import { DISABLE_INTERVAL } from '@chess-ish/engine';
import { evaluate, evaluateSimply } from './evaluate.ts';
import { from, promotion, to } from './position.ts';
import type { PackedMove, Position } from './position.ts';
import { KING, PAWN, SENTINEL, VALUE_MG } from './tables.ts';

export const MATE = 30_000;
const INFINITE = 32_000;
/** Scores beyond this mean a forced mate. */
export const MATE_FOUND = MATE - 1_000;
const MAX_PLY = 100;

export interface Limits {
  readonly depth: number;
  readonly nodes: number;
  /** How much the searching player dislikes a draw. */
  readonly contempt: number;
  /** Returns true once time is up. Asked every 1024 positions. */
  readonly outOfTime?: () => boolean;
}

export interface ScoredMove {
  readonly move: PackedMove;
  readonly score: number;
}

export interface SearchResult {
  /** Best move first. Only the first score is exact, unless every move was scored. */
  readonly moves: readonly ScoredMove[];
  readonly depth: number;
  readonly nodes: number;
}

const EXACT = 1;
const AT_LEAST = 2;
const AT_MOST = 3;

class Stopped extends Error {}

/** Alpha-beta search with iterative deepening. One instance thinks about one move. */
export class Search {
  nodes = 0;
  private readonly p: Position;
  private readonly limits: Limits;
  /** The move count at the root: the searching player moves when it has the same parity. */
  private readonly rootPly: number;
  private readonly judge: (p: Position) => number;
  // Positions already examined, in a table with a power of two entries.
  private readonly mask: number;
  private readonly tableHi: Int32Array;
  private readonly tableMove: Int32Array;
  private readonly tableScore: Int16Array;
  private readonly tableDepth: Int8Array;
  private readonly tableKind: Uint8Array;
  /** Quiet moves that refuted other lines at the same ply, and how often each has helped. */
  private readonly killers = new Int32Array((MAX_PLY + 2) * 2);
  private readonly helped = new Int32Array(16 * 64);

  constructor(position: Position, limits: Limits, simple = false) {
    this.p = position;
    this.limits = limits;
    this.rootPly = position.ply;
    this.judge = simple ? evaluateSimply : evaluate;
    const size = 2 ** Math.ceil(Math.log2(limits.nodes));
    this.mask = size - 1;
    this.tableHi = new Int32Array(size);
    this.tableMove = new Int32Array(size);
    this.tableScore = new Int16Array(size);
    this.tableDepth = new Int8Array(size);
    this.tableKind = new Uint8Array(size);
  }

  /** Finds the best move. With `scoreAll`, gives every move an exact score, which is slower. */
  run(scoreAll: boolean, order: readonly PackedMove[] = this.p.legalMoves()): SearchResult {
    let moves: ScoredMove[] = order.map((move) => ({ move, score: -INFINITE }));
    let reached = 0;
    try {
      for (let depth = 1; depth <= this.limits.depth; depth++) {
        moves = this.searchRoot(moves, depth, scoreAll);
        reached = depth;
        if (moves.length < 2 || Math.abs(moves[0]!.score) > MATE - depth) break;
      }
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
      moves = this.partial ?? moves;
    }
    return { moves, depth: reached, nodes: this.nodes };
  }

  /** Progress within an unfinished depth: useful once the first move has been examined. */
  private partial: ScoredMove[] | null = null;

  private searchRoot(moves: readonly ScoredMove[], depth: number, scoreAll: boolean): ScoredMove[] {
    this.partial = null;
    let alpha = -INFINITE;
    const done: ScoredMove[] = [];
    let best = 0;
    for (const [i, { move }] of moves.entries()) {
      this.p.make(move);
      let score: number;
      if (i === 0 || scoreAll) score = -this.child(depth - 1, -INFINITE, INFINITE, 1);
      else {
        score = -this.child(depth - 1, -alpha - 1, -alpha, 1);
        if (score > alpha) score = -this.child(depth - 1, -INFINITE, -alpha, 1);
      }
      this.p.unmake();
      done.push({ move, score });
      if (score > alpha) {
        alpha = score;
        best = i;
      }
      this.partial = [done[best]!, ...done.filter((_, j) => j !== best), ...moves.slice(i + 1)];
    }
    return scoreAll ? done.toSorted((a, b) => b.score - a.score) : this.partial!;
  }

  /** A draw, for the player to move. */
  private draw(): number {
    return (this.p.ply - this.rootPly) % 2 === 0 ? -this.limits.contempt : this.limits.contempt;
  }

  /**
   * The judgement of a quiet position, for the player to move. Just before an
   * exchange of sides, the army on move now goes to the opponent after this
   * move, so its strength counts against the player.
   */
  private judgeHere(): number {
    const score = this.judge(this.p);
    return this.p.beforeSwap() ? -score : score;
  }

  private count(): void {
    this.nodes++;
    if (this.nodes >= this.limits.nodes) throw new Stopped();
    if ((this.nodes & 1023) === 0 && this.limits.outOfTime?.()) throw new Stopped();
  }

  /**
   * The score after a move has been made. If a random piece is about to be
   * disabled, the score is shifted by what that costs on average. The bot cannot
   * know which piece it will be, so every possible one counts the same.
   */
  private child(depth: number, alpha: number, beta: number, ply: number): number {
    if (this.p.ply % DISABLE_INTERVAL !== 0 || depth < 1) return this.search(depth, alpha, beta, ply, true);
    const shift = this.expectedDisable(ply);
    const score = this.search(depth, Math.max(-INFINITE, alpha - shift), Math.min(INFINITE, beta - shift), ply, true);
    return Math.abs(score) > MATE_FOUND ? score : score + shift;
  }

  private expectedDisable(ply: number): number {
    const { p } = this;
    const seat = Math.floor(p.ply / DISABLE_INTERVAL) % 2 === 1 ? 0 : 1; // as disableTarget()
    const target = seat ^ p.swapped; // the colour that seat plays now
    const usual = this.quiesce(-INFINITE, INFINITE, ply);
    if (Math.abs(usual) > MATE_FOUND) return 0;
    let sum = 0;
    let count = 0;
    for (let s = 0; s < 64; s++) {
      const piece = p.board[s]!;
      if (piece === 0 || piece === SENTINEL || piece >> 3 !== target || (piece & 7) === KING) continue;
      p.disable(s, 2);
      const score = this.quiesce(-INFINITE, INFINITE, ply);
      p.disable(-1, 0);
      // The rules never choose a piece whose loss would mean mate.
      if (Math.abs(score) > MATE_FOUND) continue;
      sum += score - usual;
      count++;
    }
    return count ? Math.round(sum / count) : 0;
  }

  private search(depth: number, alpha: number, beta: number, ply: number, mayPass: boolean): number {
    const { p } = this;
    if (p.halfmoves >= 100 || p.isRepeated()) return this.draw();
    const inCheck = p.inCheck();
    if (inCheck) depth++;
    if (depth <= 0 || ply >= MAX_PLY) return this.quiesce(alpha, beta, ply);
    this.count();

    const lo = p.searchLo();
    const hi = p.searchHi();
    const slot = lo & this.mask;
    const known = this.tableKind[slot] !== 0 && this.tableHi[slot] === hi;
    const remembered = known ? this.tableMove[slot]! : 0;
    const exactWindow = beta - alpha > 1;
    if (known && !exactWindow && this.tableDepth[slot]! >= depth) {
      const score = fromTable(this.tableScore[slot]!, ply);
      const kind = this.tableKind[slot];
      if (kind === EXACT || (kind === AT_LEAST && score >= beta) || (kind === AT_MOST && score <= alpha)) return score;
    }

    if (!exactWindow && !inCheck && Math.abs(beta) < MATE_FOUND) {
      const guess = this.judgeHere();
      // Far ahead with little left to examine: assume it stays that way.
      if (depth <= 3 && guess - 110 * depth >= beta) return guess;
      // If even passing the turn keeps the advantage, a real move will too.
      if (mayPass && depth >= 3 && guess >= beta && p.phase > 2 && !p.beforeSwap()) {
        p.pass();
        const score = -this.search(depth - 3 - (depth > 6 ? 1 : 0), -beta, -beta + 1, ply + 1, false);
        p.unmake();
        if (score >= beta) return score > MATE_FOUND ? beta : score;
      }
    }

    const moves = p.generate(false);
    const weights = moves.map((m) => this.weigh(m, remembered, ply));
    const original = alpha;
    let best = -INFINITE;
    let bestMove = 0;
    let legal = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = pickNext(moves, weights, i);
      const quiet = !p.isCapture(m) && !promotion(m);
      if (!p.make(m)) continue;
      legal++;
      let score: number;
      if (legal === 1) score = -this.child(depth - 1, -beta, -alpha, ply + 1);
      else {
        // Moves tried late rarely matter, so look at them less deeply first.
        const late = quiet && !inCheck && depth >= 3 && legal > 4
          ? 1 + (legal > 12 ? 1 : 0) + (depth > 6 ? 1 : 0) : 0;
        score = -this.child(depth - 1 - late, -alpha - 1, -alpha, ply + 1);
        if (late && score > alpha) score = -this.child(depth - 1, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && score < beta) score = -this.child(depth - 1, -beta, -alpha, ply + 1);
      }
      p.unmake();
      if (score > best) {
        best = score;
        bestMove = m;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (quiet) this.reward(m, depth, ply);
        break;
      }
    }
    if (legal === 0) return inCheck ? -MATE + ply : this.draw();

    this.tableHi[slot] = hi;
    this.tableMove[slot] = bestMove;
    this.tableScore[slot] = best > MATE_FOUND ? best + ply : best < -MATE_FOUND ? best - ply : best;
    this.tableDepth[slot] = depth;
    this.tableKind[slot] = best >= beta ? AT_LEAST : best > original ? EXACT : AT_MOST;
    return best;
  }

  /** Follows captures to their end, so that a position is never judged in mid-exchange. */
  private quiesce(alpha: number, beta: number, ply: number): number {
    const { p } = this;
    this.count();
    const inCheck = p.inCheck();
    let best = -INFINITE;
    if (!inCheck || ply >= MAX_PLY) {
      best = this.judgeHere();
      if (best >= beta || ply >= MAX_PLY) return best;
      if (best > alpha) alpha = best;
    }
    const standing = best;
    const moves = p.generate(!inCheck);
    const weights = moves.map((m) => this.weigh(m, 0, ply));
    let legal = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = pickNext(moves, weights, i);
      // Skip captures that cannot raise the score enough even if they succeed.
      if (!inCheck && !promotion(m) && standing + VALUE_MG[p.board[to(m)]! & 7]! + 200 < alpha) continue;
      if (!p.make(m)) continue;
      legal++;
      const score = -this.quiesce(-beta, -alpha, ply + 1);
      p.unmake();
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return inCheck && legal === 0 ? -MATE + ply : best;
  }

  /** Promising moves first: the better the order, the less there is to search. */
  private weigh(m: PackedMove, remembered: PackedMove, ply: number): number {
    if (m === remembered) return 1 << 30;
    const { board } = this.p;
    const piece = board[from(m)]!;
    if (this.p.isCapture(m)) {
      const taken = board[to(m)]! & 7 || PAWN;
      return (1 << 28) + VALUE_MG[taken]! * 16 - VALUE_MG[piece & 7]!;
    }
    if (promotion(m)) return (1 << 27) + promotion(m);
    if (m === this.killers[ply * 2]) return (1 << 26) + 1;
    if (m === this.killers[ply * 2 + 1]) return 1 << 26;
    return this.helped[piece * 64 + to(m)]!;
  }

  private reward(m: PackedMove, depth: number, ply: number): void {
    if (this.killers[ply * 2] !== m) {
      this.killers[ply * 2 + 1] = this.killers[ply * 2]!;
      this.killers[ply * 2] = m;
    }
    const i = this.p.board[from(m)]! * 64 + to(m);
    this.helped[i] = Math.min(1 << 25, this.helped[i]! + depth * depth);
  }
}

/** Mate scores are stored as a distance from the position, not from the root. */
const fromTable = (score: number, ply: number): number =>
  score > MATE_FOUND ? score - ply : score < -MATE_FOUND ? score + ply : score;

/** Swaps the heaviest remaining move to position i. */
function pickNext(moves: PackedMove[], weights: number[], i: number): PackedMove {
  let best = i;
  for (let j = i + 1; j < moves.length; j++) if (weights[j]! > weights[best]!) best = j;
  const move = moves[best]!;
  const weight = weights[best]!;
  moves[best] = moves[i]!;
  weights[best] = weights[i]!;
  moves[i] = move;
  weights[i] = weight;
  return move;
}
