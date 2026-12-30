import { useCallback, useEffect, useState } from 'react';
import { dueItems, dateAt, localDate, readPlan, setTaskStatus, type DueItem, type Snapshot } from '../DashboardV2/liveData';
import { dueLabel, place } from '../Tasks/TasksTab';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { RESCHEDULED, RESCHEDULED_ELSEWHERE, rescheduleTasks } from '../../lib/reschedule';
import { storage } from '../../lib/storage';
import { deadlineOf } from '../../lib/taskDetails';
import { undatedRows } from '../../lib/taskList';
import { dueMoment } from '../../lib/taskScheduler';
import { clearFutureSittings, tasksFrom } from '../../lib/taskSchedule';
import { useTimeFormat } from '../../lib/timeFormat';
import type { Todo } from '../../types';
import form from '../Friends/Friends.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import styles from './Rooms.module.css';

type Row = { key: string; text: string; subject: string; color?: string; due?: string; todo?: Todo; canvas?: DueItem };

/**
 * Your own work beside the room: the open tasks Tasks lists, and Canvas work
 * that has no task yet, soonest due first. Only you see it.
 */
export default function Work({ userId }: { userId: string }) {
  const format = useTimeFormat(), [plan, setPlan] = useState<Snapshot | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [did, setDid] = useState<Row | null>(null);
  const load = useCallback(async () => { try { setPlan(await readPlan(userId, dateAt(new Date(), 0), 0, 1)); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load your tasks.'); } }, [userId]);
  useEffect(() => {
    const look = () => void load(), all = [RESCHEDULED, RESCHEDULED_ELSEWHERE, CANVAS_CHANGED, 'soma_todos_changed'];
    look(); for (const e of all) window.addEventListener(e, look);
    return () => { for (const e of all) window.removeEventListener(e, look); };
  }, [load]);
  if (!plan) return error ? <p role="alert" className={form.error}>{error} <button type="button" className={ui.textBtn} onClick={() => void load()}>Try again</button></p> : <Waiting label="Loading your tasks…" rows={3} />;

  const today = localDate(new Date()), of = (t: Todo) => plan.subjects.find(s => s.id === t.subjectId);
  const row = (t: Todo): Row => ({ key: t.id, text: t.text, subject: of(t)?.name ?? 'Personal', color: of(t)?.color, due: deadlineOf(t), todo: t });
  const dated: Row[] = [
    ...tasksFrom(plan, userId).filter(t => t.managed || t.todo.dueDate!.slice(0, 10) >= today).map(t => row(t.todo)),
    ...dueItems(dateAt(new Date(), 0)).filter(x => x.day >= 0 && !plan.todos.some(t => t.assignmentId === x.id)).map(x => ({ key: `canvas ${x.id}`, text: x.title, subject: x.subject, color: plan.subjects.find(s => s.id === x.subjectId)?.color, due: x.dueAt, canvas: x })),
  ].sort((a, b) => +dueMoment(a.due!) - +dueMoment(b.due!));
  const undated = undatedRows(plan).map(r => r.todo).sort((a, b) => place(a) - place(b)).map(row);

  /** The same as checking it off on Tasks or the dashboard. */
  const finish = async (r: Row, done: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (r.canvas) {
        const marks = { ...storage.getAssignmentStatus() };
        if (done) marks[r.canvas.id] = 'done'; else delete marks[r.canvas.id];
        storage.setAssignmentStatus(marks); window.dispatchEvent(new Event(CANVAS_CHANGED));
      } else if (r.todo) {
        await setTaskStatus(userId, plan, r.todo, done ? 'done' : r.todo.status);
        if (done) await clearFutureSittings(userId, plan.sessions.filter(s => s.todoId === r.todo!.id));
        await storage.fetchAllTodos(); await load();
        void rescheduleTasks(userId, 'room').catch(() => {});
      }
      setDid(done ? r : null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t save that. Please try again.'); }
    setBusy(false);
  };
  const list = (rows: Row[]) => <ul>{rows.map(r => (
    <li key={r.key}><label className={styles.task}>
      <input type="checkbox" checked={false} disabled={busy} onChange={() => void finish(r, true)} />
      <span><b>{r.text}</b><small data-late={(r.due && +dueMoment(r.due) < Date.now()) || undefined}><i style={{ background: r.color ?? 'var(--text-muted)' }} aria-hidden="true" />{r.subject}{r.due && <em>{dueLabel(r.due, format)}</em>}</small></span>
    </label></li>
  ))}</ul>;
  return <>
    <div role="status">{did && <p className={styles.did}><span>Done: {did.text}</span><button type="button" className={ui.textBtn} disabled={busy} onClick={() => void finish(did, false)}>Undo</button></p>}</div>
    {error && <p role="alert" className={form.error}>{error}</p>}
    {!dated.length && !undated.length && <p className={form.note}>Nothing to do right now.</p>}
    {dated.length > 0 && <section aria-label="Due"><h3>Due</h3>{list(dated)}</section>}
    {undated.length > 0 && <section aria-label="No due date"><h3>No due date</h3>{list(undated)}</section>}
  </>;
}
