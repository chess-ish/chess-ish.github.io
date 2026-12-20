# chess-ish

**Play it: https://chess-ish.github.io**

Chess, except you swap armies with your opponent every five moves, a random piece drops out every ten, and a neutral Sentinel freezes whatever it sees.

## Run it

Needs Node 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173. Accounts need a Supabase backend: see [Supabase setup](docs/SUPABASE.md). Without one, local play and the bot still work.

| Command | Purpose |
|---|---|
| `npm test` | Engine, bot and app tests |
| `npm run selfplay -w @chess-ish/bot -- hard expert 100` | Plays two bot levels against each other |
| `npm run test:backend` | Account and database tests, needs `npm run backend:start` |
| `npm run test:e2e` | Plays the built app in Chromium, Firefox and WebKit. Needs `npm run backend:start`, and once `npx playwright install` |
| `npm run test:live` | Checks the published site, without an account |
| `npm run typecheck` | Type checking |
| `npm run lint` | Lint |
| `npm run build` | Production build in `apps/web/dist` |

## Documents

[Rules](docs/RULES.md) · [Architecture](docs/ARCHITECTURE.md) · [Plan](docs/PLAN.md) · [Supabase setup](docs/SUPABASE.md) · [Deployment](docs/DEPLOYMENT.md) · [Audit log](AUDIT.md)
