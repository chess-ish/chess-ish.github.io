import { applyMove, moveNotation } from '@chess-ish/engine';
import type { GameState, Move, Seat } from '@chess-ish/engine';
import { secureRandom } from '@chess-ish/engine/secure';
import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';
import type { HistoryEntry } from '../../game/session.ts';
import { errorText, RefusedError } from './api.ts';
import type { GameCommand, GameServer, MoveRequest, Snapshot, StoredMove } from './api.ts';

const HEARTBEAT = 10_000;
/** Used while live messages or requests do not get through. */
const FAST_HEARTBEAT = 3_000;
const RETRY = 2_000;

/** A move shown at once, while the server has yet to confirm it. */
interface PendingMove extends MoveRequest {
  readonly state: GameState;
  readonly entry: HistoryEntry;
}

export interface OnlineGame {
  readonly phase: 'loading' | 'ready' | 'missing';
  readonly game: Snapshot | null;
  readonly history: readonly HistoryEntry[];
  /** When `game` arrived, on this page's clock. */
  readonly receivedAt: number;
  readonly pending: PendingMove | null;
  /** False after a request failed, until one succeeds. */
  readonly connected: boolean;
  readonly opponentAwayMs: number;
  readonly message: string | null;
}

export interface OnlineGameControl {
  readonly store: StoreApi<OnlineGame>;
  /** Begins listening. Returns a function to stop. */
  start(): () => void;
  play(move: Move): void;
  command(name: GameCommand): Promise<void>;
}

/** Seat A makes the odd moves. */
const toEntry = (m: StoredMove): HistoryEntry => ({ ...m, seat: m.ply % 2 === 1 ? 'A' : 'B' });

export const seatOf = (game: Snapshot, userId: string | null): Seat =>
  game.players.B.id === userId ? 'B' : 'A';

/**
 * The position right after a move, without anything the server draws at random:
 * the browser cannot know which piece will be disabled.
 */
export function preview(state: GameState, move: Move): Pick<PendingMove, 'state' | 'entry'> {
  const result = applyMove(state, move, secureRandom);
  const random = result.events.some((e) => e.type === 'disabled' || e.type === 'disableSkipped');
  const next = random ? { ...result.state, disabled: null, outcome: null } : result.state;
  return {
    state: next,
    entry: {
      ply: next.ply, seat: state.turn, move, notation: moveNotation(state, move, next),
      events: result.events.filter((e) => !random || !['disabled', 'disableSkipped', 'ended'].includes(e.type)),
    },
  };
}

/**
 * Keeps one online game in step with the server. The server's latest version
 * always wins. Live messages only make it fast: whatever they miss is noticed by
 * the heartbeat and loaded again, which is also how a game is resumed.
 */
export function createOnlineGame(server: GameServer, userId: string): OnlineGameControl {
  const store = createStore<OnlineGame>()(() => ({
    phase: 'loading', game: null, history: [], receivedAt: 0, pending: null,
    connected: true, opponentAwayMs: 0, message: null,
  }));
  const { getState: get, setState: set } = store;
  let running = false;
  let live = false;
  let loading: Promise<void> | null = null;
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  let clockTimer: ReturnType<typeof setTimeout> | undefined;

  function receive(game: Snapshot): void {
    const { game: current, history: known, pending } = get();
    if (!running || (current && game.version < current.version)) return;
    let history = known;
    if (game.moves) history = game.moves.map(toEntry);
    else if (game.move?.ply === known.length + 1) history = [...known, toEntry(game.move)];
    if (history.length !== game.state.ply) {
      void load(); // a message was missed
      return;
    }
    const settled = game.status !== 'active' || (pending !== null && game.state.ply > pending.ply);
    set({
      phase: 'ready', game, history, receivedAt: performance.now(), connected: true,
      pending: settled ? null : pending,
    });
    watchClock(game);
  }

  /** Asks the server to end the game as soon as a clock should have run out. */
  function watchClock(game: Snapshot): void {
    clearTimeout(clockTimer);
    if (game.status !== 'active') return;
    clockTimer = setTimeout(() => {
      void beat().then(() => {
        if (running && get().game === game) clockTimer = setTimeout(() => void load(), 1_000);
      });
    }, game.clocks[game.state.turn] + 250);
  }

  function load(): Promise<void> {
    loading ??= server.load().then(
      (game) => {
        loading = null;
        if (game) receive(game);
        else if (running) set({ phase: 'missing' });
      },
      () => {
        loading = null;
        if (!running) return;
        set({ connected: false });
        if (!get().game) setTimeout(() => { if (running) void load(); }, RETRY);
      },
    );
    return loading;
  }

  async function beat(): Promise<void> {
    clearTimeout(heartbeatTimer);
    const { game } = get();
    if (!running || (game && game.status !== 'active')) return;
    try {
      const { version, opponentAwayMs } = await server.heartbeat();
      if (!running) return;
      set({ connected: true, opponentAwayMs });
      if (version > (get().game?.version ?? -1)) await load();
    } catch (error) {
      if (running && !(error instanceof RefusedError)) set({ connected: false });
    }
    if (!running) return;
    clearTimeout(heartbeatTimer);
    heartbeatTimer = setTimeout(() => void beat(), live && get().connected ? HEARTBEAT : FAST_HEARTBEAT);
  }

  async function submit(pending: PendingMove): Promise<void> {
    const { ply, move, clientMoveId } = pending;
    const waiting = (): boolean => running && get().pending === pending;
    try {
      const { error, game } = await server.move({ ply, move, clientMoveId });
      if (error && waiting()) set({ pending: null, message: new RefusedError(error).message });
      receive(game);
    } catch (error) {
      if (!waiting()) return;
      if (error instanceof RefusedError) {
        set({ pending: null, message: error.message });
        void load();
      } else {
        // It may or may not have arrived. Sending it again is harmless.
        set({ connected: false });
        setTimeout(() => { if (waiting()) void submit(pending); }, RETRY);
      }
    }
  }

  return {
    store,
    start() {
      running = true;
      const stopListening = server.listen(receive, (isLive) => {
        live = isLive;
        // Something may have happened before the connection stood.
        if (isLive) void load();
      });
      const wake = (): void => { if (document.visibilityState === 'visible') void beat(); };
      document.addEventListener('visibilitychange', wake);
      window.addEventListener('online', wake);
      void load();
      void beat();
      return () => {
        running = false;
        clearTimeout(heartbeatTimer);
        clearTimeout(clockTimer);
        document.removeEventListener('visibilitychange', wake);
        window.removeEventListener('online', wake);
        stopListening();
      };
    },
    play(move) {
      const { game, pending: waiting } = get();
      if (!game || waiting || game.status !== 'active' || game.state.turn !== seatOf(game, userId)) return;
      const pending: PendingMove = {
        ply: game.state.ply, move, clientMoveId: crypto.randomUUID(), ...preview(game.state, move),
      };
      set({ pending, message: null });
      void submit(pending);
    },
    async command(name) {
      set({ message: null });
      try {
        await server.command(name);
      } catch (error) {
        if (running) set({ message: errorText(error) });
      }
      await load();
    },
  };
}
