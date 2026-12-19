import { isPiece } from '@chess-ish/engine';
import type { Occupant, PieceType } from '@chess-ish/engine';
import type { ReactNode } from 'react';
import styles from './PieceIcon.module.css';

/** Original figures on a 48 x 48 grid. Phase 9 refines the artwork. */
const BASE = <rect x="11" y="37" width="26" height="6" rx="2.5" />;

const SHAPES: Readonly<Record<PieceType | 'sentinel', ReactNode>> = {
  pawn: (
    <>
      <path d="M20.5 24c0 6-4.5 8-6 13h19c-1.5-5-6-7-6-13z" />
      <circle cx="24" cy="16" r="6.5" />
      <rect x="17" y="22" width="14" height="3.5" rx="1.75" />
      {BASE}
    </>
  ),
  rook: (
    <>
      <path d="M17 20h14l2 17H15z" />
      <path d="M13 9h5.5v3.5h3V9h5v3.5h3V9H35v8.5L32 21H16l-3-3.5z" />
      {BASE}
    </>
  ),
  knight: (
    <>
      <path d="M15 37c0-8 8-10 8-15-3 2.5-6 2-8 4.5l-4-2.5c0-5 4-7 5.5-11L17 7l5 3.5C31 10 36 18 34 37z" />
      <circle className={styles.detail} cx="19.5" cy="16" r="1.4" />
      {BASE}
    </>
  ),
  bishop: (
    <>
      <path d="M20 27h8l4 10H16z" />
      <path d="M24 9c5.5 4.5 8 8.5 8 12.5 0 3.5-3 6-8 6s-8-2.5-8-6C16 17.5 18.5 13.5 24 9z" />
      <circle cx="24" cy="7.5" r="2.5" />
      <path className={styles.mark} d="M24 14.5v8M20.5 18.5h7" />
      {BASE}
    </>
  ),
  queen: (
    <>
      <path d="M9 14l6.5 8L17 10l7 11 7-11 1.5 12 6.5-8-5 23H14z" />
      <circle cx="9" cy="12.5" r="2.5" />
      <circle cx="17" cy="8.5" r="2.5" />
      <circle cx="31" cy="8.5" r="2.5" />
      <circle cx="39" cy="12.5" r="2.5" />
      {BASE}
    </>
  ),
  king: (
    <>
      <path d="M22 4h4v3.5h3.5v4H26V17h-4v-5.5h-3.5v-4H22z" />
      <path d="M24 20c3-5 14-5 14 3 0 6-5 8-5.5 14h-17C15 31 10 29 10 23c0-8 11-8 14-3z" />
      <path className={styles.mark} d="M24 21v11" />
      {BASE}
    </>
  ),
  sentinel: (
    <>
      <path d="M21 22h6l3.5 15h-13z" />
      <path d="M24 3l10 10-10 10L14 13z" />
      <path className={styles.eye} d="M24 8.5l4.5 4.5-4.5 4.5-4.5-4.5z" />
      <path d="M14 37h20l3 3-3 3H14l-3-3z" />
    </>
  ),
};

export function PieceIcon({ occupant }: { readonly occupant: Occupant }) {
  const color = isPiece(occupant) ? occupant.color : 'neutral';
  return (
    <svg viewBox="0 0 48 48" className={`${styles.icon} ${styles[color]}`} aria-hidden="true">
      {SHAPES[isPiece(occupant) ? occupant.type : 'sentinel']}
    </svg>
  );
}
