import { chooseMove } from '@chess-ish/bot';
import type { Level } from '@chess-ish/bot';
import type { GameState, Move } from '@chess-ish/engine';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useAccount } from '../src/features/account/accountStore.ts';
import { loadBotGame, useBotGame } from '../src/features/bot-game/botGameStore.ts';
import { useDeliveries } from '../src/features/bot-game/results.ts';
import { supabase } from '../src/services/supabase.ts';

// jsdom has no Web Workers, so the real bot answers on this thread.
const bot = vi.hoisted(() => ({ crash: false, script: [] as string[], stopped: 0, asked: [] as unknown[][] }));
vi.mock('../src/features/bot-game/thinker.ts', () => ({
  think(...args: [GameState, Level, (move: Move) => void, () => void]) {
    const [state, level, onMove, onError] = args;
    bot.asked.push([state, level]);
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      live = false;
      if (bot.crash) return onError();
      const next = bot.script.shift();
      const at = (name: string) => name.charCodeAt(0) - 97 + (Number(name.charAt(1)) - 1) * 8;
      const random = { int: () => 0 };
      onMove(next ? { from: at(next.slice(0, 2)), to: at(next.slice(2)) } : chooseMove(state, level, { random }).move);
    });
    return () => { if (live) bot.stopped++; live = false; };
  },
}));

function open(path = '/play/bot') {
  const view = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
  return { user: userEvent.setup(), ...view };
}
const square = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
type User = ReturnType<typeof userEvent.setup>;
async function move(user: User, text: string) {
  await user.click(square(text.slice(0, 2)));
  await user.click(square(text.slice(2)));
}
const answered = (ply: number) => vi.waitFor(() => expect(useBotGame.getState().game!.state.ply).toBe(ply), 3000);
const invoke = vi.spyOn(Object.getPrototypeOf(supabase!.functions) as NonNullable<typeof supabase>['functions'], 'invoke');
const profile = { id: 'user-1', username: 'Ada', avatar: 'pawn', rating: 1500, created_at: '' } as const;
const refusal = (status: number) => ({ data: null, error: new FunctionsHttpError(new Response('{}', { status })) }) as never;
const OK = { data: { saved: true }, error: null } as never;

beforeEach(() => {
  localStorage.clear();
  Object.assign(bot, { crash: false, script: [], stopped: 0, asked: [] });
  invoke.mockReset().mockResolvedValue(OK);
  useAccount.setState({ status: 'signedOut', profile: null });
  useDeliveries.setState({}, true);
  useBotGame.setState({ game: null });
});

/** Loses as White in four moves that the Sentinel cannot block, wherever it starts. */
async function lose(user: User) {
  bot.script = ['e7e6', 'd8h4'];
  await user.click(screen.getByRole('button', { name: 'Start game' }));
  await move(user, 'f2f3');
  await answered(2);
  await move(user, 'g2g4');
  await answered(4);
}

