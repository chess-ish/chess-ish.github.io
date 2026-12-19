import {
  explainIllegal, isPiece, legalMoves, squareName,
} from '@chess-ish/engine';
import type { GameState, Move, Occupant, PromotionType, Square } from '@chess-ish/engine';
import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { illegalText, occupantName } from '../text.ts';
import { boardMarks, fromScreen, pickUpProblem, squareLabel, toScreen } from './boardView.ts';
import styles from './Board.module.css';
import { PieceIcon } from './PieceIcon.tsx';
import { PromotionDialog } from './PromotionDialog.tsx';

interface BoardProps {
  readonly state: GameState;
  readonly flipped: boolean;
  /** False while it is not this screen's turn. */
  readonly interactive: boolean;
  readonly lastMove: readonly Square[];
  readonly showLegalMoves: boolean;
  readonly showCoordinates: boolean;
  readonly onMove: (move: Move) => void;
  /** Explains a refused action; null clears the explanation. */
  readonly onMessage: (text: string | null) => void;
}

interface Drag {
  readonly from: Square;
  readonly x: number;
  readonly y: number;
}

const ROWS = [0, 1, 2, 3, 4, 5, 6, 7];
const DRAG_THRESHOLD = 6;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

const keyOf = (occupant: Occupant): string => (isPiece(occupant) ? occupant.id : 'sentinel');

