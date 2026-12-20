# chess-ish: audit log

## Status

| Phase | Status |
|---|---|
| 1. Architecture and planning | Approved 2026-12-19 |
| 2. Chess engine | Approved 2026-12-19, subject to the disable correction, which is done and verified |
| 3. Frontend foundation | Approved 2026-12-19 |
| 4. Accounts and database | Approved 2026-12-19 |
| 5. Multiplayer | Approved 2026-12-19. Hosted play proven in Phase 11. |
| Hosted Supabase | Deployed, including bot-game saving. Sign-in proven, as reported by the project owner. |
| 6. Bot | Approved 2026-12-19 |
| 7. Friends | Approved |
| 8. Tutorial and statistics | Approved 2026-12-20 |
| 9. Graphics and visual polish | Approved 2026-12-20 |
| 10. Testing and quality assurance | Approved 2026-12-20 |
| 11. Deployment | Approved 2026-12-20 |
| Exchange of armies (after Phase 11) | Published 2026-12-20 with the owner's approval. Live check with accounts passed |

---

## Phase 1: Architecture and planning (2026-12-19)

### Completed

| Spec item | Where |
|---|---|
| Inspect the environment | Below |
| Technology stack and architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Database schema | `docs/schema.sql`, replaced in Phase 4 by `supabase/migrations` |
| Game-state model | ARCHITECTURE.md section 3 |
| Special chess rules | [docs/RULES.md](docs/RULES.md) |
| Technical risks and development plan | [docs/PLAN.md](docs/PLAN.md) |

No application code has been written.

### Environment

- The folder held only `prompt.txt` and is not a git repository.
- Available: macOS on Apple silicon, Node 24.13, npm 11.6, Deno 2.7, git 2.54, GitHub CLI (signed in).
- Docker is installed, but its engine did not report a version, so it is probably not running.
- The Supabase CLI is not installed. It can be a project dependency in Phase 4.

### Checks performed

These used throwaway scripts outside the project. They test the design, not an implementation.

| Check | Result |
|---|---|
| Rotation keeps legal moves, check, checkmate and stalemate the same | 57,467 random positions, 0 mismatches. Standard pieces only, castling excluded. |
| Alternative rotation reading, where players swap armies | Leaves a king open to capture at 1,147 of 35,739 rotations (3.2%) |
| Draft schema applies to Postgres | Passed, in an in-memory Postgres with stand-ins for Supabase's own schemas |
| Draft access rules and constraints | 21 of 21 passed, including outsiders, forged moves and rating changes |
| Username accounts without email | Confirmed by reading Supabase Auth source. **Not yet run against a real project.** |

### Decisions approved with this phase

1. **Rotation is strategically neutral.** Following the spec literally, each player keeps the same pieces, which change colour and side (RULES.md 3.3).
2. **Camera stays fixed by default**, with a setting to follow the player (3.4).
3. **Frozen and disabled pieces still give check** (5.3).
4. **A random disable never ends the game by itself** (section 4). Extended in Phase 2 to cover the opponent's next move.
5. **The Sentinel may not uncover a check on either king** (5.1).
6. **Only king against king is an automatic material draw** (section 6).
7. **Online games use a clock**, 10 minutes plus 5 seconds per move. This is an addition to the spec.
8. **Accounts use our own identity provider and recovery codes.** Losing both password and codes means losing the account until email support exists.

### Known issues and limits

- The sign-in design must be proven on a real Supabase project at the start of Phase 4. A fallback is documented.
- Bot games run in the browser, so their results cannot be fully trusted. They never affect rating.
- The Sentinel's effect on endgame balance is unknown until bot self-play.
- The schema is a draft. Its transactional functions are listed in ARCHITECTURE.md section 7 but not written.

### Technical debt

None in code. (`docs/schema.sql` was removed in Phase 4.)

---

## Phase 2: Chess engine (2026-12-19)

### Completed

| Spec item | Where in `packages/engine/src` |
|---|---|
| Standard chess rules | `moves.ts`, `position.ts`, `game.ts` |
| Board rotation and colour exchange | `rotation.ts` |
| Temporary disabling | `game.ts` |
| Sentinel, freezing and king interactions | `position.ts`, `moves.ts` |
| Game-state validation | `validate.ts` |
| Replay and notation, needed by later phases | `replay.ts`, `notation.ts` |
| Automated tests | `packages/engine/test` |

The folder is now a git repository with an npm workspace. Nothing has been committed.

### Test results

127 of 127 tests pass, strict type checking passes, and line coverage is 99.8%.

