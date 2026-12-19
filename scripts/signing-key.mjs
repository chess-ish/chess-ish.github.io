import { generateKeyPairSync, randomUUID } from 'node:crypto';

/** A new P-256 private key as a JWK. Treat the result as a password. */
export function newSigningKey() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { ...privateKey.export({ format: 'jwk' }), kid: randomUUID() };
}
