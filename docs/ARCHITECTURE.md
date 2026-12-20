# chess-ish: architecture

Status: approved with Phase 1. Game rules are in [RULES.md](RULES.md), the database in [supabase/migrations](../supabase/migrations), and setup in [SUPABASE.md](SUPABASE.md).

## 1. Overview

```
Browser (GitHub Pages, static)            Supabase
┌──────────────────────────────┐          ┌───────────────────────────────────┐
│ React UI                     │  HTTPS   │ Edge Functions (trusted)          │
│  ├─ game engine (preview)    ├─────────►│  identity: username + password    │
│  └─ bot (Web Worker)         │          │  game: same engine, validates     │
│                              │          │        and draws random outcomes  │
│ supabase-js                  │  reads   │ Postgres: RLS, transactions       │
│  ├─ session                  ├─────────►│                                   │
│  └─ private channels         │◄─────────┤ Realtime: server to client only   │
└──────────────────────────────┘ WebSocket└───────────────────────────────────┘
```

One TypeScript engine runs in the browser (highlighting moves, bot play) and in the Edge Function (the authority). Online, the browser only *requests* a move.

## 2. Technology

| Concern | Choice | Why |
|---|---|---|
| UI | React and Vite | Mature, and builds to static files |
| Language | TypeScript, strict | Shared types from engine to backend |
| Routing | React Router with hash URLs | GitHub Pages has no server rewrites, so `/#/game/id` survives a reload |
| UI state | Zustand | Small; keeps game sessions outside components |
| Styling | CSS Modules and design tokens | The spec rejects a component-library look |
| Pieces | Original inline SVG | Sharp at any size and themeable |
| Engine | Our own, no dependencies | See below |
| Tests | Vitest, fast-check, Playwright | Unit, property-based and browser tests |
| Backend | Supabase Postgres, Auth, Realtime, Edge Functions | Required by the spec |
| Packages | npm workspaces | npm is already installed |

**Why not extend chess.js or Stockfish?** Both assume fixed colours and castling from the e-file, and neither can represent a neutral piece. We use chess.js only in tests, as an independent check on standard positions.

### Repository layout

```
packages/engine/     rules only: no DOM, network, clock or hidden randomness
packages/bot/        search and evaluation, uses engine
apps/web/            React app: routes, features, components, services
supabase/            migrations, Edge Functions, database tests
docs/
```

Dependencies point one way: `web` uses `bot` and `engine`; Edge Functions use `engine`; `engine` uses nothing.

## 3. Game-state model

```ts
type Seat = 'A' | 'B';             // a person; never changes
type Color = 'white' | 'black';    // a piece's colour never changes; its owner does
type Square = number;              // 0 = a1 ... 63 = h8

interface Piece {
  readonly id: string;             // stable, e.g. "A-rook-1"; survives promotion
  readonly type: 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';
  readonly owner: Seat;
  readonly color: Color;
}

interface GameState {
  readonly schema: 1;
  readonly board: readonly (Piece | 'sentinel' | null)[];       // 64 squares
  readonly seats: { readonly white: Seat; readonly black: Seat };
  readonly turn: Seat;
  readonly ply: number;
  readonly castling: Record<Seat, { short: boolean; long: boolean }>;
  readonly enPassant: Square | null;
  readonly halfmoveClock: number;
  readonly sentinelActive: boolean;
  readonly disabled: { pieceId: string; movesLeft: 1 | 2 } | null;
  readonly captured: readonly Piece[];
  readonly repetition: Readonly<Record<string, number>>;
  readonly outcome: Outcome | null;
}

interface Move { from: Square; to: Square; promotion?: 'queen' | 'rook' | 'bishop' | 'knight' }
```

- **Seat and colour are separate.** Turns, clocks and results belong to seats, so an exchange of sides cannot mix up the players. Each piece has an owner (a seat) and a colour; the exchange changes owners and seats' colours, never piece colours or squares.
- **The exchange is atomic.** One pure function (`rotate` in `rotation.ts`) hands over pieces, colours and castling rights together and returns a complete new state.
- **Frozen pieces are not stored.** `frozenSquares(state)` calculates them, so they cannot go stale or differ between clients.
- **Colour is stored on pieces** although it follows from the owner. It makes the transformation real, and an invariant test checks both agree.

