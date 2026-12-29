import { useEffect, useRef, useState } from 'react';
import { COLOR_SCHOOLS, SCHOOL_COLORS, colorsFor, ownSchool, type ColorPick } from '../../lib/schoolColors';
import { schoolName, type Rival } from '../../lib/schoolTeam';
import { SETTINGS_CHANGED, storage } from '../../lib/storage';
import styles from './SettingsTab.module.css';

const setLocal = (colors: ColorPick | undefined) => storage.setSomaSettings({ ...storage.getSomaSettings(), colors });

/** Settings → Appearance: Soma's blue or a school's colors. Kept on the account, so other devices follow. */
export default function ColorsRow() {
  const [told, setTold] = useState(() => storage.getSomaSettings());
  const [failed, setFailed] = useState(false);
  // One save at a time, so the last pick is the one that stays.
  const saves = useRef(Promise.resolve());
  useEffect(() => {
    const read = () => setTold(storage.getSomaSettings());
    window.addEventListener(SETTINGS_CHANGED, read);
    return () => window.removeEventListener(SETTINGS_CHANGED, read);
  }, []);

  const own = ownSchool(told), showing = colorsFor(told);

  function pick(school: Rival | null) {
    // Their own school is stored as "follow my school": changing universities later changes the colors too.
    const next: ColorPick = !school ? 'soma' : school === own ? 'school' : school;
    const before = told.colors;
    setFailed(false);
    setLocal(next);
    saves.current = saves.current.then(() => storage.saveSettings({ colors: next })).catch(() => {
      if (storage.getSomaSettings().colors !== next) return;
      setLocal(before);
      setFailed(true);
    });
  }

  const choices: [Rival | null, string, string][] = [
    [null, 'Soma blue', 'oklch(55% 0.22 266)'],
    ...COLOR_SCHOOLS.map((s): [Rival, string, string] => [s, schoolName(s), SCHOOL_COLORS[s].fill[0]]),
  ];
  return (
    <div className={styles.prefRow}>
      <span className={styles.prefLabel}>
        Colors
        {own && showing === own && <span className={styles.colorsNote}>Your school’s, until you pick others.</span>}
        {failed && <span role="alert" className={`${styles.colorsNote} ${styles.colorsError}`}>Couldn’t save that. Please try again.</span>}
      </span>
      <div className={styles.themeToggle} role="group" aria-label="Colors">
        {choices.map(([school, name, color]) => (
          <button
            key={name}
            className={`${styles.themeBtn}${showing === school ? ` ${styles.themeBtnActive}` : ''}`}
            aria-pressed={showing === school}
            onClick={() => pick(school)}
          >
            <i className={styles.colorDot} style={{ background: color }} aria-hidden="true" />{name}
          </button>
        ))}
      </div>
    </div>
  );
}