| Check | Result |
|---|---|
| Published move counts, six standard positions | Match exactly, up to 197,281 sequences |
| The same counts on rotated boards and with a rotation part-way | Match exactly, castling and en passant included |
| Comparison with chess.js in 60 random games | Same legal moves and checks at every position |
| Comparison with a second implementation of our rules, 220 random games | Same legal moves at all 42,534 positions |
| Special cases reached in those games | 1,143 checks, 12,470 frozen kings, 6,731 positions with a disabled piece, 654 castling moves and 27 en passant captures available |
| Every stored game replayed from its record | Identical final state |
| Rule bugs planted on purpose | All 23 caught: 18 before the correction, 5 aimed at the corrected rule |
| Runs under Deno, the Edge Function runtime | Yes |
| Speed | About 0.04 ms to list moves and play one; 2.2 ms at worst, when seat B's disable is decided |

The planted-bug, Deno and speed checks used throwaway scripts and are not part of the test suite.

### Correction after review: alternating disable

**Problem.** "The player whose turn it is" after 10, 20, 30, ... moves is always the player who started as White, so only that player ever lost a piece.

**Change.** The event now affects seat A after moves 10, 30, 50, ... and seat B after moves 20, 40, 60, ...

**Related change.** After move 20, seat A moves before B does. A could have forced a checkmate or stalemate that worked only because of the random event, so pieces that would allow this are no longer eligible.

**Verification.**

- New tests cover the alternation, the timing for seat B, and the mate and stalemate protection.
- In random games the two players had a disabled piece at 3,445 and 3,286 positions.
- All 118 checkmates and 11 stalemates in those games would also have happened without the disable.
- Stored games with a disabled piece of the wrong player are rejected.

**Remaining difference.** Seat A's piece is disabled when A is to move. Seat B's is disabled while A makes one move first, so A can react to it, for example by attacking something that piece defended. Bot self-play in Phase 6 can show whether this matters.

### Known issues and limits

- The two implementations compared in testing were written by the same author from the same document. They catch coding errors, not a misreading of the rules.
- `validateState` confirms that a state is consistent, not that it can be reached by legal play. Only a replay proves that.
- The engine favours clarity over speed. The bot may need a faster internal search in Phase 6.

### Technical debt

- No linter was set up in this phase. Added in Phase 3.

---

## Phase 3: Frontend foundation (2026-12-19)

### Completed

| Spec item | Where in `apps/web/src` |
|---|---|
| Application setup | Vite, React, strict TypeScript, oxlint, `.env.example` |
| Routing | `app/routes.tsx`: menu, local game, settings, not-found and error pages |
| Component architecture | `game/` is shared by all modes, `features/` holds pages. `game/session.ts` defines what any game mode must provide. |
| Basic game layout | `game/GameView.tsx`, `game/board/`, `game/panels/` |
| Connection to the engine | `features/local-game/localGameStore.ts` |

Playable now: a complete two-player game on one device, with rotation, disabling, the Sentinel, promotion, draws and resignation. Games and settings are saved in the browser.

- Pieces move by click, drag or keyboard. Refused moves are explained.
- The menu lists only modes that work. Later phases add theirs.
- Settings: keep my pieces at the bottom, show legal moves, show coordinates.

### Test results

| Check | Result |
|---|---|
| Automated tests | 149 of 149 pass: 127 engine, 22 web |
| Type checking, lint, production build | Pass |
| Download size | 112 kB of JavaScript, compressed |
| Played in a real browser | Click, drag, rotation, disable, freezing and resuming after a reload all worked, with no console errors |
| Layout | Checked at 375 x 812, 768 x 1024 and 1280 x 800, with no sideways scrolling on the phone size |

### Bug found and fixed

After dragging a piece, the next key press on the board could be ignored. Fixed, with a test.

### Known issues and limits

- Checked in the built-in Chromium browser only. Safari, Firefox and real phones are still to be tested (Phase 10).
- Touching the board drags pieces, so on a phone the page scrolls only from outside the board.
- A damaged saved game is dropped without a message.
- The figures and the visual style are a first version. Phase 9 is dedicated to them.
- The production build was not opened in a browser. Its files use relative addresses, as GitHub Pages needs.

### Technical debt

- Browser checks were done by hand. Automated end-to-end tests are planned for Phase 10.

### Remaining work

See the latest phase.

---

## Phase 4: Accounts and database (2026-12-19)

### Completed