### Engine API

```ts
createGame(options: { sentinelSquare: Square }): GameState
legalMoves(state, from?): Move[]
explainIllegal(state, move): IllegalReason | null   // "frozen", "disabled", "exposes king"...
applyMove(state, move, random: RandomSource): { state: GameState; events: GameEvent[] }
recordMove(move, events): RecordedMove              // what must be stored to replay a move
replay(record: GameRecord): GameState               // uses recorded random outcomes
moveNotation(before, move, after): string           // "Nf3", "Sd5" for the Sentinel
resign / agreeDraw / timeOut / abandon              // endings that are not moves
validateState(value: unknown): GameState            // checks shape and invariants
```

`disableTarget(ply)` is the only place that decides which seat a disable event affects.

Randomness is always passed in: secure random numbers on the server, a fixed source in tests, recorded outcomes in replays. `GameEvent` (moved, captured, rotated, disabled, released, sentinel activated, check, ended) drives animation, sound, history and statistics.

## 4. Accounts without email

### The constraint

Supabase Auth has no username login. Its admin API refuses to create a user without an email or phone, and the spec rightly forbids fake addresses.

### Chosen design: our own identity provider

Supabase Auth supports custom OIDC providers with `email_optional`. This is built and tested on a local Supabase, and registered on the hosted project. An Edge Function acts as a small OIDC issuer:

1. The browser creates a random nonce and sends username, password and the nonce's hash to the `identity` function over HTTPS.
2. The function applies rate limits and checks the Argon2id hash in `private.accounts`.
3. It returns an ID token signed with ES256, valid for 60 seconds, with a random account id as subject and no email.
4. The browser passes the token and nonce to `supabase.auth.signInWithIdToken({ provider: 'custom:chess-ish', ... })`.
5. Supabase verifies the signature against our public keys and creates a normal session. On first sign-in, a database trigger creates the profile.

Result: real `auth.users` rows, standard refresh tokens, persistent sessions and logout, and working RLS and Realtime.

- The browser does step 4 itself, because Supabase limits sign-ins by IP. If the function did it, all players would share one address.
- Unknown usernames and wrong passwords give the same answer in similar time.
- Supabase's own email, phone and anonymous sign-up are switched off.
- The signing key is an Edge Function secret. It is never in the repository or the browser.

**Password reset.** Registration shows one-time recovery codes, stored hashed. A code allows a new password, and changing the password ends all other sessions. Supabase access tokens cannot be recalled, so a stolen one keeps working until it expires, at most one hour later. Without email, a user who loses both password and codes cannot recover the account; registration says so clearly.

**Adding email later.** `supabase.auth.updateUser({ email })` attaches a verified address to the same user. Email recovery then becomes a second way to authorise the existing reset. No account migration is needed. A backend test attaches and confirms an address this way.

**Fallback.** If hosted Supabase rejects the provider, the `identity` function can mint Supabase-compatible tokens with an imported signing key, which Supabase documents. We would then have to build refresh and logout ourselves.

**Local difference.** Supabase accepts only issuers with a public HTTPS address, so `scripts/setup-local.mjs` adds the provider directly to the local database and drops that one constraint there. Hosted projects use the normal API.

## 5. Online play

Only moves need the chess engine, so only moves go through the `game` Edge Function. Matchmaking, invitations, clocks, draws and resignations are database functions that players call directly. Each runs in one transaction.

### Making a move

1. The browser checks the move with its engine and shows it immediately, without guessing the random disable.
2. It calls the `game` function with the game id, the number of moves played (`ply`), the move and a unique `clientMoveId`.
3. The function verifies the user, loads the game, and runs `applyMove` with secure randomness.
4. It calls `commit_move`, which only the backend role can execute. In one transaction this locks the game row, checks ply, turn, status and clock, appends the move, updates the state, and applies result, rating and statistics if the game ended.
5. The same transaction broadcasts the new state on the private topic `game:<id>`.
6. Browsers ignore older versions. If a move is missing, they load the whole game again.

