import { create } from 'zustand';
import { useAccount } from '../account/accountStore.ts';
import type { Avatar } from '../account/accountStore.ts';
import { rpc } from '../online/api.ts';

export interface FoundPlayer {
  readonly id: string;
  readonly username: string;
  readonly avatar: Avatar;
  readonly rating: number;
}

export interface Friend extends FoundPlayer {
  readonly online: boolean;
}

export interface FriendRequest {
  readonly id: string;
  readonly player: string;
}

export interface Friends {
  readonly friends: readonly Friend[];
  readonly received: readonly FriendRequest[];
  readonly sent: readonly FriendRequest[];
}

interface FriendsState {
  /** null until loaded, and while nobody is signed in. */
  readonly list: Friends | null;
  /** The latest attempt to load the list failed. */
  readonly failed: boolean;
}

const EMPTY: FriendsState = { list: null, failed: false };
export const useFriends = create<FriendsState>()(() => EMPTY);

/** The server counts a player as online for 100 seconds after each report. */
const REPORT = 45_000;

const currentUser = (): string | null => useAccount.getState().profile?.id ?? null;
let latest = 0;

export async function refreshFriends(): Promise<void> {
  const user = currentUser();
  if (!user) return;
  const request = ++latest;
  const list = await rpc<Friends>('get_friends').catch(() => null);
  // An answer that was overtaken, or meant for another account, is dropped.
  if (request !== latest || user !== currentUser()) return;
  useFriends.setState(list ? { list, failed: false } : { failed: true });
}

/** Tells friends that this player is here, for as long as a page is open. */
export function watchFriends(): void {
  let user: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  const report = (): void => void rpc('report_online').catch(() => null);
  const follow = (id: string | null): void => {
    if (id === user) return;
    user = id;
    clearInterval(timer);
    useFriends.setState(EMPTY);
    if (!id) return;
    report();
    timer = setInterval(report, REPORT);
  };
  follow(currentUser());
  useAccount.subscribe(() => follow(currentUser()));
  document.addEventListener('visibilitychange', () => {
    if (user && document.visibilityState === 'visible') report();
  });
}

export const searchPlayers = (query: string) => rpc<FoundPlayer[]>('search_users', { p_query: query });

async function change(name: string, args: Record<string, unknown>): Promise<void> {
  try {
    await rpc(name, args);
  } finally {
    await refreshFriends();
  }
}
export const sendFriendRequest = (username: string) => change('send_friend_request', { p_username: username });
export const answerFriendRequest = (id: string, accept: boolean) =>
  change('respond_friend_request', { p_request: id, p_accept: accept });
export const cancelFriendRequest = (id: string) => change('cancel_friend_request', { p_request: id });
export const removeFriend = (id: string) => change('remove_friend', { p_friend: id });
