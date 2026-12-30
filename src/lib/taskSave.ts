import { storage } from './storage';
import { supabase } from './supabase';
import { clearFutureSittings } from './taskSchedule';
import { raiseTask, rescheduleTasks } from './reschedule';
import { kindOf } from './planIt';
import type { Priority } from './taskScheduler';
import type { TaskStep } from './taskDetails';
import { asTodoKind, type Todo, type TodoSession } from '../types';

/** What Task details asks to save, on the website and in the iPhone app. */
export type TaskDraft = {
  todo?: Todo;
  /** The Canvas work a new task is for. */
  assignmentId?: number;
  title: string;
  subjectId?: string;
  /** "YYYY-MM-DDTHH:MM", the student's own clock. */
  due: string;
  /** Imported work keeps its name and its posted date; a different one is the student's own. */
  imported: boolean;
  posted?: string;
  moved: boolean;
  minutes: number;
  count: number | null;
  from: string;
  until: string;
  steps: TaskStep[];
  /** Sittings Soma split it into that became steps: each keeps its sitting. */
  parts: { id: string; sessions: string[] }[];
  priority: Priority | null;
  sessions: TodoSession[];
};

/** Saves a task's details and lets Soma place it again. */
export async function saveTaskDetails(userId: string, d: TaskDraft): Promise<string> {
  const { todo, title, due, imported, posted, priority } = d;
  const n = new Date(), today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  const base: Todo = todo ?? {
    id: crypto.randomUUID(), text: title.trim(), status: 'nothing', date: today,
    ...(d.assignmentId ? { assignmentId: d.assignmentId, kind: asTodoKind(kindOf(title)) ?? 'homework' } : { kind: asTodoKind(kindOf(title)) }),
  };
  const cleanSteps = d.steps.map(s => ({ id: s.id, title: s.title.trim(), minutes: s.minutes, ...(s.done ? { done: true } : {}) }));
  // Every step checked off: the task is done. One unchecked again: it isn't.
  const status: Todo['status'] = cleanSteps.length && cleanSteps.every(s => s.done) ? 'done' : cleanSteps.length && base.status === 'done' ? 'in_progress' : base.status;
  const next: Todo = {
    ...base,
    status,
    text: imported ? base.text : title.trim(),
    subjectId: d.subjectId || undefined,
    // Imported work keeps its posted date; a different one is yours.
    dueDate: imported && posted ? posted : due,
    myDue: imported && d.moved ? due : null,
    estimatedMinutes: cleanSteps.length ? cleanSteps.reduce((sum, s) => sum + s.minutes, 0) : d.minutes,
    sittingCount: cleanSteps.length ? null : d.count,
    workFrom: d.from || null,
    workUntil: d.until || null,
    steps: cleanSteps.length ? cleanSteps : null,
    autoSchedule: true,
    // Sent only when there's one to set or clear.
    ...(priority || todo?.priority ? { priority } : {}),
    ...(priority !== (todo?.priority ?? null) && todo?.rank != null ? { rank: null } : {}),
  };
  for (const p of d.parts) {
    if (!cleanSteps.some(s => s.id === p.id)) continue;
    for (const id of p.sessions) {
      const { error: e } = await supabase.from('todo_sessions').update({ step_id: p.id }).eq('id', id).eq('user_id', userId);
      if (e) throw new Error(/step_id/.test(e.message) ? 'Run task_details_migration.sql in Supabase to save steps.' : e.message);
    }
  }
  await storage.saveTodo(next);
  if (status === 'done' && base.status !== 'done') await clearFutureSittings(userId, d.sessions.filter(x => x.todoId === next.id));
  if (priority === 'high' && todo?.priority !== 'high') await raiseTask(userId, next.id);
  else await rescheduleTasks(userId, 'task-details');
  return next.id;
}
