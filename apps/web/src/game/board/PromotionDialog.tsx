import { PROMOTIONS } from '@chess-ish/engine';
import type { Color, PromotionType } from '@chess-ish/engine';
import { useEffect, useRef } from 'react';
import { PieceIcon } from './PieceIcon.tsx';
import styles from './PromotionDialog.module.css';

interface PromotionDialogProps {
  readonly color: Color;
  readonly onChoose: (type: PromotionType) => void;
  readonly onCancel: () => void;
}

export function PromotionDialog({ color, onChoose, onCancel }: PromotionDialogProps) {
  const firstOption = useRef<HTMLButtonElement>(null);
  useEffect(() => firstOption.current?.focus(), []);
  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-label="Choose a piece for promotion"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className={styles.options}>
        {PROMOTIONS.map((type, i) => (
          <button
            key={type}
            type="button"
            ref={i === 0 ? firstOption : null}
            className={styles.option}
            aria-label={type}
            onClick={() => onChoose(type)}
          >
            <PieceIcon occupant={{ id: type, type, owner: 'A', color }} />
          </button>
        ))}
      </div>
      <button type="button" className={styles.cancel} onClick={onCancel}>Cancel</button>
    </div>
  );
}
