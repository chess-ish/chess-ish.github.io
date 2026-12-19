import { colorOf } from '@chess-ish/engine';
import type { GameState, PieceType, Seat } from '@chess-ish/engine';
import type { Clocks } from '../session.ts';
import { PieceIcon } from '../board/PieceIcon.tsx';
import { Clock } from './Clock.tsx';
import styles from './panels.module.css';

const ORDER: readonly PieceType[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];

interface PlayerBarProps {
  readonly state: GameState;
  readonly seat: Seat;
  readonly name: string;
  readonly note: string | undefined;
  readonly clocks: Clocks | undefined;
  readonly over: boolean;
}

export function PlayerBar({ state, seat, name, note, clocks, over }: PlayerBarProps) {
  const color = colorOf(state, seat);
  const toMove = !over && state.turn === seat;
  const taken = state.captured
    .filter((p) => p.owner !== seat)
    .toSorted((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  return (
    <section className={`${styles.player} ${toMove ? styles.toMove : ''}`} aria-label={name}>
      <div className={styles.info}>
        <span className={`${styles.swatch} ${color === 'white' ? styles.white : styles.black}`} aria-hidden="true" />
        <span className={styles.name}>{name}</span>
        {note && <span className={styles.note}>{note}</span>}
        <span className={styles.color}>{color}{toMove && ', to move'}</span>
        {taken.length > 0 && (
          <span className={styles.taken} role="img" aria-label={`Captured: ${taken.map((p) => p.type).join(', ')}`}>
            {taken.map((p) => <span key={p.id}><PieceIcon occupant={p} /></span>)}
          </span>
        )}
      </div>
      {clocks && <Clock clocks={clocks} seat={seat} />}
    </section>
  );
}
