import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import controls from '../../styles/controls.module.css';
import styles from './account.module.css';
import { IdentityError } from './identity.ts';

interface AccountFormProps {
  readonly submitLabel: string;
  readonly children: ReactNode;
  /** Turns a failure into a message for the user. */
  readonly describeError?: (error: unknown) => string;
  readonly onSubmit: (field: (name: string) => string) => Promise<void>;
}

const accountError = (e: unknown): string =>
  e instanceof IdentityError ? e.message : 'Something went wrong. Please try again.';

/** A form that shows progress and errors. Fields are read by name when it is sent. */
export function AccountForm({
  submitLabel, children, onSubmit, describeError = accountError,
}: AccountFormProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      await onSubmit((name) => String(data.get(name) ?? ''));
      form.reset();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-busy={busy}>
      {children}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button type="submit" className={controls.primary} disabled={busy}>
        {busy ? 'Please wait…' : submitLabel}
      </button>
    </form>
  );
}

interface FieldProps {
  readonly label: string;
  readonly name: string;
  readonly autoComplete: string;
  readonly help?: string;
  readonly type?: 'text' | 'password';
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
}

export function Field({ label, name, help, type = 'text', ...input }: FieldProps) {
  const [shown, setShown] = useState(false);
  const id = `field-${name}`;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.input}>
        <input
          {...input}
          id={id}
          name={name}
          type={shown ? 'text' : type}
          required
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={help ? `${id}-help` : undefined}
        />
        {type === 'password' && (
          <button type="button" onClick={() => setShown(!shown)} aria-label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {help && <p id={`${id}-help`} className={styles.help}>{help}</p>}
    </div>
  );
}

export const UsernameField = ({ isNew = false }: { readonly isNew?: boolean }) => (
  <Field
    label="Username" name="username" autoComplete="username" maxLength={20}
    {...(isNew && {
      minLength: 3, pattern: '[A-Za-z0-9_]+', help: '3 to 20 letters, digits or underscores. Other players see it.',
    })}
  />
);

export const NewPasswordField = ({ label = 'Password' }: { readonly label?: string }) => (
  <Field
    label={label} name="newPassword" type="password" autoComplete="new-password"
    minLength={8} maxLength={200} help="At least 8 characters."
  />
);
