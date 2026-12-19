import { useSettings } from './settingsStore.ts';
import type { Settings } from './settingsStore.ts';
import styles from './SettingsPage.module.css';

const OPTIONS: readonly { key: keyof Settings; label: string; help: string }[] = [
  {
    key: 'followPieces',
    label: 'Keep my pieces at the bottom',
    help: 'The view turns together with the board, so after a rotation pieces stay in place and only change colour.',
  },
  { key: 'showLegalMoves', label: 'Show legal moves', help: 'Mark where the selected piece can go.' },
  { key: 'showCoordinates', label: 'Show coordinates', help: 'Letters and numbers along the edge of the board.' },
];

export function SettingsPage() {
  const settings = useSettings();
  return (
    <section className={styles.page}>
      <h1>Settings</h1>
      <ul className={styles.list}>
        {OPTIONS.map(({ key, label, help }) => (
          <li key={key}>
            <label className={styles.option}>
              <input
                type="checkbox"
                checked={settings[key]}
                aria-describedby={`${key}-help`}
                onChange={(e) => settings.set({ [key]: e.target.checked })}
              />
              <span className={styles.label}>{label}</span>
            </label>
            <p id={`${key}-help`} className={styles.help}>{help}</p>
          </li>
        ))}
      </ul>
      <p className={styles.help}>Settings are saved in this browser.</p>
    </section>
  );
}
