import { isPiece } from '@chess-ish/engine';
import type { Occupant } from '@chess-ish/engine';
import { FIGURES } from './figures.ts';
import styles from './PieceIcon.module.css';

interface PieceIconProps {
  readonly occupant: Occupant;
  /** The Sentinel closes its eye until it is first moved. */
  readonly asleep?: boolean;
  /** Encased in ice by the Sentinel. */
  readonly frozen?: boolean;
  /** Lies on its side while it is disabled. */
  readonly fallen?: boolean;
}

export function PieceIcon({ occupant, asleep = false, frozen = false, fallen = false }: PieceIconProps) {
  const figure = isPiece(occupant) ? occupant.type : occupant;
  const { outline, shade, cuts } = FIGURES[figure];
  const color = isPiece(occupant) ? occupant.color : 'neutral';
  const classes = [styles.icon, styles[color]];
  if (frozen) classes.push(styles.frozen);
  if (fallen) classes.push(styles.fallen);
  return (
    <svg viewBox="0 0 48 48" data-fallen={fallen || undefined} className={classes.join(' ')} aria-hidden="true">
      <path className={styles.body} d={outline} />
      <path className={styles.shade} d={shade} />
      <path className={styles.line} d={outline} />
      <path className={styles.cut} d={`${cuts ?? ''}M14.6 35.2h18.8`} />
      {figure === 'knight' && (
        <>
          <circle className={styles.dot} cx="18.4" cy="14.4" r="1.5" />
          <circle className={styles.dot} cx="12.6" cy="22.4" r="0.9" />
        </>
      )}
      {figure === 'sentinel' && (asleep
        ? <path className={styles.lid} d="M18.2 13.6C20.6 17.2 27.4 17.2 29.8 13.6" />
        : (
          <>
            <path className={styles.eye} d="M17.4 14.2C20.4 9.6 27.6 9.6 30.6 14.2C27.6 18.8 20.4 18.8 17.4 14.2Z" />
            <circle className={styles.iris} cx="24" cy="14.2" r="2.7" />
          </>
        ))}
      {frozen && (
        <>
          <path className={styles.ice} d="M5 45.5L8.5 31L13 39L17 26L22 40L27.5 29L31 39L36.5 24.5L39 37L41.5 32L44 45.5Z" />
          <path className={styles.glint} d="M17 26L18.4 43M36.5 24.5L35.6 43M8.5 31L10.4 43M27.5 29L26.8 43" />
        </>
      )}
    </svg>
  );
}