| Spec item | Where |
|---|---|
| Username and password registration, no email | `supabase/functions/identity`, `apps/web/src/features/account` |
| Login, logout, persistent sessions | Same. Logout works for one device or all. |
| Profile management | Account page: figure, password, recovery codes |
| Password reset | Eight one-time recovery codes, shown at registration |
| Supabase configuration | `supabase/config.jsonc`, `scripts/`, [docs/SUPABASE.md](docs/SUPABASE.md) |
| Database security | `supabase/migrations`, tested in `supabase/tests` |
| Prepared for optional email | A test attaches and confirms an address without changing the login. The app has no screen for it yet. |

### Test results

| Check | Result |
|---|---|
| Engine and app tests | 157 of 157 pass: 127 engine, 30 web |
| Backend tests on a real local Supabase | 43 of 43 pass, also on a freshly created database |
| Security bugs planted on purpose | All 11 caught |
| Type checking, lint, production build | Pass |
| Secrets in the built files | None found in a text search |
| Login time, wrong password against unknown username | 28.5 ms and 28.4 ms (median of 40 each), so no measurable hint about who has an account |
| Full account flow in the built-in browser | Register, reload, log out, wrong password, log in, recover, new codes: all worked. Screens checked at phone and desktop sizes. |

The planted bugs and the timing check used throwaway scripts and are not part of the test suite.

### Found and fixed

The "Continue" button under the recovery codes looked clickable while it was disabled.

### Known issues and limits

- **Not tried on a hosted Supabase project.** The local database needed one constraint removed, because Supabase accepts only issuers with a public HTTPS address. Hosted projects have such an address, but only `setup-hosted.mjs verify` can confirm that sign-in works there. `setup-hosted.mjs` itself has not been run against a project.
- **Rate limits depend on the visitor's address as reported by Supabase.** If the hosted gateway passes on an address the visitor can fake, the limit per address can be avoided and only the limit per username remains. Check this on the hosted project.
- Someone who keeps guessing from many addresses can use up a username's limit and block its owner from logging in while the guessing lasts, in windows of 15 minutes.
- After a password change or "log out everywhere", an access token that is already stolen works until it expires, at most one hour.
- Registration does reveal whether a username is taken. This cannot be avoided with unique names.
- Leaving the page before saving the recovery codes loses them. New ones can be made on the account page while the password is known.
- Usernames cannot be changed, and accounts cannot be deleted from the app. The spec asks for neither.
- The app download grew from 112 to 172 kB compressed, mainly from the Supabase library.

### Technical debt

- The backend tests need Docker, so `npm test` does not include them.

### Remaining work

See the latest phase.

---

## Phase 5: Multiplayer (2026-12-19)

### Completed

| Spec item | Where |
|---|---|
| Matchmaking by rating, with status and cancelling | `find_match` and `leave_queue` in `supabase/migrations/20261219210000_multiplayer.sql`, `apps/web/src/features/online` |
| Game invitations | Same. Invite by exact username; Phase 7 adds the friends list. |
| Real-time synchronization | `apps/web/src/features/online/onlineGame.ts`, private Realtime topics |
| Disconnects and reconnection | Heartbeats, automatic resending, clocks, claiming a win, a cleanup job every minute |
| Secure move checking | `supabase/functions/game` runs the engine; `commit_move` checks again while saving |

Also included: draw offers, resignation, ratings, and counting of results for the statistics page in Phase 8.

### Test results

| Check | Result |
|---|---|
| Engine and app tests | 171 of 171 pass: 127 engine, 44 web |
| Backend tests on a real local Supabase | 68 of 68 pass on a freshly created database, 25 of them for multiplayer |
| Multiplayer bugs planted on purpose | All 13 caught, each by the intended test |
| Type checking, lint, production build | Pass |
| Two browser sessions | Matchmaking and an invitation, ten moves with two board turns and a disable, reload, draw offer, resignation and rating change |
| Server outage during a move | The move was kept, sent again and played once; both screens recovered |
| Layout | Game page checked at 375 x 812, 1280 x 800 and the pane's own size |

The planted bugs used throwaway scripts and are not part of the test suite.

### Found and fixed

- A long name with a rating change and many captured pieces made the board wider than a phone screen.
- If refreshing the profile failed after a game, the player lost the result screen.

### Changed from the approved design

- A win by absence can be claimed after 90 seconds instead of 60, because browsers slow hidden tabs to about one request a minute.
- Moves are matched by the number of moves played, not by the version. Otherwise a draw offer arriving at the same moment would reject a valid move.
- The helpers shared by both Edge Functions moved to `supabase/functions/_shared`, and the secure random source moved from the app into the engine package.

### Known issues and limits

