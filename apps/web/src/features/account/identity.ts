import { FunctionsHttpError } from '@supabase/supabase-js';
import { backend } from '../../services/supabase.ts';

/** Error codes sent by supabase/functions/identity. */
const MESSAGES: Readonly<Record<string, string>> = {
  invalid_username: 'Usernames have 3 to 20 letters, digits or underscores.',
  username_taken: 'That username is not available.',
  weak_password: 'Choose a password of at least 8 characters that is not your username or a repeated character.',
  invalid_credentials: 'The username or password is not correct.',
  invalid_recovery_code: 'The username or recovery code is not correct, or the code was already used.',
  too_many_attempts: 'Too many attempts. Please wait a while and try again.',
};

export class IdentityError extends Error {}

async function call<T>(action: string, body: Record<string, string>): Promise<T> {
  const { data, error } = await backend().functions.invoke<T>(`identity/${action}`, { body });
  if (!error) return data as T;
  let code = '';
  if (error instanceof FunctionsHttpError) {
    const reply: unknown = await (error.context as Response).json().catch(() => null);
    code = String((reply as { error?: unknown } | null)?.error);
  }
  throw new IdentityError(MESSAGES[code] ?? 'The server could not be reached. Please try again.');
}

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Runs an identity action and starts a session with the token it returns. The
 * nonce ties the token to this browser, so a copied token is useless elsewhere.
 */
async function withSession<T extends { idToken: string }>(
  action: string, body: Record<string, string>,
): Promise<T> {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  const result = await call<T>(action, { ...body, nonceHash: hex(new Uint8Array(digest)) });
  const { error } = await backend().auth.signInWithIdToken({
    provider: 'custom:chess-ish', token: result.idToken, nonce,
  });
  if (error) throw new IdentityError('Signing in failed. Please try to log in again.');
  return result;
}

/** Returns the recovery codes, which are shown only once. */
export const register = async (username: string, password: string): Promise<string[]> =>
  (await withSession<{ idToken: string; recoveryCodes: string[] }>('register', { username, password }))
    .recoveryCodes;

export const login = async (username: string, password: string): Promise<void> => {
  await withSession('login', { username, password });
};

export const recover = async (username: string, code: string, newPassword: string): Promise<void> => {
  await withSession('recover', { username, code, newPassword });
};

/** Ends all other sessions and starts a new one here. */
export const changePassword = async (
  username: string, password: string, newPassword: string,
): Promise<void> => {
  await withSession('change-password', { username, password, newPassword });
};

export const replaceRecoveryCodes = async (username: string, password: string): Promise<string[]> =>
  (await call<{ recoveryCodes: string[] }>('recovery-codes', { username, password })).recoveryCodes;

export async function logout(everywhere: boolean): Promise<void> {
  // Friends then see it at once. Logging out must not wait long for this, or fail with it.
  await Promise.race([
    backend().rpc('report_offline').then(() => null, () => null),
    new Promise((done) => { setTimeout(done, 1_500); }),
  ]);
  const { error } = await backend().auth.signOut({ scope: everywhere ? 'global' : 'local' });
  if (error) throw new IdentityError('Logging out failed. Please try again.');
}
