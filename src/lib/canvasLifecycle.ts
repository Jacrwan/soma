import { asTodoKind, type CanvasAssignment, type Todo } from '../types';
import { linksTo } from './assignmentIdentity';
import { subjectForCourse } from './canvasDeepSync';
import { kindOf } from './estimator';
import { adoptable } from './planPrep';

/**
 * Canvas work becoming a Soma task, and handed-in work closing it (Stage 4E):
 * the decisions the website runner made inline (taskSchedule adoptCanvas,
 * closeHandedIn), pure, so the extension makes the same ones after a sync
 * without the website open. Persistence stays with each client.
 *
 * Adoption: only with "Schedule imported assignments" on (autoImported, the
 * account's setting), for work due in the next three weeks, not handed in,
 * not done in Soma, not linked to any task, including a task the student
 * deleted (dismissed) and tasks with older random ids, and only under an
 * active course the account already has (planPrep.adoptable). Nothing is
 * adopted beyond that.
 */

type Subject = { id: string; name: string; canvasCourseId?: number; archived?: boolean };

/** The adopted task's id for this account and assignment (UUID-shaped, deterministic): two clients adopting at once make one row. */
export async function adoptionIdFor(userId: string, a: Pick<CanvasAssignment, 'id' | 'host'>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${userId}|canvas-task|${(a.host ?? '').toLowerCase()}|${a.id}`)));
  const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Which assignments to adopt now, each with its course. `todos` must include dismissed tasks. */
export function toAdopt(assignments: CanvasAssignment[], todos: Pick<Todo, 'assignmentId' | 'canvasHost' | 'status'>[], subjects: Subject[], autoImported: boolean, now: number, marked: Record<number, string> = {}): { a: CanvasAssignment; subject: Subject }[] {
  const out: { a: CanvasAssignment; subject: Subject }[] = [];
  const taken = [...todos];
  for (const a of assignments) {
    const subject = subjectForCourse(subjects, a.courseId, a.courseName);
    const linked = taken.some(t => linksTo(t, a));
    // Done in Soma: marked in this browser, or (Stage 4E D3) a linked task is done, which `linked` already covers.
    const done = (marked[a.id] ?? a.status) === 'done';
    if (adoptable({ dueAt: a.dueAt, submitted: !!a.submittedAt, done, linked, hasSubject: !!subject && !subject.archived }, autoImported, now) !== 'now' || !subject) continue;
    out.push({ a, subject });
    taken.push({ assignmentId: a.id, canvasHost: a.host, status: 'nothing' });
  }
  return out;
}

/** The task an adopted assignment becomes (as adoptCanvas made it). */
export function adoptedTask(a: CanvasAssignment, subjectId: string, id: string, today: string): Todo {
  return { id, text: a.name, status: 'nothing', subjectId, assignmentId: a.id, dueDate: a.dueAt!, kind: asTodoKind(kindOf(a.name)) ?? 'homework', date: today, ...(a.host ? { canvasHost: a.host, canvasCourseId: a.courseId } : {}) };
}

/**
 * Open tasks whose assignment is handed in on Canvas: checked off, their
 * sittings ahead removed. The same assignment on the same site (H2); a task
 * with no site closes only when every assignment it could be is handed in.
 * A dismissed task is left alone.
 */
export function handedInToClose<T extends Pick<Todo, 'assignmentId' | 'canvasHost' | 'status' | 'dismissedAt'>>(todos: T[], assignments: Pick<CanvasAssignment, 'id' | 'host' | 'submittedAt'>[]): T[] {
  return todos.filter(t => {
    if (t.status === 'done' || t.assignmentId == null || t.dismissedAt) return false;
    const hits = assignments.filter(a => linksTo(t, a));
    return hits.length > 0 && hits.every(a => !!a.submittedAt);
  });
}
