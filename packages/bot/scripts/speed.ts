import { applyMove, createGame } from '@chess-ish/engine';
import { LEVELS, chooseMove } from '../src/index.ts';
import { seeded } from '../test/helpers.ts';

/** How long each level thinks, measured over the first 40 moves of a game against itself. */
for (const level of LEVELS) {
  const random = seeded(5);
  let state = createGame({ sentinelSquare: 27 });
  let total = 0;
  let worst = 0;
  let nodes = 0;
  const depths: number[] = [];
  while (!state.outcome && depths.length < 40) {
    const start = performance.now();
    const choice = chooseMove(state, level, { random });
    const time = performance.now() - start;
    total += time;
    worst = Math.max(worst, time);
    nodes += choice.nodes;
    depths.push(choice.depth);
    state = applyMove(state, choice.move, random).state;
  }
  console.log(`${level}: average ${(total / depths.length).toFixed(1)} ms, worst ${worst.toFixed(0)} ms, ${Math.round(nodes / total)} positions per ms, depths ${depths.join(' ')}`);
}
