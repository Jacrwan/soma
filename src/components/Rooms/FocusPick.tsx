import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import type { Subject } from '../../types';
import form from '../Friends/Friends.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import { useClasses } from './useClasses';
import type { Row, Work } from './useWork';
import styles from './Rooms.module.css';

/**
 * What to focus on: a subject, then one of its tasks. A subject with nothing
 * to do starts right away, and the time counts for the subject alone.
 * `task`: already picked, but it has no subject, and time needs one.
 */
export default function FocusPick({ work, task, done }: { work: Work; task?: Row; done: () => void }) {
  const { startSession } = useTimerContext(), subjects = useClasses(), [at, setAt] = useState<Subject | null>(null), [asked, setAsked] = useState<Subject | null>(null);
  const top = useRef<HTMLButtonElement>(null), back = useRef(''), { rows, error } = work, of = (s: Subject) => rows?.filter(r => r.subjectId === s.id) ?? [];
  const go = (s: Subject, text = '') => { startSession(s, text, 0); done(); };
  const pick = (s: Subject) => { if (task) return go(s, task.text); if (!rows && !error) return setAsked(s); if (of(s).length) { back.current = s.id; setAt(s); } else go(s); };
  // Picked before the tasks were read: it goes on as soon as they are.
  useEffect(() => { if (asked && (rows || error)) { setAsked(null); pick(asked); } }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (at) top.current?.focus({ preventScroll: true }); }, [at]);

  if (asked) return <Waiting label="Loading your tasks…" rows={3} />;
  if (at) return <>
    <div className={styles.pickHead}><button ref={top} type="button" className={ui.icon} aria-label="Back to subjects" onClick={() => setAt(null)}><ChevronLeft size={18} aria-hidden="true" /></button><h2>{at.name}</h2></div>
    <ul className={styles.picks}>
      {of(at).map(r => <li key={r.key}><button type="button" onClick={() => go(at, r.text)}><span>{r.text}</span><Play size={15} aria-hidden="true" /></button></li>)}
      <li data-apart><button type="button" onClick={() => go(at)}><span>Just {at.name}<small>No task, only the subject</small></span><Play size={15} aria-hidden="true" /></button></li>
    </ul>
  </>;
  return <>
    <h2>{task ? 'Which subject is it for?' : 'What are you working on?'}</h2>
    {task && <p className={form.note}>{task.text}</p>}
    {subjects.length ? <ul className={styles.picks}>{subjects.map(s => { const n = task ? 0 : of(s).length; return (
      <li key={s.id}><button type="button" autoFocus={s.id === back.current} onClick={() => pick(s)}>
        <i style={{ background: s.color }} aria-hidden="true" /><span>{s.name}</span>{n > 0 && <small>{n} {n === 1 ? 'task' : 'tasks'}</small>}{n ? <ChevronRight size={16} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
      </button></li>); })}</ul> : <p className={form.note}>Add a class in Settings, Courses first. Your time counts for a subject.</p>}
  </>;
}