- **Not played on a hosted Supabase project.** The `game` function is deployed there; see the next section.
- Both browser sessions ran on one computer in the built-in browser. Real networks, phones and other browsers are untested, and so is the delay of a move on a hosted server.
- The time a move needs to reach the server counts against the player.
- "Not connected" and claiming a win are tested on the server, but were not watched in the browser.
- A player can call off a random game before both have moved, with no penalty, and so avoid an opponent.
- Two people could still trade wins on purpose to raise a rating.
- If someone closes the page while waiting, they can still be matched for up to 15 seconds. The opponent can call that game off at once.

### Technical debt

- The starting position exists twice, in the engine and in the database. A test compares them.

### Remaining work

The rest of the hosted setup, then Phases 6 to 11. Phase 6 (bot) starts only after explicit approval.

---

## Hosted Supabase setup (2026-12-19)

Project `kwqilqqtxrwvkhoqflyc`, region eu-west-1. It was empty before.

### Done

- All three migrations applied, the signing key stored as a function secret, and both functions deployed.

### Checked

| Check | Result |
|---|---|
| Issuer address | Public HTTPS, and equal to the address Supabase will look up |
| Published key | Contains the public half only |
| Seven tables and four functions called without an account | All refused |
| Access rules | On for every table; visitors can run none of our functions |
| Faking the visitor's address to avoid the guessing limit | Does not work: refused after five attempts. Settles a Phase 4 question. |
| Cleanup job | Runs every minute |
| Answer time | 0.9 s for a login and 1.1 s for a game request on first use, 0.1 s for a second game request. Single measurements. |

### Corrected

The guide said `supabase db push`. This version of the tool then changes the local database, so the guide now says `--remote`.

### Done since by the project owner

- Provider registered and `setup-hosted.mjs verify` succeeded. **Reported by the owner**, not seen by me.
- Email sign-in is off. Checked from outside during Phase 6, together with anonymous sign-in.
- Public Realtime access turned off, as reported by the owner.
- `supabase/functions/.env.hosted` deleted. Checked.

### Added after Phase 6

The bot-game migration is applied and the `bot-game` function deployed. Checked from outside: it refuses callers without an account, and players cannot call the saving function directly. A complete game saved by a real player on the hosted project has not been seen yet.

---

## Phase 6: Bot (2026-12-19)

### Completed

| Spec item | Where |
|---|---|
| Computer opponent with a suitable search | `packages/bot`: alpha-beta search on its own fast board |
| Easy, Medium, Hard, Expert | `packages/bot/src/choose.ts`, table in ARCHITECTURE.md section 6 |
| Understands the Sentinel, freezing and disabled pieces | `position.ts`, `search.ts`, `evaluate.ts` and their tests |
| No hidden information | The bot is sent the position only, and averages over future random events |
| Playing it | `apps/web/src/features/bot-game`: level, side, resume after reload, resign, retry after a crash |
| Saving results | `bot-game` Edge Function and migration `20261219220000_bot_games.sql` |

### Test results

Final run: type checks, lint and build pass. **Engine 127 of 127, bot 21 of 21, web 56 of 56, backend 74 of 74** (local stack). The bot is a separate 22 kB file, loaded only when it is needed.

**Self-play.** The engine judged every move and found none illegal.

| Match, final settings | Games | Stronger level won | Drawn | Lost | Score |
|---|---|---|---|---|---|
| Medium against Easy | 1,000 | 950 | 40 | 10 | 97.0% |
| Hard against Medium | 1,000 | 818 | 168 | 14 | 90.2% |
| Expert against Hard | 100 | 76 | 23 | 1 | 87.5% |

**Thinking time** on the development computer, final settings, over 40 moves each: Expert 0.74 s on average and 0.87 s at most (0.59 s and 0.65 s in an earlier run), Hard 0.01 s, Medium and Easy less.

**Browser, with the real worker and local server:** a game against Expert to checkmate (the bot mated a king frozen by the Sentinel), a reload while it was thinking, playing as Black at 375x812 without overflow, and a save that failed and was then sent by "Try again" and, in another game, after a reload. The page never stalled for more than 21 ms.

**Planted faults.** Server 10 of 10 and web 9 of 10 caught. The missing check, a resignation surviving a reload, was added. Bot 11 of 12 caught. The last one only made the search ignore some remembered results, which costs time but gives no wrong move. A test that announced mates arrive exactly on time was added, and it catches wrong distances. Unmodified controls passed.

### Finding: careful players can force many draws

Either player may move the Sentinel instead of a piece, and the other may move it back. Three repetitions end the game. Between two equally strong Hard bots (depth 5):

