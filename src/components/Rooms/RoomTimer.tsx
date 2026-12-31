import type { MouseEvent } from 'react';
import { Check, Pause, Play } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import { Swap } from '../shared/Motion';
import ui from '../shared/ui.module.css';
import styles from './Rooms.module.css';

const clock = (s: number) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n, i) => i ? String(n).padStart(2, '0') : n || '').filter(String).join(':');

/** Your own focus timer, the same one as everywhere else. `onStart` also offers to start it. */
export default function RoomTimer({ onStart, open }: { onStart?: (e: MouseEvent<HTMLElement>) => void; open?: boolean }) {
  const t = useTimerContext(), on = t.activeSession, running = t.isRunning && !t.isPaused;
  if (!on) return onStart ? <div className={styles.timer}><button type="button" className={ui.primary} data-focus aria-expanded={!!open} onClick={onStart}><Play size={16} aria-hidden="true" />Focus</button></div> : null;
  return (
    <div className={styles.timer} role="group" aria-label="Focus timer">
      <button type="button" className={ui.icon} disabled={t.saving || t.savePending} onClick={running ? t.pauseSession : t.resumeSession} aria-label={running ? 'Pause timer' : 'Resume timer'}><Swap on={running}><Pause size={16} /><Play size={16} /></Swap></button>
      <span><b>{clock(t.elapsed)}</b><small title={on.task || on.subject.name}><i style={{ background: on.subject.color }} aria-hidden="true" /><u>{on.task || on.subject.name}</u></small></span>
      {/* It appears where Start was: a double click there must not finish what just began. */}
      <button type="button" className={ui.btn} disabled={t.saving || t.elapsed < 1} onClick={() => void t.stopSession()}><Check size={15} aria-hidden="true" />Finish</button>
      {t.error && <p role="alert">{t.error}</p>}
    </div>
  );
}
