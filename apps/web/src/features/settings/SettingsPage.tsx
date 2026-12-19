import { playSounds } from '../../game/sound.ts';
import { useSettings } from './settingsStore.ts';
import type { Settings } from './settingsStore.ts';
import styles from './SettingsPage.module.css';

const OPTIONS: readonly { key: Exclude<keyof Settings, 'volume'>; label: string; help: string }[] = [
  {
    key: 'followPieces',
    label: 'Keep my pieces at the bottom',
    help: 'The view turns together with the board, so after a rotation pieces stay in place and only change colour.',
  },
  { key: 'showLegalMoves', label: 'Show legal moves', help: 'Mark where the selected piece can go.' },
  { key: 'showCoordinates', label: 'Show coordinates', help: 'Letters and numbers along the edge of the board.' },
  { key: 'sound', label: 'Sounds', help: 'Hear moves, captures, turns of the board, freezing and check.' },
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
                className={styles.switch}
                checked={settings[key]}
                aria-describedby={`${key}-help`}
                onChange={(e) => settings.set({ [key]: e.target.checked })}
              />
              <span className={styles.label}>{label}</span>
            </label>
            <p id={`${key}-help`} className={styles.help}>{help}</p>
            {key === 'sound' && settings.sound && (
              <div className={styles.volume}>
                <label htmlFor="volume">Volume</label>
                <input
                  id="volume" type="range" min={0} max={100} step={5} value={Math.round(settings.volume * 100)}
                  onChange={(e) => {
                    settings.set({ volume: Number(e.target.value) / 100 });
                    playSounds([{ sound: 'move', after: 0 }]);
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className={styles.help}>Settings are saved in this browser.</p>
    </section>
  );
}
