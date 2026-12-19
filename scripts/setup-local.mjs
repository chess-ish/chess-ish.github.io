/**
 * Prepares local development: creates a signing key for the identity function
 * and points the app at the local Supabase. Run `npm run backend:start`, which
 * calls this. Both files are ignored by git and contain local values only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { newSigningKey } from './signing-key.mjs';

const SECRETS = 'supabase/functions/.env';
const APP = 'apps/web/.env.local';

if (process.argv[2] === 'keys') {
  if (!existsSync(SECRETS)) {
    writeFileSync(SECRETS, `IDENTITY_SIGNING_KEY='${JSON.stringify(newSigningKey())}'\n`, { mode: 0o600 });
    console.log(`Created ${SECRETS}`);
  }
} else {
  addLocalProvider();
  const output = execFileSync('npx', ['--no-install', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  const status = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
  const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
  writeFileSync(APP, `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=${key}\n`);
  console.log(`Wrote ${APP} for ${status.API_URL}`);
}

/**
 * Supabase Auth accepts only issuers with a public HTTPS address, both in its API
 * and in a table constraint. A local stack has none, so this database, and only
 * this one, drops the constraint. Hosted projects use scripts/setup-hosted.mjs.
 */
function addLocalProvider() {
  const sql = `
    alter table auth.custom_oauth_providers drop constraint if exists custom_oauth_providers_oidc_issuer_https;
    insert into auth.custom_oauth_providers
      (id, provider_type, identifier, name, client_id, client_secret, issuer, scopes, enabled, email_optional)
    select gen_random_uuid(), 'oidc', 'custom:chess-ish', 'chess-ish', 'chess-ish-web', 'unused-locally',
      'http://kong:8000/functions/v1/identity', '{openid}', true, true
    where not exists (select 1 from auth.custom_oauth_providers where identifier = 'custom:chess-ish');`;
  execFileSync('docker', [
    'exec', '-i', '-e', 'PGPASSWORD=postgres', 'supabase_db_chess-ish',
    'psql', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', 'postgres',
  ], { input: sql, stdio: ['pipe', 'inherit', 'inherit'] });
  console.log('Registered the local identity provider');
}
