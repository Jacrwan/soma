import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildBrief } from '../../lib/brief';
import { canvasCourseOfChange, recentChanges, subjectForChange, type SnapshotChange } from '../../lib/canvasDeepSync';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { CHANGE_LABELS, changeDetail } from '../../lib/changeWords';
import { missedRows, type BriefDue } from '../../lib/briefRows';
import { storage } from '../../lib/storage';
import { formatClock, useTimeFormat } from '../../lib/timeFormat';
import styles from './DashboardV2.module.css';

/** Rows shown per part; the rest are on Deadlines. */
const SHOWN = 4;
type Row = { key: string; small: string; title: string; end?: string };

/**
 * The Daily brief widget: what was missed, what's due today, what's coming
 * this week, and what's new from class (announcements, grades, new work, moved
 * dates). Since 2026-12-03 it's the one place that says what's due; the plan's
 * header says what moved. It tells and never asks. No AI.
 */
export default function DailyBrief({ today, coming, overdue, done, worked }: {
  today: BriefDue[]; coming: BriefDue[]; overdue: BriefDue[]; /** Due today and finished. */ done: number;
  /** Yesterday's tasks with time logged; undefined until the plan loads. */ worked?: Set<string>;
}) {
  const navigate = useNavigate();
  useTimeFormat();
  const [news, setNews] = useState<SnapshotChange[]>(() => recentChanges(1));
  const [slipped, setSlipped] = useState(() => buildBrief(new Date(), worked).slipped);
  useEffect(() => {
    const refresh = () => { setNews(recentChanges(1)); setSlipped(buildBrief(new Date(), worked).slipped); };
    refresh();
    const events = [CANVAS_CHANGED, 'soma_subjects_changed', 'soma_todos_changed'];
    events.forEach(e => window.addEventListener(e, refresh));
    const soon = setTimeout(refresh, 1500), t = setInterval(refresh, 60_000 * 10);
    return () => { events.forEach(e => window.removeEventListener(e, refresh)); clearTimeout(soon); clearInterval(t); };
  }, [worked]);
  const subjects = storage.getSubjects();
  const course = (c: SnapshotChange) => subjectForChange(subjects, c)?.name ?? canvasCourseOfChange(c)?.name ?? c.course;
  const clock = (d: Date) => formatClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short' });
  const byTime = (a: BriefDue, b: BriefDue) => a.dueAt.localeCompare(b.dueAt);
  const now = new Date();

  const part = (title: string, rows: Row[], quiet?: ReactNode) => rows.length || quiet ? <div className={styles.briefPart} role="group" aria-label={title}>
    <h3>{title}</h3>
    {rows.length ? <ul>{rows.slice(0, SHOWN).map(r => <li key={r.key}><button type="button" onClick={() => navigate('/deadlines')}><small>{r.small}</small><span>{r.title}</span>{r.end && <em>{r.end}</em>}</button></li>)}</ul> : <p className={styles.briefQuiet}>{quiet}</p>}
    {rows.length > SHOWN && <button type="button" className={styles.previewWhy} onClick={() => navigate('/deadlines')}>{rows.length - SHOWN} more</button>}
  </div> : null;

  // News first when there is any: it's what the student can't see elsewhere on the dashboard.
  const fromClass = part('New from your classes', news.map(c => ({ key: `n-${c.site}-${c.type}-${c.assignmentId ?? c.name}-${c.at}`, small: `${CHANGE_LABELS[c.type]}${course(c) ? ` · ${course(c)}` : ''}`, title: c.name, end: changeDetail(c) || undefined })),
        'Nothing new in the last day.');

  return (
    <section className={`${styles.widgetCard} ${styles.briefCard}`} aria-labelledby="w-brief">
      <div className={styles.sectionHeading}><h2 id="w-brief">Daily brief</h2></div>
      {news.length > 0 && fromClass}
      {part('Missed', missedRows(overdue, slipped).map(m => ({ key: `m-${m.title}-${m.course}`, small: m.course, title: m.title, end: m.dueAt ? `Was due ${day(new Date(m.dueAt))}` : 'Planned yesterday' })))}
      {part('Due today', [...today].sort(byTime).map(x => ({ key: `t-${x.id}`, small: x.subject, title: x.title, end: new Date(x.dueAt) < now ? `Was due ${clock(new Date(x.dueAt))}` : clock(new Date(x.dueAt)) })),
        done ? 'Everything due today is done.' : 'Nothing due today.')}
      {part('Coming up', [...coming].sort(byTime).map(x => ({ key: `c-${x.id}`, small: x.subject, title: x.title, end: `${day(new Date(x.dueAt))} ${clock(new Date(x.dueAt))}` })))}
      {!news.length && fromClass}
    </section>
  );
}
