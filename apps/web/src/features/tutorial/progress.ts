import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface Progress {
  /** Ids of finished lessons. */
  readonly finished: readonly string[];
  finish(lesson: string): void;
}

export const useProgress = create<Progress>()(
  persist(
    (set) => ({
      finished: [],
      finish: (lesson) => set(({ finished }) => ({ finished: [...finished.filter((id) => id !== lesson), lesson] })),
    }),
    { name: 'chess-ish.tutorial', version: 1 },
  ),
);