| How much the bots dislike a draw | Drawn | By repetition |
|---|---|---|
| Not at all | 92.7% of 300 | 92.3% |
| A quarter pawn | 74.3% of 300 | 69.7% |
| Half a pawn (chosen) | 69.0% of 300 | 63.3% |
| One pawn | 60.0% of 300 | 43.7% |

- The chosen setting costs the bot little: 47.5% over 400 games against the same bot without it.
- Uneven players rarely draw: 4% between Easy and Medium.
- This shows how these bots play, not how people will. Strong players who want a draw could probably get one often.
- **No rule was changed.** Possible changes, for the owner to decide: forbid moving the Sentinel straight back to the square it just left, or forbid moving it twice in a row.

**Seat A's advantage.** In those runs and the 400-game one, seat A won 248 of 422 decisive games (59%). Seat A moves first, and seat B's disable can be anticipated by one move. These runs cannot separate the two causes. Between different levels the seats were nearly equal.

### Found and fixed

- The search assumed that a repetition takes four moves. Two Sentinel moves are enough.
- Two of my own test positions had "free" pieces that were traps: the opponent freezes the taker with the Sentinel and captures it. The bot saw this and I had not. Both are now tests.

### Known issues and limits

- The bot runs in the browser, so a determined player can invent bot results. They never affect the rating.
- Strength is measured only between bots. How the levels feel to people is unknown, and Expert is not comparable to a Stockfish level.
- Phones, Safari and Firefox were not tested. A slow phone may reach the five-second limit on Expert.
- Bot statistics are saved but not shown yet. That is part of Phase 8.

### Technical debt

- The bot repeats the movement rules for speed. The comparison tests must keep running whenever a rule changes.

### Remaining work

Phases 7 to 11. Phase 7 (friends) was approved together with Phase 6.

---

## Phase 7: Friends and social features (2026-12-19)

### Completed

| Spec item | Where |
|---|---|
| Friend requests: send, accept, decline, cancel | `supabase/migrations/20261219230000_friends.sql`, `apps/web/src/features/friends` |
| Friends list, removing friends | Same |
| Username search | By the first letters, ten results at most |
| Online status | Visible to friends only |
| Game invitations from the friends list | Uses the invitations from Phase 5: invite, cancel, accept, decline, pending invitations |
| Menu and header | "Play with friends", "Friends" with the number of open requests |

### Test results

Final run: type checks, lint and build pass. **Engine 127 of 127, bot 21 of 21, web 67 of 67, backend 88 of 88** (local stack).

**Browser, two players with separate logins:** search, request, notice in the header, accept, invitation, both taken into the game, a friend shown as offline right after logging out, and removing a friend. At 375x812 nothing overflows.

**Planted faults:** app 7 of 9 and server 13 of 14 caught at first. The three missing checks were added and catch theirs now: removing one friend must keep the others, messages about friends, and late answers for another account. Unmodified controls passed.

### Found and fixed

- A long username pushed the other header links out of view on phones. Only the username shrinks now.

### Known issues and limits

- **Hosted project:** the friends migration was applied on 2026-12-20 after approval. Its functions can be called by signed-in players only. Friends have not been tried there with real accounts.
- After closing the page without logging out, a player is shown as online for up to 100 seconds.
- Every signed-in player can find every username. There is no blocking of players. A refused player can ask again after a day, and anyone can still send game invitations by username.
- Phones, Safari and Firefox were not tested.

### Remaining work

Phases 8 to 11.

---

## Phase 8: Tutorial and statistics (2026-12-20)

### Completed

| Spec item | Where |
|---|---|
| Interactive tutorial, six lessons | `apps/web/src/features/tutorial` |
| Game history with replay | `supabase/migrations/20261220000000_history.sql`, `apps/web/src/features/profile` |
| Player statistics: all twelve values of section 9 | Same |
| Profile pages, own and of other players | Same |
| Menu entries "Tutorial" and "Statistics" | `apps/web/src/features/menu/MenuPage.tsx` |

The lessons cover the six topics of section 5 on the real engine. The learner makes the moves; wrong moves are explained and not played. "Show me" plays the solution, steps can be skipped or repeated, and finished lessons are marked.

### Test results

Final run: type checks, lint and build pass. **Engine 127 of 127, bot 21 of 21, web 118 of 118, backend 93 of 93** (local stack, database rebuilt from the migrations).

- Every exercise is solved on the engine, and every planned answer of the opponent is legal after every accepted move.
- Online games rebuilt from their stored moves match the original position after every move, in 144 generated games.
- The statistics on a profile match the games in the history.

**Browser:** one game against the bot was played, saved, counted, listed and replayed. Its Sentinel moves and disabled piece matched the move list. The profile, replay and a lesson do not overflow at 375x812.

