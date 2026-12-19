import { moveNotation, recordMove, replay, rotateSquare } from '@chess-ish/engine';
import type { GameRecord, GameState, Outcome, Seat, Square } from '@chess-ish/engine';
import type { HistoryEntry } from '../../game/session.ts';
import type { Snapshot, StoredMove } from '../online/api.ts';

/** A finished game, ready to be watched. */
export interface SavedGame {
  readonly names: Readonly<Record<Seat, string>>;
  readonly viewer: Seat;
  readonly aborted: boolean;
  /** The position before the first move and after every move. */
  readonly states: readonly GameState[];
  readonly history: readonly HistoryEntry[];
}

/**
 * Where the Sentinel stood at the start, which online games do not store: where it
 * was first moved from, or where it still is, with all rotations until then undone.
 */
export function sentinelStart(final: GameState, moves: readonly StoredMove[]): Square {
  let rotations = 0;
  for (const { events } of moves) {
    for (const event of events) {
      // The move comes before the rotation it may cause.
      if (event.type === 'moved' && event.piece === 'sentinel') return undo(event.from, rotations);
      if (event.type === 'rotated') rotations++;
    }
  }
  return undo(final.board.indexOf('sentinel'), rotations);
}

const undo = (square: Square, rotations: number): Square => (rotations % 2 ? rotateSquare(square) : square);

/** Plays a record again. The result is given, since resignations are not moves. */
export function rebuild(record: GameRecord, outcome: Outcome | null): Pick<SavedGame, 'states' | 'history'> {
  const history: HistoryEntry[] = [];
  const states: GameState[] = [replay({ ...record, moves: [] })];
  replay(record, ({ before, move, state, events }) => {
    states.push(state);
    history.push({ ply: state.ply, seat: before.turn, move, events, notation: moveNotation(before, move, state) });
  });
  states.push({ ...states.pop()!, outcome });
  return { states, history };
}

export function fromOnline({ state, moves = [], players, status }: Snapshot, user: string | null): SavedGame {
  const record: GameRecord = {
    sentinelSquare: sentinelStart(state, moves),
    moves: moves.map((m) => recordMove(m.move, m.events)),
  };
  return {
    names: { A: players.A.name, B: players.B.name },
    viewer: players.B.id === user ? 'B' : 'A',
    aborted: status === 'aborted',
    ...rebuild(record, state.outcome),
  };
}
