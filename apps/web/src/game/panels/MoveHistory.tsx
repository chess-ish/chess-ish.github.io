import { useEffect, useRef } from 'react';
import type { GameSession, HistoryEntry } from '../session.ts';
import styles from './panels.module.css';

function MoveCell({ entry }: { readonly entry: HistoryEntry | undefined }) {
  if (!entry) return <td aria-label="No move yet" />;
  const has = (type: string): boolean => entry.events.some((e) => e.type === type);
  return (
    <td>
      {entry.notation}
      {has('rotated') && <span className={styles.tag}>turn</span>}
      {has('disabled') && <span className={`${styles.tag} ${styles.tagDisabled}`}>disable</span>}
    </td>
  );
}

export function MoveHistory({ history, names }: Pick<GameSession, 'history' | 'names'>) {
  const scroller = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [history.length]);

  // Seat A always makes the odd moves, whatever colour it currently plays.
  const rounds = Array.from({ length: Math.ceil(history.length / 2) }, (_, i) => i);
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable with the keyboard
    <section className={styles.history} ref={scroller} tabIndex={0} aria-label="Move history">
      {history.length === 0 ? <p className={styles.empty}>No moves yet.</p> : (
        <table>
          <thead>
            <tr><th scope="col">#</th><th scope="col">{names.A}</th><th scope="col">{names.B}</th></tr>
          </thead>
          <tbody>
            {rounds.map((i) => (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                <MoveCell entry={history[i * 2]} />
                <MoveCell entry={history[i * 2 + 1]} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
