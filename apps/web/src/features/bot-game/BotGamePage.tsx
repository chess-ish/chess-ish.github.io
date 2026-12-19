import { LEVELS } from '@chess-ish/bot';
import type { Level } from '@chess-ish/bot';
import { opponent } from '@chess-ish/engine';
import type { Seat } from '@chess-ish/engine';
import { secureRandom } from '@chess-ish/engine/secure';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { GameView } from '../../game/GameView.tsx';
import { figure } from '../../game/board/figure.ts';
import { PieceIcon } from '../../game/board/PieceIcon.tsx';
import type { GameSession } from '../../game/session.ts';
import controls from '../../styles/controls.module.css';
import { useAccount } from '../account/accountStore.ts';
import menu from '../menu/MenuPage.module.css';
import styles from './bot.module.css';
import { counts, useBotGame } from './botGameStore.ts';
import type { BotGame } from './botGameStore.ts';
import { sendResults, useDeliveries } from './results.ts';
import { think } from './thinker.ts';

const LEVEL_TEXT: Readonly<Record<Level, { readonly name: string; readonly about: string }>> = {
  easy: { name: 'Easy', about: 'Looks one move ahead and often misjudges.' },
  medium: { name: 'Medium', about: 'Sees simple threats but makes mistakes.' },
  hard: { name: 'Hard', about: 'Looks several moves ahead and punishes mistakes.' },
  expert: { name: 'Expert', about: 'Thinks longest and looks furthest ahead.' },
};
const LEVEL_FIGURE = { easy: 'pawn', medium: 'knight', hard: 'rook', expert: 'queen' } as const;
const SIDES = { A: 'White', B: 'Black', random: 'Random' } as const;
type Side = keyof typeof SIDES;

/** Answers that come at once are hard to follow, so the bot takes at least this long. */
const SHORTEST_THOUGHT = 600;

export function BotGamePage() {
  const game = useBotGame((s) => s.game);
  const player = useAccount((s) => s.profile?.id ?? null);
  // Results that could not be sent earlier get another chance.
  useEffect(() => { if (player) void sendResults(player); }, [player]);
  return game ? <Game key={game.id} game={game} /> : <Setup />;
}

function Setup() {
  const { status, profile } = useAccount();
  const start = useBotGame((s) => s.start);
  const [level, setLevel] = useState<Level>('medium');
  const [side, setSide] = useState<Side>('A');
  return (
    <form
      className={`${menu.menu} ${styles.setup}`}
      onSubmit={(event) => {
        event.preventDefault();
        const seat: Seat = side === 'random' ? (secureRandom.int(2) ? 'A' : 'B') : side;
        start(level, seat, profile?.id ?? null);
      }}
    >
      <h1>Play against the bot</h1>
      <fieldset className={styles.choices}>
        <legend>Level</legend>
        {LEVELS.map((value) => (
          <label key={value} className={styles.choice}>
            <input type="radio" name="level" checked={level === value} onChange={() => setLevel(value)} />
            <span className={styles.figure}><PieceIcon occupant={figure(LEVEL_FIGURE[value])} /></span>
            <span><strong>{LEVEL_TEXT[value].name}</strong><br />{LEVEL_TEXT[value].about}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className={styles.choices}>
        <legend>You start as</legend>
        <div className={controls.row}>
          {(Object.keys(SIDES) as Side[]).map((value) => (
            <label key={value} className={styles.choice}>
              <input type="radio" name="side" checked={side === value} onChange={() => setSide(value)} />
              <span>{SIDES[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {status === 'signedOut' && (
        <p className={styles.small}><Link to="/login">Log in</Link> first if you want the result in your statistics.</p>
      )}
      {status === 'signedIn' && <p className={styles.small}>The result counts in your bot statistics, never in your rating.</p>}
      <button type="submit" className={controls.primary} disabled={status === 'loading'}>Start game</button>
    </form>
  );
}

function Game({ game }: { readonly game: BotGame }) {
  const { play, resign, clear } = useBotGame();
  const profile = useAccount((s) => s.profile);
  const { state, history, seat, level } = game;
  const bot = opponent(seat);
  const thinking = !state.outcome && state.turn === bot;
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!thinking || failed) return;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = think(state, level, (move) => {
      timer = setTimeout(() => play(move), Math.max(0, SHORTEST_THOUGHT - (Date.now() - started)));
    }, () => setFailed(true));
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [thinking, failed, state, level, play]);

  const you = profile && profile.id === game.player ? profile.username : 'You';
  const botName = `Bot (${LEVEL_TEXT[level].name})`;
  const names = seat === 'A' ? { A: you, B: botName } : { A: botName, B: you };
  const note = thinking && !failed ? 'thinking…' : '';
  const session: GameSession = {
    state, history, names, viewer: seat,
    controls: state.outcome ? [] : [seat],
    play,
    notes: seat === 'A' ? { A: '', B: note } : { A: note, B: '' },
  };
  const started = state.ply >= 2;

  return (
    <>
      <h1 className="visually-hidden">Game against the bot</h1>
      <GameView
        session={session}
        actions={(
          <div className={styles.actions}>
            {failed && (
              <div role="alert">
                <p>The bot stopped unexpectedly. Your game is safe.</p>
                <button type="button" className={controls.primary} onClick={() => setFailed(false)}>Let it try again</button>
              </div>
            )}
            {state.outcome ? (
              <>
                <Saving game={game} />
                <div className={controls.row}>
                  <button type="button" className={controls.primary} onClick={clear}>New game</button>
                  <Link to="/" className={controls.button}>Menu</Link>
                </div>
              </>
            ) : asking ? (
              <div role="group" aria-label="Please confirm">
                <p>{started ? 'Resign? The bot will win.' : 'Call the game off? It will not count.'}</p>
                <div className={controls.row}>
                  <button
                    type="button" className={controls.primary}
                    onClick={() => { setAsking(false); if (started) resign(); else clear(); }}
                  >
                    {started ? 'Resign' : 'Call off'}
                  </button>
                  <button type="button" className={controls.button} onClick={() => setAsking(false)}>Keep playing</button>
                </div>
              </div>
            ) : (
              <div className={controls.row}>
                <button type="button" className={controls.button} onClick={() => setAsking(true)}>
                  {started ? 'Resign' : 'Call off'}
                </button>
              </div>
            )}
          </div>
        )}
      />
    </>
  );
}

/** Whether the finished game reached the player's statistics. */
function Saving({ game }: { readonly game: BotGame }) {
  const delivery = useDeliveries((s) => s[game.id]);
  const player = useAccount((s) => s.profile?.id ?? null);
  if (!counts(game)) {
    return game.player === null ? <p className={styles.small}>Played without an account, so it is not in any statistics.</p> : null;
  }
  switch (delivery) {
    case 'saved': return <p role="status" className={styles.small}>Saved in your bot statistics.</p>;
    case 'sending': return <p role="status" className={styles.small}>Saving the result…</p>;
    case 'refused': return <p role="alert">The server did not accept this game, so it is not in your statistics.</p>;
    case 'waiting': return (
      <div role="alert">
        <p>The result could not be saved yet. It is kept on this device.</p>
        {player && player === game.player
          ? <button type="button" className={controls.button} onClick={() => void sendResults(player)}>Try again</button>
          : <p>Log in with the account you played with to save it.</p>}
      </div>
    );
    case undefined: return null;
  }
}
