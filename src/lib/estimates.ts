import type { History } from '../components/DashboardV2/liveData';
import type { Todo } from '../types';
import { estimateAssignment, estimateLine, normalizeHistory, originalEstimateOf, type AssignmentEstimate, type EstimateTarget, type Observation } from './estimator';
import type { OriginalEstimate } from './estimationRecords';

/**
 * The app's side of the shared estimator (src/lib/estimator.ts): data in,
 * nothing else. The rows are the signed-in student's own snapshot (RLS), so
 * an estimate is never worked out from another account's history.
 *
 * Normalizing history is the only real work, so it is kept per snapshot:
 * a new snapshot (a reload, a new sign-in, a finished Focus session, a task
 * marked done) is a new pair of arrays and gets fresh observations; the old
 * ones are dropped with the snapshot (WeakMap). Canvas groups are applied
 * after, so a group sync never needs a new history read.
 */
type Rows = { history: History[]; todos: Todo[] };
const memo = new WeakMap<History[], WeakMap<Todo[], Observation[]>>();

export function observationsOf({ history, todos }: Rows): Observation[] {
  let inner = memo.get(history);
  if (!inner) { inner = new WeakMap(); memo.set(history, inner); }
  let obs = inner.get(todos);
  if (!obs) {
    obs = normalizeHistory(history, todos.map(t => ({
      id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null,
      assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null,
    })));
    inner.set(todos, obs);
  }
  return obs;
}

/** The estimate for one task or assignment, from this snapshot. */
export function estimateFor(target: EstimateTarget, rows: Rows, groupOf?: (title: string) => string | undefined): AssignmentEstimate {
  const obs = observationsOf(rows);
  const grouped = groupOf ? obs.map(o => {
    const group = groupOf(o.title);
    return group ? { ...o, group } : o;
  }) : obs;
  return estimateAssignment({ ...target, group: target.group ?? groupOf?.(target.title) }, grouped);
}

/** Old callers' shape: the planning length, and the line the student reads. */
export const planningAndLine = (e: AssignmentEstimate) => ({ minutes: e.planningMinutes, basis: estimateLine(e) });

/** A todo's first estimate, as stored (estimationRecords.OriginalEstimate). */
export const originalFor = (e: AssignmentEstimate, at = new Date()): OriginalEstimate => originalEstimateOf(e, at.toISOString());