Two moves sent at once cannot both succeed, because the row is locked and the ply is checked. If an answer is lost, the browser sends the same `clientMoveId` again, and the move is not played twice. Realtime is only a fast notification; **the database is the truth**. Every 10 seconds (3 while the connection is poor) a heartbeat compares versions, so a lost message costs time, not correctness.

### Matchmaking and invitations

- While waiting, the browser calls `find_match` every 3 seconds. Calls run one at a time under a lock, so nobody is matched twice. Players not heard from for 15 seconds leave the queue.
- The accepted rating gap starts at 100, grows by 10 per second, and is unlimited after a minute.
- Elo ratings change only in random games: by up to 40 points in a player's first 30 rated games, then by up to 20.
- A player has at most one random game at a time. `find_match` leads back to it.
- Invitations go to an exact username, stay open for 10 minutes and lead to unrated games.

### Clocks, disconnects and reconnection

- Each player has 10 minutes plus 5 seconds per move. Clocks belong to seats and use database time, never browser time.
- The opponent sees "not connected" after about 25 seconds and may claim the win after 90. Phase 1 planned 60, but browsers slow hidden tabs to about one request a minute, so 60 could punish players who are still there.
- A scheduled job runs every minute and ends games whose time ran out with nobody present.
- A game that ends before both players have moved is called off and counts for nothing.
- Opening the game page loads the full state, so reconnecting needs no special path.

## 6. Bot

The bot runs in a Web Worker and searches with alpha-beta, iterative deepening and a transposition table, using the same engine rules.

- **Its own board.** `position.ts` changes one position in place, because the engine's immutable states are too slow for a search. Tests compare its moves, results and repetitions with the engine's, and the engine still judges every move that is played.
- It understands Sentinel moves, freezing, disabled pieces and upcoming events.
- It receives only public state. Before a future random disable, it adds the average cost over all pieces that could be chosen, so it cannot know the outcome early.
- The bot's position stores pieces by colour and tracks which seat plays White. At an exchange the same colour moves again; the search keeps alternating players, and just before an exchange it counts the material on the board for the opponent, who is about to receive it. It never tries a null move there, and it refuses check before an exchange unless it mates, as the engine does.
- **Draws.** The bot counts a draw as half a pawn worse than equality. Without this, careful bots repeat moves with the Sentinel in most games.

| Level | Looks ahead | Positions at most | Judges | Random error |
|---|---|---|---|---|
| Easy | 1 move, then captures | 50,000 | material and placement | about 1 pawn |
| Medium | 2 moves, then captures | 100,000 | everything | about half a pawn |
| Hard | 3 moves, then captures | 40,000 | everything | none |
| Expert | as far as the limit allows, usually 5 to 9 moves | 500,000 | everything | none |

Limits count positions, so a level is equally strong on every device. Only a device that needs more than five seconds answers earlier, with the best move found so far.

A finished game first goes into a waiting list in the browser, so a lost connection or a new game does not lose it. It is sent again when the bot page is next opened. The `bot-game` function, separate from online play, replays the game and works out the result itself before recording statistics. It saves at most 100 games per player and day. This cannot prove that a person chose the moves or that the random outcomes were honest. Bot results therefore never affect rating and are shown separately.

### Friends

- Two players become friends when one accepts the other's request, or when both ask each other. Requests between the same two players are handled one after the other, so crossing requests make one friendship.
- After a refusal, the same player can ask again only after a day.
- **Online status.** Every open page reports about every 45 seconds. A player counts as online for 100 seconds after a report, because browsers slow hidden pages to about one report a minute. Logging out ends it at once. Only friends can see it.
- Changes arrive through the same private message as invitations. The friends page also asks every 30 seconds, because a status that runs out causes no message.

### Statistics, history and tutorial

- `player_stats` is updated in the same transaction that ends a game. Profiles only read it, and the app adds up the modes. Every signed-in player can see every profile; past games are shown only to their players.
- History pages start after the last game already shown, so a game that ends meanwhile never shifts or hides another.
- A past game is replayed by the engine from its moves and recorded random outcomes. Online games do not store the Sentinel's starting square; the app works it out from the first Sentinel move or the final position.
- Tutorial lessons are positions and moves on the real engine, with one fixed random source. Finished lessons are remembered on the device.

