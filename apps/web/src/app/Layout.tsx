import { Link, NavLink, Outlet } from 'react-router';
import { AccountLink } from '../features/account/AccountPage.tsx';
import { FriendsLink } from '../features/friends/FriendsLink.tsx';
import { LobbyBanner } from '../features/online/LobbyBanner.tsx';
import styles from './Layout.module.css';

export function Layout() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          <img src="./icon.svg" alt="" className={styles.logo} />
          chess-ish
        </Link>
        <nav aria-label="Main">
          <FriendsLink className={styles.link ?? ''} />
          <AccountLink className={styles.account ?? ''} />
          <NavLink to="/settings" className={styles.link ?? ''}>Settings</NavLink>
        </nav>
      </header>
      <LobbyBanner />
      <main className={styles.main}><Outlet /></main>
    </div>
  );
}
