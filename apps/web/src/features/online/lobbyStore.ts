import { create } from 'zustand';
import { useAccount } from '../account/accountStore.ts';
import { refreshFriends } from '../friends/friendsStore.ts';
import { listen, rpc } from './api.ts';

export interface Invitation {
  readonly id: string;
  readonly player: string;
}

export interface OpenGame {
  readonly id: string;
  readonly mode: 'random' | 'friend';
  readonly opponent: string;
  readonly yourTurn: boolean;
}

export interface Lobby {
  readonly games: readonly OpenGame[];
  readonly received: readonly Invitation[];
  readonly sent: readonly Invitation[];
}

/** null until loaded, and while nobody is signed in. */
export const useLobby = create<{ readonly lobby: Lobby | null }>()(() => ({ lobby: null }));

const currentUser = (): string | null => useAccount.getState().profile?.id ?? null;

export async function refreshLobby(): Promise<void> {
  const asked = currentUser();
  if (!asked) return;
  // After a failure the old list stays; the next message or visit refreshes it.
  const lobby = await rpc<Lobby>('get_lobby').catch(() => null);
  if (lobby && currentUser() === asked) useLobby.setState({ lobby });
}

/** The server sends one kind of message for invitations, games and friends alike. */
function refresh(): void {
  void refreshLobby();
  void refreshFriends();
}

/** Follows invitations, games and friends of whoever is signed in. */
export function watchLobby(): void {
  let user: string | null = null;
  let stop = (): void => {};
  const follow = (id: string | null): void => {
    if (id === user) return;
    stop();
    user = id;
    useLobby.setState({ lobby: null });
    stop = id
      ? listen(`user:${id}`, 'lobby', refresh, (live) => { if (live) refresh(); })
      : () => {};
    refresh();
  };
  follow(currentUser());
  useAccount.subscribe(() => follow(currentUser()));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
}

/** Returns the new game's id. */
export async function acceptInvitation(id: string): Promise<string> {
  try {
    return await rpc<string>('respond_invitation', { p_invitation: id, p_accept: true });
  } finally {
    void refreshLobby();
  }
}

async function change(name: string, args: Record<string, unknown>): Promise<void> {
  try {
    await rpc(name, args);
  } finally {
    await refreshLobby();
  }
}
export const declineInvitation = (id: string) =>
  change('respond_invitation', { p_invitation: id, p_accept: false });
export const cancelInvitation = (id: string) => change('cancel_invitation', { p_invitation: id });
export const sendInvitation = (username: string) => change('send_invitation', { p_username: username });
