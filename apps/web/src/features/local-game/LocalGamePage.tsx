import { opponent } from '@chess-ish/engine';
import { useState } from 'react';
import { Link } from 'react-router';
import { GameView } from '../../game/GameView.tsx';
import { figure } from '../../game/board/figure.ts';
import { PieceIcon } from '../../game/board/PieceIcon.tsx';
import type { GameSession } from '../../game/session.ts';
import controls from '../../styles/controls.module.css';
import menu from '../menu/MenuPage.module.css';
import { useLocalGame } from './localGameStore.ts';

const NAMES = { A: 'Player 1', B: 'Player 2' } as const;
const BOTH = ['A', 'B'] as const;

type Question = 'resign' | 'draw' | 'restart';

export function LocalGamePage() {
  const { game, start, play, finish } = useLocalGame();
  const [question, setQuestion] = useState<{ kind: Question; ply: number } | null>(null);

  if (!game) {
    return (
      <section className={menu.menu}>
        <div className={menu.row}>
          <PieceIcon occupant={figure('king')} />
          <PieceIcon occupant={figure('queen')} />
          <PieceIcon occupant="sentinel" />
          <PieceIcon occupant={figure('queen', 'black')} />
          <PieceIcon occupant={figure('king', 'black')} />
        </div>
        <h1>Two players, one device</h1>
        <p>Player 1 starts as White. Pass the device or sit side by side.</p>
        <button type="button" className={controls.primary} onClick={start}>Start game</button>
      </section>
    );
  }

  const { state, history } = game;
  const session: GameSession = { state, history, names: NAMES, viewer: 'A', controls: BOTH, play };
  const ask = (kind: Question) => () => setQuestion({ kind, ply: state.ply });

  const questions: Record<Question, { text: string; yes: string; act: () => void }> = {
    resign: {
      text: `${NAMES[state.turn]}, resign? ${NAMES[opponent(state.turn)]} will win.`,
      yes: 'Resign', act: () => finish({ type: 'resign', seat: state.turn }),
    },
    draw: { text: 'Do both players agree to a draw?', yes: 'Agree draw', act: () => finish({ type: 'draw' }) },
    restart: { text: 'Abandon this game and start a new one?', yes: 'New game', act: start },
  };
  // A question lapses as soon as another move is played.
  const asked = question?.ply === state.ply && !state.outcome ? questions[question.kind] : null;

  return (
    <>
      <h1 className="visually-hidden">Two-player game</h1>
      <GameView
        session={session}
        actions={asked ? (
          <div role="group" aria-label="Please confirm">
            <p>{asked.text}</p>
            <div className={controls.row}>
              <button type="button" className={controls.primary} onClick={() => { setQuestion(null); asked.act(); }}>
                {asked.yes}
              </button>
              <button type="button" className={controls.button} onClick={() => setQuestion(null)}>Keep playing</button>
            </div>
          </div>
        ) : (
          <div className={controls.row}>
            {state.outcome ? (
              <>
                <button type="button" className={controls.primary} onClick={start}>New game</button>
                <Link to="/" className={controls.button}>Menu</Link>
              </>
            ) : (
              <>
                <button type="button" className={controls.button} onClick={ask('draw')}>Draw</button>
                <button type="button" className={controls.button} onClick={ask('resign')}>Resign</button>
                <button type="button" className={controls.button} onClick={ask('restart')}>New game</button>
              </>
            )}
          </div>
        )}
      />
    </>
  );
}
