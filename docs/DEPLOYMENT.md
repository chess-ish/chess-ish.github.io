# Deployment

The app is at **https://chess-ish.github.io**. GitHub Pages serves the files, Supabase is the backend.

## The app

Every push to `main` runs [deploy.yml](../.github/workflows/deploy.yml):

1. **build**: types, lint, unit tests, production build, and a search for secrets in the built files.
2. **backend**: starts a Supabase of its own and runs the database tests and the browser tests (Chromium and Android size).
3. **deploy**: publishes the build. Runs only if both jobs passed.

Pull requests run the first two and never publish. A failed run leaves the published site as it is.

**Settings in the GitHub repository**

| Place | Setting |
|---|---|
| Settings, Pages | Source: GitHub Actions |
| Settings, Secrets and variables, Actions, *Variables* | `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` |

Both values are public and visible in the page. No secret is stored in GitHub, and none is needed.

**To go back to an older version,** revert the commit and push.

## The backend

Database and functions are **not** deployed automatically, because that would need a secret with full access to the project in GitHub. After a change, do it yourself, before pushing app code that needs it:

```bash
npx supabase db push --remote
```

```bash
npx supabase functions deploy
```

First-time setup is described in [Supabase setup](SUPABASE.md).

## Checking the published site

Without an account:

```bash
npm run test:live
```

With accounts. It asks for the project URL and secret key (Settings, API keys), registers two temporary players, lets them become friends and play, and deletes them again:

```bash
node scripts/setup-hosted.mjs live
```

## Limits of the free plans

As documented by Supabase on 2026-12-20:

| What | Free plan |
|---|---|
| Inactivity | **The project is paused after about a week with little activity.** You get an email before. Restore it in the dashboard, within a year. |
| Players connected at the same time | 200 |
| Live messages | 100 per second, 2 million per month |
| Function calls (moves in online games, logins, saved bot games) | 500,000 per month |
| Database | 500 MB |
| Backups | Check your plan in the dashboard |

While the project is paused, local games, the bot and the tutorial still work. Accounts and online play do not.
