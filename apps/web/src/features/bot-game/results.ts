import type { Level } from '@chess-ish/bot';
import type { GameRecord, Seat } from '@chess-ish/engine';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { create } from 'zustand';
import { supabase } from '../../services/supabase.ts';

const KEY = 'chess-ish.bot-results.v2';

/** A finished game, as the "bot-game" function expects it. */
export interface BotResult {
  readonly id: string;
  readonly level: Level;
  readonly seat: Seat;
  readonly record: GameRecord;
  readonly resigned: boolean;
  readonly durationMs: number;
}

interface Waiting {
  readonly player: string;
  readonly result: BotResult;
}

export type Delivery = 'sending' | 'saved' | 'waiting' | 'refused';

/** How saving went, by game. Results that could not be sent stay in localStorage. */
export const useDeliveries = create<Readonly<Record<string, Delivery>>>()(() => ({}));

function load(): Waiting[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value as Waiting[] : [];
  } catch {
    return [];
  }
}

function store(waiting: readonly Waiting[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(waiting));
  } catch {
    // Storage can be full or blocked. The result is then only sent once.
  }
}

async function send(result: BotResult): Promise<Delivery> {
  const { error } = await supabase!.functions.invoke('bot-game', { body: result });
  if (!error) return 'saved';
  if (error instanceof FunctionsHttpError) {
    const { status } = error.context as Response;
    // Signed out, over the daily limit or a server problem can pass. Anything else will not.
    if (status !== 401 && status !== 429 && status < 500) return 'refused';
  }
  return 'waiting';
}

let running: Promise<void> | null = null;

/** Sends everything that waits for this player. Repeating a request is harmless. */
export function sendResults(player: string): Promise<void> {
  running ??= (async () => {
    for (const { player: owner, result } of load()) {
      if (owner !== player) continue;
      useDeliveries.setState({ [result.id]: 'sending' });
      const delivery = await send(result).catch((): Delivery => 'waiting');
      if (delivery !== 'waiting') store(load().filter((w) => w.result.id !== result.id));
      useDeliveries.setState({ [result.id]: delivery });
    }
  })().finally(() => { running = null; });
  return running;
}

export async function saveResult(player: string, result: BotResult): Promise<void> {
  if (!supabase) return;
  store([...load().filter((w) => w.result.id !== result.id), { player, result }]);
  // A round that is already under way may have missed this one.
  await running;
  await sendResults(player);
}
