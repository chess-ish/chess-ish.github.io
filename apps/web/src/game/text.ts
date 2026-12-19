import {
  colorOf, DISABLE_INTERVAL, disableTarget, findPiece, isInCheck, isPiece, ROTATION_INTERVAL,
  rotateSquare, squareName,
} from '@chess-ish/engine';
import type {
  EndReason, GameState, IllegalReason, Occupant, Outcome, Seat, Square,
} from '@chess-ish/engine';
import type { GameSession, HistoryEntry } from './session.ts';

type Names = GameSession['names'];

export const occupantName = (occupant: Occupant): string =>
  isPiece(occupant) ? `${occupant.color} ${occupant.type}` : 'Sentinel';

const ILLEGAL: Partial<Record<IllegalReason, string>> = {
  'not-your-piece': 'That piece belongs to the other player.',
  disabled: 'That piece is disabled for now. It can be captured but not moved.',
  frozen: 'That piece is frozen: the Sentinel can see it.',
  'sentinel-cannot-capture': 'The Sentinel cannot capture.',
  'sentinel-cannot-be-captured': 'The Sentinel cannot be captured.',
  'castling-not-allowed': 'Castling is not possible right now.',
  'does-not-resolve-check': 'You are in check. That move does not stop it.',
  'exposes-king': 'That move would leave your king in check.',
  'sentinel-gives-check': 'The Sentinel may not move if that uncovers a check.',
};

/** Rounded up, so that 0:00 means the time is really over. */
export function clockText(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A message for moves worth explaining, or null for a plain misclick. */
export const illegalText = (reason: IllegalReason): string | null => ILLEGAL[reason] ?? null;

export const REASONS: Readonly<Record<EndReason, string>> = {
  checkmate: 'Checkmate',
  stalemate: 'Stalemate: no legal move left',
  dead_position: 'Only the two kings are left',
  fifty_move: '50 moves each without a capture or pawn move',
  repetition: 'The same position occurred three times',
  agreement: 'Draw agreed',
  resignation: 'Resignation',
  timeout: 'Time ran out',
  abandonment: 'The other player left the game',
};

export const outcomeText = (outcome: Outcome, names: Names): { title: string; detail: string } => ({
  title: outcome.winner ? `${names[outcome.winner]} wins` : 'Draw',
  detail: REASONS[outcome.reason],
});

export function statusText(state: GameState, names: Names): string {
  if (state.outcome) {
    const { title, detail } = outcomeText(state.outcome, names);
    return `${title}. ${detail}.`;
  }
  const turn = `${names[state.turn]} to move (${colorOf(state, state.turn)})`;
  return isInCheck(state) ? `Check! ${turn}` : turn;
}

export interface Notice {
  readonly kind: 'rotation' | 'disabled' | 'sentinel' | 'info';
  readonly text: string;
}

/** What the last move caused beyond the move itself. */
export function noticesFor(entry: HistoryEntry | undefined, state: GameState, names: Names): Notice[] {
  const notices: Notice[] = [];
  for (const event of entry?.events ?? []) {
    switch (event.type) {
      case 'sentinelActivated':
        notices.push({ kind: 'sentinel', text: 'The Sentinel is awake. It now freezes the first piece it sees in each direction.' });
        break;
      case 'rotated':
        notices.push({
          kind: 'rotation',
          text: `The board has turned and the players exchanged sides. ${names[event.white]} now plays White, ${names[event.black]} plays Black.`,
        });
        break;
      case 'disabled': {
        const square = findPiece(state.board, event.pieceId);
        const piece = square === null ? null : state.board[square];
        if (square !== null && isPiece(piece)) {
          notices.push({
            kind: 'disabled',
            text: `${names[event.owner]}'s ${piece.type} on ${squareName(square)} is disabled for two moves.`,
          });
        }
        break;
      }
      case 'disableSkipped':
        notices.push({ kind: 'info', text: 'No piece could be disabled this time.' });
        break;
      case 'released':
        notices.push({ kind: 'info', text: 'The disabled piece can move again.' });
        break;
      default:
    }
  }
  return notices;
}

/** The last move's squares as they are on the board now, after any rotation. */
export function lastMoveSquares(entry: Pick<HistoryEntry, 'move' | 'events'> | undefined): readonly Square[] {
  if (!entry) return [];
  const squares = [entry.move.from, entry.move.to];
  return entry.events.some((e) => e.type === 'rotated') ? squares.map(rotateSquare) : squares;
}

export interface Countdown {
  readonly rotation: number;
  readonly disable: number;
  readonly disableSeat: Seat;
}

export function countdowns(ply: number): Countdown {
  const disable = DISABLE_INTERVAL - (ply % DISABLE_INTERVAL);
  return {
    rotation: ROTATION_INTERVAL - (ply % ROTATION_INTERVAL),
    disable,
    disableSeat: disableTarget(ply + disable),
  };
}

/** Whether Black's side is at the bottom of the screen (RULES.md 3.4). */
export const isFlipped = (state: GameState, viewer: Seat, followPieces: boolean): boolean =>
  followPieces ? colorOf(state, viewer) === 'black' : viewer === 'B';
