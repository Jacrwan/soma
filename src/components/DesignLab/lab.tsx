import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { MINE, SUBJECTS, WEEK, type Subject } from './fixtures';
import { CAST, read, type Self } from './character';
import { SCHOOLS, rivalOf, type School, type SchoolId } from './schools';
import styles from './Lab.module.css';

export type Look = 'a' | 'b' | 'c' | 'd';
export type Mode = 'light' | 'dark';
type Lab = {
  home: School; away: School; look: Look; mode: Mode;
  set: (p: { school?: SchoolId; look?: Look; mode?: Mode }) => void;
  subjects: Subject[]; running: string | null; seconds: number;
  start: (id: string) => void; pause: () => void; finish: () => void;
  self: Self; dress: (s: Self) => void;
  today: number; mineWeek: number; week: Record<SchoolId, number>; cheer: { n: number; text: string };
};
const Ctx = createContext<Lab | null>(null);
export const useLab = () => useContext(Ctx)!;

/** One pretend student, timer and school for every page of the lab. Nothing is saved or sent. */
export function LabProvider({ children }: { children: ReactNode }) {
  const [pick, setPick] = useState<{ school: SchoolId; look: Look; mode: Mode }>(() => {
    const q = new URLSearchParams(window.location.search);
    const look = q.get('theme');
    return {
      school: q.get('school') === 'stanford' ? 'stanford' : 'berkeley',
      look: look === 'b' || look === 'c' || look === 'd' ? look : 'a',
      mode: q.get('mode') === 'dark' ? 'dark' : 'light',
    };
  });
  const [self, dress] = useState(() => read(new URLSearchParams(window.location.search).get('me')) ?? CAST[0]);
  const [subjects, setSubjects] = useState(SUBJECTS);
  const [running, setRunning] = useState<string | null>('cs');
  const [seconds, setSeconds] = useState(47 * 60 + 12);
  const [added, setAdded] = useState(0);
  const [cheer, setCheer] = useState({ n: 0, text: '' });
  const set = useCallback((p: Partial<typeof pick>) => setPick(v => ({ ...v, ...p })), []);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  // The page behind the mockup, and form controls, follow the mode.
  useEffect(() => { document.documentElement.dataset.theme = pick.mode; }, [pick.mode]);

  const value = useMemo<Lab>(() => {
    const home = SCHOOLS[pick.school], minutes = seconds / 60;
    const bank = () => {
      if (seconds > 0 && running) { setSubjects(list => list.map(s => s.id === running ? { ...s, minutes: s.minutes + minutes, week: s.week + minutes } : s)); setAdded(a => a + minutes / 60); }
      setSeconds(0);
    };
    return {
      home, away: SCHOOLS[rivalOf(pick.school)], look: pick.look, mode: pick.mode, set, self, dress, subjects, running, seconds,
      start: id => { if (id !== running) bank(); setRunning(id); },
      pause: () => { bank(); setRunning(null); },
      finish: () => {
        const m = Math.max(1, Math.round(minutes));
        bank(); setRunning(null); setCheer(c => ({ n: c.n + 1, text: `${m} min added for ${home.name}` }));
      },
      today: subjects.reduce((n, s) => n + s.minutes, 0) + (running ? minutes : 0),
      mineWeek: MINE.week + added + (running ? minutes / 60 : 0),
      week: { ...WEEK, [pick.school]: WEEK[pick.school] + added }, cheer,
    };
  }, [pick, set, self, subjects, running, seconds, added, cheer]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Puts a theme and the school's colors on everything inside it. */
export function Look({ look, children, className = '' }: { look?: Look; children: ReactNode; className?: string }) {
  const lab = useLab(), i = lab.mode === 'dark' ? 1 : 0;
  const vars = {
    '--home': lab.home.fill, '--home-ink': lab.home.ink[i], '--away': lab.away.fill, '--away-ink': lab.away.ink[i],
    '--school-hue': lab.home.hue, '--school-spark': lab.home.spark,
  } as CSSProperties;
  return <div className={`${styles.look} ${className}`} data-look={look ?? lab.look} data-theme={lab.mode} style={vars}>{children}</div>;
}
