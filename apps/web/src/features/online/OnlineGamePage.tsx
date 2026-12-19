import { opponent } from '@chess-ish/engine';
import type { Seat } from '@chess-ish/engine';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useStore } from 'zustand';
import { GameView } from '../../game/GameView.tsx';
import type { GameSession } from '../../game/session.ts';
import { Loading } from '../../app/States.tsx';
import controls from '../../styles/controls.module.css';
import { loadProfile, useAccount } from '../account/accountStore.ts';
import { gameServer } from './api.ts';
import type { GameCommand, Snapshot } from './api.ts';
import styles from './online.module.css';
import { createOnlineGame, seatOf } from './onlineGame.ts';

/** When a missing opponent is mentioned, and when the server lets one claim the win. */
const AWAY = 25_000;
const GONE = 90_000;

export function OnlineGamePage() {
  const { id = '' } = useParams();
  const { status, profile } = useAccount();
  if (status === 'signedIn') return <OnlineGame key={id} gameId={id} userId={profile.id} />;
  return (
    <section className={styles.page}>
      <h1>Online game</h1>
      {status === 'loading' ? <Loading>Loading…</Loading> : <p>Please <Link to="/login">log in</Link> to see this game.</p>}
    </section>
  );
}

function OnlineGame({ gameId, userId }: { readonly gameId: string; readonly userId: string }) {
  const control = useMemo(() => createOnlineGame(gameServer(gameId), userId), [gameId, userId]);
  useEffect(() => control.start(), [control]);
  const online = useStore(control.store);
  const { game, history, pending, connected, message } = online;

  const finished = game !== null && game.status !== 'active';
  // The rating may have changed, so the account page and menu need it again.
  useEffect(() => { if (finished) void loadProfile(); }, [finished]);

  if (!game) {
    return (
      <section className={styles.page}>
        <h1>Online game</h1>
        {online.phase === 'missing'
          ? <p>This game does not exist, or you are not one of its players. <Link to="/play/online">Play online</Link></p>
          : <Loading>{connected ? 'Loading the game…' : 'No connection. Trying again…'}</Loading>}
      </section>
    );
  }

  const seat = seatOf(game, userId);
  const active = game.status === 'active';
  const away = active && online.opponentAwayMs > AWAY;
  const note = (s: Seat): string => {
    const { rating, delta } = game.players[s];
    if (s !== seat && away) return 'not connected';
    if (!game.rated || rating === null) return '';
    return delta === null ? `${rating}` : `${rating + delta} (${delta < 0 ? '−' : '+'}${Math.abs(delta)})`;
  };
  const state = pending?.state ?? game.state;
  const session: GameSession = {
    state,
    history: pending ? [...history, pending.entry] : history,
    names: { A: game.players.A.name, B: game.players.B.name },
    viewer: seat,
    controls: active && !pending ? [seat] : [],
    play: control.play,
    // While a move is on its way the server's clock still runs for the player who made it.
    clocks: { left: game.clocks, at: online.receivedAt, running: active ? game.state.turn : null },
    notes: { A: note('A'), B: note('B') },
    aborted: game.status === 'aborted',
  };

  return (
    <>
      <h1 className="visually-hidden">Game against {game.players[opponent(seat)].name}</h1>
      <GameView
        session={session}
        actions={(
          <div className={styles.actions}>
            {!connected && active && <p role="status" className={styles.warning}>Connection lost. Reconnecting…</p>}
            {message && <p role="alert" className={styles.warning}>{message}</p>}
            {active
              ? <Actions key={game.state.ply} game={game} seat={seat} gone={online.opponentAwayMs > GONE} run={control.command} />
              : (
                <div className={controls.row}>
                  <Link to="/play/online" className={controls.primary}>Play again</Link>
                  <Link to="/" className={controls.button}>Menu</Link>
                </div>
              )}
          </div>
        )}
      />
    </>
  );
}

interface ActionsProps {
  readonly game: Snapshot;
  readonly seat: Seat;
  readonly gone: boolean;
  readonly run: (command: GameCommand) => Promise<void>;
}

function Actions({ game, seat, gone, run }: ActionsProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const started = game.state.ply >= 2;
  const opponentName = game.players[opponent(seat)].name;
  const button = (command: GameCommand, label: string, primary = false) => (
    <button
      type="button" className={primary ? controls.primary : controls.button} disabled={busy}
      onClick={() => {
        setBusy(true);
        setAsking(false);
        void run(command).finally(() => setBusy(false));
      }}
    >
      {label}
    </button>
  );
  if (asking) {
    return (
      <div role="group" aria-label="Please confirm">
        <p>{started ? `Resign? ${opponentName} will win.` : 'Call the game off? It will not count.'}</p>
        <div className={controls.row}>
          {button('resign_game', started ? 'Resign' : 'Call off', true)}
          <button type="button" className={controls.button} onClick={() => setAsking(false)}>Keep playing</button>
        </div>
      </div>
    );
  }
  return (
    <>
      {gone && (
        <div className={styles.item}>
          <span>{opponentName} has left.</span>
          {button('claim_abandoned', started ? 'Claim the win' : 'End the game', true)}
        </div>
      )}
      {game.drawOfferBy === opponent(seat) && (
        <div role="group" aria-label="Draw offer" className={styles.item}>
          <span>{opponentName} offers a draw.</span>
          <span className={controls.row}>{button('offer_draw', 'Accept', true)}{button('decline_draw', 'Decline')}</span>
        </div>
      )}
      <div className={controls.row}>
        {started && game.drawOfferBy === null && button('offer_draw', 'Offer draw')}
        {game.drawOfferBy === seat && <span role="status" className={styles.small}>Draw offered.</span>}
        <button type="button" className={controls.button} onClick={() => setAsking(true)}>{started ? 'Resign' : 'Call off'}</button>
      </div>
    </>
  );
}
