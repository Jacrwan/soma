import { useState } from 'react';
import { Check, Pause, Play } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import ui from '../shared/ui.module.css';
import { useClasses } from './useClasses';
import styles from './Rooms.module.css';

const clock = (s: number) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n, i) => i ? String(n).padStart(2, '0') : n || '').filter(String).join(':');

/** Your own focus timer, the same one as everywhere else. `start` also offers to start it. */
export default function RoomTimer({ start = false }: { start?: boolean }) {
  const t = useTimerContext(), on = t.activeSession, running = t.isRunning && !t.isPaused;
  const subjects = useClasses(), [picked, setPick] = useState(''), pick = picked || (subjects[0]?.id ?? '');
  if (!on) return !start || !subjects.length ? null : (
    <form className={styles.timer} onSubmit={e => { e.preventDefault(); const s = subjects.find(x => x.id === pick); if (s) t.startSession(s, '', 0); }}>
      <select className={ui.select} aria-label="Subject" value={pick} onChange={e => setPick(e.target.value)}>{subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <button className={ui.primary}><Play size={15} aria-hidden="true" />Start timer</button>
    </form>
  );
  return (
    <div className={styles.timer} role="group" aria-label="Focus timer">
      <button type="button" className={ui.icon} disabled={t.saving || t.savePending} onClick={running ? t.pauseSession : t.resumeSession} aria-label={running ? 'Pause timer' : 'Resume timer'}>{running ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}</button>
      <span><b>{clock(t.elapsed)}</b><small><i style={{ background: on.subject.color }} aria-hidden="true" />{on.subject.name}</small></span>
      {/* It appears where Start was: a double click there must not finish what just began. */}
      <button type="button" className={ui.btn} disabled={t.saving || t.elapsed < 1} onClick={() => void t.stopSession()}><Check size={15} aria-hidden="true" />Finish</button>
      {t.error && <p role="alert">{t.error}</p>}
    </div>
  );
}
