import { applyMove, createGame, moveNotation, parseSquare } from '@chess-ish/engine';
import type { GameEvent, GameState, Move } from '@chess-ish/engine';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useAccount } from '../src/features/account/accountStore.ts';
import { RefusedError } from '../src/features/online/api.ts';
import type { GameServer, MoveRequest, Snapshot, StoredMove } from '../src/features/online/api.ts';
import * as api from '../src/features/online/api.ts';
import { useLobby } from '../src/features/online/lobbyStore.ts';
import { createOnlineGame, preview } from '../src/features/online/onlineGame.ts';
import { clockText } from '../src/game/text.ts';

const named = (text: string): Move => ({ from: parseSquare(text.slice(0, 2)), to: parseSquare(text.slice(2)) });
const first = { int: () => 0 };

/** A server in memory, whose messages and answers the test can hold back. */
class FakeServer implements GameServer {
  state: GameState = createGame({ sentinelSquare: parseSquare('d5') });
  moves: StoredMove[] = [];
  version = 0;
  status: Snapshot['status'] = 'active';
  clocks = { A: 600_000, B: 600_000 };
  online = true;
  /** Accept moves but lose the answer. */
  loseAnswers = false;
  seen = new Set<string>();
  requests: MoveRequest[] = [];
  publish: (game: Snapshot) => void = () => {};

