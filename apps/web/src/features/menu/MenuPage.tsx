import { Link } from 'react-router';
import { useAccount } from '../account/accountStore.ts';
import { useBotGame } from '../bot-game/botGameStore.ts';
import controls from '../../styles/controls.module.css';
import { useLocalGame } from '../local-game/localGameStore.ts';
import styles from './MenuPage.module.css';

/** Lists only what works. Later phases add their modes here. */
export function MenuPage() {
  const unfinished = useLocalGame((s) => s.game !== null && s.game.history.length > 0 && !s.game.state.outcome);
  const unfinishedBot = useBotGame((s) => s.game !== null && s.game.history.length > 0 && !s.game.state.outcome);
  const status = useAccount((s) => s.status);
  return (
    <section className={styles.menu}>
      <h1 className={styles.title}>chess-ish</h1>
      <p className={styles.lead}>
        Chess, except the board turns every five moves, a random piece drops out every ten,
        and the Sentinel freezes whatever it sees.
      </p>
      <nav className={styles.modes} aria-label="Play">
        {status !== 'unavailable' && <Link to="/play/online" className={controls.primary}>Play online</Link>}
        {status !== 'unavailable' && <Link to="/friends" className={controls.button}>Play with friends</Link>}
        <Link to="/play/bot" className={controls.button}>
          {unfinishedBot ? 'Continue game against the bot' : 'Play against the bot'}
        </Link>
        <Link to="/play/local" className={controls.button}>
          {unfinished ? 'Continue two-player game' : 'Two players, one device'}
        </Link>
        <Link to="/tutorial" className={controls.button}>Tutorial</Link>
        {status !== 'unavailable' && <Link to="/profile" className={controls.button}>Statistics</Link>}
        {status === 'signedOut' && <Link to="/register" className={controls.button}>Create an account</Link>}
        <Link to="/settings" className={controls.button}>Settings</Link>
      </nav>
    </section>
  );
}
