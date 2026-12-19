import { Link, NavLink, Outlet } from 'react-router';
import { AccountLink } from '../features/account/AccountPage.tsx';
import { LobbyBanner } from '../features/online/LobbyBanner.tsx';
import styles from './Layout.module.css';

export function Layout() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>chess-ish</Link>
        <nav aria-label="Main">
          <AccountLink className={styles.link ?? ''} />
          <NavLink to="/settings" className={styles.link ?? ''}>Settings</NavLink>
        </nav>
      </header>
      <LobbyBanner />
      <main className={styles.main}><Outlet /></main>
    </div>
  );
}
