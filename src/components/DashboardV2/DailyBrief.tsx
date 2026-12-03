import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canvasCourseOfChange, recentChanges, subjectForChange, type SnapshotChange } from '../../lib/canvasDeepSync';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { CHANGE_LABELS, changeDetail } from '../../lib/changeWords';
import { storage } from '../../lib/storage';
import { formatClock, useTimeFormat } from '../../lib/timeFormat';
import styles from './DashboardV2.module.css';

type Due = { id: number | string; title: string; subject: string; dueAt: string };

/**
 * The Daily brief widget (2026-12-02): what's new from the student's classes
 * in the last day (announcements, grades, new work, moved dates) and what's
 * due tomorrow. It tells and never asks; what moved in the plan and what's due
 * today are in the plan itself, so nothing is said twice. No AI.
 */
export default function DailyBrief({ tomorrow }: { tomorrow: Due[] }) {
  const navigate = useNavigate();
  useTimeFormat();
  const [changes, setChanges] = useState<SnapshotChange[]>(() => recentChanges(1));
  useEffect(() => {
    const refresh = () => setChanges(recentChanges(1));
    const events = [CANVAS_CHANGED, 'soma_subjects_changed'];
    events.forEach(e => window.addEventListener(e, refresh));
    const t = setInterval(refresh, 60_000 * 10);
    return () => { events.forEach(e => window.removeEventListener(e, refresh)); clearInterval(t); };
  }, []);
  const subjects = storage.getSubjects();
  const course = (c: SnapshotChange) => subjectForChange(subjects, c)?.name ?? canvasCourseOfChange(c)?.name ?? c.course;
  const clock = (iso: string) => { const d = new Date(iso); return formatClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`); };
  return (
    <section className={`${styles.widgetCard} ${styles.briefCard}`} aria-labelledby="w-brief">
      <div className={styles.sectionHeading}><h2 id="w-brief">Daily brief</h2></div>
      {changes.length ? <ul>
        {changes.map(c => <li key={`${c.site}-${c.type}-${c.assignmentId ?? c.name}-${c.at}`}>
          <button type="button" onClick={() => navigate('/deadlines')}>
            <small>{CHANGE_LABELS[c.type]}{course(c) ? ` · ${course(c)}` : ''}</small>
            <span>{c.name}</span>
            {changeDetail(c) && <em>{changeDetail(c)}</em>}
          </button>
        </li>)}
      </ul> : <p className={styles.briefQuiet}>Nothing new from your classes.</p>}
      {tomorrow.length > 0 && <>
        <h3>Due tomorrow</h3>
        <ul>{tomorrow.map(x => <li key={x.id}><button type="button" onClick={() => navigate('/deadlines')}><small>{x.subject}</small><span>{x.title}</span><em>{clock(x.dueAt)}</em></button></li>)}</ul>
      </>}
    </section>
  );
}
