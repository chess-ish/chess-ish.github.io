import type { Level } from '@chess-ish/bot';
import type { EndReason, GameRecord, Seat } from '@chess-ish/engine';
import { backend } from '../../services/supabase.ts';
import { useAccount } from '../account/accountStore.ts';
import { gameServer, rpc } from '../online/api.ts';
import { fromOnline, rebuild } from './record.ts';
import type { SavedGame } from './record.ts';
import type { Mode, PublicProfile } from './stats.ts';

export interface PastGame {
  readonly id: string;
  readonly mode: Mode;
  readonly seat: Seat;
  /** The other player's name, or null against the bot. */
  readonly opponent: string | null;
  readonly level: Level | null;
  readonly result: 'win' | 'loss' | 'draw';
  readonly reason: EndReason;
  readonly ply: number;
  readonly durationMs: number;
  readonly endedAt: string;
  readonly delta: number | null;
}

/** The server sends this many games at a time. */
export const PAGE = 20;

/** An empty name means the signed-in player. */
export const loadProfile = (name: string) =>
  rpc<PublicProfile | null>('get_profile', { p_username: name || null });

export const loadGames = (after?: PastGame) =>
  rpc<readonly PastGame[]>('get_history', { p_before: after?.endedAt ?? null, p_before_id: after?.id ?? null });

interface BotGameRow {
  readonly level: Level;
  readonly user_seat: 'a' | 'b';
  readonly result: 'seat_a' | 'seat_b' | 'draw';
  readonly reason: EndReason;
  readonly record: GameRecord;
}

const WINNER = { seat_a: 'A', seat_b: 'B', draw: null } as const;

/** 'running' for a game that is not over, null if there is none for this player. */
export async function loadSavedGame(id: string): Promise<SavedGame | 'running' | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { profile } = useAccount.getState();
  const online = await gameServer(id).load();
  if (online) return online.status === 'active' ? 'running' : fromOnline(online, profile?.id ?? null);
  const { data, error } = await backend().from('bot_games')
    .select('level, user_seat, result, reason, record').eq('id', id).maybeSingle<BotGameRow>();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const viewer: Seat = data.user_seat === 'a' ? 'A' : 'B';
  const you = profile?.username ?? 'You';
  const bot = `Bot (${data.level})`;
  return {
    names: viewer === 'A' ? { A: you, B: bot } : { A: bot, B: you },
    viewer, aborted: false,
    ...rebuild(data.record, { winner: WINNER[data.result], reason: data.reason }),
  };
}
