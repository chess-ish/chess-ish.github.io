import { chooseMove } from '@chess-ish/bot';
import type { Level } from '@chess-ish/bot';
import type { GameState } from '@chess-ish/engine';
import { secureRandom } from '@chess-ish/engine/secure';

/** Slow devices answer by then with the best move found so far. */
const TIME_LIMIT = 5_000;

self.addEventListener('message', ({ data }: MessageEvent<{ state: GameState; level: Level }>) => {
  const end = performance.now() + TIME_LIMIT;
  const { move } = chooseMove(data.state, data.level, {
    random: secureRandom, outOfTime: () => performance.now() > end,
  });
  self.postMessage(move);
});
