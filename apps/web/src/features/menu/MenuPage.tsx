import type { Occupant } from '@chess-ish/engine';
import { Link } from 'react-router';
import { figure as white } from '../../game/board/figure.ts';
import { PieceIcon } from '../../game/board/PieceIcon.tsx';
import controls from '../../styles/controls.module.css';
import { useAccount } from '../account/accountStore.ts';
import { useBotGame } from '../bot-game/botGameStore.ts';
import { useLocalGame } from '../local-game/localGameStore.ts';
import { DemoBoard } from './DemoBoard.tsx';
import styles from './MenuPage.module.css';

interface EntryProps {
  readonly to: string;
  readonly figure: Occupant;
  readonly label: string;
  readonly about: string;
}

const Entry = ({ to, figure, label, about }: EntryProps) => (
  <li className={styles.entry}>
    <span className={styles.figure}><PieceIcon occupant={figure} /></span>
    <span>
      <Link to={to}>{label}</Link>
      <span className={styles.about}>{about}</span>
    </span>
  </li>
);

export function MenuPage() {
  const unfinished = useLocalGame((s) => s.game !== null && s.game.history.length > 0 && !s.game.state.outcome);
  const unfinishedBot = useBotGame((s) => s.game !== null && s.game.history.length > 0 && !s.game.state.outcome);
  const status = useAccount((s) => s.status);
  const online = status !== 'unavailable';
  return (
    <div className={styles.home}>
      <section className={styles.intro}>
        <h1 className={styles.title}>chess-ish</h1>
        <p className={styles.lead}>
          Chess, except you swap armies with your opponent every five moves, a random piece drops out every ten,
          and the Sentinel freezes whatever it sees.
        </p>
        <div className={controls.row}>
          {online
            ? <Link to="/play/online" className={controls.primary}>Play online</Link>
            : <Link to="/play/bot" className={controls.primary}>Play</Link>}
          {status === 'signedOut' && <Link to="/register" className={controls.button}>Create an account</Link>}
        </div>
        <nav aria-label="Play">
          <ul className={styles.entries}>
            {online && <Entry to="/friends" figure={white('knight')} label="Play with friends" about="Find players and invite them" />}
            <Entry
              to="/play/bot" figure={white('rook')} about="Four levels, from easy to expert"
              label={unfinishedBot ? 'Continue game against the bot' : 'Play against the bot'}
            />
            <Entry
              to="/play/local" figure={white('pawn')} about="Side by side, no account needed"
              label={unfinished ? 'Continue two-player game' : 'Two players, one device'}
            />
            <Entry to="/tutorial" figure="sentinel" label="Tutorial" about="Learn the rules on a real board" />
            {online && <Entry to="/profile" figure={white('queen')} label="Statistics" about="Your results and past games" />}
            <Entry to="/settings" figure={white('bishop')} label="Settings" about="Board, view and sounds" />
          </ul>
        </nav>
      </section>
      <DemoBoard />
    </div>
  );
}
