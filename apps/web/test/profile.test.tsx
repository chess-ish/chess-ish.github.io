import { applyMove, createGame, legalMoves, moveNotation, recordMove, resign, SENTINEL_START_SQUARES } from '@chess-ish/engine';
import type { GameState, RecordedMove } from '@chess-ish/engine';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useAccount } from '../src/features/account/accountStore.ts';
import type { PastGame } from '../src/features/profile/api.ts';
import { fromOnline } from '../src/features/profile/record.ts';
import { durationText, summarize } from '../src/features/profile/stats.ts';
import type { ModeStats } from '../src/features/profile/stats.ts';
import type { Snapshot, StoredMove } from '../src/features/online/api.ts';
import { supabase } from '../src/services/supabase.ts';

const NONE = { durationMs: 0, sentinelMoves: 0, piecesFrozen: 0, piecesDisabled: 0 };
const STATS: ModeStats[] = [
  { mode: 'bot', wins: 3, losses: 1, draws: 0, durationMs: 400_000, sentinelMoves: 5, piecesFrozen: 7, piecesDisabled: 2 },
  { mode: 'random', wins: 1, losses: 2, draws: 3, durationMs: 4_600_000, sentinelMoves: 1, piecesFrozen: 1, piecesDisabled: 1 },
];

describe('statistics', () => {
  it('add up over all modes', () => {
    expect(summarize(STATS)).toEqual({
      wins: 4, losses: 3, draws: 3, games: 10, againstBots: 4, againstHumans: 6, averageMs: 500_000,
      favourite: 'random', sentinelMoves: 6, piecesFrozen: 8, piecesDisabled: 3,
    });
    expect(summarize([])).toMatchObject({ games: 0, averageMs: null, favourite: null });
  });
  it('show durations', () => {
    expect([0, 59_400, 59_600, 90_000, 3_600_000, 5_400_000].map(durationText))
      .toEqual(['0 s', '59 s', '1 min', '2 min', '1 h 0 min', '1 h 30 min']);
  });
});

/** An online game as the server would send it, and every position it went through. */
function playedGame(seed: number, plies: number, sentinelFrom: number) {
  let n = seed;
  const random = { int: (limit: number) => { n = (n * 1103515245 + 12345) % 2 ** 31; return (n >> 8) % limit; } };
  let state: GameState = createGame({ sentinelSquare: SENTINEL_START_SQUARES[seed % 4]! });
  const states = [state];
  const moves: StoredMove[] = [];
  while (moves.length < plies && !state.outcome) {
    const all = legalMoves(state);
    const ordinary = all.filter((m) => state.board[m.from] !== 'sentinel');
    const options = moves.length + 1 < sentinelFrom && ordinary.length ? ordinary
      : moves.length + 1 === sentinelFrom ? all.filter((m) => state.board[m.from] === 'sentinel') : all;
    const move = options[random.int(options.length)] ?? all[0]!;
    const result = applyMove(state, move, random);
    moves.push({ ply: result.state.ply, move, events: result.events, notation: moveNotation(state, move, result.state) });
    state = result.state;
    states.push(state);
  }
  if (!state.outcome) {
    state = resign(state, 'B');
    states[states.length - 1] = state;
  }
  const player = (id: string) => ({ id, name: id, rating: null, delta: null });
  const snapshot: Snapshot = {
    id: 'g', version: 1, mode: 'friend', rated: false, status: 'finished', state, moves,
    players: { A: player('ada'), B: player('bob') }, clocks: { A: 0, B: 0 }, drawOfferBy: null,
  };
  return { snapshot: JSON.parse(JSON.stringify(snapshot)) as Snapshot, states, moves };
}

describe('watching an online game again', () => {
  // The Sentinel first moves before, at and after rotations, or never.
  it.each([1, 4, 5, 6, 9, 10, 11, 16, 99])('rebuilds every position when the Sentinel first moves at %i', (first) => {
    for (let seed = 0; seed < 8; seed++) {
      for (const plies of [23, 30]) {
        const { snapshot, states, moves } = playedGame(seed, plies, first);
        const game = fromOnline(snapshot, 'bob');
        expect(game.viewer).toBe('B');
        expect(game.states).toEqual(states);
        expect(game.history.map((h) => h.notation)).toEqual(moves.map((m) => m.notation));
      }
    }
  });
});

const ID = '00000000-0000-4000-8000-000000000001';
const me = { id: 'me', username: 'ada', avatar: 'pawn', rating: 1200, created_at: '2026-01-02T00:00:00Z' } as const;
const pastGame = (i: number, change: Partial<PastGame> = {}): PastGame => ({
  id: `g${i}`, mode: 'random', seat: 'A', opponent: `rival${i}`, level: null, result: 'win', reason: 'checkmate',
  ply: 30, durationMs: 120_000, endedAt: `2026-01-02T00:00:${10 + i}.123456+00:00`, delta: 12, ...change,
});

