/**
 * Username and password accounts.
 *
 * Supabase Auth has no username login, so this function checks the password and
 * vouches for the account as a small OpenID Connect issuer. The browser gives
 * the signed token to Supabase Auth, which then creates an ordinary session.
 * See docs/ARCHITECTURE.md section 4.
 */
import type { JWK } from 'jose';
import { call, env, readFields, Refusal, reply, serve, SUPABASE_URL } from '../_shared/backend.ts';
import type { Fields } from '../_shared/backend.ts';
import {
  hashCode, hashPassword, publicKey, recoveryCode, sha256, signIdToken, verifyPassword,
} from './crypto.ts';

const ISSUER = Deno.env.get('IDENTITY_ISSUER') ?? `${SUPABASE_URL}/functions/v1/identity`;
const SIGNING_KEY = JSON.parse(env('IDENTITY_SIGNING_KEY')) as JWK;
const CODE_COUNT = 8;
const MINUTE = 60;
const RESERVED = /^(admin|administrator|moderator|mod|support|system|chess_?ish|bot|sentinel)$/i;

function text(fields: Fields, name: string, pattern: RegExp, code: string): string {
  const value = fields[name];
  if (typeof value !== 'string' || !pattern.test(value)) throw new Refusal(code, 400);
  return value;
}

const username = (f: Fields): string => text(f, 'username', /^[A-Za-z0-9_]{3,20}$/, 'invalid_username');
const nonceHash = (f: Fields): string => text(f, 'nonceHash', /^[0-9a-f]{64}$/, 'invalid_request');
/** For checking an existing password: any plausible length, so rules can change later. */
const password = (f: Fields, name = 'password'): string => text(f, name, /^[\s\S]{1,200}$/, 'invalid_credentials');

function newPassword(f: Fields, name: string, forUser: string): string {
  const value = text(f, name, /^[\s\S]{8,200}$/, 'weak_password');
  if (value.toLowerCase() === forUser.toLowerCase() || new Set(value).size < 4) {
    throw new Refusal('weak_password', 400);
  }
  return value;
}

/**
 * Guessing is limited per address and, more loosely, per account. A tight limit
 * on the account alone would let anyone lock a player out.
 */
async function limit(request: Request, action: string, name: string | null, perAddress: number, minutes: number) {
  const forwarded = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? '';
  // Addresses are personal data, so only a keyed hash of them is stored.
  const address = await sha256(`${SIGNING_KEY.d}:${forwarded.split(',')[0]!.trim()}`);
  const keys: [string, number][] = [[`${action}:ip:${address}`, perAddress]];
  if (name) keys.push([`${action}:user:${name.toLowerCase()}`, perAddress * 5]);
  for (const [key, count] of keys) {
    const allowed = await call<boolean>('consume_rate_limit', {
      p_key: key, p_limit: count, p_window_seconds: minutes * MINUTE,
    });
    if (!allowed) throw new Refusal('too_many_attempts', 429);
  }
}

async function newCodes(): Promise<{ codes: string[]; hashes: string[] }> {
  const codes = Array.from({ length: CODE_COUNT }, recoveryCode);
  return { codes, hashes: await Promise.all(codes.map(hashCode)) };
}

/** The account id, or a refusal that does not reveal which part was wrong. */
async function authenticate(request: Request, f: Fields, passwordField = 'password'): Promise<string> {
  const name = username(f);
  const given = password(f, passwordField);
  await limit(request, 'login', name, 10, 15);
  const [account] = await call<{ id: string; password_hash: string }[]>('identity_find', { p_username: name });
  if (!await verifyPassword(given, account?.password_hash ?? null)) {
    throw new Refusal('invalid_credentials', 401);
  }
  return account!.id;
}

const actions: Readonly<Record<string, (request: Request, f: Fields) => Promise<unknown>>> = {
  async register(request, f) {
    const name = username(f);
    const nonce = nonceHash(f);
    const secret = newPassword(f, 'password', name);
    if (RESERVED.test(name)) throw new Refusal('username_taken', 409);
    await limit(request, 'register', null, 10, 60);
    const { codes, hashes } = await newCodes();
    let id: string;
    try {
      id = await call<string>('identity_register', {
        p_username: name, p_password_hash: await hashPassword(secret), p_code_hashes: hashes,
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new Refusal('username_taken', 409);
      throw error;
    }
    return { idToken: await signIdToken(SIGNING_KEY, ISSUER, id, nonce), recoveryCodes: codes };
  },

  async login(request, f) {
    const nonce = nonceHash(f);
    const id = await authenticate(request, f);
    return { idToken: await signIdToken(SIGNING_KEY, ISSUER, id, nonce) };
  },

  async 'change-password'(request, f) {
    const nonce = nonceHash(f);
    const secret = newPassword(f, 'newPassword', username(f));
    const id = await authenticate(request, f);
    await call('identity_set_password', { p_account: id, p_password_hash: await hashPassword(secret) });
    return { idToken: await signIdToken(SIGNING_KEY, ISSUER, id, nonce) };
  },

  async 'recovery-codes'(request, f) {
    const id = await authenticate(request, f);
    const { codes, hashes } = await newCodes();
    await call('identity_replace_codes', { p_account: id, p_code_hashes: hashes });
    return { recoveryCodes: codes };
  },

  async recover(request, f) {
    const name = username(f);
    const nonce = nonceHash(f);
    const secret = newPassword(f, 'newPassword', name);
    const code = text(f, 'code', /^[\s\S]{1,40}$/, 'invalid_recovery_code');
    await limit(request, 'recover', name, 5, 60);
    const id = await call<string | null>('identity_recover', {
      p_username: name, p_code_hash: await hashCode(code), p_password_hash: await hashPassword(secret),
    });
    if (!id) throw new Refusal('invalid_recovery_code', 401);
    return { idToken: await signIdToken(SIGNING_KEY, ISSUER, id, nonce) };
  },
};

const DISCOVERY = {
  issuer: ISSUER,
  jwks_uri: `${ISSUER}/.well-known/jwks.json`,
  // Required by the standard. This issuer has no browser redirect flow.
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/token`,
  response_types_supported: ['id_token'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['ES256'],
};

async function handle(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^.*?\/identity\/?/, '');
  if (request.method === 'GET') {
    if (path === '.well-known/openid-configuration') return reply(DISCOVERY, 200, 'public, max-age=300');
    if (path === '.well-known/jwks.json') return reply({ keys: [publicKey(SIGNING_KEY)] }, 200, 'public, max-age=300');
  }
  if (request.method === 'POST' && Object.hasOwn(actions, path)) {
    return reply(await actions[path]!(request, await readFields(request)));
  }
  throw new Refusal('not_found', 404);
}

serve(handle);
