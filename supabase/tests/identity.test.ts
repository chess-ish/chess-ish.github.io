import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  address, admin, hashOf, identity, loginAs, newName, newPlayer, PASSWORD, session, url, visitor,
} from './local.ts';

const nonceHash = hashOf('nonce');

describe('registration', () => {
  it('creates a normal account without an email', async () => {
    const { client, name, id, codes } = await newPlayer();
    const { data } = await client.auth.getUser();
    expect(data.user).toMatchObject({ id, email: '', is_anonymous: false });
    expect((await client.from('profiles').select('username, rating').eq('id', id)).data)
      .toEqual([{ username: name, rating: 1200 }]);
    expect((await client.from('user_settings').select('user_id')).data).toEqual([{ user_id: id }]);
    expect(new Set(codes).size).toBe(8);
    expect(codes.every((c) => /^([2-9A-Z]{4}-){3}[2-9A-Z]{4}$/.test(c))).toBe(true);
  });
  it('keeps usernames unique regardless of case', async () => {
    const { name } = await newPlayer();
    const again = await identity('register', { username: name.toUpperCase(), password: PASSWORD, nonceHash });
    expect(again).toEqual({ status: 409, body: { error: 'username_taken' } });
    expect((await identity('register', { username: 'Admin', password: PASSWORD, nonceHash })).status).toBe(409);
  });
  it.each(['ab', 'a'.repeat(21), 'with space', 'émile', "x'; drop table", 42])('refuses username %s', async (username) => {
    expect((await identity('register', { username, password: PASSWORD, nonceHash })).body.error).toBe('invalid_username');
  });
  it('refuses weak passwords', async () => {
    const username = newName();
    for (const password of ['short', 'aaaaaaaaaaaa', username, 'x'.repeat(201)]) {
      expect((await identity('register', { username, password, nonceHash })).body.error).toBe('weak_password');
    }
  });
  it('limits accounts per address', async () => {
    const from = address();
    const replies = [];
    // A taken name still counts as an attempt and is quick.
    const { name } = await newPlayer();
    for (let i = 0; i < 11; i++) {
      replies.push((await identity('register', { username: name, password: PASSWORD, nonceHash }, from)).status);
    }
    expect(replies).toEqual([...Array<number>(10).fill(409), 429]);
  });
});

describe('login', () => {
  it('works again after logging out, in any case', async () => {
    const { name, id, client } = await newPlayer();
    await client.auth.signOut();
    const { data } = await (await loginAs(name.toUpperCase())).auth.getUser();
    expect(data.user!.id).toBe(id);
  });
  it('answers the same for a wrong password and an unknown name', async () => {
    const { name } = await newPlayer();
    const wrong = await identity('login', { username: name, password: 'wrong password', nonceHash });
    const unknown = await identity('login', { username: newName(), password: 'wrong password', nonceHash });
    expect(wrong).toEqual({ status: 401, body: { error: 'invalid_credentials' } });
    expect(unknown).toEqual(wrong);
  });
  it('limits guessing per address', async () => {
    const { name } = await newPlayer();
    const from = address();
    const attempt = (password: string) => identity('login', { username: name, password, nonceHash }, from);
    for (let i = 0; i < 10; i++) expect((await attempt('wrong password')).status).toBe(401);
    expect((await attempt(PASSWORD)).status).toBe(429);
    // The owner, elsewhere, is not locked out.
    await loginAs(name);
  });
});

describe('sign-in tokens', () => {
  it('only work with the nonce they were made for', async () => {
    const { name } = await newPlayer();
    const { body } = await identity('login', { username: name, password: PASSWORD, nonceHash: hashOf('right') });
    await expect(session(body.idToken!, 'wrong')).rejects.toThrow(/nonce/i);
  });
  it('cannot be forged', async () => {
    const { name } = await newPlayer();
    const { body } = await identity('login', { username: name, password: PASSWORD, nonceHash });
    const [header, payload] = body.idToken!.split('.') as [string, string];
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
    await expect(session(`${header}.${payload}.${signature.toString('base64url')}`, 'nonce')).rejects.toThrow();
  });
  it('expire after a minute and contain no personal data', async () => {
    const { name } = await newPlayer();
    const { body } = await identity('login', { username: name, password: PASSWORD, nonceHash });
    const claims = JSON.parse(Buffer.from(body.idToken!.split('.')[1]!, 'base64url').toString());
    expect(claims.exp - claims.iat).toBe(60);
    expect(Object.keys(claims).toSorted()).toEqual(['aud', 'exp', 'iat', 'iss', 'nonce', 'sub']);
  });
  it('publishes only the public half of the key', async () => {
    const response = await fetch(`${url}/functions/v1/identity/.well-known/jwks.json`);
    const { keys } = await response.json() as { keys: Record<string, string>[] };
    expect(keys).toHaveLength(1);
    expect(keys[0]).toHaveProperty('x');
    expect(keys[0]).not.toHaveProperty('d');
  });
});

