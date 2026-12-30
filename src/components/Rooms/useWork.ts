import { useCallback, useEffect, useMemo, useState } from 'react';
import { dueItems, dateAt, localDate, readPlan, setTaskStatus, type DueItem, type Snapshot } from '../DashboardV2/liveData';
import { place } from '../Tasks/TasksTab';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { RESCHEDULED, RESCHEDULED_ELSEWHERE, rescheduleTasks } from '../../lib/reschedule';
import { storage } from '../../lib/storage';
import { deadlineOf } from '../../lib/taskDetails';
import { undatedRows } from '../../lib/taskList';
import { dueMoment } from '../../lib/taskScheduler';
import { clearFutureSittings, tasksFrom } from '../../lib/taskSchedule';
import type { Todo } from '../../types';

/** One thing to do. `at`: when it's planned today, if it still is. */
export type Row = { key: string; text: string; subject: string; subjectId?: string; color?: string; due?: string; at?: [Date, Date]; todo?: Todo; canvas?: DueItem };

/** What's still to do, next first: what today's plan has, by its time, then by due date, then the rest. */
function rowsOf(plan: Snapshot, userId: string): Row[] {
  const now = Date.now(), today = localDate(new Date()), of = (t: Todo) => plan.subjects.find(s => s.id === t.subjectId);
  const row = (t: Todo): Row => {
    const s = plan.sessions.filter(s => s.todoId === t.id && s.date === today && s.startTime && s.endTime && !s.doneAt && +new Date(s.endTime) > now).sort((a, b) => +new Date(a.startTime!) - +new Date(b.startTime!))[0];
    return { key: t.id, text: t.text, subject: of(t)?.name ?? 'Personal', subjectId: of(t)?.id, color: of(t)?.color, due: deadlineOf(t), at: s && [new Date(s.startTime!), new Date(s.endTime!)], todo: t };
  };
  const dated: Row[] = [
    ...tasksFrom(plan, userId).filter(t => t.managed || t.todo.dueDate!.slice(0, 10) >= today).map(t => row(t.todo)),
    ...dueItems(dateAt(new Date(), 0)).filter(x => x.day >= 0 && !plan.todos.some(t => t.assignmentId === x.id)).map(x => ({ key: `canvas ${x.id}`, text: x.title, subject: x.subject, subjectId: plan.subjects.find(s => s.id === x.subjectId)?.id, color: plan.subjects.find(s => s.id === x.subjectId)?.color, due: x.dueAt, canvas: x })),
  ].sort((a, b) => +dueMoment(a.due!) - +dueMoment(b.due!));
  const all = [...dated, ...undatedRows(plan).map(r => r.todo).sort((a, b) => place(a) - place(b)).map(row)];
  return [...all.filter(r => r.at).sort((a, b) => +a.at![0] - +b.at![0]), ...all.filter(r => !r.at)];
}

/** Your own work, for the room: the open tasks Tasks lists, and Canvas work that has no task yet. Only you see it. */
export function useWork(userId: string) {
  const [plan, setPlan] = useState<Snapshot | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [did, setDid] = useState<Row | null>(null);
  const load = useCallback(async () => { try { setPlan(await readPlan(userId, dateAt(new Date(), 0), 0, 1)); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load your tasks.'); } }, [userId]);
  useEffect(() => {
    const look = () => void load(), all = [RESCHEDULED, RESCHEDULED_ELSEWHERE, CANVAS_CHANGED, 'soma_todos_changed'];
    look(); for (const e of all) window.addEventListener(e, look);
    return () => { for (const e of all) window.removeEventListener(e, look); };
  }, [load]);
  const rows = useMemo(() => plan && rowsOf(plan, userId), [plan, userId]);
  /** The same as checking it off on Tasks or the dashboard. */
  const finish = async (r: Row, done: boolean) => {
    if (busy || !plan) return;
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
  return { rows, error, busy, did, load, finish };
}
export type Work = ReturnType<typeof useWork>;
