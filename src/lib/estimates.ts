import type { History } from '../components/DashboardV2/liveData';
import type { Todo } from '../types';
import {
  canvasDirectory, estimateAssignment, estimateLine, normalizeHistory, originalEstimateOf,
  type AssignmentEstimate, type CanvasSnapshotLike, type EstimateOptions, type Observation, type TaskRow,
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
 * Stage 4A: the same directory gives each finished task its content counts
 * and hand-in types (classification + comparison); its result is kept per
 * snapshot set (hosts + sync times), so a new sync is a new normalization.
 */
type Rows = { history: History[]; todos: Todo[] };
type Normalized = { obs: Observation[]; tasks: Map<string, TaskRow>; withCanvas?: { key: string; obs: Observation[] } };
const memo = new WeakMap<History[], WeakMap<Todo[], Normalized>>();

const taskRow = (t: Todo): TaskRow => ({
  id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null,
  // The kind the student picked; never todos.kind (imports default it to homework).
  ...(t.chosenKind ? { kind: t.chosenKind } : {}),
  assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null,
  // Stage 4B calibration: its first saved prediction, and whether the student set a length.
  ...(t.originalEstimate ? { original: t.originalEstimate } : {}), ...(t.estimatedMinutes ? { estimatedMinutes: t.estimatedMinutes } : {}),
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

/**
 * Which Pro steps estimates get (content-aware, adaptive). Set once by the
 * app shell from entitlements (App.tsx → estimateAccess.estimateModeNow);
 * Free until then, and in tests. A setter, so this module never imports billing code.
 */
let estimateMode: () => EstimateOptions = () => ({});
export const setEstimateModeSource = (fn: () => EstimateOptions) => { estimateMode = fn; };

export const observationsOf = (rows: Rows): Observation[] => normalized(rows).obs;

const snapshotKey = (snapshots: CanvasSnapshotLike[]) =>
  snapshots.map(s => `${s.host}@${(s as { syncedAt?: string }).syncedAt ?? ''}#${s.assignments?.length ?? 0}`).sort().join(',');

/** What to estimate: a task, a Canvas assignment, or words typed in. */
export type AppTarget = {
  taskId?: string | null;
  title: string;
  subjectId?: string | null;
  subjectName?: string;
  /** Its Canvas assignment, if any: its group comes from that, never from the title. */
  assignmentId?: number | null;
  canvasHost?: string | null;
  /** A kind the student picked; else the task's own (by taskId), if they picked one. */
  kind?: string | null;
};

/**
 * The estimate for one task or assignment, from this snapshot. `snapshots`:
 * the synced Canvas data (canvasSnapshots()); without it, no group level.
 */
export function estimateFor(target: AppTarget, rows: Rows, snapshots: CanvasSnapshotLike[] = [], options?: EstimateOptions): AssignmentEstimate {
  const hit = normalized(rows);
  const dir = canvasDirectory(snapshots);
  let obs = hit.obs;
  if (snapshots.length) {
    const key = snapshotKey(snapshots);
    if (hit.withCanvas?.key !== key) hit.withCanvas = { key, obs: normalizeHistory(rows.history, [...hit.tasks.values()], dir.infoOfTask) };
    obs = hit.withCanvas.obs;
  }
  const info = dir.infoOf(target.canvasHost, target.assignmentId);
  const g = info?.group;
  return estimateAssignment({
    taskId: target.taskId ?? null, title: target.title, subjectId: target.subjectId ?? null, subjectName: target.subjectName ?? '',
    ...((k => k ? { kind: k } : {})(target.kind ?? (target.taskId ? hit.tasks.get(target.taskId)?.kind : null))),
    ...(g ? { group: g.name, groupKey: g.key } : {}),
    ...(info?.features ? { features: info.features } : {}),
    ...(info?.submissionTypes ? { submissionTypes: info.submissionTypes } : {}),
  }, obs, undefined, options ?? estimateMode());
}

/** Old callers' shape: the planning length, and the line the student reads. */
export const planningAndLine = (e: AssignmentEstimate) => ({ minutes: e.planningMinutes, basis: estimateLine(e) });

/** A todo's first estimate, as stored (estimationRecords.OriginalEstimate). */
export const originalFor = (e: AssignmentEstimate, at = new Date()): OriginalEstimate => originalEstimateOf(e, at.toISOString());