describe('password changes', () => {
  it('replace the password and end every other session', async () => {
    const { name, client } = await newPlayer();
    const refused = await identity('change-password', { username: name, password: 'not it', newPassword: 'another good one', nonceHash });
    expect(refused.status).toBe(401);
    expect((await client.auth.refreshSession()).error).toBeNull();

    const { status, body } = await identity('change-password', {
      username: name, password: PASSWORD, newPassword: 'another good one', nonceHash,
    });
    expect(status).toBe(200);
    expect((await client.auth.refreshSession()).error).not.toBeNull();
    await session(body.idToken!, 'nonce');
    await expect(loginAs(name)).rejects.toThrow('invalid_credentials');
    await loginAs(name, 'another good one');
  });
  it('work with a recovery code, once, however it is typed', async () => {
    const { name, client, codes } = await newPlayer();
    const recover = (code: string, newPassword: string) =>
      identity('recover', { username: name, code, newPassword, nonceHash });
    expect((await recover('AAAA-AAAA-AAAA-AAAA', 'another good one')).body.error).toBe('invalid_recovery_code');
    expect((await recover(codes[0]!.toLowerCase().replaceAll('-', ' '), 'another good one')).status).toBe(200);
    expect((await client.auth.refreshSession()).error).not.toBeNull();
    await loginAs(name, 'another good one');
    expect((await recover(codes[0]!, 'third password')).status).toBe(401);
    expect((await recover(codes[1]!, 'third password')).status).toBe(200);
  });
  it('do not accept the code of another account', async () => {
    const [a, b] = await Promise.all([newPlayer(), newPlayer()]);
    const reply = await identity('recover', { username: a.name, code: b.codes[0], newPassword: 'another good one', nonceHash });
    expect(reply.status).toBe(401);
  });
  it('new codes cancel the old ones', async () => {
    const { name, codes } = await newPlayer();
    const { body } = await identity('recovery-codes', { username: name, password: PASSWORD });
    const recover = (code: string) => identity('recover', { username: name, code, newPassword: 'another good one', nonceHash });
    expect((await recover(codes[0]!)).status).toBe(401);
    expect((await recover(body.recoveryCodes![0]!)).status).toBe(200);
  });
});

describe('optional email, for later', () => {
  it('can be attached and confirmed without changing the login', async () => {
    const { name, id, client } = await newPlayer();
    const email = `${name}@example.com`;
    expect((await client.auth.updateUser({ email })).error).toBeNull();

    const inbox = 'http://127.0.0.1:54324/api/v1';
    const find = await fetch(`${inbox}/search?query=${encodeURIComponent(`to:${email}`)}`);
    const { messages } = await find.json() as { messages: { ID: string }[] };
    expect(messages).toHaveLength(1);
    const message = await (await fetch(`${inbox}/message/${messages[0]!.ID}`)).json() as { Text: string };
    const link = /https?:\/\/\S+\/verify\?[^\s)]+/.exec(message.Text)![0];
    await fetch(link, { redirect: 'manual' });

    const { data } = await (await loginAs(name)).auth.getUser();
    expect(data.user).toMatchObject({ id, email });
  });
});

describe('closed doors', () => {
  it('refuses malformed requests', async () => {
    for (const body of ['', 'not json', '[]', 'null', '{}', `"${'x'.repeat(5000)}"`]) {
      const { status, body: reply } = await identity('login', body);
      expect([400, 413]).toContain(status);
      expect(reply.error).toMatch(/^invalid_/);
    }
    expect((await identity('constructor', {})).status).toBe(404);
    expect((await identity('delete-everything', {})).status).toBe(404);
  });
  it('offers no other way to sign up', async () => {
    const email = await visitor().auth.signUp({ email: 'someone@example.com', password: PASSWORD });
    expect(email.error).not.toBeNull();
    expect((await visitor().auth.signInAnonymously()).error).not.toBeNull();
  });
  it('keeps the backend functions away from players and visitors', async () => {
    const { client, name } = await newPlayer();
    const calls: [string, Record<string, unknown>][] = [
      ['identity_find', { p_username: name }],
      ['identity_register', { p_username: newName(), p_password_hash: 'x', p_code_hashes: [] }],
      ['identity_set_password', { p_account: crypto.randomUUID(), p_password_hash: 'x' }],
      ['identity_replace_codes', { p_account: crypto.randomUUID(), p_code_hashes: [] }],
      ['identity_recover', { p_username: name, p_code_hash: 'x', p_password_hash: 'x' }],
      ['consume_rate_limit', { p_key: 'x', p_limit: 1, p_window_seconds: 1 }],
    ];
    for (const [fn, args] of calls) {
      for (const who of [client, visitor()]) {
        expect((await who.rpc(fn, args)).error?.code, fn).toBe('42501');
      }
    }
    expect((await client.schema('private').from('accounts').select()).error).not.toBeNull();
  });
  it('stores passwords only as Argon2id hashes', async () => {
    const { name } = await newPlayer();
    const { data } = await admin.rpc('identity_find', { p_username: name });
    expect((data as { password_hash: string }[])[0]!.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });
});