describe('bot games', () => {
  it('start from the menu, and the bot answers at the chosen level', async () => {
    const { user } = open('/');
    await user.click(screen.getByRole('link', { name: 'Play against the bot' }));
    await user.click(screen.getByRole('radio', { name: /Easy/ }));
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    expect(screen.getByText('You to move (white)')).toBeTruthy();
    await move(user, 'a2a3');
    expect(screen.getByText('thinking…')).toBeTruthy();
    // The bot's pieces cannot be moved, and neither can one's own meanwhile.
    await move(user, 'h7h6');
    expect(useBotGame.getState().game!.state.ply).toBe(1);
    await answered(2);
    expect(bot.asked).toEqual([[expect.objectContaining({ ply: 1 }), 'easy']]);
    expect(screen.getByText('You to move (white)')).toBeTruthy();
  });

  it('the bot begins if the player starts as Black', async () => {
    const { user } = open();
    await user.click(screen.getByRole('radio', { name: 'Black' }));
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    await answered(1);
    expect(screen.getByText('You to move (black)')).toBeTruthy();
  });

  it('continue after a reload, also while the bot was thinking', async () => {
    const { user, unmount } = open();
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    await move(user, 'a2a3');
    unmount();
    const before = useBotGame.getState().game!;
    const loaded = loadBotGame(localStorage)!;
    expect(loaded).toEqual(before);
    useBotGame.setState({ game: loaded });
    open();
    await answered(2);
    const damaged = JSON.stringify({ ...JSON.parse(localStorage.getItem('chess-ish.bot-game.v1')!), record: { sentinelSquare: 27, moves: [{ move: { from: 0, to: 63 } }] } });
    localStorage.setItem('chess-ish.bot-game.v1', damaged);
    expect(loadBotGame(localStorage)).toBeNull();
  });

  it('a crash of the bot is reported and can be retried', async () => {
    bot.crash = true;
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    await move(user, 'a2a3');
    await screen.findByText(/stopped unexpectedly/);
    bot.crash = false;
    await user.click(screen.getByRole('button', { name: 'Let it try again' }));
    await answered(2);
    expect(screen.queryByText(/stopped unexpectedly/)).toBeNull();
  });

  it('can be called off before both have moved, and resigned later', async () => {
    useAccount.setState({ status: 'signedIn', profile });
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    await user.click(screen.getByRole('button', { name: 'Call off' }));
    await user.click(screen.getByRole('button', { name: 'Call off' }));
    expect(screen.getByRole('heading', { name: 'Play against the bot' })).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Start game' }));
    await move(user, 'a2a3');
    await answered(2);
    await user.click(screen.getByRole('button', { name: 'Resign' }));
    await user.click(screen.getByRole('button', { name: 'Resign' }));
    await screen.findByText('Saved in your bot statistics.');
    expect(invoke.mock.calls[0]![1]!.body).toMatchObject({ resigned: true, seat: 'A', level: 'medium' });
    // Still resigned after a reload.
    expect(loadBotGame(localStorage)).toEqual(useBotGame.getState().game);
  });
});

describe('saving results', () => {
  it('sends a finished game of a signed-in player once', async () => {
    useAccount.setState({ status: 'signedIn', profile });
    const { user } = open();
    await lose(user);
    await screen.findByText('Saved in your bot statistics.');
    expect(screen.getByText('Bot (Medium) wins. Checkmate.')).toBeTruthy();
    expect(invoke).toHaveBeenCalledTimes(1);
    const [name, options] = invoke.mock.calls[0]!;
    expect(name).toBe('bot-game');
    expect(options!.body).toMatchObject({ resigned: false, record: { moves: { length: 4 } } });
    expect(localStorage.getItem('chess-ish.bot-results.v1')).toBe('[]');
  });

  it('keeps a result that could not be sent, even when a new game begins', async () => {
    useAccount.setState({ status: 'signedIn', profile });
    invoke.mockRejectedValueOnce(new TypeError('offline'));
    const { user } = open();
    await lose(user);
    await screen.findByText(/could not be saved yet/);
    const { id } = useBotGame.getState().game!;
    await user.click(screen.getByRole('button', { name: 'New game' }));
    expect(localStorage.getItem('chess-ish.bot-results.v1')).toContain(id);
    open();
    await vi.waitFor(() => expect(useDeliveries.getState()[id]).toBe('saved'));
    expect(localStorage.getItem('chess-ish.bot-results.v1')).toBe('[]');
  });

  it.each([[422, 'refused'], [429, 'waiting'], [401, 'waiting'], [500, 'waiting']])(
    'after status %i the result is %s', async (status, delivery) => {
      useAccount.setState({ status: 'signedIn', profile });
      invoke.mockResolvedValue(refusal(status));
      const { user } = open();
      await lose(user);
      const { id } = useBotGame.getState().game!;
      await vi.waitFor(() => expect(useDeliveries.getState()[id]).toBe(delivery));
      expect(localStorage.getItem('chess-ish.bot-results.v1')!.includes(id)).toBe(delivery === 'waiting');
    });

  it('sends nothing for a visitor or for another account', async () => {
    const { user } = open();
    await lose(user);
    expect(screen.getByText(/Played without an account/)).toBeTruthy();
    useAccount.setState({ status: 'signedIn', profile });
    localStorage.setItem('chess-ish.bot-results.v1', JSON.stringify([{ player: 'user-2', result: { id: 'x' } }]));
    open();
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
  });
});
