import type { GameState, Move, Occupant, Piece, PromotionType, Seat } from '../src/types.ts';

/**
 * A second implementation of the rules, written only from docs/RULES.md and
 * sharing no code with the engine. It is slow and simple on purpose: it tries
 * all 64 x 64 square pairs and asks "may this piece go there?".
 */
type Cells = (Occupant | null)[];
const piece = (o: Occupant | null | undefined): Piece | null => (o && o !== 'sentinel' ? o : null);
const X = (s: number): number => s % 8;
const Y = (s: number): number => Math.floor(s / 8);

function clear(cells: Cells, a: number, b: number): boolean {
  const n = Math.max(Math.abs(X(b) - X(a)), Math.abs(Y(b) - Y(a)));
  for (let i = 1; i < n; i++) {
    if (cells[a + (i * (b - a)) / n]) return false;
  }
  return true;
}

function reaches(cells: Cells, p: Piece, a: number, b: number): boolean {
  const dx = Math.abs(X(a) - X(b));
  const dy = Math.abs(Y(a) - Y(b));
  if (dx + dy === 0) return false;
  const straight = dx === 0 || dy === 0;
  const diagonal = dx === dy;
  switch (p.type) {
    case 'king': return Math.max(dx, dy) === 1;
    case 'knight': return dx * dy === 2;
    case 'rook': return straight && clear(cells, a, b);
    case 'bishop': return diagonal && clear(cells, a, b);
    case 'queen': return (straight || diagonal) && clear(cells, a, b);
    case 'pawn': return dx === 1 && Y(b) - Y(a) === (p.color === 'white' ? 1 : -1);
  }
}

const attacked = (cells: Cells, target: number, by: Seat): boolean =>
  cells.some((o, s) => piece(o)?.owner === by && reaches(cells, piece(o)!, s, target));
const checked = (cells: Cells, seat: Seat): boolean =>
  attacked(cells, cells.findIndex((o) => piece(o)?.type === 'king' && piece(o)?.owner === seat),
    seat === 'A' ? 'B' : 'A');

function immobile(state: GameState, square: number): boolean {
  const p = piece(state.board[square]);
  if (p && state.disabled?.pieceId === p.id) return true;
  const cells = [...state.board];
  const s = cells.indexOf('sentinel');
  return state.sentinelActive && s >= 0 && (X(s) === X(square) || Y(s) === Y(square)) && clear(cells, s, square);
}

function basicMoves(state: GameState): Move[] {
  const me = state.turn;
  const foe: Seat = me === 'A' ? 'B' : 'A';
  const result: Move[] = [];
  for (let a = 0; a < 64; a++) {
    for (let b = 0; b < 64; b++) {
      const cells: Cells = [...state.board];
      const mover = cells[a];
      if (!mover || a === b) continue;
      if (mover === 'sentinel') {
        if (cells[b] || (X(a) !== X(b) && Y(a) !== Y(b)) || !clear(cells, a, b)) continue;
        cells[b] = mover; cells[a] = null;
        if (!checked(cells, 'A') && !checked(cells, 'B')) result.push({ from: a, to: b });
        continue;
      }
      if (mover.owner !== me || immobile(state, a)) continue;
      const target = cells[b];
      if (target === 'sentinel' || piece(target)?.owner === me) continue;
      const up = mover.color === 'white' ? 1 : -1;

      if (mover.type === 'king' && Y(a) === Y(b) && Math.abs(X(a) - X(b)) === 2) {
        const toward = Math.sign(b - a);
        const edge = Y(a) * 8 + (toward > 0 ? 7 : 0);
        const rookFile = toward > 0 ? 'short' : 'long';
        if (X(a) !== 4 || !state.castling[me][rookFile]) continue;
        if (!clear(cells, a, edge) || immobile(state, edge)) continue;
        if ([a, a + toward, b].some((s) => attacked(cells, s, foe))) continue;
        result.push({ from: a, to: b });
        continue;
      }
      if (mover.type === 'pawn') {
        const forward = (Y(b) - Y(a)) * up;
        const sideways = Math.abs(X(a) - X(b));
        const home = mover.color === 'white' ? 1 : 6;
        const push = sideways === 0 && !target &&
          (forward === 1 || (forward === 2 && Y(a) === home && clear(cells, a, b)));
        const take = sideways === 1 && forward === 1 && (target || state.enPassant === b);
        if (!push && !take) continue;
        if (take && !target) cells[Y(a) * 8 + X(b)] = null;
      } else if (!reaches(cells, mover, a, b)) continue;
      cells[b] = mover; cells[a] = null;
      if (checked(cells, me)) continue;
      if (mover.type === 'pawn' && Y(b) === (mover.color === 'white' ? 7 : 0)) {
        for (const promotion of ['queen', 'rook', 'bishop', 'knight'] as PromotionType[]) {
          result.push({ from: a, to: b, promotion });
        }
      } else result.push({ from: a, to: b });
    }
  }
  return result;
}

/** The position after a move, as far as the opponent's possible replies depend on it. */
function next(state: GameState, m: Move): GameState {
  const cells: Cells = [...state.board];
  const mover = piece(cells[m.from]);
  const wide = mover?.type === 'king' && Math.abs(X(m.from) - X(m.to)) === 2;
  if (mover?.type === 'pawn' && X(m.from) !== X(m.to) && !cells[m.to]) cells[Y(m.from) * 8 + X(m.to)] = null;
  const taken = piece(cells[m.to]);
  cells[m.to] = mover && m.promotion ? { ...mover, type: m.promotion } : cells[m.from]!;
  cells[m.from] = null;
  if (wide) {
    const rook = Y(m.from) * 8 + (m.to > m.from ? 7 : 0);
    cells[(m.from + m.to) / 2] = cells[rook]!;
    cells[rook] = null;
  }
  const { disabled } = state;
  return {
    ...state, board: cells, ply: state.ply + 1, turn: state.turn === 'A' ? 'B' : 'A',
    enPassant: mover?.type === 'pawn' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : null,
    disabled: !disabled || disabled.movesLeft === 1 || disabled.pieceId === taken?.id ? null : { ...disabled, movesLeft: 1 },
  };
}

/** RULES.md 3.2: on the move before an exchange of sides, check is allowed only as mate. */
export function oracleMoves(state: GameState): Move[] {
  const moves = basicMoves(state);
  if ((state.ply + 1) % 5 !== 0) return moves;
  const foe: Seat = state.turn === 'A' ? 'B' : 'A';
  return moves.filter((m) => {
    const after = next(state, m);
    return !checked(after.board as Cells, foe) || basicMoves(after).length === 0;
  });
}
