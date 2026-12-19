import { NavLink } from 'react-router';
import { useAccount } from '../account/accountStore.ts';
import { useFriends } from './friendsStore.ts';
import styles from './friends.module.css';

/** The friends entry in the page header, with the number of open requests. */
export function FriendsLink({ className }: { readonly className: string }) {
  const signedIn = useAccount((s) => s.status === 'signedIn');
  const requests = useFriends((s) => s.list?.received.length ?? 0);
  if (!signedIn) return null;
  const label = requests === 0 ? undefined : `Friends, ${requests} ${requests === 1 ? 'request' : 'requests'}`;
  return (
    <NavLink to="/friends" className={className} aria-label={label}>
      Friends{requests > 0 && <span className={styles.count}>{requests}</span>}
    </NavLink>
  );
}
