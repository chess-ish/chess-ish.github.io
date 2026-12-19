import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Loading, Problem, Retry } from '../../app/States.tsx';
import controls from '../../styles/controls.module.css';
import { AccountForm, Field } from '../account/AccountForm.tsx';
import { AccountProblem, NeedsAccount } from '../account/AccountProblem.tsx';
import { useAccount } from '../account/accountStore.ts';
import { AvatarIcon } from '../account/AvatarIcon.tsx';
import { errorText } from '../online/api.ts';
import { cancelInvitation, refreshLobby, sendInvitation, useLobby } from '../online/lobbyStore.ts';
import type { Lobby } from '../online/lobbyStore.ts';
import online from '../online/online.module.css';
import { useAction } from '../online/useAction.ts';
import { useOpenNewGame } from '../online/useOpenNewGame.ts';
import styles from './friends.module.css';
import {
  answerFriendRequest, cancelFriendRequest, refreshFriends, removeFriend, searchPlayers,
  sendFriendRequest, useFriends,
} from './friendsStore.ts';
import type { FoundPlayer, Friend, FriendRequest, Friends } from './friendsStore.ts';

/** Changes to the list arrive as messages. Only who is online has to be asked for. */
const REFRESH = 30_000;

export function FriendsPage() {
  const status = useAccount((s) => s.status);
  return (
    <section className={online.page}>
      <h1>Friends</h1>
      {status === 'signedIn' && <SignedIn />}
      <AccountProblem status={status} />
      {status === 'unavailable' && <p>Friends are not available in this copy of chess-ish.</p>}
      {status === 'signedOut' && <NeedsAccount>To have friends here you need an account.</NeedsAccount>}
    </section>
  );
}

function SignedIn() {
  const { list, failed } = useFriends();
  const lobby = useLobby((s) => s.lobby);
  useOpenNewGame(lobby);
  useEffect(() => {
    void refreshLobby();
    void refreshFriends();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshFriends();
    }, REFRESH);
    return () => clearInterval(timer);
  }, []);
  if (!list) {
    return failed
      ? <Problem text="Your friends could not be loaded."><Retry onClick={() => void refreshFriends()} /></Problem>
      : <Loading>Loading your friends…</Loading>;
  }
  const { friends, received, sent } = list;
  return (
    <>
      {received.length > 0 && (
        <section className={online.section}>
          <h2>Requests</h2>
          <ul aria-label="Received friend requests">
            {received.map((r) => <Received key={r.id} request={r} />)}
          </ul>
        </section>
      )}
      <section className={online.section}>
        <h2>Your friends</h2>
        {friends.length === 0
          ? <p>No friends yet. Search for a player below and send a request.</p>
          : <ul aria-label="Friends">{friends.map((f) => <FriendRow key={f.id} friend={f} lobby={lobby} />)}</ul>}
      </section>
      <Search list={list} />
      {sent.length > 0 && (
        <section className={online.section}>
          <h2>Waiting for an answer</h2>
          <ul aria-label="Sent friend requests">
            {sent.map((r) => <Sent key={r.id} request={r} />)}
          </ul>
        </section>
      )}
    </>
  );
}

function Received({ request: { id, player } }: { readonly request: FriendRequest }) {
  const { busy, error, run } = useAction();
  return (
    <li className={online.item}>
      <span><strong>{player}</strong> wants to be your friend</span>
      <span className={controls.row}>
        <button
          type="button" className={controls.primary} disabled={busy} aria-label={`Accept ${player}'s friend request`}
          onClick={run(() => answerFriendRequest(id, true))}
        >
          Accept
        </button>
        <button
          type="button" className={controls.button} disabled={busy} aria-label={`Decline ${player}'s friend request`}
          onClick={run(() => answerFriendRequest(id, false))}
        >
          Decline
        </button>
      </span>
      {error && <p role="alert" className={controls.note}>{error}</p>}
    </li>
  );
}

function Sent({ request: { id, player } }: { readonly request: FriendRequest }) {
  const { busy, error, run } = useAction();
  return (
    <li className={online.item}>
      <span><strong>{player}</strong></span>
      <button
        type="button" className={controls.button} disabled={busy} aria-label={`Cancel the friend request to ${player}`}
        onClick={run(() => cancelFriendRequest(id))}
      >
        Cancel
      </button>
      {error && <p role="alert" className={controls.note}>{error}</p>}
    </li>
  );
}

