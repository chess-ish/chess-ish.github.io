import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Loading, Problem } from '../../app/States.tsx';
import controls from '../../styles/controls.module.css';

/** What pages for signed-in players show while the account is loading or failed to load. */
export function AccountProblem({ status }: { readonly status: string }) {
  if (status === 'loading') return <Loading>Loading your account…</Loading>;
  if (status === 'error') {
    return (
      <Problem text="Your account could not be loaded.">
        <Link to="/account" className={controls.primary}>Try again</Link>
      </Problem>
    );
  }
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