export function Board(props: BoardProps) {
  const { state, flipped, interactive, lastMove, onMove, onMessage } = props;
  const board = useRef<HTMLDivElement>(null);
  // Choices belong to one position, so they lapse by themselves when it changes.
  const [choice, setChoice] = useState<{ ply: number; from: Square; promoteTo?: Square } | null>(null);
  const [cursor, setCursor] = useState<Square>(() => fromScreen(4, 6, flipped)!);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);

  const active = interactive && !state.outcome && choice?.ply === state.ply ? choice : null;
  const selected = active?.from ?? null;
  const targets = new Set(selected === null ? [] : legalMoves(state, selected).map((m) => m.to));
  const marks = boardMarks(state);

  function select(from: Square): boolean {
    const problem = pickUpProblem(state, from);
    if (problem) {
      setChoice(null);
      onMessage(illegalText(problem));
      return false;
    }
    setChoice({ ply: state.ply, from });
    onMessage(legalMoves(state, from).length ? null : 'That piece has no legal move right now.');
    return true;
  }

  function attempt(from: Square, to: Square): void {
    const options = legalMoves(state, from).filter((m) => m.to === to);
    if (options.length > 1) {
      setChoice({ ply: state.ply, from, promoteTo: to });
      return;
    }
    setChoice(null);
    if (options[0]) {
      onMessage(null);
      onMove(options[0]);
      return;
    }
    const reason = explainIllegal(state, { from, to });
    onMessage(reason && illegalText(reason));
  }

  function activate(square: Square): void {
    if (!interactive || state.outcome) return;
    if (selected === square) {
      setChoice(null);
      onMessage(null);
      return;
    }
    const occupant = state.board[square];
    const canSelect = occupant === 'sentinel' || (isPiece(occupant) && occupant.owner === state.turn);
    if (selected !== null && (targets.has(square) || !canSelect)) attempt(selected, square);
    else if (occupant) select(square);
  }

  function promote(promotion: PromotionType): void {
    if (active?.promoteTo === undefined) return;
    setChoice(null);
    onMessage(null);
    onMove({ from: active.from, to: active.promoteTo, promotion });
  }

  function squareAtPoint(event: PointerEvent): Square | null {
    const box = board.current!.getBoundingClientRect();
    return fromScreen(
      Math.floor(((event.clientX - box.left) / box.width) * 8),
      Math.floor(((event.clientY - box.top) / box.height) * 8),
      flipped,
    );
  }

  function onPointerDown(event: PointerEvent): void {
    if (!interactive || state.outcome || event.button !== 0 || !event.isPrimary) return;
    const from = squareAtPoint(event);
    if (from !== null && !pickUpProblem(state, from)) {
      press.current = { from, x: event.clientX, y: event.clientY };
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const start = press.current;
    if (!start) return;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (!drag) {
      if (Math.hypot(x, y) < DRAG_THRESHOLD) return;
      board.current?.setPointerCapture(event.pointerId);
      select(start.from);
    }
    setDrag({ from: start.from, x, y });
  }

  function endDrag(event: PointerEvent, drop: boolean): void {
    press.current = null;
    if (!drag) return;
    // Releasing the pointer may also send a click. It arrives before any timer, so
    // later clicks, including those from the keyboard, are not affected.
    ignoreClick.current = true;
    setTimeout(() => { ignoreClick.current = false; });
    setDrag(null);
    const to = squareAtPoint(event);
    if (drop && to !== null && to !== drag.from) attempt(drag.from, to);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      setChoice(null);
      onMessage(null);
      return;
    }
    const step = ARROWS[event.key];
    if (!step || active?.promoteTo !== undefined) return;
    event.preventDefault();
    const { column, row } = toScreen(cursor, flipped);
    const next = fromScreen(column + step[0], row + step[1], flipped);
    if (next === null) return;
    setCursor(next);
    board.current?.querySelector<HTMLElement>(`[data-square="${squareName(next)}"]`)?.focus();
  }

  // A stable order lets the browser animate pieces instead of recreating them.
  const pieces = state.board
    .flatMap((occupant, square) => (occupant ? [{ occupant, square }] : []))
    .toSorted((a, b) => keyOf(a.occupant).localeCompare(keyOf(b.occupant)));

  return (
    <div
      ref={board}
      className={styles.board}
      role="grid"
      tabIndex={-1}
      aria-label="Chessboard"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, true)}
      onPointerCancel={(e) => endDrag(e, false)}
      onKeyDown={onKeyDown}
    >
      {ROWS.map((row) => (
        <div role="row" className={styles.row} key={row}>
          {ROWS.map((column) => {
            const square = fromScreen(column, row, flipped)!;
            const name = squareName(square);
            const isTarget = targets.has(square);
            const classes = [styles.square, (row + column) % 2 ? styles.dark : styles.light];
            if (lastMove.includes(square)) classes.push(styles.lastMove);
            if (selected === square) classes.push(styles.selected);
            if (marks.check === square) classes.push(styles.check);
            if (isTarget && props.showLegalMoves) {
              classes.push(state.board[square] ? styles.capture : styles.target);
            }
            return (
              <div role="gridcell" aria-selected={selected === square} key={name}>
                <button
                  type="button"
                  className={classes.join(' ')}
                  data-square={name}
                  tabIndex={cursor === square ? 0 : -1}
                  aria-label={squareLabel(state, square, marks, isTarget)}
                  onFocus={() => setCursor(square)}
                  onClick={() => {
                    if (!ignoreClick.current) activate(square);
                  }}
                >
                  {props.showCoordinates && column === 0 && <span className={styles.rank}>{name[1]}</span>}
                  {props.showCoordinates && row === 7 && <span className={styles.file}>{name[0]}</span>}
                </button>
              </div>
            );
          })}
        </div>
      ))}
      <div className={styles.pieces} aria-hidden="true">
        {pieces.map(({ occupant, square }) => {
          const { column, row } = toScreen(square, flipped);
          const offset = drag?.from === square ? drag : null;
          const frozen = marks.frozen.has(square);
          const disabled = marks.disabled?.square === square ? marks.disabled.movesLeft : null;
          const classes = [styles.piece];
          if (offset) classes.push(styles.dragging);
          if (frozen) classes.push(styles.frozen);
          if (disabled) classes.push(styles.disabled);
          if (occupant === 'sentinel' && !state.sentinelActive) classes.push(styles.asleep);
          return (
            <div
              key={keyOf(occupant)}
              className={classes.join(' ')}
              title={occupantName(occupant)}
              style={{
                transform: `translate(calc(${column * 100}% + ${offset?.x ?? 0}px), calc(${row * 100}% + ${offset?.y ?? 0}px))`,
              }}
            >
              <PieceIcon occupant={occupant} />
              {frozen && <FrozenBadge />}
              {disabled && <span className={styles.lock}>{disabled}</span>}
            </div>
          );
        })}
      </div>
      {active?.promoteTo !== undefined && (
        <PromotionDialog
          color={state.seats.white === state.turn ? 'white' : 'black'}
          onChoose={promote}
          onCancel={() => setChoice(null)}
        />
      )}
    </div>
  );
}

function FrozenBadge() {
  return (
    <svg viewBox="0 0 16 16" className={styles.snow}>
      <circle cx="8" cy="8" r="8" />
      <path d="M8 2.5v11M3.2 5.25l9.6 5.5M12.8 5.25l-9.6 5.5" />
    </svg>
  );
}
