import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useAccount } from '../src/features/account/accountStore.ts';
import { logout } from '../src/features/account/identity.ts';
import { refreshFriends, useFriends, watchFriends } from '../src/features/friends/friendsStore.ts';
import type { Friends } from '../src/features/friends/friendsStore.ts';
import * as api from '../src/features/online/api.ts';
import { useLobby, watchLobby } from '../src/features/online/lobbyStore.ts';
import { supabase } from '../src/services/supabase.ts';

const profile = { id: 'me', username: 'ada', avatar: 'pawn', rating: 1200, created_at: '' } as const;
const bob = { id: 'b', username: 'bob', avatar: 'rook', rating: 1300, online: true } as const;
const cleo = { id: 'c', username: 'cleo', avatar: 'sentinel', rating: 1100, online: false } as const;
const NOBODY: Friends = { friends: [], received: [], sent: [] };

/** What the server currently knows, and the answers of single functions. */
let friends: Friends;
let lobby: unknown;
let answers: Record<string, () => unknown>;
const rpc = vi.spyOn(supabase!, 'rpc');
const called = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

beforeEach(() => {
  friends = NOBODY;
  lobby = { games: [], received: [], sent: [] };
  answers = { get_friends: () => friends, get_lobby: () => lobby };
  rpc.mockReset().mockImplementation(((name: string) => {
    try {
      return Promise.resolve({ data: answers[name]?.() ?? null, error: null });
    } catch (e) {
      return Promise.resolve({ data: null, error: { code: 'P0001', message: (e as Error).message } });
    }
  }) as never);
  useAccount.setState({ status: 'signedIn', profile });
  useFriends.setState({ list: null, failed: false });
  useLobby.setState({ lobby: null });
});

function open(path = '/friends') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, user: userEvent.setup(), ...render(<RouterProvider router={router} />) };
}

