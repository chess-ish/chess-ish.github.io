import type { ReactNode } from 'react';
import { Link } from 'react-router';
import controls from '../../styles/controls.module.css';

/** What pages for signed-in players show while the account is loading or failed to load. */
export function AccountProblem({ status }: { readonly status: string }) {
  if (status === 'loading') return <p role="status">Loading your account…</p>;
  if (status === 'error') return <p role="alert">Your account could not be loaded. <Link to="/account">Try again</Link></p>;
  return null;
}

export const NeedsAccount = ({ children }: { readonly children: ReactNode }) => (
  <>
    <p>{children} A username and a password are enough.</p>
    <div className={controls.row}>
      <Link to="/register" className={controls.primary}>Create an account</Link>
      <Link to="/login" className={controls.button}>Log in</Link>
    </div>
  </>
);
