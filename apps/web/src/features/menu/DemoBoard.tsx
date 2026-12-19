import { createGame, parseSquare, replay } from '@chess-ish/engine';
import type { GameState, RecordedMove } from '@chess-ish/engine';
import { useEffect, useState } from 'react';
import { Board } from '../../game/board/Board.tsx';
import { lastMoveSquares } from '../../game/text.ts';
import type { HistoryEntry } from '../../game/session.ts';
import styles from './MenuPage.module.css';

/** A short game between two bots that shows every rule within a minute. */
const GAME = 'e2e4 c7c5 d1g4 d7d5 f1b5 g1e2 d5e4 e5f5 b8c6 b1a3 h2h3 c4b4 b1a3 h6g4 h3g4 d2d3 b7b6 d3e4 g5f5 h2h3 b5d7 c8d7';
/** The pieces disabled after moves 10 and 20. */
const DISABLED = ['A-bishop-f', 'B-rook-h'];

interface Frame {
  readonly state: GameState;
  readonly last: Pick<HistoryEntry, 'move' | 'events'> | undefined;
}

function film(): readonly Frame[] {
  const sentinelSquare = parseSquare('d4');
  const frames: Frame[] = [{ state: createGame({ sentinelSquare }), last: undefined }];
  const moves = GAME.split(' ').map((text, i): RecordedMove => {
    const move = { from: parseSquare(text.slice(0, 2)), to: parseSquare(text.slice(2)) };
    const disabledPieceId = DISABLED[(i + 1) / 10 - 1];
    return disabledPieceId ? { move, disabledPieceId } : { move };
  });
  replay({ sentinelSquare, moves }, ({ move, state, events }) => frames.push({ state, last: { move, events } }));
  return frames;
}

const STILL = 14;

/** A board that plays by itself. For people who prefer less motion it stands still. */
export function DemoBoard() {
  const [frames] = useState(film);
  const [at, setAt] = useState(STILL);
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const { state, last } = frames[at]!;
  const count = frames.length;
  const turned = last?.events.some((e) => e.type === 'rotated');
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setAt((at + 1) % count), turned ? 3_200 : 1_700);
    return () => clearTimeout(timer);
  }, [playing, at, turned, count]);
  return (
    <div className={styles.demo}>
      <div inert aria-hidden="true" className={styles.stage}>
        <Board
          state={state} flipped={false} interactive={false} lastMove={lastMoveSquares(last)}
          showLegalMoves={false} showCoordinates={false} onMove={() => {}} onMessage={() => {}}
        />
      </div>
      <button type="button" className={styles.pause} onClick={() => setPlaying(!playing)}>
        {playing ? 'Pause the example game' : 'Play the example game'}
      </button>
    </div>
  );
}
