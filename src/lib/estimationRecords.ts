import type { Todo } from '../types';

/**
 * Stable links and original estimates (2026-12-05, estimation_foundations_migration.sql).
 *
 * A focus session (timer_sessions) records which Soma task it was for and the
 * Canvas assignment it came from (site + course + assignment id: Canvas ids
 * repeat across schools' sites). Sessions from before the migration have none
 * and are still matched by subject + title. Nothing here guesses: a link is
 * set only when there is exactly one task it can be.
 *
 * Every writer (the app's storage.saveTimerSession and the extension's
 * soma-api.js timer stop) uses the same rules; the extension's copy is
 * `linkColumns` in soma-api.js.
 */

export type SessionLink = {
  todoId?: string;
  canvasHost?: string;
  canvasCourseId?: number;
  canvasAssignmentId?: number;
};

/** The task a session was for: the one task with this subject and title, else none. */
export function linkForSession(todos: Pick<Todo, 'id' | 'text' | 'subjectId' | 'assignmentId' | 'canvasHost' | 'canvasCourseId'>[], subjectId: string, task: string, todoId?: string): SessionLink {
  const pick = todoId ? todos.filter(t => t.id === todoId) : todos.filter(t => t.subjectId === subjectId && t.text === task && !!task);
  if (pick.length !== 1) return todoId ? { todoId } : {};
  const t = pick[0];
  return {
    todoId: t.id,
    // An assignment only counts with its site: without it the id could be another school's.
    ...(t.assignmentId && t.canvasHost ? { canvasHost: t.canvasHost, canvasAssignmentId: t.assignmentId, ...(t.canvasCourseId ? { canvasCourseId: t.canvasCourseId } : {}) } : {}),
  };
}

/** The columns for a timer_sessions row. */
export const sessionLinkColumns = (l: SessionLink) => ({
  ...(l.todoId ? { todo_id: l.todoId } : {}),
  ...(l.canvasHost ? { canvas_host: l.canvasHost } : {}),
  ...(l.canvasCourseId ? { canvas_course_id: l.canvasCourseId } : {}),
  ...(l.canvasAssignmentId ? { canvas_assignment_id: l.canvasAssignmentId } : {}),
});

/** Before the migration runs, these columns aren't there: the caller saves without them. */
const NEW_COLUMNS = /todo_id|canvas_host|canvas_course_id|canvas_assignment_id|original_estimate|estimate_method|estimated_at/;
export const missingNewColumns = (e: { message?: string; code?: string } | null | undefined) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /column|schema cache/i.test(e.message ?? '')) && NEW_COLUMNS.test(e.message ?? '');

/**
 * An estimate as first made for a task. The range is what the student sees;
 * `planning` is the one length the scheduler uses. Presentation shows the
 * range and never works out its own length from it.
 */
export type OriginalEstimate = { low: number; high: number; planning: number; method: string; at: string };

export const originalEstimateColumns = (e: OriginalEstimate) => ({
  original_estimate_low_minutes: Math.round(e.low),
  original_estimate_high_minutes: Math.round(e.high),
  original_estimate_planning_minutes: Math.round(e.planning),
  estimate_method: e.method,
  estimated_at: e.at,
});

export function originalEstimateFromRow(r: Record<string, unknown>): OriginalEstimate | undefined {
  const planning = r.original_estimate_planning_minutes;
  if (typeof planning !== 'number') return undefined;
  const low = typeof r.original_estimate_low_minutes === 'number' ? r.original_estimate_low_minutes : planning;
  const high = typeof r.original_estimate_high_minutes === 'number' ? r.original_estimate_high_minutes : planning;
  return { low, high, planning, method: String(r.estimate_method ?? ''), at: String(r.estimated_at ?? '') };
}

export function validOriginalEstimate(e: OriginalEstimate): boolean {
  return [e.low, e.high, e.planning].every(n => Number.isFinite(n) && n > 0) && e.low <= e.high && !!e.method && !Number.isNaN(Date.parse(e.at));
}
