import type { Occupant } from '@chess-ish/engine';
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { PieceIcon } from '../../game/board/PieceIcon.tsx';
import controls from '../../styles/controls.module.css';
import { AccountForm, Field, NewPasswordField } from './AccountForm.tsx';
import styles from './account.module.css';
import { AVATARS, loadProfile, saveAvatar, useAccount } from './accountStore.ts';
import type { Avatar, Profile } from './accountStore.ts';
import { changePassword, logout, replaceRecoveryCodes } from './identity.ts';
import { RecoveryCodes } from './RecoveryCodes.tsx';

const avatarPiece = (avatar: Avatar): Occupant =>
  avatar === 'sentinel' ? avatar : { id: avatar, type: avatar, owner: 'A', color: 'white' };

export function AccountPage() {
  const { status, profile } = useAccount();
  if (status === 'signedIn') return <Account profile={profile} />;
  if (status === 'loading') return <section className={styles.page} aria-busy="true"><p role="status">Loading your account…</p></section>;
  if (status === 'error') {
    return (
      <section className={styles.page} role="alert">
        <h1>Your account could not be loaded</h1>
        <div className={controls.row}>
          <button type="button" className={controls.primary} onClick={() => void loadProfile()}>Try again</button>
          <button type="button" className={controls.button} onClick={() => void logout(false)}>Log out</button>
        </div>
      </section>
    );
  }
  return <Navigate to="/login" replace />;
}

function Account({ profile }: { readonly profile: Profile }) {
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (codes) return <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />;

  const leave = (everywhere: boolean) => () => {
    logout(everywhere).catch((e: Error) => setNotice(e.message));
  };
  return (
    <section className={styles.page}>
      <header className={styles.profile}>
        <span className={styles.portrait}><PieceIcon occupant={avatarPiece(profile.avatar)} /></span>
        <div>
          <h1>{profile.username}</h1>
          <p className={styles.help}>
            Rating {profile.rating}. Member since {new Date(profile.created_at).toLocaleDateString()}.
          </p>
        </div>
      </header>
      <p role="status" className={styles.notice}>{notice}</p>

      <fieldset className={styles.avatars}>
        <legend>Your figure</legend>
        {AVATARS.map((avatar) => (
          <label key={avatar}>
            <input
              type="radio" name="avatar" value={avatar} checked={profile.avatar === avatar}
              onChange={() => {
                void saveAvatar(avatar).then((ok) =>
                  setNotice(ok ? 'Figure saved.' : 'Your figure could not be saved.'));
              }}
            />
            <PieceIcon occupant={avatarPiece(avatar)} />
            <span className="visually-hidden">{avatar}</span>
          </label>
        ))}
      </fieldset>

      <details className={styles.section}>
        <summary>Change password</summary>
        <p className={styles.help}>This logs you out on all other devices.</p>
        <AccountForm
          submitLabel="Change password"
          onSubmit={async (f) => {
            await changePassword(profile.username, f('password'), f('newPassword'));
            setNotice('Password changed.');
          }}
        >
          <Field label="Current password" name="password" type="password" autoComplete="current-password" maxLength={200} />
          <NewPasswordField label="New password" />
        </AccountForm>
      </details>

      <details className={styles.section}>
        <summary>New recovery codes</summary>
        <p className={styles.help}>Your old codes stop working as soon as new ones are made.</p>
        <AccountForm
          submitLabel="Make new codes"
          onSubmit={async (f) => setCodes(await replaceRecoveryCodes(profile.username, f('codesPassword')))}
        >
          <Field label="Password" name="codesPassword" type="password" autoComplete="current-password" maxLength={200} />
        </AccountForm>
      </details>

      <div className={controls.row}>
        <button type="button" className={controls.button} onClick={leave(false)}>Log out</button>
        <button type="button" className={controls.button} onClick={leave(true)}>Log out everywhere</button>
      </div>
    </section>
  );
}

/** The account entry in the page header. */
export function AccountLink({ className }: { readonly className: string }) {
  const { status, profile } = useAccount();
  if (status === 'unavailable') return null;
  return profile
    ? <Link to="/account" className={className}>{profile.username}</Link>
    : <Link to="/login" className={className}>{status === 'signedOut' ? 'Log in' : 'Account'}</Link>;
}
