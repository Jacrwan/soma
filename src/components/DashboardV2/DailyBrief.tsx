import { toneOf } from './liveData';
import { useEffect, useState } from 'react';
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
type Row = { key: string; title: string; meta: string; color?: string };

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
  const clock = (d: Date) => formatClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short' });
  const byTime = (a: BriefDue, b: BriefDue) => a.dueAt.localeCompare(b.dueAt);
  const now = new Date();
  // A course's dot is its colour everywhere in Soma; "-LEC-002" says nothing here.
  const colorOf = (name: string) => subjects.find(s => s.name === name || (!!name && s.name.startsWith(name)))?.color;
  const courseName = (name: string) => name.replace(/-(LEC|DIS|LAB|SEM)-\d+$/i, '');
  const row = (key: string, course: string, title: string, when: string): Row => ({ key, title, color: colorOf(course), meta: [courseName(course), when].filter(Boolean).join(' · ') });

  const missed = missedRows(overdue, slipped).map(m => row(`m-${m.title}-${m.course}`, m.course, m.title, m.dueAt ? `was due ${day(new Date(m.dueAt))}` : 'planned yesterday'));
  const dueRows = [...today].sort(byTime).map(x => { const at = new Date(x.dueAt); return row(`t-${x.id}`, x.subject, x.title, `${at < now ? 'was due ' : ''}${clock(at)}`); });
  const comingRows = [...coming].sort(byTime).map(x => { const at = new Date(x.dueAt); return row(`c-${x.id}`, x.subject, x.title, `${day(at)} ${clock(at)}`); });
  const newsRows = news.map(c => {
    const course = subjectForChange(subjects, c)?.name ?? canvasCourseOfChange(c)?.name ?? c.course;
    const more = changeDetail(c);
    return row(`n-${c.site}-${c.type}-${c.assignmentId ?? c.name}-${c.at}`, course, c.name, `${CHANGE_LABELS[c.type]}${more ? `, ${more}` : ''}`);
  });
  const nothing = !missed.length && !dueRows.length && !comingRows.length && !newsRows.length;

  // A part with nothing in it isn't shown (owner, 2026-12-03).
  const part = (title: string, rows: Row[]) => rows.length > 0 && <div className={styles.briefPart} role="group" aria-label={title}>
    <h3>{title}</h3>
    <ul>{rows.slice(0, SHOWN).map(r => <li key={r.key} className={r.color ? styles[toneOf(r.color)] : undefined}><button type="button" onClick={() => navigate('/deadlines')}>
      <i aria-hidden="true"/><span>{r.title}</span><small>{r.meta}</small>
    </button></li>)}</ul>
    {rows.length > SHOWN && <button type="button" className={styles.briefMore} onClick={() => navigate('/deadlines')}>{rows.length - SHOWN} more</button>}
  </div>;

  return (
    <section className={`${styles.widgetCard} ${styles.briefCard}`} aria-labelledby="w-brief">
      <div className={styles.sectionHeading}><h2 id="w-brief">Daily brief</h2></div>
      {/* News first: it's what the student can't see elsewhere on the dashboard. */}
      {part('New from your classes', newsRows)}
      {part('Missed', missed)}
      {part('Due today', dueRows)}
      {!dueRows.length && done > 0 && <p className={styles.briefQuiet}>Everything due today is done.</p>}
      {part('Coming up', comingRows)}
      {nothing && !done && <p className={styles.briefQuiet}>You’re clear. Nothing missed, due or new this week.</p>}
    </section>
  );
}