const Player = ({ player, children }: { readonly player: FoundPlayer; readonly children?: ReactNode }) => (
  <span className={styles.player}>
    <span className={styles.avatar}><AvatarIcon avatar={player.avatar} /></span>
    <span className={styles.about}><strong><Link to={`/player/${player.username}`}>{player.username}</Link></strong><br />{children}Rating {player.rating}</span>
  </span>
);

function FriendRow({ friend, lobby }: { readonly friend: Friend; readonly lobby: Lobby | null }) {
  const { busy, error, run } = useAction();
  const [removing, setRemoving] = useState(false);
  const { id, username } = friend;
  const game = lobby?.games.find((g) => g.mode === 'friend' && g.opponent === username);
  const invited = lobby?.sent.find((i) => i.player === username);
  // Their own invitation is answered in the banner at the top of the page.
  const invites = lobby?.received.some((i) => i.player === username);
  return (
    <li className={online.item}>
      <Player player={friend}>
        <span className={friend.online ? styles.online : styles.offline}>{friend.online ? 'Online' : 'Offline'}</span>{' · '}
      </Player>
      {removing ? (
        <span role="group" aria-label="Please confirm" className={controls.row}>
          <button
            type="button" className={controls.primary} disabled={busy}
            onClick={run(() => removeFriend(id))}
          >
            Remove {username}
          </button>
          <button type="button" className={controls.button} disabled={busy} onClick={() => setRemoving(false)}>Keep</button>
        </span>
      ) : (
        <span className={controls.row}>
          {game
            ? <Link to={`/game/${game.id}`} className={controls.primary} aria-label={`Go to the game against ${username}`}>Go to game</Link>
            : invited
              ? (
                <button
                  type="button" className={controls.button} disabled={busy} aria-label={`Cancel the invitation to ${username}`}
                  onClick={run(() => cancelInvitation(invited.id))}
                >
                  Cancel invitation
                </button>
              )
              : !invites && (
                <button
                  type="button" className={controls.primary} disabled={busy} aria-label={`Invite ${username} to a game`}
                  onClick={run(() => sendInvitation(username))}
                >
                  Invite
                </button>
              )}
          <button
            type="button" className={controls.button} disabled={busy} aria-label={`Remove ${username} from your friends`}
            onClick={() => setRemoving(true)}
          >
            Remove
          </button>
        </span>
      )}
      {invited && <p role="status" className={online.small}>Waiting for {username} to accept. The invitation stays open for 10 minutes.</p>}
      {error && <p role="alert" className={controls.note}>{error}</p>}
    </li>
  );
}

function Search({ list }: { readonly list: Friends }) {
  const [found, setFound] = useState<{ readonly query: string; readonly players: readonly FoundPlayer[] } | null>(null);
  return (
    <section className={online.section}>
      <h2>Find players</h2>
      <AccountForm
        submitLabel="Search" describeError={errorText}
        onSubmit={async (f) => {
          const query = f('query').trim();
          setFound({ query, players: await searchPlayers(query) });
        }}
      >
        <Field label="Username" name="query" autoComplete="off" minLength={2} maxLength={20} help="The first letters are enough." />
      </AccountForm>
      <div aria-live="polite">
        {found?.players.length === 0 && <p>No player’s name begins with “{found.query}”.</p>}
        {found && found.players.length > 0 && (
          <ul aria-label="Search results">
            {found.players.map((p) => <Found key={p.id} player={p} list={list} />)}
          </ul>
        )}
      </div>
    </section>
  );
}

function Found({ player, list }: { readonly player: FoundPlayer; readonly list: Friends }) {
  const { busy, error, run } = useAction();
  const { id, username } = player;
  const received = list.received.some((r) => r.player === username);
  const note = list.friends.some((f) => f.id === id) ? 'Your friend'
    : list.sent.some((r) => r.player === username) ? 'Request sent' : null;
  return (
    <li className={online.item}>
      <Player player={player} />
      {note ? <span className={online.small}>{note}</span> : (
        <button
          type="button" className={controls.button} disabled={busy}
          aria-label={received ? `Accept ${username} as a friend` : `Add ${username} as a friend`}
          onClick={run(() => sendFriendRequest(username))}
        >
          {received ? 'Accept request' : 'Add friend'}
        </button>
      )}
      {error && <p role="alert" className={controls.note}>{error}</p>}
    </li>
  );
}
