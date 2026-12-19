import { useState } from 'react';
import controls from '../../styles/controls.module.css';
import styles from './account.module.css';

interface RecoveryCodesProps {
  readonly codes: readonly string[];
  readonly onDone: () => void;
}

export function RecoveryCodes({ codes, onDone }: RecoveryCodesProps) {
  const [saved, setSaved] = useState(false);
  const [copy, setCopy] = useState('Copy codes');
  return (
    <section className={styles.page}>
      <h1>Save your recovery codes</h1>
      <p>
        If you forget your password, one of these codes lets you set a new one. Each works once.
        They are shown only now. <strong>Without a password or a code, nobody can restore your account.</strong>
      </p>
      <ol className={styles.codes}>
        {codes.map((code) => <li key={code}><code>{code}</code></li>)}
      </ol>
      <button
        type="button"
        className={controls.button}
        onClick={() => {
          navigator.clipboard.writeText(codes.join('\n'))
            .then(() => setCopy('Copied'), () => setCopy('Copying failed. Please select the codes yourself.'));
        }}
      >
        {copy}
      </button>
      <label className={styles.confirm}>
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I have saved these codes
      </label>
      <button type="button" className={controls.primary} disabled={!saved} onClick={onDone}>Continue</button>
    </section>
  );
}
