import type { History } from '../components/DashboardV2/liveData';
import type { Todo } from '../types';
import {
  canvasDirectory, estimateAssignment, kindOf, estimateLine, normalizeHistory, originalEstimateOf,
  type AssignmentEstimate, type CanvasSnapshotLike, type Observation, type TaskRow,
} from './estimator';
import type { OriginalEstimate } from './estimationRecords';

/**
 * The app's side of the shared estimator (src/lib/estimator.ts): data in,
 * nothing else. The rows are the signed-in student's own snapshot (RLS), so
 * an estimate is never worked out from another account's history.
 *
 * Normalizing history is the only real work, so it is kept per snapshot:
 * a new snapshot (a reload, a new sign-in, a finished Focus session, a task
 * marked done) is a new pair of arrays and gets fresh observations; the old
 * ones are dropped with the snapshot (WeakMap). Canvas groups come from the
 * synced Canvas snapshots by assignment id (canvasDirectory), the same rule
 * the extension uses, applied after, so a sync never needs a new history read.
 */
type Rows = { history: History[]; todos: Todo[] };
const memo = new WeakMap<History[], WeakMap<Todo[], { obs: Observation[]; tasks: Map<string, TaskRow> }>>();

const taskRow = (t: Todo): TaskRow => ({
  id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null,
  assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null,
});

function normalized({ history, todos }: Rows) {
  let inner = memo.get(history);
  if (!inner) { inner = new WeakMap(); memo.set(history, inner); }
  let hit = inner.get(todos);
  if (!hit) {
    const tasks = todos.map(taskRow);
    hit = { obs: normalizeHistory(history, tasks), tasks: new Map(tasks.map(t => [t.id, t])) };
    inner.set(todos, hit);
  }
  return hit;
}

export const observationsOf = (rows: Rows): Observation[] => normalized(rows).obs;

/** What to estimate: a task, a Canvas assignment, or words typed in. */
export type AppTarget = {
  taskId?: string | null;
  title: string;
  subjectId?: string | null;
  subjectName?: string;
  /** Its Canvas assignment, if any: its group comes from that, never from the title. */
  assignmentId?: number | null;
  canvasHost?: string | null;
};

/**
 * The estimate for one task or assignment, from this snapshot. `snapshots`:
 * the synced Canvas data (canvasSnapshots()); without it, no group level.
 */
export function estimateFor(target: AppTarget, rows: Rows, snapshots: CanvasSnapshotLike[] = []): AssignmentEstimate {
  const { obs, tasks } = normalized(rows);
  const dir = canvasDirectory(snapshots);
  const grouped = snapshots.length ? obs.map(o => {
    const task = tasks.get(o.taskId);
    const g = task && dir.groupOfTask(task);
    return g ? { ...o, group: g.name, groupKey: g.key, kind: o.kind ?? kindOf(g.name) } : o;
  }) : obs;
  const g = dir.groupOf(target.canvasHost, target.assignmentId);
  return estimateAssignment({
    taskId: target.taskId ?? null, title: target.title, subjectId: target.subjectId ?? null, subjectName: target.subjectName ?? '',
    ...(g ? { group: g.name, groupKey: g.key } : {}),
  }, grouped);
}

/** Old callers' shape: the planning length, and the line the student reads. */
export const planningAndLine = (e: AssignmentEstimate) => ({ minutes: e.planningMinutes, basis: estimateLine(e) });

/** A todo's first estimate, as stored (estimationRecords.OriginalEstimate). */
export const originalFor = (e: AssignmentEstimate, at = new Date()): OriginalEstimate => originalEstimateOf(e, at.toISOString());