## 7. Security

| Threat | Protection |
|---|---|
| Illegal or out-of-turn move | Server engine and turn check; browsers have no write access to games |
| Forged realtime message | Private channels, with no policy that lets browsers send |
| Predicting or choosing a random event | Secure randomness on the server, revealed only after the move commits |
| Reading other people's data | RLS on every table; games visible to their players, activity to friends |
| Changing own rating or statistics | Column-level grants; only server transactions write them |
| Password guessing | Argon2id. Per 15 minutes: 10 attempts per hashed IP, 50 per username |
| Leaked secrets | Secrets exist only in Supabase and GitHub settings; CI scans the built files |
| Script injection | React escaping, strict username format, Content Security Policy in the built page (`vite.config.ts`): scripts only from its own address, connections only to its own backend |
| A new table or function left open by accident | `supabase/tests/privileges.sql` lists every right of browsers; a test compares it with a fixed list |

`.env.example` contains only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Both are public by design; RLS provides the protection.

### Database functions

| Function | Caller | Phase |
|---|---|---|
| profile-creation trigger, `identity_*`, `consume_rate_limit` | backend | 4, done |
| `commit_move` | backend | 5, done |
| `get_game`, `game_heartbeat`, `resign_game`, `offer_draw`, `decline_draw`, `claim_abandoned` | signed-in player | 5, done |
| `find_match`, `leave_queue`, `get_lobby`, `send_invitation`, `respond_invitation`, `cancel_invitation` | signed-in player | 5, done |
| `send_friend_request`, `respond_friend_request`, `cancel_friend_request`, `remove_friend`, `get_friends`, `search_users` | signed-in player | 7, done |
| `report_online`, `report_offline` | signed-in player | 7, done |
| `get_profile`, `get_history` | signed-in player | 8, done |

## 8. Interface

**Look:** a games table. Deep green cloth, a brown and cream board as the brightest thing on it, ivory for the main action, and the Sentinel's blue-green for links and focus. There is one theme. All colours are variables in `apps/web/src/styles/global.css`.

**Type:** Young Serif for headings, Hanken Grotesk for text. Both use the SIL Open Font License and are served with the app, so no font service learns about visitors.

**Figures:** `game/board/figures.ts` holds the outlines, drawn for this project. The turned pieces are computed from half a profile and share one foot. The Sentinel stands on the same foot and has a diamond head with an eye, which is closed while it sleeps.

**Rules for every screen**

- On wide screens the board sits beside a panel with players, clocks, status and history. On phones the board takes the full width with the panel below.
- The player always sees countdowns: moves until the sides swap, moves until a disable, and turns left on a disabled piece.
- Frozen, disabled and check states differ in shape or icon as well as colour.
- Trying to move a blocked piece explains why.
- Every square is reachable by keyboard, and moves are announced to screen readers.

**States on the board**

| State | Shown as |
|---|---|
| Frozen | Ice, cold colours, a snowflake, and a dotted line from the Sentinel |
| Disabled | The piece lies on its side, with the number of moves left |
| Check | Red glow under the king |
| Lost | The king of the player who lost falls over |

**The turn:** the page shows the new position at once. `turnBoard.ts` then animates from its upside-down image, which is the old position, so the state of the game never waits for an animation. `change.ts` compares two positions and decides whether a turn is animated. Clicks are ignored until the board has stopped. The board turns only when the view changes sides: with "Keep my pieces at the bottom", on by default, at every exchange of sides. Switched off, the board never turns and only the owners change.

**Sound:** `game/sound.ts` computes all sounds with Web Audio. `cuesFor` chooses them from the events of a move.

**Less motion:** all animation stops for people who ask their system for it. Nothing is said by motion or sound alone.

## 9. Sources

- [Custom OAuth/OIDC providers](https://supabase.com/docs/guides/auth/custom-oauth-providers)
- [Supabase Auth source, ID-token grant](https://github.com/supabase/auth/blob/master/internal/api/token_oidc.go)
- [JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys)
- [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization) and [broadcast](https://supabase.com/docs/guides/realtime/broadcast)
- [Edge Function limits](https://supabase.com/docs/guides/functions/limits)
