import {
  agreeDraw, applyMove, createGame, moveNotation, randomSentinelSquare, recordMove, replay, resign,
} from '@chess-ish/engine';
import type { GameRecord, GameState, Move, Seat } from '@chess-ish/engine';
import { create } from 'zustand';
import { secureRandom } from '@chess-ish/engine/secure';
import type { HistoryEntry } from '../../game/session.ts';

// Version 2: the exchange of armies changed the rules, so games saved before are not resumed.
const KEY = 'chess-ish.local-game.v2';

type Ending = { readonly type: 'resign'; readonly seat: Seat } | { readonly type: 'draw' };

interface SavedGame {
  readonly record: GameRecord;
  readonly history: readonly HistoryEntry[];
  readonly ending: Ending | null;
}

export interface LocalGame extends SavedGame {
  readonly state: GameState;
}

interface LocalGameStore {
  readonly game: LocalGame | null;
  start(): void;
  play(move: Move): void;
  finish(ending: Ending): void;
}

const applyEnding = (state: GameState, ending: Ending): GameState =>
  ending.type === 'draw' ? agreeDraw(state) : resign(state, ending.seat);

/** Rebuilds the position from the moves. A damaged save is ignored. */
export function loadGame(storage: Storage): LocalGame | null {
  try {
    const text = storage.getItem(KEY);
    if (!text) return null;
    const saved = JSON.parse(text) as SavedGame;
    const state = replay(saved.record);
    if (saved.history.length !== state.ply) return null;
    return { ...saved, state: saved.ending ? applyEnding(state, saved.ending) : state };
  } catch {
    return null;
  }
}

function saveGame({ record, history, ending }: LocalGame): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ record, history, ending } satisfies SavedGame));
  } catch {
    // Storage can be full or blocked. The game still works, it just cannot be resumed.
  }
}

function newGame(): LocalGame {
  const sentinelSquare = randomSentinelSquare(secureRandom);
  return {
    state: createGame({ sentinelSquare }),
    record: { sentinelSquare, moves: [] },
    history: [],
    ending: null,
  };
}

export const useLocalGame = create<LocalGameStore>()((set, get) => {
  const update = (game: LocalGame): void => {
    saveGame(game);
    set({ game });
  };
  return {
    game: loadGame(localStorage),
    start: () => update(newGame()),
    play(move) {
      const { game } = get();
      if (!game) return;
      const { state, events } = applyMove(game.state, move, secureRandom);
      const entry: HistoryEntry = {
        ply: state.ply, move, events,
        notation: moveNotation(game.state, move, state),
      };
      update({
        ...game, state,
        history: [...game.history, entry],
        record: { ...game.record, moves: [...game.record.moves, recordMove(move, events)] },
      });
    },
    finish(ending) {
      const { game } = get();
      if (!game || game.state.outcome) return;
      update({ ...game, ending, state: applyEnding(game.state, ending) });
    },
  };
});