**Planted faults:** app 14 of 16 and server 9 of 9 caught at first. One missing check was added. The other fault was in fallback code, which was replaced by an opponent answer that is always legal, with a test for it. Unmodified controls passed.

### Known issues and limits

- **Hosted project:** the history migration was applied on 2026-12-20 after approval. Its functions can be called by signed-in players only. Statistics have not been tried there with real accounts.
- Two-player games on one device are not counted or listed. They have no account behind them.
- Finished lessons are remembered on the device, not in the account.
- Every signed-in player can see the statistics of every other player, but not their games.
- Watching an online game again was tested with generated games, not in the browser.
- The average duration counts all the time between the start and the end of a game.
- Phones, Safari and Firefox were not tested.

### Remaining work

Phases 9 to 11.

---

## Phase 9: Graphics and visual polish (2026-12-20)

### Completed

| Spec item | Where |
|---|---|
| Visual identity: colours, type, icon | `apps/web/src/styles`, `apps/web/public/icon.svg` |
| Original figurines and Sentinel | `apps/web/src/game/board/figures.ts`, `PieceIcon.tsx` |
| Chessboard, frozen and disabled pieces, check, end of the game | `apps/web/src/game/board` |
| Rotation transition | `change.ts`, `turnBoard.ts` in the same folder |
| Main menu with an example game that plays by itself | `apps/web/src/features/menu` |
| Sounds, with a switch and a volume control | `apps/web/src/game/sound.ts`, settings page |
| Loading and error states | `apps/web/src/app/States.tsx` |
| Responsive design, micro-interactions, accessibility | All pages |

The design is described in ARCHITECTURE.md section 8.

### Test results

Final run: type checks, lint and build pass. **Engine 127 of 127, bot 21 of 21, web 138 of 138, backend 93 of 93** (local stack).

- **Sizes:** menu and game viewed at 375x812, 768x1024 and 1280x800, the game also at 812x375. The remaining pages were viewed at one or two sizes. An automated check of every page except running online games at 375x812 found no overflow.
- **Accessibility:** axe-core 4.14.1 finds nothing on the 14 pages checked, after one correction. Text contrast was also checked by calculation: all text reaches 4.5 to 1, large text 3 to 1.
- **Planted faults:** 17 of 18 caught at first. The missing check was added and catches its fault now. The unmodified control passed.

### Found and fixed

- The letters and numbers on dark squares had too little contrast (3.5 to 1).
- They were also part of the square buttons, so the visible text differed from the spoken name. They are a separate layer now.
- Pages faded in from invisible and could stay blank for a moment on a busy device. They only slide now.

### Known issues and limits

- **Nobody has heard the sounds yet.** Tests prove which sound is played and when, not how it sounds. They need a person's ear.
- The turn was checked halfway and at its end, not watched at full speed. Smoothness on slow phones is unknown.
- A running online game was not opened in the new design. It uses the same game screen as the other modes.
- There is one theme, and it is dark.
- The script is 650 kB, 195 kB compressed. Vite warns above 500 kB. Phase 10 reviews performance.
- Real phones, Safari and Firefox were not tested.

### Remaining work

Phases 10 and 11. Phase 10 (testing and quality assurance) starts only after explicit approval.

---

## Phase 10: Testing and quality assurance (2026-12-20)

### Completed

| Spec item | How |
|---|---|
| Game mechanics | 127 engine tests, and whole games played through the interface |
| Multiplayer synchronization | Two players in separate windows. After every move, both boards and move lists are compared with the server |
| Authentication | Register, reload, log out, wrong password, recover with a code, change the password, log in |
| Database permissions | 94 backend tests. One of them lists every right that browsers have |
| Friends | Search, request, accept, online status, invitation, game |
| Bot | 21 tests, 80 games between levels, one game played, saved and listed in each browser |
| Reconnection | Connection cut while waiting and while moving, then a reload on both sides |
| Layouts | 18 page visits per browser. On desktop each at seven sizes from 320x568 to 1920x1080 |
| Security and performance review | Below |

The browser tests are new (`e2e`, `npm run test:e2e`). They use the production build against the local backend, in Chromium, Firefox, WebKit, and as an Android phone and an iPhone.

### Test results

Final run: type checks, lint and build pass. **Engine 127 of 127, bot 21 of 21, web 139 of 139, backend 94 of 94, browsers 68 of 68.** Two further browser tests are skipped: dragging cannot be simulated on the two phone profiles.

- **Bot:** medium scored 96% against easy, hard 95% against medium, 40 games each, no illegal move.
- **Planted faults:** all six opened database rights were caught. In the app, two kinds of fault were missed at first. The browser tests now also compare the move list and require moves to arrive live. The other missed fault was in a value nothing reads, which was removed. Faults that only broke the build were replaced and tried again.

