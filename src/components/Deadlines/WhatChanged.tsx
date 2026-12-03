import { useEffect, useState } from 'react';
import { canvasCourseOfChange, recentChanges, subjectForChange, type SnapshotChange } from '../../lib/canvasDeepSync';
import { storage } from '../../lib/storage';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { CHANGE_LABELS, changeDetail } from '../../lib/changeWords';
import { useTimeFormat } from '../../lib/timeFormat';
import styles from './DeadlinesTab.module.css';

/**
 * What changed on Canvas, Gradescope and WebAssign in the last week: new
 * work, a moved due date, a grade posted, an announcement. The extension
 * works these out by comparing each sync with the last; nothing shows until
 * a site has synced twice.
 */

const SITES: Record<SnapshotChange['site'], string> = { canvas: 'Canvas', gradescope: 'Gradescope', webassign: 'WebAssign' };
const SHOWN = 4;

export default function WhatChanged() {
  useTimeFormat();
  const [changes, setChanges] = useState(() => recentChanges());
  const [all, setAll] = useState(false);

  useEffect(() => {
    const refresh = () => setChanges(recentChanges());
    window.addEventListener(CANVAS_CHANGED, refresh);
    return () => window.removeEventListener(CANVAS_CHANGED, refresh);
  }, []);

  if (!changes.length) return null;
  const shown = all ? changes : changes.slice(0, SHOWN);
  return (
    <section className={`${styles.dateGroup} ${styles.changes}`} aria-labelledby="what-changed">
      <div className={styles.dateGroupHeader}>
        <h2 id="what-changed" className={styles.dateGroupLabel}>What changed</h2>
        <span className={styles.dateGroupCount}>last 7 days</span>
      </div>
      <ul className={`${styles.assignmentList} ${styles.changeList}`}>
        {shown.map(c => {
          // Laid out like the deadlines below it: the kind of change on top,
          // then the course's dot and name, then what changed.
          const subject = subjectForChange(storage.getSubjects(), c);
          const course = subject?.name ?? canvasCourseOfChange(c)?.name ?? c.course;
          const body = (
            <>
              <span className={`${styles.changeType} ${c.type === 'due_moved' ? styles.changeTypeMoved : ''}`}>{CHANGE_LABELS[c.type]}</span>
              <span className={styles.dot} style={{ background: subject?.color ?? 'var(--text-muted)' }} />
              <span className={styles.assignmentInfo}>
                <span className={styles.assignmentCourse}>{[course, c.site === 'canvas' ? '' : SITES[c.site]].filter(Boolean).join(' · ')}</span>
                <span className={styles.assignmentName}>{c.name}</span>
              </span>
              {changeDetail(c) && <span className={styles.dueTime}>{changeDetail(c)}</span>}
            </>
          );
          const key = `${c.site}-${c.type}-${c.assignmentId ?? c.name}-${c.at}`;
          return (
            <li key={key}>
              {c.url
                ? <a className={`${styles.assignmentCard} ${styles.changeRow}`} href={c.url} target="_blank" rel="noopener noreferrer">{body}</a>
                : <div className={`${styles.assignmentCard} ${styles.changeRow}`} style={{ cursor: 'default' }}>{body}</div>}
            </li>
          );
        })}
      </ul>
      {changes.length > SHOWN && (
        <button type="button" className={styles.changeMore} onClick={() => setAll(v => !v)} aria-expanded={all}>
          {all ? 'Show fewer' : `Show all ${changes.length}`}
        </button>
      )}
    </section>
  );
}
