import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { AccountForm, Field, NewPasswordField, UsernameField } from './AccountForm.tsx';
import styles from './account.module.css';
import { useAccount } from './accountStore.ts';
import { login, recover, register } from './identity.ts';
import { RecoveryCodes } from './RecoveryCodes.tsx';

/** Pages for people without a session. Others go to their account. */
function SignedOutPage({ title, children, stay = false }: {
  readonly title: string;
  readonly children: ReactNode;
  readonly stay?: boolean;
}) {
  const status = useAccount((s) => s.status);
  if (status === 'signedIn' && !stay) return <Navigate to="/account" replace />;
  return (
    <section className={styles.page}>
      <h1>{title}</h1>
      {status === 'unavailable' ? <p>Accounts are not available in this copy of chess-ish.</p> : children}
    </section>
  );
}

export function LoginPage() {
  return (
    <SignedOutPage title="Log in">
      <AccountForm submitLabel="Log in" onSubmit={(f) => login(f('username'), f('password'))}>
        <UsernameField />
        <Field label="Password" name="password" type="password" autoComplete="current-password" maxLength={200} />
      </AccountForm>
      <p><Link to="/recover">Forgot your password?</Link></p>
      <p>New here? <Link to="/register">Create an account</Link></p>
    </SignedOutPage>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  if (codes) return <RecoveryCodes codes={codes} onDone={() => void navigate('/account')} />;
  return (
    // The session starts just before the codes arrive, so do not leave while busy.
    <SignedOutPage title="Create an account" stay={busy}>
      <p>All you need is a username and a password. No email address.</p>
      <AccountForm
        submitLabel="Create account"
        onSubmit={async (f) => {
          setBusy(true);
          try {
            setCodes(await register(f('username'), f('newPassword')));
          } finally {
            setBusy(false);
          }
        }}
      >
        <UsernameField isNew />
        <NewPasswordField />
      </AccountForm>
      <p>Already have an account? <Link to="/login">Log in</Link></p>
    </SignedOutPage>
  );
}

export function RecoverPage() {
  return (
    <SignedOutPage title="Set a new password">
      <p>Use one of the recovery codes you saved when you registered. You will be logged out on all other devices.</p>
      <AccountForm
        submitLabel="Set password and log in"
        onSubmit={(f) => recover(f('username'), f('code'), f('newPassword'))}
      >
        <UsernameField />
        <Field label="Recovery code" name="code" autoComplete="one-time-code" maxLength={40} />
        <NewPasswordField label="New password" />
      </AccountForm>
      <p><Link to="/login">Back to log in</Link></p>
    </SignedOutPage>
  );
}
