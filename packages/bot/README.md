# @chess-ish/bot

The computer opponent. It uses the engine for state and types, and has no network, clock or hidden randomness of its own.

```ts
const { move } = chooseMove(state, 'hard', { random });
```

| File | Responsibility |
|---|---|
| `position.ts` | A fast position that moves are played on and taken back from |
| `search.ts` | Alpha-beta search, captures to their end, expected cost of a random disable |
| `evaluate.ts`, `tables.ts` | Judging a position, values and lookup tables |
| `choose.ts` | The four levels |

Design: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md), section 6.

| Command | Purpose |
|---|---|
| `npm test` | Comparison with the engine and behaviour in chess-ish positions |
| `node scripts/selfplay.ts hard expert 100` | Results of one level against another |
| `node scripts/selfplay.ts hard:contempt=0 hard 400` | The same with a changed setting |
| `node scripts/speed.ts` | Thinking time of each level. Run it on an idle computer. |
