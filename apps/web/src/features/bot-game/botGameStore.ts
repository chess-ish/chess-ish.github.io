import { LEVELS } from '@chess-ish/bot';
import type { Level } from '@chess-ish/bot';
import {
  applyMove, createGame, moveNotation, randomSentinelSquare, recordMove, replay, resign,
} from '@chess-ish/engine';
import type { GameRecord, GameState, Move, ReplayStep, Seat } from '@chess-ish/engine';
import { secureRandom } from '@chess-ish/engine/secure';
import { create } from 'zustand';
import type { HistoryEntry } from '../../game/session.ts';
import { saveResult } from './results.ts';

const KEY = 'chess-ish.bot-game.v1';
/** A longer pause between moves counts as this much playing time. */
const LONGEST_PAUSE = 10 * 60 * 1000;

interface SavedGame {
  readonly id: string;
  readonly level: Level;
  /** The person's seat. */
  readonly seat: Seat;
  /** The account that started the game and gets the result, if any. */
  readonly player: string | null;
  readonly record: GameRecord;
  readonly resigned: boolean;
  readonly durationMs: number;
}

export interface BotGame extends SavedGame {
  readonly state: GameState;
  readonly history: readonly HistoryEntry[];
}

interface BotGameStore {
  readonly game: BotGame | null;
  start(level: Level, seat: Seat, player: string | null): void;
  /** Plays a move for whoever's turn it is. */
  play(move: Move): void;
  resign(): void;
  /** Puts the game away, for a new one. */
  clear(): void;
}

const entry = ({ before, move, state, events }: ReplayStep): HistoryEntry => ({
  ply: state.ply, seat: before.turn, move, events, notation: moveNotation(before, move, state),
});

/** Rebuilds the game from its moves. A damaged save is ignored. */
export function loadBotGame(storage: Storage): BotGame | null {
  try {
    const text = storage.getItem(KEY);
    if (!text) return null;
    const { id, level, seat, player, record, resigned, durationMs } = JSON.parse(text) as SavedGame;
    if (!LEVELS.includes(level) || (seat !== 'A' && seat !== 'B') || typeof id !== 'string') return null;
    const history: HistoryEntry[] = [];
    const state = replay(record, (step) => history.push(entry(step)));
    return {
      id, level, seat, player, record, resigned, durationMs, history,
      state: resigned ? resign(state, seat) : state,
    };
  } catch {
    return null;
  }
}

function persist(game: BotGame | null): void {
  try {
    if (!game) localStorage.removeItem(KEY);
    else {
      const { state: _state, history: _history, ...saved } = game;
      localStorage.setItem(KEY, JSON.stringify(saved satisfies SavedGame));
    }
  } catch {
    // Storage can be full or blocked. The game still works, it just cannot be resumed.
  }
}

/** Games that ended before both sides moved do not count, as online. */
export const counts = (game: BotGame): boolean => game.player !== null && game.state.ply >= 2;

export const useBotGame = create<BotGameStore>()((set, get) => {
  let lastAction = Date.now();
  const update = (game: BotGame): void => {
    const now = Date.now();
    const pause = Math.max(0, Math.min(now - lastAction, LONGEST_PAUSE));
    lastAction = now;
    const timed = { ...game, durationMs: game.durationMs + pause };
    persist(timed);
    set({ game: timed });
    if (timed.state.outcome && timed.player && counts(timed)) {
      const { id, level, seat, record, resigned, durationMs } = timed;
      void saveResult(timed.player, { id, level, seat, record, resigned, durationMs });
    }
  };
  return {
    game: loadBotGame(localStorage),
    start(level, seat, player) {
      const sentinelSquare = randomSentinelSquare(secureRandom);
      lastAction = Date.now();
      update({
        id: crypto.randomUUID(), level, seat, player, resigned: false, durationMs: 0,
        record: { sentinelSquare, moves: [] }, state: createGame({ sentinelSquare }), history: [],
      });
    },
    play(move) {
      const { game } = get();
      if (!game) return;
      const { state, events } = applyMove(game.state, move, secureRandom);
      update({
        ...game, state,
        history: [...game.history, entry({ before: game.state, move, state, events })],
        record: { ...game.record, moves: [...game.record.moves, recordMove(move, events)] },
      });
    },
    resign() {
      const { game } = get();
      if (!game || game.state.outcome) return;
      update({ ...game, resigned: true, state: resign(game.state, game.seat) });
    },
    clear() {
      persist(null);
      set({ game: null });
    },
  };
});
