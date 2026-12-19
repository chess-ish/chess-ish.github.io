import { create } from 'zustand';
import { supabase } from '../../services/supabase.ts';

export const AVATARS = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king', 'sentinel'] as const;
export type Avatar = (typeof AVATARS)[number];

export interface Profile {
  readonly id: string;
  readonly username: string;
  readonly avatar: Avatar;
  readonly rating: number;
  readonly created_at: string;
}

type AccountState =
  | { readonly status: 'unavailable' | 'loading' | 'signedOut' | 'error'; readonly profile: null }
  | { readonly status: 'signedIn'; readonly profile: Profile };

export const useAccount = create<AccountState>()(() => ({
  status: supabase ? 'loading' : 'unavailable', profile: null,
}));

const COLUMNS = 'id, username, avatar, rating, created_at';
let currentUser: string | null = null;

export async function loadProfile(): Promise<void> {
  const id = currentUser;
  if (!supabase || !id) return;
  const { data } = await supabase.from('profiles').select(COLUMNS).eq('id', id).maybeSingle<Profile>();
  if (currentUser !== id) return; // signed out or switched meanwhile
  if (data) useAccount.setState({ status: 'signedIn', profile: data });
  // A failed refresh keeps the profile that is already shown.
  else if (!useAccount.getState().profile) useAccount.setState({ status: 'error', profile: null });
}

export async function saveAvatar(avatar: Avatar): Promise<boolean> {
  const { profile } = useAccount.getState();
  if (!supabase || !profile) return false;
  const { error } = await supabase.from('profiles').update({ avatar }).eq('id', profile.id);
  if (!error) useAccount.setState({ status: 'signedIn', profile: { ...profile, avatar } });
  return !error;
}

/** Follows the session, including changes made in other tabs. Returns a function to stop. */
export function watchSession(): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const id = session?.user.id ?? null;
    const changed = id !== currentUser;
    currentUser = id;
    if (!id) useAccount.setState({ status: 'signedOut', profile: null });
    else if (changed) {
      useAccount.setState({ status: 'loading', profile: null });
      // Supabase holds a lock during this callback, so queries must start after it.
      setTimeout(() => void loadProfile());
    }
  });
  return () => data.subscription.unsubscribe();
}
