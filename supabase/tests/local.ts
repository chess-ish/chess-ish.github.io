import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomInt } from 'node:crypto';

/** Helpers for tests that run against the local Supabase (`npm run backend:start`). */
const output = execFileSync('npx', ['--no-install', 'supabase', 'status', '-o', 'json'], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
});
const status = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)) as Record<string, string>;
export const url = status.API_URL!;
export const publicKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY!;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error('These tests only run against a local stack');

const options = { auth: { persistSession: false, autoRefreshToken: false } };
export const visitor = (): SupabaseClient => createClient(url, publicKey, options);
/** Bypasses all access rules, to prepare data. */
export const admin = createClient(url, status.SERVICE_ROLE_KEY!, options);

/** A different address per test, so rate limits of one do not affect another. */
export const address = (): string =>
  `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
export const newName = (): string => `t_${randomBytes(6).toString('hex')}`;
export const PASSWORD = 'correct horse battery';
export const hashOf = (nonce: string): string => createHash('sha256').update(nonce).digest('hex');

export interface Reply {
  readonly status: number;
  readonly body: { error?: string; idToken?: string; recoveryCodes?: string[] };
}

export async function identity(action: string, body: unknown, from = address()): Promise<Reply> {
  const response = await fetch(`${url}/functions/v1/identity/${action}`, {
    method: 'POST',
    headers: { apikey: publicKey, 'Content-Type': 'application/json', 'X-Forwarded-For': from },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as Reply['body'] };
}

export async function session(idToken: string, nonce: string): Promise<SupabaseClient> {
  const client = visitor();
  const { error } = await client.auth.signInWithIdToken({ provider: 'custom:chess-ish', token: idToken, nonce });
  if (error) throw error;
  return client;
}

export interface Player {
  readonly name: string;
  readonly id: string;
  readonly client: SupabaseClient;
  readonly codes: string[];
}

export async function newPlayer(): Promise<Player> {
  const name = newName();
  const nonce = randomBytes(16).toString('hex');
  const { status: code, body } = await identity('register', { username: name, password: PASSWORD, nonceHash: hashOf(nonce) });
  if (code !== 200) throw new Error(`Registration failed: ${body.error}`);
  const client = await session(body.idToken!, nonce);
  const { data } = await client.auth.getUser();
  return { name, id: data.user!.id, client, codes: body.recoveryCodes! };
}

export async function loginAs(name: string, password = PASSWORD): Promise<SupabaseClient> {
  const nonce = randomBytes(16).toString('hex');
  const { body } = await identity('login', { username: name, password, nonceHash: hashOf(nonce) });
  if (!body.idToken) throw new Error(body.error);
  return session(body.idToken, nonce);
}
