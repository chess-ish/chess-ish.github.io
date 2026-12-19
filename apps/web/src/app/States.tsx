import type { ReactNode } from 'react';
import controls from '../styles/controls.module.css';
import { figure } from '../game/board/figure.ts';
import { PieceIcon } from '../game/board/PieceIcon.tsx';
import styles from './States.module.css';

/** Says what is being loaded, beside a small board that keeps turning. */
export const Loading = ({ children }: { readonly children: ReactNode }) => (
  <p role="status" className={styles.loading}>
    <span className={styles.tile} aria-hidden="true" />
    {children}
  </p>
);

/** A fallen king, what went wrong, and a way on. */
export const Problem = ({ text, children }: { readonly text: string; readonly children: ReactNode }) => (
  <div role="alert" className={styles.problem}>
    <span className={styles.king}><PieceIcon occupant={figure('king')} fallen /></span>
    <p>{text}</p>
    <div className={controls.row}>{children}</div>
  </div>
);

export const Retry = ({ onClick }: { readonly onClick: () => void }) => (
  <button type="button" className={controls.primary} onClick={onClick}>Try again</button>
);
