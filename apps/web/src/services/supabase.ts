import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

const url: unknown = import.meta.env.VITE_SUPABASE_URL;
const key: unknown = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

/** null when the app was built without a backend; local play still works then. */
export const supabase: SupabaseClient | null =
  typeof url === 'string' && url && typeof key === 'string' && key
    ? createClient(url, key, { auth: { storageKey: 'chess-ish.session', detectSessionInUrl: false } })
    : null;

export function backend(): SupabaseClient {
  if (!supabase) throw new Error('This copy of chess-ish has no server configured.');
  return supabase;
}
