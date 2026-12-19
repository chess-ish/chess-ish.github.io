import { Link } from 'react-router';
import controls from '../../styles/controls.module.css';
import { LESSONS } from './lessons.ts';
import { useProgress } from './progress.ts';
import styles from './tutorial.module.css';

export function TutorialPage() {
  const finished = useProgress((s) => s.finished);
  const next = LESSONS.find(({ id }) => !finished.includes(id));
  return (
    <section className={styles.page}>
      <header className={styles.intro}>
        <h1>Tutorial</h1>
        <p>Short lessons on a real board. Take them in any order, and repeat them whenever you like.</p>
      </header>
      <ol className={styles.lessons}>
        {LESSONS.map(({ id, title, summary }, i) => (
          <li key={id}>
            <Link to={`/tutorial/${id}`} className={styles.lesson} data-next={id === next?.id || undefined}>
              <span className={styles.number} aria-hidden="true">{i + 1}</span>
              <span className={styles.about}>
                <strong>{title}</strong>
                <span className={styles.summary}>{summary}</span>
              </span>
              {finished.includes(id) && <span className={styles.finished}>Finished</span>}
            </Link>
          </li>
        ))}
      </ol>
      {!next && (
        <div className={styles.intro}>
          <p>You have finished every lesson.</p>
          <div className={controls.row}>
            <Link to="/play/bot" className={controls.primary}>Play against the bot</Link>
          </div>
        </div>
      )}
    </section>
  );
}
