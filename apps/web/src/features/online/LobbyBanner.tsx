import { Link, useLocation } from 'react-router';
import controls from '../../styles/controls.module.css';
import { InvitationActions } from './InvitationActions.tsx';
import { useLobby } from './lobbyStore.ts';
import styles from './online.module.css';

/** Invitations and waiting games, on every page except the one that lists them. */
export function LobbyBanner() {
  const lobby = useLobby((s) => s.lobby);
  const { pathname } = useLocation();
  if (!lobby || pathname === '/play/online') return null;
  const games = lobby.games.filter((g) => pathname !== `/game/${g.id}`);
  return (
    <div aria-live="polite">
      {lobby.received.map(({ id, player }) => (
        <div key={id} className={styles.banner}>
          <span><strong>{player}</strong> invites you to a game.</span>
          <InvitationActions id={id} player={player} />
        </div>
      ))}
      {games.map(({ id, opponent }) => (
        <div key={id} className={styles.banner}>
          <span>Your game against <strong>{opponent}</strong> is running.</span>
          <Link to={`/game/${id}`} className={controls.primary}>Go to game</Link>
        </div>
      ))}
    </div>
  );
}
