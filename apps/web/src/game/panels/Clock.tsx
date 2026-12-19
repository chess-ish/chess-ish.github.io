import type { Seat } from '@chess-ish/engine';
import { useEffect, useState } from 'react';
import type { Clocks } from '../session.ts';
import { clockText } from '../text.ts';
import styles from './panels.module.css';

const LOW = 30_000;

/** Counts down on its own; the server decides when time is really over. */
export function Clock({ clocks, seat }: { readonly clocks: Clocks; readonly seat: Seat }) {
  const running = clocks.running === seat;
  const [now, setNow] = useState(clocks.at);
  useEffect(() => {
    if (!running) return;
    const tick = (): void => setNow(performance.now());
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [running, clocks]);
  const left = clocks.left[seat] - (running ? Math.max(0, now - clocks.at) : 0);
  const look = running ? (left < LOW ? styles.low : styles.running) : '';
  return (
    <span role="timer" aria-label="Time left" className={`${styles.clock} ${look}`}>{clockText(left)}</span>
  );
}
