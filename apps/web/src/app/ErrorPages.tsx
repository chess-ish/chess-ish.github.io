import { Link, useRouteError } from 'react-router';
import controls from '../styles/controls.module.css';
import styles from '../features/menu/MenuPage.module.css';
import { PieceIcon } from '../game/board/PieceIcon.tsx';
import { Problem } from './States.tsx';

export function NotFoundPage() {
  return (
    <section className={styles.menu}>
      <span className={styles.lost}><PieceIcon occupant="sentinel" asleep /></span>
      <h1>Page not found</h1>
      <p>This address does not lead anywhere in chess-ish.</p>
      <Link to="/" className={controls.primary}>Back to the menu</Link>
    </section>
  );
}

export function ErrorPage() {
  const error = useRouteError();
  return (
    <section className={styles.menu}>
      <h1>Something went wrong</h1>
      <Problem text={error instanceof Error ? error.message : 'An unexpected error occurred.'}>
        <button type="button" className={controls.primary} onClick={() => window.location.reload()}>Reload</button>
        <Link to="/" reloadDocument className={controls.button}>Back to the menu</Link>
      </Problem>
    </section>
  );
}