### Found and fixed

- After a computer had slept, the clocks shown could be wrong until the next move. The times are now loaded again on waking.
- The Content Security Policy promised in ARCHITECTURE.md did not exist. The built page has it now, and a test proves that a foreign script is refused.

No error was found in the rules, the accounts, the friends or the synchronization.

### Security review

All server functions, database functions and access rules were read again.

- Visitors have no rights at all. Players can write only their figure and their settings. Every table has row level security.
- **The hosted project has exactly the same rights as the tested local one.** Checked with a read-only query.
- `npm audit` reports no known weakness. The built files contain no secret.
- The longest of 399 random games (653 moves) is checked by the server in 16 ms, so long games cannot be used to slow it down.

### Performance review

Measured in Chromium, simulating a phone with a four times slower processor on a slow mobile connection.

| What | Result |
|---|---|
| Menu visible | 1.5 seconds |
| Total download | 266 kB |
| Frames per second while the board turns | 60, none longer than 27 ms |

The menu runs at 60 frames per second in all three engines. The script stays one file, because splitting it would not bring a noticeable gain.

### Known issues and limits

- **No real phone was used.** The phone profiles imitate size and touch in desktop engines. Playwright's WebKit is close to Safari, but is not Safari.
- **The sounds still need a person's ear.**
- **Address limits on the hosted project are not proven.** If its gateway passes on an address the visitor can fake, only the limit per username protects against guessing. To be checked in Phase 11.
- No full game has been played on the hosted project yet. That is part of Phase 11.
- The policy cannot stop other sites from showing the app in a frame. That needs a header, which GitHub Pages cannot send.
- The browser tests clear the attempt limits of the local database, so they must not run together with the backend tests.

### Remaining work

Phase 11 (deployment), which starts only after explicit approval.

---

## Phase 11: Deployment (2026-12-20)

The app is published at **https://chess-ish.github.io**.

### Completed

| Spec item | Result |
|---|---|
| GitHub Pages | Publishes the build from GitHub Actions. Before, it showed the README |
| GitHub Actions | `deploy.yml` tests every push and publishes `main` only if all tests pass |
| Supabase production settings | Checked, nothing had to be changed. See below |
| Deployment documentation | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), with the limits of the free plans |
| Production build | Built by the pipeline. No secret in the published script, source files are not served |
| Test of the deployed app | Done, without and with accounts |

### Hosted project

Read without changing anything, except for 12 refused login attempts that were counted.

- All six migrations are applied. Access rights were compared in Phase 10 and are the same as in the tests.
- `identity` and `bot-game` run the code of the repository. `game` runs a slightly older version with the same logic: two helper functions have since moved to a shared file. A new deployment is not needed.
- Email, phone and anonymous sign-in are off. Registration is open, which our own provider needs.
- **The login limit per address cannot be avoided by faking the address.** A forged `cf-connecting-ip` was refused with 403. With a different `x-forwarded-for` each time, the eleventh attempt was still blocked. This closes the open question of Phase 10.

### Test results

- **Pipeline:** unit 287 of 287, backend 94 of 94, browsers 27 of 27.
- **Live site, five browser profiles:** 23 of 23. Local game with promotion and mate, dragging, tutorial, 12 pages for accessibility and size, refusal of foreign scripts.
- **Live site, by script:** Easy and Expert answer within 0.8 seconds. The page reaches the hosted functions and no other server. A registration with a reserved name is refused with the right message.
- **Live site, simulated slow phone:** the menu appears after 1.6 seconds.
- **Live site with accounts:** passed, run and reported by the owner on 2026-12-20. Two temporary players, one on a desktop and one on a phone profile, registered, logged in, became friends, played up to 12 moves with both boards compared with the server, and saved a bot game. Afterwards a read-only query showed two counted registrations and no account or game left behind.

### Known issues and limits

- On the live site, password recovery, random matchmaking and lost connections were not tried. They are tested against the local stack only. Both players of the live check ran on one computer.
- **Supabase pauses free projects after about a week with little activity.** An email warns before. Local games, the bot and the tutorial keep working, the rest does not.
- In the first pipeline run, one test waited in vain for a live message. Repeating the same job passed, and the cause was not found. The tests now wait for a first message, and the pipeline shows the server logs after a failure. The app itself checks the game every ten seconds, so a lost message delays a move but does not lose it.
- Database and functions are deployed by hand, so that no secret with full access is stored in GitHub.
- From earlier phases: no real phone or real Safari was used, the sounds need a person's ear, and other sites can show the app in a frame.

