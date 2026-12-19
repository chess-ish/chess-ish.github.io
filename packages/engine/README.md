# @chess-ish/engine

The complete chess-ish rules, with no dependencies, network, clock or hidden randomness. The same code runs in the browser and in Supabase Edge Functions.

Rules: [docs/RULES.md](../../docs/RULES.md). Public API: [src/index.ts](src/index.ts).

```ts
const state = createGame({ sentinelSquare: parseSquare('d4') });
const { state: next, events } = applyMove(state, { from: parseSquare('e2'), to: parseSquare('e4') }, random);
```

| File | Responsibility |
|---|---|
| `types.ts`, `geometry.ts`, `random.ts` | Data types, squares and lines, random source |
| `position.ts` | Attacks, check, frozen squares, castling squares |
| `moves.ts` | Legal moves and reasons a move is illegal |
| `rotation.ts` | The atomic 180-degree turn and colour exchange |
| `game.ts` | New games, move order, disabling, endings |
| `repetition.ts`, `notation.ts` | Position identity and written moves |
| `replay.ts`, `validate.ts` | Rebuilding and checking stored games |

## Freezing and check

- Frozen and disabled pieces cannot move, but they still attack. Freezing a checking piece therefore does not answer the check.
- A Sentinel move is refused if it leaves **either** king in check.
- Checkmate and stalemate count Sentinel moves as available moves.

## Tests

```bash
npm test
```

`test/oracle.ts` is a second, deliberately simple implementation of the rules. Random games compare it with the engine at every position. Please keep it free of engine code.