describe('profile page', () => {
  let answers: Record<string, (args: Record<string, unknown>) => unknown>;
  const rpc = vi.spyOn(supabase!, 'rpc');
  beforeEach(() => {
    const profile = { id: 'me', username: 'ada', avatar: 'rook', rating: 1234, ratedGames: 6, memberSince: me.created_at, stats: STATS };
    answers = { get_profile: () => profile, get_history: () => [], get_friends: () => null, get_lobby: () => null };
    rpc.mockReset().mockImplementation(((name: string, args: Record<string, unknown>) => {
      try {
        return Promise.resolve({ data: answers[name]?.(args) ?? null, error: null });
      } catch (e) {
        return Promise.resolve({ data: null, error: { code: '500', message: (e as Error).message } });
      }
    }) as never);
    useAccount.setState({ status: 'signedIn', profile: me });
  });
  const open = (path: string) => {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const calls = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

  it('shows everything the statistics count', async () => {
    open('/profile');
    expect(await screen.findByRole('heading', { name: 'ada' })).toBeTruthy();
    const text = document.body.textContent!;
    for (const part of ['Rating 1234 after 6 rated games', '40% won of 10 games', '4 won', '3 drawn', '3 lost',
      'Against people6 games', 'Against the bot4 games', 'Played mostRandom opponents', 'Average game8 min',
      'Sentinel moves6', 'Enemy pieces frozen8', 'Own pieces disabled3']) expect(text).toContain(part);
    const rows = within(screen.getByRole('table')).getAllByRole('row').map((r) => [...r.children].map((c) => c.textContent));
    expect(rows.slice(1)).toEqual([['Random opponents', '6', '1', '3', '2', '17%'], ['Bot', '4', '3', '0', '1', '75%']]);
  });

  it('lists past games page by page', async () => {
    const all = Array.from({ length: 23 }, (_, i) => pastGame(i));
    all[0] = pastGame(0, { mode: 'bot', opponent: null, level: 'hard', result: 'loss', reason: 'resignation', delta: null });
    answers.get_history = ({ p_before_id: id }) => (id ? all.slice(20) : all.slice(0, 20));
    open('/profile');
    const list = await screen.findByRole('list', { name: 'Past games' });
    const more = await screen.findByRole('button', { name: 'Show older games' });
    const rows = () => within(list).getAllByRole('listitem');
    expect(rows()[0]!.textContent).toContain('Lost to the bot (hard)');
    expect(rows()[0]!.textContent).toContain('Resignation. 30 moves, 2 min');
    expect(rows()[1]!.textContent).toContain('Won against rival1 +12');
    expect(within(rows()[1]!).getByRole('link', { name: 'Watch the game against rival1' }).getAttribute('href')).toBe('/replay/g1');
    fireEvent.click(more);
    await vi.waitFor(() => expect(rows()).toHaveLength(23));
    expect(calls('get_history')).toEqual([
      { p_before: null, p_before_id: null }, { p_before: all[19]!.endedAt, p_before_id: 'g19' },
    ]);
    expect(screen.queryByRole('button', { name: 'Show older games' })).toBeNull();
  });

  it('shows another player without their games', async () => {
    answers.get_profile = () => ({ id: 'b', username: 'bob', avatar: 'king', rating: 1100, ratedGames: 1, memberSince: me.created_at, stats: [{ mode: 'bot', wins: 1, losses: 0, draws: 0, ...NONE }] });
    open('/player/bob');
    expect(await screen.findByRole('heading', { name: 'bob' })).toBeTruthy();
    expect(calls('get_profile')).toEqual([{ p_username: 'bob' }]);
    expect(screen.queryByRole('list', { name: 'Past games' })).toBeNull();
    expect(calls('get_history')).toEqual([]);
  });

  it('handles unknown players, failures and visitors', async () => {
    answers.get_profile = () => { throw new Error('down'); };
    const router = open('/player/nobody');
    const retry = await screen.findByRole('button', { name: 'Try again' });
    answers.get_profile = () => null;
    fireEvent.click(retry);
    expect(await screen.findByText(/No player is called “nobody”/)).toBeTruthy();
    act(() => useAccount.setState({ status: 'signedOut', profile: null }));
    await act(() => router.navigate('/profile'));
    expect(screen.getByText(/To keep statistics and past games you need an account/)).toBeTruthy();
  });

  it('replays a finished game move by move, and sends running ones to their board', async () => {
    const { snapshot } = playedGame(3, 12, 4);
    answers.get_game = () => snapshot;
    const router = open(`/replay/${ID}`);
    expect(await screen.findByText('Move 0 of 12')).toBeTruthy();
    expect(screen.getByText('No moves yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(screen.getByText('Move 1 of 12')).toBeTruthy();
    fireEvent.change(screen.getByRole('slider'), { target: { value: '12' } });
    expect(screen.getByText(/ada wins\. Resignation\./)).toBeTruthy();
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      expect(screen.getByText('Move 0 of 12')).toBeTruthy();
      for (let i = 0; i < 3; i++) act(() => { vi.advanceTimersByTime(1200); });
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      act(() => { vi.advanceTimersByTime(5000); });
      expect(screen.getByText('Move 3 of 12')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
    answers.get_game = () => ({ ...snapshot, status: 'active' });
    await act(() => router.navigate(`/replay/${ID.replace('1', '2')}`));
    await vi.waitFor(() => expect(router.state.location.pathname).toMatch(/^\/game\//));
  });

  it('replays a game against the bot from its record', async () => {
    const { moves, states } = playedGame(1, 8, 3);
    const record = { sentinelSquare: states[0]!.board.indexOf('sentinel'), moves: moves.map((m): RecordedMove => recordMove(m.move, m.events)) };
    const row = { level: 'easy', user_seat: 'b', result: 'draw', reason: 'agreement', record };
    const from = vi.spyOn(supabase!, 'from').mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }),
    } as never);
    open(`/replay/${ID}`);
    fireEvent.change(await screen.findByRole('slider'), { target: { value: '8' } });
    expect(screen.getByText(/Draw agreed/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Bot (easy) against ada' })).toBeTruthy();
    from.mockRestore();
  });
});
