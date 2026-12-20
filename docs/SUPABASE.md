# Supabase setup

## Local development

Needs Docker Desktop, and Deno for the tests.

```bash
npm run backend:start
```

This starts Supabase, creates a local signing key and writes `apps/web/.env.local`. Restart `npm run dev` afterwards if it was already running.

| Command | Purpose |
|---|---|
| `npm run test:backend` | Tests accounts, access rules, multiplayer and bot-game saving against the local stack |
| `npm run backend:reset` | Recreates the local database from the migrations. **Deletes local accounts.** |
| `npm run backend:stop` | Stops Supabase. Stop and start it after adding a function, which it otherwise does not find. |

## Hosted project

You enter every secret yourself. Never paste one into a chat, an issue or a commit.

**Status on 2026-12-20:** steps 1 to 8 are done for the project `kwqilqqtxrwvkhoqflyc`. All six migrations are applied and all three functions are deployed.

**1. Create a project** at [supabase.com](https://supabase.com/dashboard) and note its project ref (the first part of its URL).

**2. Connect this folder.** Both commands ask for your own login or database password.

```bash
npx supabase login
```

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
```

**3. Create the tables and access rules.** Without `--remote`, this command changes the local database instead.

```bash
npx supabase db push --remote
```

**4. Create the signing key and store it as a function secret.** Keep a copy of the file in your password manager, then delete it.

```bash
node scripts/setup-hosted.mjs key
```

```bash
npx supabase secrets set --env-file supabase/functions/.env.hosted
```

**5. Deploy the functions.**

```bash
npx supabase functions deploy identity
```

```bash
npx supabase functions deploy game
```

```bash
npx supabase functions deploy bot-game
```

**6. Register the provider.** Asks for the project URL and secret key (Settings, API keys).

```bash
node scripts/setup-hosted.mjs provider
```

**7. Change these settings in the dashboard:**

- Authentication, Sign In / Providers: turn **Email** off, and keep **Anonymous sign-ins** off. Keep "Allow new users to sign up" on, because our provider needs it.
- Realtime settings: turn **Allow public access** off.

**8. Prove that it works.** Creates one temporary account and deletes it again.

```bash
node scripts/setup-hosted.mjs verify
```

**9. Point the app at the project.** The published site takes both values from GitHub, see [Deployment](DEPLOYMENT.md). To use the hosted project during development, copy `.env.example` to `apps/web/.env.local` and fill in the URL and the *publishable* key. Both are public. `npm run backend:start` writes the local values back into this file.

## If the signing key leaks

Anyone holding it can sign in as any player. Delete `supabase/functions/.env.hosted`, then repeat step 4 and log everyone out by revoking sessions in the dashboard. Passwords are not exposed by such a leak.
