import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { clockText } from '../../game/text.ts';
import controls from '../../styles/controls.module.css';
import { AccountForm, Field } from '../account/AccountForm.tsx';
import { useAccount } from '../account/accountStore.ts';
import type { Profile } from '../account/accountStore.ts';
import { errorText } from './api.ts';
import { InvitationActions } from './InvitationActions.tsx';
import { cancelInvitation, refreshLobby, sendInvitation, useLobby } from './lobbyStore.ts';
import type { Lobby } from './lobbyStore.ts';
import styles from './online.module.css';
import { useMatchmaking } from './useMatchmaking.ts';

export function OnlinePage() {
  const { status, profile } = useAccount();
  return (
    <section className={styles.page}>
      <h1>Play online</h1>
      {status === 'signedIn' && <OnlineMenu profile={profile} />}
      {status === 'loading' && <p role="status">Loading your account…</p>}
      {status === 'error' && <p role="alert">Your account could not be loaded. <Link to="/account">Try again</Link></p>}
      {status === 'unavailable' && <p>Online play is not available in this copy of chess-ish.</p>}
      {status === 'signedOut' && (
        <>
          <p>To play against others you need an account. A username and a password are enough.</p>
          <div className={controls.row}>
            <Link to="/register" className={controls.primary}>Create an account</Link>
            <Link to="/login" className={controls.button}>Log in</Link>
          </div>
        </>
      )}
    </section>
  );
}

function OnlineMenu({ profile }: { readonly profile: Profile }) {
  const lobby = useLobby((s) => s.lobby);
  useEffect(() => void refreshLobby(), []);
  useOpenNewGame(lobby);
  return (
    <>
      {lobby && lobby.games.length > 0 && (
        <section className={styles.section}>
          <h2>Running games</h2>
          <ul>
            {lobby.games.map((g) => (
              <li key={g.id} className={styles.item}>
                <span><strong>{g.opponent}</strong>{g.yourTurn && ', your turn'}</span>
                <Link to={`/game/${g.id}`} className={controls.primary} aria-label={`Continue against ${g.opponent}`}>Continue</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!lobby?.games.some((g) => g.mode === 'random') && <RandomOpponent rating={profile.rating} />}
      <Invitations lobby={lobby} />
      <p className={styles.small}>Each player has 10 minutes, plus 5 seconds for every move.</p>
    </>
  );
}

/** Opens a game that starts while this page is open, for example after an accepted invitation. */
function useOpenNewGame(lobby: Lobby | null): void {
  const navigate = useNavigate();
  const known = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!lobby) return;
    const started = known.current && lobby.games.find((g) => !known.current?.has(g.id));
    known.current = new Set(lobby.games.map((g) => g.id));
    if (started) void navigate(`/game/${started.id}`);
  }, [lobby, navigate]);
}

function RandomOpponent({ rating }: { readonly rating: number }) {
  const { since, error, search, cancel } = useMatchmaking();
  return (
    <section className={styles.section}>
      <h2>Random opponent</h2>
      <p>A rated game against someone of similar strength. Your rating is {rating}.</p>
      {error && <p role="alert">{error}</p>}
      {since === null ? (
        <button type="button" className={controls.primary} onClick={search}>Find an opponent</button>
      ) : (
        <div className={styles.item}>
          <span>
            <span role="status">Looking for an opponent…</span> <Waiting since={since} />
          </span>
          <button type="button" className={controls.button} onClick={cancel}>Cancel</button>
        </div>
      )}
    </section>
  );
}

function Waiting({ since }: { readonly since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return <span role="timer" aria-label="Waiting time">{clockText(now - since)}</span>;
}

function Invitations({ lobby }: { readonly lobby: Lobby | null }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <section className={styles.section}>
      <h2>Invite a player</h2>
      <p>Friendly games do not change your rating. Invitations stay open for 10 minutes.</p>
      {lobby && lobby.received.length > 0 && (
        <ul aria-label="Received invitations">
          {lobby.received.map(({ id, player }) => (
            <li key={id} className={styles.item}>
              <span><strong>{player}</strong> invites you</span>
              <InvitationActions id={id} player={player} />
            </li>
          ))}
        </ul>
      )}
      {lobby && lobby.sent.length > 0 && (
        <ul aria-label="Sent invitations">
          {lobby.sent.map(({ id, player }) => (
            <li key={id} className={styles.item}>
              <span>Waiting for <strong>{player}</strong></span>
              <button
                type="button" className={controls.button} aria-label={`Cancel the invitation to ${player}`}
                onClick={() => {
                  setError(null);
                  cancelInvitation(id).catch((e: unknown) => setError(errorText(e)));
                }}
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
      <AccountForm submitLabel="Send invitation" describeError={errorText} onSubmit={(f) => sendInvitation(f('player').trim())}>
        <Field label="Username" name="player" autoComplete="off" maxLength={20} />
      </AccountForm>
    </section>
  );
}