### Remaining work

None. All phases of the plan are approved.

---

## After Phase 11: players exchange armies (2026-12-20)

### Request

The owner reported that the rotation did not do what they meant. Before, after every fifth move the board was mirrored and all colours flipped, so each player kept their own army. The intended rule: **every five moves you take over your opponent's position and colour, and they take over yours.** Because 5 is odd, either the players or the armies can keep alternating, not both. The owner chose option 1: the players keep alternating, so the army that made move 5 also makes move 6, and a check on move 5, 10, 15, ... is illegal unless it mates. The owner also asked to switch "Keep my pieces at the bottom" on for everyone, existing and new players.

### Completed

| Part | Change |
|---|---|
| Rules | RULES.md section 3 rewritten: what changes at an exchange, no check just before one, stalemate right after one, camera. Repetition and invariants updated |
| Engine | `rotate()` hands over owners, seats' colours and castling rights; nothing on the board moves. En passant lapses. New refusal `check-before-swap`. If the army that moves again has no move, the game ends in stalemate. Castling always from the e-file. The repetition key names the colour to move and which seat plays White. `rotateSquare` removed |
| Bot | Stores pieces by colour and follows the exchange in its own move generator, including the check rule. Just before an exchange it counts the material for the opponent, who is about to receive it. No null move there. Hash includes which seat plays White |
| Server | New migration `20261221000000_exchange_of_sides.sql`: frozen pieces are counted as an opponent's by who owned them at the time, not by the first owner, and the starting position has the new repetition key. `bot-game` counts the same way. `game` and `bot-game` must be redeployed because they contain the engine |
| Web app | The board turns only when the view changes sides: with the setting on, at every exchange. The setting is on by default, and saved settings from before are switched on once (settings version 2). New texts for the exchange and the refusal, "Sides swap" countdown. Tutorial lesson "Exchanging sides" and the disabling lesson rewritten. New example game on the menu, found by letting two bots play, which shows every rule and ends in mate after 21 moves |

### Test results

All run locally after rebuilding the database from all seven migrations.

- **Type checks and lint:** clean.
- **Unit tests:** engine 122, bot 26, web 142, all passed. The engine is still compared with chess.js in 150 random games and with the independent rule checker, which now knows the check rule, in 220 random games.
- **Backend:** 95 of 95, with a new online test that plays 26 moves, through five exchanges, and compares the frozen-piece statistics with a count made in the test.
- **Browsers:** 68 passed in five profiles, 2 skipped as before. One login test failed once in the first run and passed when repeated with the same code.
- **Self-play, 40 games each, no illegal move:** Medium beat Easy 88.8%, Hard beat Medium 76.3%, Expert beat Hard 72.5%.
- **Planted faults, each caught:** no check rule, castling rights not handed over, en passant kept, bot never exchanging, bot allowing check before an exchange, bot not counting material for the receiver (caught after a test at the Easy level was added), view never turning, setting off by default, no settings migration, `bot-game` counting by the first owner.
- **In the browser:** after move 5 of a local game the board turns, nothing moves, Player 2 commands White and moves next.

### Known issues and limits

- **The bot's evaluation is short-sighted about the exchange.** It values the armies for whoever commands them now and only corrects this on the move just before an exchange. It does not weigh that material returns after another five moves. Expert, which searches deeper, sees some of this.
- Games stored before this change cannot be replayed under the new rules. The hosted database held no games, no bot games and no players, so nothing is lost there. In the browser, unfinished local and bot games and unsent bot results saved before the change are ignored (their storage keys moved to version 2).

### Publication

Approved by the owner ("Yes, publish it").

- Migration `20261221000000_exchange_of_sides.sql` applied to the hosted database, the only one missing there. A read-only query confirmed the new starting key and statistics function.
- `game` and `bot-game` deployed.
- Pushed to `main`. In the first pipeline run the backend job could not start its own database because Docker on GitHub's machine failed to set up networking, before any test ran. Rerunning that job passed: unit 290, backend 95, browsers 27, and the site was published.
- **Live site, five browser profiles:** 23 of 23, including the one-device game whose promotion comes after an exchange of sides.

- **Live check with accounts:** passed, run and reported by the owner on 2026-12-20.

### Remaining work

None.

---

## Google Search Console verification (2026-12-20)

The owner added `google94cc07ae9a379b91.html` in `apps/web/`, where the live site answered 404: Vite publishes only the built pages and the contents of `apps/web/public/`. The file was moved to `apps/web/public/`, so the build copies it to the root of the site.

