import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { REASONS } from '../../game/text.ts';
import { useLoaded } from '../../services/useLoaded.ts';
import controls from '../../styles/controls.module.css';
import account from '../account/account.module.css';
import { AccountProblem, NeedsAccount } from '../account/AccountProblem.tsx';
import { useAccount } from '../account/accountStore.ts';
import { AvatarIcon } from '../account/AvatarIcon.tsx';
import { useAction } from '../online/useAction.ts';
import { loadGames, loadProfile, PAGE } from './api.ts';
import type { PastGame } from './api.ts';
import styles from './profile.module.css';
import { durationText, gamesIn, MODES, percent, summarize } from './stats.ts';
import type { PublicProfile } from './stats.ts';

/** A player's statistics. Without a name in the address, those of the signed-in player. */
export function ProfilePage() {
  const { status, profile } = useAccount();
  const { name = '' } = useParams();
  if (profile) return <Loaded key={`${profile.id} ${name}`} name={name} user={profile.id} />;
  return (
    <section className={styles.page}>
      <h1>Statistics</h1>
      <AccountProblem status={status} />
      {status === 'unavailable' && <p>Statistics are not available in this copy of chess-ish.</p>}
      {status === 'signedOut' && <NeedsAccount>To keep statistics and past games you need an account.</NeedsAccount>}
    </section>
  );
}

function Loaded({ name, user }: { readonly name: string; readonly user: string }) {
  const { value: profile, failed, retry } = useLoaded(loadProfile, name);
  if (profile) return <Profile profile={profile} own={profile.id === user} />;
  return (
    <section className={styles.page}>
      <h1>Statistics</h1>
      {failed && (
        <div role="alert" className={styles.section}>
          <p>The statistics could not be loaded.</p>
          <div className={controls.row}>
            <button type="button" className={controls.primary} onClick={retry}>Try again</button>
          </div>
        </div>
      )}
      {profile === null && <p>No player is called “{name}”.</p>}
      {profile === undefined && !failed && <p role="status">Loading statistics…</p>}
    </section>
  );
}

function Profile({ profile, own }: { readonly profile: PublicProfile; readonly own: boolean }) {
  const total = summarize(profile.stats);
  return (
    <section className={styles.page}>
      <header className={account.profile}>
        <span className={account.portrait}><AvatarIcon avatar={profile.avatar} /></span>
        <div>
          <h1>{profile.username}</h1>
          <p className={account.help}>
            Rating {profile.rating} after {profile.ratedGames} rated {profile.ratedGames === 1 ? 'game' : 'games'}.
            Member since {new Date(profile.memberSince).toLocaleDateString()}.
          </p>
        </div>
      </header>
      {total.games === 0
        ? <p>{own ? 'You have not finished a game yet. Online games and games against the bot are counted here.' : 'No finished games yet.'}</p>
        : <Statistics profile={profile} total={total} />}
      {own && total.games > 0 && <Games />}
      {own && total.games === 0 && (
        <div className={controls.row}><Link to="/play/bot" className={controls.primary}>Play against the bot</Link></div>
      )}
    </section>
  );
}

interface StatisticsProps {
  readonly profile: PublicProfile;
  readonly total: ReturnType<typeof summarize>;
}

