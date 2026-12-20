# chess-ish: development plan

Every phase ends with tests, a self-review, an `AUDIT.md` update and a stop for explicit approval.

## Phases

| Phase | Main deliverables | Done when |
|---|---|---|
| 2. Engine | `packages/engine`, test suite | See the test plan below |
| 3. Frontend foundation | App, routes, basic board, local two-player game on the real engine, `.env.example` | A full game with all mechanics can be played on one device, on desktop and phone sizes |
| 4. Accounts and database | Identity function, migrations, RLS tests, register, login, profile, recovery codes | Register, reload, log out, log in and reset work with no email; policy tests pass |
| 5. Multiplayer | Game function, matchmaking, invitations by username, sync, clocks, reconnection | Two browsers finish games; conflicting, forged and repeated moves are handled |
| 6. Bot | Four levels in a Web Worker, bot-game saving | Thousands of self-play games with no illegal move; each level beats the one below |
| 7. Friends | Requests, list, search, online status, invite from the friends list | Full flow works between two accounts; strangers cannot see activity |
| 8. Tutorial and statistics | Six interactive lessons, history with replay, profile and statistics | Lessons run on the real engine; statistics match recorded games |
| 9. Visual polish | Identity, figurines, Sentinel, animation, sound, all states | Reviewed at phone, tablet and desktop sizes; accessibility checks pass |
| 10. Quality assurance | End-to-end, security and performance review | No known serious bugs |
| 11. Deployment | GitHub Actions, Pages, production Supabase, final documentation | The live site passes the checks in spec section 12 |

Game invitations appear in both Phases 5 and 7 of the spec. Phase 5 builds the mechanism (invite by exact username). Phase 7 connects it to the friends list.

## Phase 2 test plan

1. **Standard rules.** Compare move-generation counts (perft) with published values, and compare random positions with chess.js. These tests leave the Sentinel and events out.
2. **Rotation.** Perft counts of rotated positions must match the originals, including castling from the d-file, en passant at the rotation, and promotion.
3. **Sentinel.** Movement, blocking, activation, freezing in all four directions, interposing, forbidden discovered checks against both kings, frozen kings and checkmate.
4. **Disabling.** Timing, eligibility, capture while disabled, castling, no eligible piece, and the rule that the event never ends the game.
5. **Combinations.** Move 10 (rotation and disable together), a frozen and disabled piece, check across a rotation.
6. **Properties.** Thousands of random games checked against every invariant in RULES.md section 7, including exact replay.

## Technical risks

| # | Risk | Impact | Response |
|---|---|---|---|
| 1 | Hosted Supabase behaves differently from the Auth source I read, for example on fetching our issuer's keys | High | Works on a local Supabase. The project owner reports that `setup-hosted.mjs verify` succeeded on the hosted project. |
| 2 | Attaching an email later, or ending all sessions after a password change, may have restrictions for custom-provider users | Medium | Both work on a local Supabase and have tests. |
| 3 | Subtle rule errors where check, freezing and rotation meet | High | Written invariants, independent comparison and property tests before any interface work. |
| 4 | Moving the Sentinel works like passing a turn, which may make some endgames hard to win | Medium | Measured in Phase 6. The larger effect is **draws by repetition** between careful players: see AUDIT.md, Phase 6. No rule was changed. |
| 5 | Players may find a rotation confusing | Medium | Countdown, animation, notification, tutorial and the camera setting. |
| 6 | The server check adds delay, mostly when a function has been idle | Medium | Show the move immediately and measure in Phase 5. |
| 7 | The bot is slowed by the extra mechanics | Medium | Solved: Expert takes under a second on the development computer. Expert means strong for this variant, not Stockfish level. |
| 8 | Realtime messages can be lost | Medium | Versioned state and reload on any gap. Built and tested in Phase 5. |
| 9 | Supabase plan limits or pausing of inactive projects | Low | Checked in Phase 11, see [Deployment](DEPLOYMENT.md). |
| 10 | Very new tool versions, such as TypeScript 7, may not work together yet | Low | Choose and lock a tested set at the start of Phase 2. |

## What I will need from you

| When | What |
|---|---|
| Phase 2 | Permission to turn this folder into a git repository |
| Phase 4 | A Supabase project. You enter its secrets yourself; never paste them into chat. For local tests, Docker Desktop must be running. |
| Phase 11 | A GitHub repository name, and whether it is public |
