import type { Move } from '@chess-ish/engine';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { NotFoundPage } from '../../app/ErrorPages.tsx';
import { Board } from '../../game/board/Board.tsx';
import game from '../../game/GameView.module.css';
import { useMoveSounds } from '../../game/sound.ts';
import { isFlipped, lastMoveSquares } from '../../game/text.ts';
import controls from '../../styles/controls.module.css';
import { advance, LESSONS, parseMove } from './lessons.ts';
import type { Lesson, Position, Step } from './lessons.ts';
import { useProgress } from './progress.ts';
import styles from './tutorial.module.css';

/** Time to look at the board before the next move that plays itself. */
const PAUSE = 900;

export function LessonPage() {
  const { id } = useParams();
  const lesson = LESSONS.find((l) => l.id === id);
  return lesson ? <Steps key={lesson.id} lesson={lesson} /> : <NotFoundPage />;
}

interface Progress {
  readonly index: number;
  readonly position: Position;
  /** Moves still to be played by themselves. */
  readonly queue: readonly string[];
  readonly solved: boolean;
  readonly message: string | null;
}

const begin = (lesson: Lesson, index: number): Progress => ({
  index, queue: [], solved: false, message: null,
  position: { state: lesson.steps[index]!.start, move: null, events: [] },
});

function playNext(progress: Progress): Progress {
  const [text, ...queue] = progress.queue;
  if (!text) return progress;
  const { state } = progress.position;
  return {
    ...progress, queue, solved: queue.length === 0,
    position: advance(state, parseMove(state, text)),
  };
}

function Steps({ lesson }: { readonly lesson: Lesson }) {
  const [progress, setProgress] = useState(() => begin(lesson, 0));
  const finish = useProgress((s) => s.finish);
  const navigate = useNavigate();
  const { index, position, queue, solved, message } = progress;
  const { state } = position;
  const step: Step = lesson.steps[index]!;
  const { task, demo } = step;
  const last = index === lesson.steps.length - 1;
  const waiting = queue.length > 0;

  useMoveSounds(state.ply, position.events, state.outcome !== null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setProgress(playNext), PAUSE);
    return () => clearTimeout(timer);
  }, [waiting, position]);

  const go = (to: number) => () => setProgress(begin(lesson, to));
  const say = (text: string | null): void => setProgress((p) => ({ ...p, message: text }));

  function play(move: Move): void {
    if (!task) return;
    const result = advance(state, move);
    if (!task.goal(result, move)) {
      say(`That is a legal move, but not the one for this exercise. ${task.hint}`);
      return;
    }
    setProgress({
      index, position: result, message: null,
      queue: task.reply ? [task.reply] : [], solved: !task.reply,
    });
  }

  function next(): void {
    if (!last) {
      go(index + 1)();
      return;
    }
    finish(lesson.id);
    void navigate('/tutorial');
  }

  const open = task !== undefined && !solved && !waiting;
  const complete = solved || (!task && !demo);
  const { move, events } = position;
  return (
    <div className={game.game}>
      <div className={game.table}>
        <Board
          key={index}
          state={state}
          flipped={isFlipped(state, 'A', lesson.followPieces)}
          interactive={open}
          lastMove={lastMoveSquares(move ? { move, events } : undefined)}
          showLegalMoves
          showCoordinates
          onMove={play}
          onMessage={say}
        />
      </div>
      <section className={game.side}>
        <p><Link to="/tutorial">All lessons</Link></p>
        <h1 className={styles.title}>{lesson.title}</h1>
        <p className={styles.count}>Step {index + 1} of {lesson.steps.length}</p>
        <div aria-live="polite" className={styles.text}>
          <p>{step.text}</p>
          {message && <p className={styles.message}>{message}</p>}
          {solved && task && <p className={styles.done}>{task.done}</p>}
          {solved && state.outcome?.reason === 'stalemate' && (
            <p className={styles.done}>Stalemate. The king is not attacked but cannot move anywhere, so the game is a draw.</p>
          )}
        </div>
        <div className={controls.row}>
          {demo && (
            <button
              type="button" className={solved ? controls.button : controls.primary} disabled={waiting}
              onClick={() => setProgress({ ...begin(lesson, index), queue: demo })}
            >
              {solved ? 'Watch again' : 'Watch the move'}
            </button>
          )}
          {open && (
            <button type="button" className={controls.button} onClick={() => play(parseMove(state, task.solution))}>
              Show me
            </button>
          )}
          {solved && task && (
            <button type="button" className={controls.button} onClick={go(index)}>Try again</button>
          )}
        </div>
        <div className={controls.row}>
          <button type="button" className={controls.button} disabled={index === 0} onClick={go(index - 1)}>Back</button>
          <button type="button" className={complete ? controls.primary : controls.button} onClick={next}>
            {last ? 'Finish lesson' : complete ? 'Next' : 'Skip'}
          </button>
        </div>
      </section>
    </div>
  );
}
