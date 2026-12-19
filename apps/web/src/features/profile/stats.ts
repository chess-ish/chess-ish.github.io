import type { Avatar } from '../account/accountStore.ts';

export type Mode = 'random' | 'friend' | 'bot';

/** Counted by the server whenever a game ends. */
export interface ModeStats {
  readonly mode: Mode;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  readonly durationMs: number;
  readonly sentinelMoves: number;
  /** Enemy pieces frozen by the player's own moves. */
  readonly piecesFrozen: number;
  /** The player's own pieces that were disabled. */
  readonly piecesDisabled: number;
}

export interface PublicProfile {
  readonly id: string;
  readonly username: string;
  readonly avatar: Avatar;
  readonly rating: number;
  readonly ratedGames: number;
  readonly memberSince: string;
  readonly stats: readonly ModeStats[];
}

export const MODES: Readonly<Record<Mode, string>> = {
  random: 'Random opponents', friend: 'Friends', bot: 'Bot',
};

export const gamesIn = ({ wins, losses, draws }: Pick<ModeStats, 'wins' | 'losses' | 'draws'>): number =>
  wins + losses + draws;

export const percent = (part: number, whole: number): string =>
  whole === 0 ? '–' : `${Math.round((part / whole) * 100)}%`;

export function summarize(stats: readonly ModeStats[]) {
  const sum = (key: Exclude<keyof ModeStats, 'mode'>): number => stats.reduce((n, s) => n + s[key], 0);
  const total = { wins: sum('wins'), losses: sum('losses'), draws: sum('draws') };
  const games = gamesIn(total);
  const bot = stats.filter((s) => s.mode === 'bot').reduce((n, s) => n + gamesIn(s), 0);
  const favourite = stats.toSorted((a, b) => gamesIn(b) - gamesIn(a))[0];
  return {
    ...total, games,
    againstBots: bot,
    againstHumans: games - bot,
    averageMs: games === 0 ? null : sum('durationMs') / games,
    favourite: games === 0 ? null : favourite!.mode,
    sentinelMoves: sum('sentinelMoves'),
    piecesFrozen: sum('piecesFrozen'),
    piecesDisabled: sum('piecesDisabled'),
  };
}

export function durationText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
