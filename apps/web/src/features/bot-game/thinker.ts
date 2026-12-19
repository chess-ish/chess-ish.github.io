import type { Level } from '@chess-ish/bot';
import type { GameState, Move } from '@chess-ish/engine';

let idle: Worker | null = null;

/**
 * Asks the bot for a move in a Web Worker, so the page stays responsive. The
 * bot is sent the position and nothing else. Returns a function that stops it.
 */
export function think(
  state: GameState, level: Level, onMove: (move: Move) => void, onError: () => void,
): () => void {
  const worker = idle ?? new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' });
  idle = null;
  // Ends this request's listeners, so that the worker can be used again.
  const request = new AbortController();
  const { signal } = request;
  worker.addEventListener('message', ({ data }: MessageEvent<Move>) => {
    request.abort();
    idle = worker;
    onMove(data);
  }, { signal });
  worker.addEventListener('error', (event) => {
    event.preventDefault();
    request.abort();
    worker.terminate();
    onError();
  }, { signal });
  worker.postMessage({ state, level });
  return () => {
    // A search cannot be interrupted, so a worker in the middle of one is discarded.
    if (signal.aborted) return;
    request.abort();
    worker.terminate();
  };
}