  snapshot(): Snapshot {
    const player = (id: string) => ({ id, name: id, rating: 1200, delta: null });
    return {
      id: 'g', version: this.version, mode: 'random', rated: true, status: this.status, state: this.state,
      players: { A: player('alice'), B: player('bob') }, clocks: this.clocks, drawOfferBy: null,
    };
  }
  /** A move by either player, as the real server would record it. */
  commit(move: Move): Snapshot {
    const { state, events } = applyMove(this.state, move, first);
    const stored = { ply: state.ply, move, events, notation: moveNotation(this.state, move, state) };
    this.state = state;
    this.moves.push(stored);
    this.version++;
    return { ...this.snapshot(), move: stored };
  }
  private reach(): void { if (!this.online) throw new TypeError('Failed to fetch'); }
  async load() { this.reach(); return { ...this.snapshot(), moves: [...this.moves] }; }
  async heartbeat() { this.reach(); return { version: this.version, opponentAwayMs: 0 }; }
  async command() { this.reach(); }
  async move(request: MoveRequest) {
    this.requests.push(request);
    this.reach();
    const repeated = this.seen.has(request.clientMoveId);
    if (!repeated && request.ply !== this.state.ply) return { error: 'out_of_date', game: this.snapshot() };
    this.seen.add(request.clientMoveId);
    const game = repeated ? this.snapshot() : this.commit(request.move);
    if (this.loseAnswers) throw new TypeError('Failed to fetch');
    return { error: null, game };
  }
  listen(onGame: (game: Snapshot) => void, onLive: (live: boolean) => void) {
    this.publish = onGame;
    onLive(true);
    return () => { this.publish = () => {}; };
  }
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('keeping in step with the server', () => {
  let server: FakeServer;
  let stop: () => void = () => {};
  beforeEach(() => { vi.useFakeTimers(); server = new FakeServer(); });
  afterEach(() => { stop(); vi.useRealTimers(); });
  async function join(user = 'alice') {
    const control = createOnlineGame(server, user);
    stop = control.start();
    await settle();
    return { ...control, get: control.store.getState };
  }

  it('shows a move at once and then the confirmed one', async () => {
    const { play, get } = await join();
    play(named('a2a3'));
    expect(get().pending?.state.ply).toBe(1);
    expect(get().game?.state.ply).toBe(0);
    await settle();
    expect(get()).toMatchObject({ pending: null, game: { state: { ply: 1 } } });
    expect(get().history.map((h) => h.notation)).toEqual(['a3']);
  });

  it('ignores moves out of turn and while one is on its way', async () => {
    const { play } = await join('bob');
    play(named('a7a6'));
    await settle();
    expect(server.requests).toHaveLength(0);
    stop();
    const alice = await join();
    alice.play(named('a2a3'));
    alice.play(named('b2b3'));
    await settle();
    expect(server.requests).toHaveLength(1);
  });

  it('sends a move again after a failure, without playing it twice', async () => {
    const { play, get } = await join();
    server.loseAnswers = true;
    play(named('a2a3'));
    await settle();
    expect(get().connected).toBe(false);
    server.loseAnswers = false;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(new Set(server.requests.map((r) => r.clientMoveId)).size).toBe(1);
    expect(get()).toMatchObject({ connected: true, pending: null, game: { state: { ply: 1 } } });
    expect(server.moves).toHaveLength(1);
  });

  it('takes back a refused move and says why', async () => {
    const { play, get } = await join();
    server.move = () => Promise.reject(new RefusedError('illegal_move'));
    play(named('a2a3'));
    await settle();
    expect(get()).toMatchObject({ pending: null, message: 'The server did not accept that move.', game: { state: { ply: 0 } } });
  });

  it('recovers from lost, repeated and reordered messages', async () => {
    const { get } = await join('bob');
    const m1 = server.commit(named('a2a3'));
    const m2 = server.commit(named('a7a6'));
    const m3 = server.commit(named('b2b3'));
    server.publish(m3); // m1 and m2 are missing, so everything is loaded again
    await settle();
    expect(get().history.map((h) => h.notation)).toEqual(['a3', 'a6', 'b3']);
    for (const old of [m1, m2, m3]) server.publish(old);
    await settle();
    expect(get()).toMatchObject({ game: { version: 3 } });
    expect(get().history).toHaveLength(3);
  });

  it('notices by heartbeat what no message announced', async () => {
    const { get } = await join('bob');
    server.commit(named('a2a3'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(get().game?.state.ply).toBe(1);
  });

  it('resumes after losing the connection', async () => {
    const { get } = await join('bob');
    server.online = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(get().connected).toBe(false);
    server.commit(named('a2a3'));
    server.online = true;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(get()).toMatchObject({ connected: true, game: { state: { ply: 1 } } });
  });

  it('shows the right time after the computer has slept', async () => {
    const { get } = await join();
    // Nothing has happened in the game, but the server's clock went on.
    server.clocks = { A: 200_000, B: 600_000 };
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(get().game?.clocks.A).toBe(200_000);
  });

  it('opens a game as soon as a connection exists', async () => {
    server.online = false;
    const { get } = await join();
    expect(get()).toMatchObject({ phase: 'loading', connected: false });
    server.online = true;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(get().phase).toBe('ready');
  });

  it('asks the server when a clock runs out', async () => {
    server.clocks = { A: 4_000, B: 600_000 };
    const { get } = await join('bob');
    server.status = 'finished';
    server.version++;
    await vi.advanceTimersByTimeAsync(4_300);
    expect(get().game?.status).toBe('finished');
  });

  it('never shows a guess of the random event', () => {
    let state = createGame({ sentinelSquare: parseSquare('d5') });
    const shuffle = ['b1c3', 'b8c6', 'c3b1', 'c6b8', 'g1f3'];
    for (const m of shuffle) state = applyMove(state, named(m), first).state;
    // The board has turned, so continue with whatever is legal until the tenth move.
    const quiet = (s: GameState): Move => {
      for (let from = 0; from < 64; from++) {
        for (const to of [from + 8, from - 8]) {
          try { applyMove(s, { from, to }, first); return { from, to }; } catch { /* try the next */ }
        }
      }
      throw new Error('no quiet move');
    };
    while (state.ply < 9) state = applyMove(state, quiet(state), first).state;
    const tenth = quiet(state);
    expect(applyMove(state, tenth, first).state.disabled).not.toBeNull();
    const shown = preview(state, tenth);
    expect(shown.state).toMatchObject({ ply: 10, disabled: null });
    expect(shown.entry.events.some((e: GameEvent) => e.type.startsWith('disable'))).toBe(false);
    expect(shown.entry.events.some((e) => e.type === 'rotated')).toBe(true);
  });
});

describe('online pages', () => {
  beforeEach(() => {
    useAccount.setState({
      status: 'signedIn',
      profile: { id: 'alice', username: 'alice', avatar: 'pawn', rating: 1234, created_at: '2026-12-19T12:00:00Z' },
    });
    useLobby.setState({ lobby: { games: [], received: [], sent: [] } });
  });
  afterEach(() => { vi.restoreAllMocks(); useLobby.setState({ lobby: null }); });
  function open(path: string) {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
    return userEvent.setup();
  }

  it('asks visitors to sign in', () => {
    useAccount.setState({ status: 'signedOut', profile: null });
    open('/play/online');
    expect(screen.getByRole('link', { name: 'Create an account' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Find an opponent' })).toBeNull();
  });

  it('shows an invitation on any page and the running game elsewhere', () => {
    useLobby.setState({ lobby: { received: [{ id: 'i', player: 'bob' }], sent: [], games: [{ id: 'g', mode: 'friend', opponent: 'carol', yourTurn: true }] } });
    open('/settings');
    expect(screen.getByRole('button', { name: "Accept bob's invitation" })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to game' }).getAttribute('href')).toBe('/game/g');
  });

  it('shows names, ratings, clocks and the result', async () => {
    const server = new FakeServer();
    vi.spyOn(api, 'gameServer').mockReturnValue(server);
    const user = open('/game/g');
    expect(await screen.findByRole('region', { name: 'bob' })).toBeTruthy();
    expect(screen.getAllByRole('timer').map((t) => t.textContent)).toEqual(['10:00', '10:00']);
    await user.click(screen.getByRole('button', { name: 'Call off' }));
    expect(screen.getByText('Call the game off? It will not count.')).toBeTruthy();
    server.status = 'aborted';
    server.version++;
    act(() => server.publish(server.snapshot()));
    expect(screen.getByText('Game called off. It does not count.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Play again' })).toBeTruthy();
  });
});

it('rounds clocks up', () => {
  expect([600_000, 59_001, 1, 0, -5].map(clockText)).toEqual(['10:00', '1:00', '0:01', '0:00', '0:00']);
});
