import { findPiece, frozenSquares, isInCheck, isPiece, squareName } from '@chess-ish/engine';
import type { GameSession } from '../session.ts';
import { countdowns, noticesFor, statusText } from '../text.ts';
import styles from './panels.module.css';

const moves = (n: number): string => (n === 1 ? 'after this move' : `in ${n} moves`);

interface StatusPanelProps {
  readonly session: GameSession;
  readonly message: string | null;
}

export function StatusPanel({ session, message }: StatusPanelProps) {
  const { state, history, names } = session;
  const next = countdowns(state.ply);
  const notices = noticesFor(history.at(-1), state, names);
  const frozen = frozenSquares(state);
  const disabledAt = state.disabled && findPiece(state.board, state.disabled.pieceId);
  const disabled = disabledAt === null ? null : state.board[disabledAt];
  const headline = state.outcome ? styles.ended : isInCheck(state) ? styles.inCheck : '';
  return (
    <section className={styles.status} aria-label="Game status">
      <div aria-live="polite" className={styles.live}>
        <p className={`${styles.headline} ${headline}`}>
          {session.aborted ? 'Game called off. It does not count.' : statusText(state, names)}
        </p>
        {notices.map(({ kind, text }) => (
          <p key={text} className={`${styles.notice} ${styles[kind]}`}>{text}</p>
        ))}
        {message && <p className={`${styles.notice} ${styles.refused}`}>{message}</p>}
      </div>
      <dl className={styles.facts}>
        {!state.outcome && !session.aborted && (
          <>
            <dt>Board turns</dt>
            <dd>{moves(next.rotation)}</dd>
            <dt>Random disable</dt>
            <dd>{moves(next.disable)}, {names[next.disableSeat]}</dd>
          </>
        )}
        <dt>Disabled piece</dt>
        <dd>
          {isPiece(disabled) && state.disabled && disabledAt !== null
            ? `${disabled.type} on ${squareName(disabledAt)}, ${state.disabled.movesLeft} ${state.disabled.movesLeft === 1 ? 'move' : 'moves'} left`
            : 'none'}
        </dd>
        <dt>Sentinel</dt>
        <dd>
          {state.sentinelActive
            ? `awake, freezing ${frozen.length ? frozen.map(squareName).join(', ') : 'nothing'}`
            : 'asleep until someone moves it'}
        </dd>
      </dl>
    </section>
  );
}
