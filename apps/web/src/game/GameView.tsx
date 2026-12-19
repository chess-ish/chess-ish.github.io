import { opponent } from '@chess-ish/engine';
import type { GameEvent, Seat } from '@chess-ish/engine';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useSettings } from '../features/settings/settingsStore.ts';
import { Board } from './board/Board.tsx';
import styles from './GameView.module.css';
import { MoveHistory } from './panels/MoveHistory.tsx';
import { PlayerBar } from './panels/PlayerBar.tsx';
import { StatusPanel } from './panels/StatusPanel.tsx';
import type { GameSession } from './session.ts';
import { useMoveSounds } from './sound.ts';
import { isFlipped, lastMoveSquares } from './text.ts';

interface GameViewProps {
  readonly session: GameSession;
  /** Buttons that differ between game modes. */
  readonly actions: ReactNode;
}

const NO_EVENTS: readonly GameEvent[] = [];

/** The game screen. Knows nothing about where the game comes from. */
export function GameView({ session, actions }: GameViewProps) {
  const { state, history, names, viewer, controls, clocks, notes } = session;
  const { followPieces, showCoordinates, showLegalMoves } = useSettings();
  const [message, setMessage] = useState<{ ply: number; text: string } | null>(null);
  useMoveSounds(state.ply, history.at(-1)?.events ?? NO_EVENTS, state.outcome !== null);
  const flipped = isFlipped(state, viewer, followPieces);
  const bottom: Seat = flipped ? state.seats.black : state.seats.white;
  const bar = (seat: Seat) => (
    <PlayerBar
      state={state} seat={seat} name={names[seat]} note={notes?.[seat]} clocks={clocks}
      over={session.aborted === true || state.outcome !== null}
    />
  );
  return (
    <div className={styles.game}>
      <div className={styles.table}>
        {bar(opponent(bottom))}
        <Board
          state={state}
          flipped={flipped}
          interactive={controls.includes(state.turn)}
          lastMove={lastMoveSquares(history.at(-1))}
          showLegalMoves={showLegalMoves}
          showCoordinates={showCoordinates}
          onMove={session.play}
          onMessage={(text) => setMessage(text === null ? null : { ply: state.ply, text })}
        />
        {bar(bottom)}
      </div>
      <aside className={styles.side}>
        <StatusPanel session={session} message={message?.ply === state.ply ? message.text : null} />
        {actions}
        <MoveHistory history={history} names={names} />
      </aside>
    </div>
  );
}
