import type { History } from '../components/DashboardV2/liveData';
import type { Todo } from '../types';
import { canvasSnapshots } from './canvasDeepSync';
import { canvasDirectory, estimateAssignment, estimateLine, normalizeHistory, type AssignmentEstimate, type Observation } from './estimator';

/**
 * The app's side of the estimator (estimator.ts): one student's own rows in,
 * one answer out, so every page gives the same length for the same work.
 *
 * Working out what past work took is the slow part, so it is done once per
 * snapshot. A reload, a finished Focus session or a task marked done makes a
 * new snapshot; the old answer goes with the old one.
 */
type Rows = { history: History[]; todos: Todo[] };
type Past = { done: Observation[]; canvas: ReturnType<typeof canvasDirectory> };
const memo = new WeakMap<History[], WeakMap<Todo[], Past>>();

function pastOf({ history, todos }: Rows): Past {
  let inner = memo.get(history);
  if (!inner) memo.set(history, inner = new WeakMap());
  let hit = inner.get(todos);
  if (!hit) {
    const canvas = canvasDirectory(canvasSnapshots());
    const tasks = todos.map(t => ({ id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null, assignmentId: t.assignmentId ?? null }));
    hit = { done: normalizeHistory(history, tasks, canvas.infoOfTask), canvas };
    inner.set(todos, hit);
  }
  return hit;
}

/** What to estimate: a task, a Canvas assignment, or words typed in. */
export type EstimateOf = { taskId?: string; title: string; subjectId?: string; subjectName?: string; assignmentId?: number };

/**
 * How long this will take this student. Asked about by name only, it is the
 * open task of that name in the course, if there is one, so the Tasks list
 * and the task's own page can't disagree.
 */
export function estimateFor(target: EstimateOf, rows: Rows): AssignmentEstimate {
  const { done, canvas } = pastOf(rows);
  const own = target.taskId || target.assignmentId ? undefined
    : rows.todos.find(t => t.status !== 'done' && !!t.subjectId && t.subjectId === target.subjectId && t.text === target.title);
  const info = canvas.infoOf(null, target.assignmentId ?? own?.assignmentId);
  return estimateAssignment({
    taskId: target.taskId ?? own?.id ?? null, title: target.title, subjectId: target.subjectId ?? null, subjectName: target.subjectName ?? '',
    ...(info?.group ? { group: info.group.name, groupKey: info.group.key } : {}),
    ...(info?.submissionTypes ? { submissionTypes: info.submissionTypes } : {}),
  }, done);
}

/** The one length Soma plans with, and the line the student reads: "1–2h · Based on your last 5 labs in Physics". */
export const planningAndLine = (e: AssignmentEstimate) => ({ minutes: e.planningMinutes, basis: estimateLine(e) });
