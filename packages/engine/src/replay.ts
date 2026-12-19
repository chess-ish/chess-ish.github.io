import { createGame, resolveMove } from './game.ts';
import type { GameEvent, GameState, Move, Square } from './types.ts';

export interface RecordedMove {
  readonly move: Move;
  /** Present when a disable event took place; null if no piece was eligible. */
  readonly disabledPieceId?: string | null;
}

export interface GameRecord {
  readonly sentinelSquare: Square;
  readonly moves: readonly RecordedMove[];
}

/** The part of a move's result that must be stored to replay it. */
export function recordMove(move: Move, events: readonly GameEvent[]): RecordedMove {
  for (const event of events) {
    if (event.type === 'disabled') return { move, disabledPieceId: event.pieceId };
    if (event.type === 'disableSkipped') return { move, disabledPieceId: null };
  }
  return { move };
}

/** One move of a replayed game. */
export interface ReplayStep {
  readonly before: GameState;
  readonly move: Move;
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

/**
 * Rebuilds a game from its record. Throws if any move or random outcome is
 * impossible. `onStep` is told about each move in turn.
 */
export function replay(record: GameRecord, onStep?: (step: ReplayStep) => void): GameState {
  let state = createGame({ sentinelSquare: record.sentinelSquare });
  for (const { move, disabledPieceId } of record.moves) {
    let used = false;
    const before = state;
    const result = resolveMove(state, move, (candidates) => {
      used = true;
      const piece = candidates.find((p) => p.id === disabledPieceId) ?? null;
      const valid = disabledPieceId === null ? candidates.length === 0 : piece !== null;
      if (!valid) throw new Error(`Impossible disable outcome after move ${state.ply + 1}`);
      return piece;
    });
    state = result.state;
    if (!used && disabledPieceId !== undefined) {
      throw new Error(`Unexpected disable outcome after move ${state.ply}`);
    }
    onStep?.({ before, move, ...result });
  }
  return state;
}
