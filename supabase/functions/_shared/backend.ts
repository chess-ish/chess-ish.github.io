/** What every Edge Function needs: database access, JSON replies and error handling. */
import { createClient } from '@supabase/supabase-js';

export const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
};

export const SUPABASE_URL = env('SUPABASE_URL');
// Supabase provides one of these, depending on the age of the project.
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  ?? (JSON.parse(env('SUPABASE_SECRET_KEYS')) as { default: string }).default;
/** Bypasses row level security, so every caller must be checked first. */
export const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

/** An expected failure. The code is part of the API; the app turns it into text. */
export class Refusal extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export const reply = (body: unknown, status = 200, cache = 'no-store'): Response =>
  Response.json(body, { status, headers: { ...CORS, 'Cache-Control': cache } });

export async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
  return data as T;
}

export type Fields = Readonly<Record<string, unknown>>;

export async function readFields(request: Request, limit = 4096): Promise<Fields> {
  const body = await request.text();
  if (body.length > limit) throw new Refusal('invalid_request', 413);
  try {
    const value: unknown = JSON.parse(body);
    if (typeof value === 'object' && value !== null) return value as Fields;
  } catch { /* refused below */ }
  throw new Refusal('invalid_request', 400);
}

export function serve(handle: (request: Request) => Promise<Response>): void {
  Deno.serve(async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      return await handle(request);
    } catch (error) {
      if (error instanceof Refusal) return reply({ error: error.code }, error.status);
      console.error(error instanceof Error ? error.message : 'Unknown error');
      return reply({ error: 'server_error' }, 500);
    }
  });
}
