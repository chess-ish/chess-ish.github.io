/**
 * Connects a hosted Supabase project to the identity function.
 * Follow docs/SUPABASE.md, which says when to run each command.
 *
 *   node scripts/setup-hosted.mjs key       create the signing key file
 *   node scripts/setup-hosted.mjs provider  register the provider
 *   node scripts/setup-hosted.mjs verify    prove sign-in with a temporary account
 *   node scripts/setup-hosted.mjs live      play on the published site with two temporary accounts
 *
 * The last three ask for the project's secret key. It is not shown, stored or logged.
 */
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { newSigningKey } from './signing-key.mjs';

const KEY_FILE = 'supabase/functions/.env.hosted';
const PROVIDER = 'custom:chess-ish';

async function ask(question, hidden) {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  const answer = prompt.question(question);
  muted = hidden;
  const value = (await answer).trim();
  prompt.close();
  if (hidden) process.stdout.write('\n');
  return value;
}

async function connect() {
  const url = (process.env.SUPABASE_URL ?? await ask('Project URL (https://….supabase.co): ', false)).replace(/\/+$/, '');
  if (!url.startsWith('https://')) throw new Error('The project URL must start with https://');
  const secret = process.env.SUPABASE_SECRET_KEY ?? await ask('Secret key (hidden): ', true);
  if (!secret) throw new Error('A secret key is needed');
  return { url, admin: createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

function createKey() {
  if (existsSync(KEY_FILE)) throw new Error(`${KEY_FILE} already exists. Replacing the key is only needed if it leaked.`);
  writeFileSync(KEY_FILE, `IDENTITY_SIGNING_KEY='${JSON.stringify(newSigningKey())}'\n`, { mode: 0o600 });
  console.log(`Created ${KEY_FILE}. Treat it as a password: do not share or commit it.`);
}

async function registerProvider() {
  const { url, admin } = await connect();
  const providers = admin.auth.admin.customProviders;
  const issuer = `${url}/functions/v1/identity`;
  const settings = { name: 'chess-ish', issuer, scopes: ['openid'], email_optional: true, enabled: true };
  const { data, error: listError } = await providers.listProviders();
  if (listError) throw listError;
  const exists = data.providers.some((p) => p.identifier === PROVIDER);
  const { error } = exists
    ? await providers.updateProvider(PROVIDER, settings)
    : await providers.createProvider({
      ...settings, provider_type: 'oidc', identifier: PROVIDER, client_id: 'chess-ish-web',
      // Required by Supabase but unused: there is no redirect flow.
      client_secret: randomBytes(32).toString('hex'),
    });
  if (error) throw error;
  console.log(`${exists ? 'Updated' : 'Registered'} ${PROVIDER} with issuer ${issuer}`);
}

async function verify() {
  const { url, admin } = await connect();
  const nonce = randomBytes(16).toString('hex');
  const username = `check_${randomBytes(6).toString('hex')}`;
  const { data, error } = await admin.functions.invoke('identity/register', {
    body: {
      username, password: randomBytes(16).toString('hex'),
      nonceHash: createHash('sha256').update(nonce).digest('hex'),
    },
  });
  if (error) throw new Error(`Registration failed: ${await error.context?.text?.() ?? error.message}`);
  const player = createClient(url, admin.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: session, error: signInError } = await player.auth.signInWithIdToken({
    provider: PROVIDER, token: data.idToken, nonce,
  });
  if (signInError) throw signInError;
  const { data: profile } = await admin.from('profiles').select('username').eq('id', session.user.id).maybeSingle();
  const { error: deleteError } = await admin.auth.admin.deleteUser(session.user.id);
  if (profile?.username !== username) throw new Error('Signed in, but the profile was not created');
  console.log('Username sign-in works on this project.');
  console.log(deleteError ? `Please delete the test account ${username} yourself.` : 'The temporary account was deleted.');
}

async function live() {
  const { url, admin } = await connect();
  // The key is handed over in memory. It prepares nothing in the app: the test
  // reads the server's position with it and deletes its own accounts.
  const { status } = spawnSync('npx', ['--no-install', 'playwright', 'test',
    '--config', 'playwright.live.config.ts', '--project', 'chromium', 'live.spec.ts'], {
    stdio: 'inherit', env: { ...process.env, SUPABASE_URL: url, SUPABASE_SECRET_KEY: admin.supabaseKey },
  });
  if (status !== 0) throw new Error('The check on the published site failed, see above.');
}

const commands = { key: createKey, provider: registerProvider, verify, live };
const command = commands[process.argv[2]];
if (!command) {
  console.error(`Usage: node scripts/setup-hosted.mjs ${Object.keys(commands).join('|')}`);
  process.exit(1);
}
try {
  await command();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