describe('friends page', () => {
  it('lists friends with their status', async () => {
    friends = { ...NOBODY, friends: [bob, cleo] };
    open();
    const rows = within(await screen.findByRole('list', { name: 'Friends' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('bobOnline · Rating 1300'), expect.stringContaining('cleoOffline · Rating 1100'),
    ]);
  });

  it('finds a player and asks them', async () => {
    const { user } = open();
    await screen.findByText(/No friends yet/);
    answers.search_users = () => [bob, cleo];
    answers.send_friend_request = () => { friends = { ...NOBODY, sent: [{ id: 'r', player: 'bob' }] }; return 'sent'; };
    await user.type(screen.getByLabelText('Username'), ' bo ');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(called('search_users')).toEqual([{ p_query: 'bo' }]);
    await user.click(await screen.findByRole('button', { name: 'Add bob as a friend' }));
    expect(called('send_friend_request')).toEqual([{ p_username: 'bob' }]);
    expect(await screen.findByText('Request sent')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel the friend request to bob' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add cleo as a friend' })).toBeTruthy();
    answers.search_users = () => [];
    await user.clear(screen.getByLabelText('Username'));
    await user.type(screen.getByLabelText('Username'), 'zz');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/No player’s name begins with “zz”/)).toBeTruthy();
  });

  it('accepts and declines requests, which are also counted in the header', async () => {
    friends = { ...NOBODY, received: [{ id: 'r1', player: 'bob' }, { id: 'r2', player: 'cleo' }] };
    const { user } = open();
    expect((await screen.findByRole('link', { name: 'Friends, 2 requests' })).getAttribute('href')).toBe('/friends');
    answers.respond_friend_request = () => { friends = { ...friends, friends: [bob], received: [{ id: 'r2', player: 'cleo' }] }; };
    await user.click(screen.getByRole('button', { name: "Accept bob's friend request" }));
    expect(await screen.findByRole('button', { name: 'Invite bob to a game' })).toBeTruthy();
    answers.respond_friend_request = () => { friends = { ...friends, received: [] }; };
    await user.click(screen.getByRole('button', { name: "Decline cleo's friend request" }));
    await vi.waitFor(() => expect(screen.queryByRole('list', { name: 'Received friend requests' })).toBeNull());
    expect(called('respond_friend_request')).toEqual([
      { p_request: 'r1', p_accept: true }, { p_request: 'r2', p_accept: false },
    ]);
  });

  it('says why a request was refused', async () => {
    const { user } = open();
    await screen.findByText(/No friends yet/);
    answers.search_users = () => [bob];
    answers.send_friend_request = () => { throw new Error('asked_recently'); };
    await user.type(screen.getByLabelText('Username'), 'bob');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: 'Add bob as a friend' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/You can ask again after a day/);
  });

  it('removes a friend only after asking', async () => {
    friends = { ...NOBODY, friends: [bob] };
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Remove bob from your friends' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(called('remove_friend')).toEqual([]);
    answers.remove_friend = () => { friends = NOBODY; };
    await user.click(screen.getByRole('button', { name: 'Remove bob from your friends' }));
    await user.click(screen.getByRole('button', { name: 'Remove bob' }));
    expect(called('remove_friend')).toEqual([{ p_friend: 'b' }]);
    expect(await screen.findByText(/No friends yet/)).toBeTruthy();
  });

  it('invites a friend, can cancel, and opens the game once they accept', async () => {
    friends = { ...NOBODY, friends: [bob] };
    const { user, router } = open();
    answers.send_invitation = () => { lobby = { games: [], received: [], sent: [{ id: 'i', player: 'bob' }] }; };
    await user.click(await screen.findByRole('button', { name: 'Invite bob to a game' }));
    expect(called('send_invitation')).toEqual([{ p_username: 'bob' }]);
    expect(await screen.findByText(/Waiting for bob to accept/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel the invitation to bob' })).toBeTruthy();
    act(() => useLobby.setState({ lobby: { received: [], sent: [], games: [{ id: 'g', mode: 'friend', opponent: 'bob', yourTurn: true }] } }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/game/g'));
  });

  it('offers a retry if the list cannot be loaded, and keeps an old one', async () => {
    answers.get_friends = () => { throw new Error('down'); };
    const { user } = open();
    answers.get_friends = () => friends;
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No friends yet/)).toBeTruthy();
    answers.get_friends = () => { throw new Error('down'); };
    await act(() => refreshFriends());
    expect(screen.getByText(/No friends yet/)).toBeTruthy();
  });

  it('asks visitors to create an account', () => {
    useAccount.setState({ status: 'signedOut', profile: null });
    open();
    expect(screen.getByText(/To have friends here you need an account/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Friends' })).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('keeping the list current', () => {
  it('loads it again when the server reports a change', async () => {
    const listen = vi.spyOn(api, 'listen').mockReturnValue(() => {});
    watchLobby();
    const [topic, event, onMessage] = listen.mock.calls[0]!;
    expect([topic, event]).toEqual(['user:me', 'lobby']);
    await vi.waitFor(() => expect(useFriends.getState().list).toEqual(NOBODY));
    friends = { ...NOBODY, received: [{ id: 'r', player: 'bob' }] };
    onMessage({});
    await vi.waitFor(() => expect(useFriends.getState().list).toEqual(friends));
  });

  it('drops answers that were overtaken or meant for another account', async () => {
    const late: ((list: Friends) => void)[] = [];
    rpc.mockImplementation((() => new Promise((done) => {
      late.push((data) => done({ data, error: null }));
    })) as never);
    const old = { ...NOBODY, friends: [bob] };
    const requests = [refreshFriends(), refreshFriends()];
    late[1]!(NOBODY);
    late[0]!(old);
    await Promise.all(requests);
    expect(useFriends.getState().list).toEqual(NOBODY);

    const mine = refreshFriends();
    useAccount.setState({ status: 'signedIn', profile: { ...profile, id: 'someone else' } });
    late[2]!(old);
    await mine;
    expect(useFriends.getState().list).toEqual(NOBODY);
  });
});

describe('online status', () => {
  it('is reported while signed in, and ended when logging out', async () => {
    vi.useFakeTimers();
    try {
      watchFriends();
      expect(called('report_online')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(90_000);
      expect(called('report_online')).toHaveLength(3);
      useFriends.setState({ list: { ...NOBODY, friends: [bob] } });
      act(() => useAccount.setState({ status: 'signedOut', profile: null }));
      expect(useFriends.getState().list).toBeNull();
      await vi.advanceTimersByTimeAsync(90_000);
      expect(called('report_online')).toHaveLength(3);

      const signOut = vi.spyOn(supabase!.auth, 'signOut').mockResolvedValue({ error: null });
      rpc.mockReturnValueOnce(new Promise(() => {}) as never); // no answer at all
      const done = logout(false);
      expect(called('report_offline')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_500);
      await done;
      expect(signOut).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
