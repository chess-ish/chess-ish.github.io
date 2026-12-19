import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { GameView } from '../../game/GameView.tsx';
import { useLoaded } from '../../services/useLoaded.ts';
import controls from '../../styles/controls.module.css';
import { AccountProblem, NeedsAccount } from '../account/AccountProblem.tsx';
import { useAccount } from '../account/accountStore.ts';
import { loadSavedGame } from './api.ts';
import styles from './profile.module.css';
import type { SavedGame } from './record.ts';

/** Time between moves while a game plays by itself. */
const PACE = 1200;

export function ReplayPage() {
  const status = useAccount((s) => s.status);
  const { id = '' } = useParams();
  if (status === 'signedIn') return <Loaded key={id} id={id} />;
  return (
    <section className={styles.page}>
      <h1>Past game</h1>
      <AccountProblem status={status} />
      {status === 'unavailable' && <p>Saved games are not available in this copy of chess-ish.</p>}
      {status === 'signedOut' && <NeedsAccount>To see your past games you need an account.</NeedsAccount>}
    </section>
  );
}

function Loaded({ id }: { readonly id: string }) {
  const { value: game, failed, retry } = useLoaded(loadSavedGame, id);
  if (game === 'running') return <Navigate to={`/game/${id}`} replace />;
  if (game) return <Replay game={game} />;
  return (
    <section className={styles.page}>
      <h1>Past game</h1>
      {failed && (
        <div role="alert" className={styles.section}>
          <p>The game could not be loaded.</p>
          <div className={controls.row}>
            <button type="button" className={controls.primary} onClick={retry}>Try again</button>
          </div>
        </div>
      )}
      {game === null && <p>This game does not exist, or you are not one of its players. <Link to="/profile">Your games</Link></p>}
      {game === undefined && !failed && <p role="status">Loading the game…</p>}
    </section>
  );
}

function Replay({ game: { states, history, names, viewer, aborted } }: { readonly game: SavedGame }) {
  const end = states.length - 1;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const running = playing && at < end;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setAt(at + 1), PACE);
    return () => clearTimeout(timer);
  }, [running, at]);

  const go = (to: number): void => {
    setPlaying(false);
    setAt(to);
  };
  const play = (): void => {
    if (at === end) setAt(0);
    setPlaying(!running);
  };
  return (
    <>
      <h1 className="visually-hidden">{names.A} against {names.B}</h1>
      <GameView
        session={{
          state: states[at]!, history: history.slice(0, at), names, viewer,
          controls: [], play: () => {}, aborted: aborted && at === end,
        }}
        actions={(
          <div className={styles.player}>
            <label htmlFor="replay-move">Move {at} of {end}</label>
            <input
              id="replay-move" type="range" min={0} max={end} value={at}
              onChange={(e) => go(Number(e.target.value))}
            />
            <div className={controls.row}>
              <button type="button" className={controls.button} disabled={at === 0} onClick={() => go(at - 1)}>Back</button>
              <button type="button" className={controls.primary} disabled={end === 0} onClick={play}>{running ? 'Pause' : 'Play'}</button>
              <button type="button" className={controls.button} disabled={at === end} onClick={() => go(at + 1)}>Forward</button>
              <Link to="/profile" className={controls.button}>All games</Link>
            </div>
          </div>
        )}
      />
    </>
  );
}
