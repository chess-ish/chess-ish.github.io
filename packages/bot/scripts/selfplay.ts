import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { applyMove, createGame, legalMoves, randomSentinelSquare } from '@chess-ish/engine';
import type { EndReason } from '@chess-ish/engine';
import { LEVELS, STRENGTH, chooseWith } from '../src/choose.ts';
import type { Level, Strength } from '../src/choose.ts';
import { seeded, text } from '../test/helpers.ts';

/**
 * Plays bots against each other and reports the results.
 *   node scripts/selfplay.ts hard expert 100
 *   node scripts/selfplay.ts hard:contempt=0 hard:contempt=40 400
 * A fourth argument sets how many games run at the same time.
 * Game 2n and 2n + 1 share their random events, with the seats exchanged. The
 * search is limited by positions, not time, so a busy computer changes nothing.
 */
interface Job { readonly players: readonly [string, string]; readonly game: number }
interface Result {
  readonly winner: 0 | 1 | null;
  readonly seat: 'A' | 'B' | null;
  readonly reason: EndReason;
  readonly ply: number;
  readonly sentinel: number;
}

function strength(text: string): Strength {
  const [level, ...changes] = text.split(':');
  if (!LEVELS.includes(level as Level)) throw new Error(`Not a level: ${level}`);
  const result: Record<string, number | boolean> = { ...STRENGTH[level as Level] };
  for (const change of changes) {
    const [name = '', value] = change.split('=');
    if (!(name in result) || !Number.isFinite(Number(value))) throw new Error(`Not a setting: ${change}`);
    result[name] = typeof result[name] === 'boolean' ? value === '1' : Number(value);
  }
  return result as unknown as Strength;
}

function play({ players, game }: Job): Result {
  const strengths = players.map(strength);
  const swap = game % 2;
  const events = seeded(1_000 + (game >> 1));
  const thoughts = seeded(500_000 + game);
  let state = createGame({ sentinelSquare: randomSentinelSquare(events) });
  let sentinel = 0;
  // Two random moves first, so that the games differ.
  while (!state.outcome) {
    const moves = legalMoves(state);
    const seat = state.turn === 'A' ? 0 : 1;
    const move = state.ply < 2
      ? moves[events.int(moves.length)]!
      : chooseWith(state, strengths[seat ^ swap]!, { random: thoughts }).move;
    // The engine is the judge, not the bot's own idea of the rules.
    if (!moves.some((m) => text(m) === text(move))) throw new Error(`Illegal move ${text(move)} in game ${game}`);
    if (state.board[move.from] === 'sentinel') sentinel++;
    state = applyMove(state, move, events).state;
  }
  const { winner, reason } = state.outcome;
  return {
    winner: winner === null ? null : ((winner === 'A' ? 0 : 1) ^ swap) as 0 | 1,
    seat: winner, reason, ply: state.ply, sentinel,
  };
}

if (isMainThread) {
  const [first = 'hard', second = 'expert', count = '100', workers] = process.argv.slice(2);
  strength(first);
  strength(second);
  const games = Number(count);
  const results: Result[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Number(workers) || Math.max(1, availableParallelism() - 2) }, () => new Promise<void>((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: 'worker' });
    const give = (): void => {
      if (next < games) worker.postMessage({ players: [first, second], game: next++ });
      else void worker.terminate().then(() => done());
    };
    worker.on('message', (result: Result) => {
      results.push(result);
      give();
    });
    worker.on('error', fail);
    give();
  })));
  const share = (test: (r: Result) => boolean): string => {
    const n = results.filter(test).length;
    return `${n} (${((100 * n) / games).toFixed(1)}%)`;
  };
  const average = (value: (r: Result) => number): string =>
    (results.reduce((sum, r) => sum + value(r), 0) / games).toFixed(1);
  const points = results.reduce((sum, r) => sum + (r.winner === 1 ? 1 : r.winner === null ? 0.5 : 0), 0) / games;
  const reasons = [...new Set(results.map((r) => r.reason))].map((x) => `${x} ${share((r) => r.reason === x)}`);
  console.log(`${first} against ${second}, ${games} games, no illegal move
  ${first} won ${share((r) => r.winner === 0)}, ${second} won ${share((r) => r.winner === 1)}, drawn ${share((r) => r.winner === null)}
  ${second} scored ${(points * 100).toFixed(1)}%
  seat A won ${share((r) => r.seat === 'A')}, seat B won ${share((r) => r.seat === 'B')}
  endings: ${reasons.join(', ')}
  average length ${average((r) => r.ply)} moves, ${average((r) => r.sentinel)} of them Sentinel moves`);
} else if (workerData === 'worker') {
  parentPort!.on('message', (job: Job) => parentPort!.postMessage(play(job)));
}
