import { create } from 'zustand';
import { useAccount } from '../account/accountStore.ts';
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

let user: string | null = null;

export async function refreshLobby(): Promise<void> {
  const asked = user;
  if (!asked) return;
  // After a failure the old list stays; the next message or visit refreshes it.
  const lobby = await rpc<Lobby>('get_lobby').catch(() => null);
  if (lobby && user === asked) useLobby.setState({ lobby });
}

/** Follows invitations and games of whoever is signed in. */
export function watchLobby(): void {
  let stop = (): void => {};
  const follow = (id: string | null): void => {
    if (id === user) return;
    stop();
    user = id;
    useLobby.setState({ lobby: null });
    stop = id
      ? listen(`user:${id}`, 'lobby', () => void refreshLobby(), (live) => { if (live) void refreshLobby(); })
      : () => {};
    void refreshLobby();
  };
  follow(useAccount.getState().profile?.id ?? null);
  useAccount.subscribe(({ profile }) => follow(profile?.id ?? null));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshLobby();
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
