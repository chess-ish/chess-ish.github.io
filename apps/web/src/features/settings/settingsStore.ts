import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Settings {
  /** Turn the view with the player, so their pieces stay at the bottom. */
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
      followPieces: false,
      showCoordinates: true,
      showLegalMoves: true,
      sound: true,
      volume: 0.6,
      set: (change) => set(change),
    }),
    { name: 'chess-ish.settings', version: 1 },
  ),
);
