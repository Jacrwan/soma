import { useState } from 'react';
import { Check, Play } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import { dueLabel } from '../Tasks/TasksTab';
import { dueMoment } from '../../lib/taskScheduler';
import { formatClock, useTimeFormat } from '../../lib/timeFormat';
import form from '../Friends/Friends.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import type { Row, Work as State } from './useWork';
import styles from './Rooms.module.css';

const FEW = 5, hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Where a task belongs and when it's planned or due. */
function Line({ row: r }: { row: Row }) {
  const format = useTimeFormat(), late = r.due && +dueMoment(r.due) < Date.now();
  return <small data-late={late || undefined}><i style={{ background: r.color ?? 'var(--text-muted)' }} aria-hidden="true" />{r.subject}{r.at ? <em>{formatClock(hm(r.at[0]), format)} to {formatClock(hm(r.at[1]), format)}</em> : r.due && <em>{dueLabel(r.due, format)}</em>}</small>;
}

/**
 * Your own work beside the room, like Up next on the dashboard: the next thing
 * to do, to focus on or check off, and what comes after it.
 */
export default function Work({ work, onFocus }: { work: State; onFocus: (r: Row) => void }) {
  const { rows, error, busy, did, load, finish } = work, on = useTimerContext().activeSession, [all, setAll] = useState(false);
  if (!rows) return error ? <p role="alert" className={form.error}>{error} <button type="button" className={ui.textBtn} onClick={() => void load()}>Try again</button></p> : <Waiting label="Loading your tasks…" rows={3} />;
  // What the timer is on comes first, whatever the plan says.
  const mine = on && rows.find(r => r.subjectId === on.subject.id && r.text === on.task), [next, ...rest] = mine ? [mine, ...rows.filter(r => r !== mine)] : rows, shown = all ? rest : rest.slice(0, FEW);
  return <>
    <div role="status">{did && <p className={styles.did}><span>Done: {did.text}</span><button type="button" className={ui.textBtn} disabled={busy} onClick={() => void finish(did, false)}>Undo</button></p>}</div>
    {error && <p role="alert" className={form.error}>{error}</p>}
    {!next && <p className={form.note}>Nothing to do right now.</p>}
    {next && <section aria-label={mine ? 'Focusing on' : 'Up next'}>
      <h3>{mine ? 'Focusing on' : 'Up next'}</h3>
      <div className={styles.next}>
        <b>{next.text}</b><Line row={next} />
        <div>
          {!on && <button type="button" className={ui.primary} onClick={() => onFocus(next)} aria-label={`Focus: ${next.text}`}><Play size={15} aria-hidden="true" />Focus</button>}
          <button type="button" className={ui.btn} disabled={busy} onClick={() => void finish(next, true)} aria-label={`Done: ${next.text}`}><Check size={15} aria-hidden="true" />Done</button>
        </div>
      </div>
    </section>}
    {rest.length > 0 && <section aria-label="After that">
      <h3>After that</h3>
      <ul>{shown.map(r => (
        <li key={r.key} className={styles.task}>
          <span><b>{r.text}</b><Line row={r} /></span>
          {!on && <button type="button" className={ui.icon} onClick={() => onFocus(r)} aria-label={`Focus: ${r.text}`} title="Focus"><Play size={15} aria-hidden="true" /></button>}
          <button type="button" className={ui.icon} disabled={busy} onClick={() => void finish(r, true)} aria-label={`Done: ${r.text}`} title="Done"><Check size={16} aria-hidden="true" /></button>
        </li>
      ))}</ul>
      {rest.length > FEW && <button type="button" className={ui.textBtn} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${rest.length}`}</button>}
    </section>}
  </>;
}