function Statistics({ profile, total }: StatisticsProps) {
  const { wins, draws, losses, games } = total;
  return (
    <>
      <section className={styles.section}>
        <h2>Results</h2>
        <p className={styles.rate}>
          <strong>{percent(wins, games)}</strong> won of {games} {games === 1 ? 'game' : 'games'}
        </p>
        <div className={styles.bar} aria-hidden="true">
          {wins > 0 && <span className={styles.win} style={{ flexGrow: wins }} />}
          {draws > 0 && <span className={styles.draw} style={{ flexGrow: draws }} />}
          {losses > 0 && <span className={styles.loss} style={{ flexGrow: losses }} />}
        </div>
        <ul className={styles.legend} aria-label="Results">
          <li className={styles.win}>{wins} won</li>
          <li className={styles.draw}>{draws} drawn</li>
          <li className={styles.loss}>{losses} lost</li>
        </ul>
      </section>

      <section className={styles.section}>
        <h2>By opponent</h2>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Opponent</th><th scope="col">Games</th><th scope="col">Won</th>
              <th scope="col">Drawn</th><th scope="col">Lost</th><th scope="col">Win rate</th>
            </tr>
          </thead>
          <tbody>
            {profile.stats.toSorted((a, b) => gamesIn(b) - gamesIn(a)).map((s) => (
              <tr key={s.mode}>
                <th scope="row">{MODES[s.mode]}</th>
                <td>{gamesIn(s)}</td><td>{s.wins}</td><td>{s.draws}</td><td>{s.losses}</td>
                <td>{percent(s.wins, gamesIn(s))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className={styles.facts}>
          <dt>Against people</dt><dd>{total.againstHumans} {total.againstHumans === 1 ? 'game' : 'games'}</dd>
          <dt>Against the bot</dt><dd>{total.againstBots} {total.againstBots === 1 ? 'game' : 'games'}</dd>
          <dt>Played most</dt><dd>{MODES[total.favourite!]}</dd>
          <dt>Average game</dt><dd>{durationText(total.averageMs!)}</dd>
        </dl>
      </section>

      <section className={styles.section}>
        <h2>The Sentinel and lost turns</h2>
        <dl className={styles.facts}>
          <dt>Sentinel moves</dt><dd>{total.sentinelMoves}</dd>
          <dt>Enemy pieces frozen</dt><dd>{total.piecesFrozen}</dd>
          <dt>Own pieces disabled</dt><dd>{total.piecesDisabled}</dd>
        </dl>
      </section>
    </>
  );
}

const RESULTS = { win: 'Won against', draw: 'Drew with', loss: 'Lost to' } as const;
const loadFirst = () => loadGames();

function Games() {
  const first = useLoaded(loadFirst, '');
  const [more, setMore] = useState<readonly (readonly PastGame[])[]>([]);
  const { busy, error, run } = useAction();
  const pages = first.value ? [first.value, ...more] : [];
  const games = pages.flat();
  return (
    <section className={styles.section}>
      <h2>Past games</h2>
      {first.failed && (
        <div role="alert" className={styles.section}>
          <p>Your games could not be loaded.</p>
          <div className={controls.row}>
            <button type="button" className={controls.primary} onClick={first.retry}>Try again</button>
          </div>
        </div>
      )}
      {!first.value && !first.failed && <p role="status">Loading your games…</p>}
      <ul aria-label="Past games" className={styles.games}>
        {games.map((g) => <Game key={g.id} game={g} />)}
      </ul>
      {pages.at(-1)?.length === PAGE && (
        <div className={controls.row}>
          <button
            type="button" className={controls.button} disabled={busy}
            onClick={run(async () => {
              const page = await loadGames(games.at(-1));
              setMore((before) => [...before, page]);
            })}
          >
            Show older games
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Game({ game }: { readonly game: PastGame }) {
  const { id, mode, opponent, level, result, reason, ply, durationMs, endedAt, delta } = game;
  const other = opponent ?? `the bot (${level})`;
  return (
    <li className={styles.game} data-result={result}>
      <span>
        <strong>
          {RESULTS[result]} {opponent ? <Link to={`/player/${opponent}`}>{opponent}</Link> : other}
        </strong>
        {delta !== null && <span className={styles.delta}> {delta > 0 ? `+${delta}` : delta}</span>}
        <br />
        <span className={account.help}>
          {REASONS[reason]}. {ply} moves, {durationText(durationMs)}, {new Date(endedAt).toLocaleDateString()}
          {mode === 'friend' && ', friendly'}
        </span>
      </span>
      <Link to={`/replay/${id}`} className={controls.button} aria-label={`Watch the game against ${other}`}>Watch</Link>
    </li>
  );
}
