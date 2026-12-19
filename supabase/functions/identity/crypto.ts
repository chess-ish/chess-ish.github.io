import { argon2id, argon2Verify } from 'hash-wasm';
import { SignJWT } from 'jose';
import type { JWK } from 'jose';

/** OWASP's recommended Argon2id settings: 19 MiB of memory, two passes. */
const ARGON2 = { memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32 } as const;

export const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

export const hashPassword = (password: string): Promise<string> =>
  argon2id({ ...ARGON2, password: password.normalize('NFKC'), salt: randomBytes(16), outputType: 'encoded' });

let decoy: Promise<string> | undefined;

/** Takes the same time for an unknown account as for a wrong password. */
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  decoy ??= hashPassword(crypto.randomUUID());
  const matches = await argon2Verify({ password: password.normalize('NFKC'), hash: hash ?? await decoy });
  return matches && hash !== null;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// No letters or digits that are easily confused: 0/O, 1/I/L, U/V.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTWXYZ';
const CODE_LENGTH = 16;

/** About 77 bits of randomness, so a plain hash is enough to store it safely. */
export function recoveryCode(): string {
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const byte of randomBytes(CODE_LENGTH)) {
      // Discard values that would make some characters more likely than others.
      if (byte < 232 && code.length < CODE_LENGTH) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    }
  }
  return code.match(/.{4}/g)!.join('-');
}

export const hashCode = (code: string): Promise<string> =>
  sha256(`recovery:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);

export const CLIENT_ID = 'chess-ish-web';

/** Proof of a successful login, valid for one minute and one nonce. */
export async function signIdToken(key: JWK, issuer: string, accountId: string, nonce: string): Promise<string> {
  const { d, ...rest } = key;
  const imported = await crypto.subtle.importKey(
    'jwk', { ...rest, d } as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
  );
  return new SignJWT({ nonce })
    .setProtectedHeader({ alg: 'ES256', kid: key.kid!, typ: 'JWT' })
    .setIssuer(issuer).setSubject(accountId).setAudience(CLIENT_ID)
    .setIssuedAt().setExpirationTime('60s')
    .sign(imported);
}

export const publicKey = ({ kty, crv, x, y, kid }: JWK): JWK => ({ kty, crv, x, y, kid, alg: 'ES256', use: 'sig' } as JWK);
