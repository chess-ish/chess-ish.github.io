import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Settings {
  /** Turn the view at each exchange of sides, so the player's pieces stay at the bottom. */
  readonly followPieces: boolean;
  readonly showCoordinates: boolean;
  readonly showLegalMoves: boolean;
  readonly sound: boolean;
  /** From 0 to 1. */
  readonly volume: number;
}

interface SettingsStore extends Settings {
  set(change: Partial<Settings>): void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      followPieces: true,
      showCoordinates: true,
      showLegalMoves: true,
      sound: true,
      volume: 0.6,
      set: (change) => set(change),
    }),
    {
      name: 'chess-ish.settings',
      version: 2,
      // Version 2 came with the exchange of armies (RULES.md 3), which is easiest to
      // follow with one's own pieces at the bottom, so the setting is on for everyone.
      migrate: (stored, version) => ({
        ...(stored as Partial<Settings>), ...(version < 2 && { followPieces: true }),
      }) as SettingsStore,
    },
  ),
);
