import { asTodoKind, type CanvasAssignment, type Todo } from '../types';
import { kindOf } from './planIt';
import { linksTo } from './assignmentIdentity';

/**
 * Canvas work the student marks done in Soma (Stage 4E D3): one policy for
 * the dashboard, Deadlines, Loose Ends, the scheduler, the forecast and the
 * extension.
 *
 * The decision lives on the account as task lifecycle: a task linked to the
 * assignment with status done. When the student already has a task for it,
 * that task is checked off (the callers' existing path). When they don't,
 * Soma saves a done record for it:
 * - its id is derived from the account, site and assignment, so two devices
 *   marking it at once save one row, not two;
 * - it carries no length, no first estimate and no Focus time, so it never
 *   becomes an estimate or calibration observation (those need an original
 *   estimate and logged work) and adds nothing to Insights' study time;
 * - it is never scheduled (auto_schedule off, and done).
 * Nothing is sent to Canvas: marking done in Soma doesn't hand anything in.
 *
 * This browser's mark (canvas_assignment_status) stays as a quick cache.
 * Unmarking deletes the record Soma made (the student is back where they
 * were); a task the student made themselves is reopened by the caller, as
 * before.
 */

/** The done record's id for this account and assignment (UUID-shaped, deterministic). */
export async function completionIdFor(userId: string, a: Pick<CanvasAssignment, 'id' | 'host'>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${userId}|canvas-done|${(a.host ?? '').toLowerCase()}|${a.id}`)));
  const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Whether Soma counts this Canvas work as done: handed in, marked here, or its linked task is done. */
export function doneInSoma(a: Pick<CanvasAssignment, 'id' | 'host' | 'status' | 'submittedAt'>, todos: Pick<Todo, 'assignmentId' | 'canvasHost' | 'status'>[], marked: Record<number, string> = {}): boolean {
  if (a.submittedAt) return true;
  if ((marked[a.id] ?? a.status) === 'done') return true;
  const linked = todos.filter(t => linksTo(t, a));
  return linked.length > 0 && linked.every(t => t.status === 'done');
}

/**
 * Whether the student deleted its linked task (Stage 4E D4): the assignment
 * is handled, not done. Soma stops suggesting, adopting and counting it;
 * Deadlines still lists it, as Canvas does.
 */
export function dismissedInSoma(a: Pick<CanvasAssignment, 'id' | 'host'>, dismissed: Pick<Todo, 'assignmentId' | 'canvasHost' | 'dismissedAt'>[]): boolean {
  return dismissed.some(t => !!t.dismissedAt && linksTo(t, a));
}

type Store = {
  saveTodo: (t: Todo) => Promise<void>;
  deleteTodo: (id: string, opts?: { hard?: boolean }) => Promise<void>;
};

/**
 * Save the decision when the student has no task for the assignment. Returns
 * what it did. `todos` is the account's tasks as last read; a linked task
 * there is the caller's to check off or reopen.
 */
export async function recordCanvasDone(store: Store, userId: string, a: CanvasAssignment, subjectId: string | undefined, done: boolean, todos: Todo[], today: string): Promise<'created' | 'removed' | 'linked' | 'none'> {
  const id = await completionIdFor(userId, a);
  const linked = todos.filter(t => linksTo(t, a));
  if (done) {
    if (linked.length) return 'linked';
    await store.saveTodo({
      id, text: a.name, status: 'done', subjectId, assignmentId: a.id, dueDate: a.dueAt || undefined,
      kind: asTodoKind(kindOf(a.name)) ?? 'homework', date: today, autoSchedule: false,
      ...(a.host ? { canvasHost: a.host, canvasCourseId: a.courseId } : {}),
    });
    return 'created';
  }
  const mine = linked.find(t => t.id === id);
  if (mine) { await store.deleteTodo(id, { hard: true }); return 'removed'; }
  return linked.length ? 'linked' : 'none';
}
