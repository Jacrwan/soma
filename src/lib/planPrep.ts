// Kept free of runtime imports except other pure modules (carryOver.ts), so
// it bundles into the extension (through forecast.ts) unchanged.
import { carriedTo, chainOf, carryPlan, type CarrySession, type CarryTodo, type CarryLog } from './carryOver';
import type { SchedTask } from './taskScheduler';

/**
 * Shared planning preparation (Stage 3.1, 2026-12-06). What a task looks like
 * to the scheduler, worked out once, for the runner that saves the plan
 * (taskSchedule.runScheduler) and for the forecast that only simulates it
 * (forecast.ts). Pure and read-only: no clock reads, no storage, no network.
 *
 * Both sides read the same rows and call the same functions here, so the
 * scheduler gets the same task in both:
 * - Focus logged on a task (`logIsFor`, `loggedFor`): its own sessions by
 *   task id; older ones (no task id) by course and title.
 * - Its sittings (`prepSittings`): started = Focus ran during it (or the
 *   running timer is on it); pinned = pinned on the row or held by the
 *   caller's pin list (the app's day/time holds).
 * - The scheduler task (`schedTaskFor`): a block something carried on from
 *   is over, so the block after it stands for the work (marked `soon`); open
 *   steps take the carried block's length; a carried block keeps the total
 *   at least logged + what's carried.
 * - Work the runner would add or take off before it schedules
 *   (`pendingCarry`): blocks worked on and not checked off whose time is
 *   over. The forecast adds the carried time to the task virtually; nothing
 *   is saved.
 * - Canvas assignments the runner would adopt (`adoptable`): the forecast
 *   represents them virtually; it never creates the task.
 *
 * Times are minutes on one scale chosen by the caller (the runner: from
 * today's local midnight; the forecast: local wall minutes, day 0 = today).
 */

export type PrepLog = CarryLog & { todo_id?: string | null };
export type PrepTodo = {
  id: string; text: string; status: string;
  subjectId?: string | null;
  steps?: { id: string; minutes: number; done?: boolean }[] | null;
  sittingCount?: number | null;
  priority?: string | null;
  /** What the student said is left (Stage 4C): see taskScheduler.remainingEffort. */
  remaining?: { minutes: number; basis: number; at?: string } | null;
};
export type PrepSession = CarrySession & { pinned?: boolean };
export type PrepSitting = { id: string; start: number; end: number; done: boolean; pinned: boolean; started: boolean; stepId?: string };

const utcMs = (s: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);

/** Whether a Focus session is this task's: by task id when it has one, else course and title (the way Insights files it). */
export const logIsFor = (t: Pick<PrepTodo, 'id' | 'text' | 'subjectId'>) => (h: Pick<PrepLog, 'todo_id' | 'subject_id' | 'task_text'>) =>
  h.todo_id ? h.todo_id === t.id : !!t.subjectId && h.subject_id === t.subjectId && h.task_text === t.text;

/** Focus minutes logged on a task. */
export const loggedFor = (t: Pick<PrepTodo, 'id' | 'text' | 'subjectId'>, logs: PrepLog[]) =>
  Math.round(logs.filter(logIsFor(t)).reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0) / 60);

export type PrepLive = { todoId?: string | null; subjectId?: string | null; task?: string | null; start: number } | null;
/** The running Focus timer is on this task. */
export const liveIsFor = (t: Pick<PrepTodo, 'id' | 'text' | 'subjectId'>, live: PrepLive) =>
  !!live && (live.todoId ? live.todoId === t.id : !!t.subjectId && live.subjectId === t.subjectId && live.task === t.text);

/**
 * A task's sittings on the caller's minute scale. `at` turns an ISO instant
 * into a minute; `held` says whether the caller's own pin list holds one
 * (the app's day/time holds; the extension has none).
 */
export function prepSittings<S extends PrepSession>(t: PrepTodo, sessions: S[], logs: PrepLog[], o: {
  at: (ms: number) => number; now: number; live?: PrepLive; held?: (s: S) => boolean;
}): (PrepSitting & { startMs: number; endMs: number; row: S })[] {
  const mine = logs.filter(logIsFor(t)).filter(h => h.start_time && h.end_time);
  const focusing = liveIsFor(t, o.live ?? null);
  return sessions.filter(s => s.todoId === t.id && s.startTime && s.endTime).map(s => {
    const a = utcMs(s.startTime!), z = utcMs(s.endTime!);
    return {
      id: s.id, start: o.at(a), end: o.at(z), startMs: a, endMs: z, row: s, done: !!s.doneAt, ...(s.stepId ? { stepId: s.stepId } : {}),
      pinned: !!s.pinned || !!o.held?.(s),
      started: mine.some(h => utcMs(h.start_time!) < z && utcMs(h.end_time!) > a) || (focusing && o.live!.start < z && o.now > a),
    };
  }).sort((p, q) => p.start - q.start);
}

/** Steps not checked off, and not done through their sitting. */
export const openSteps = <T extends { id: string; done?: boolean }>(t: { steps?: T[] | null }, sittings: { stepId?: string; done: boolean }[]) =>
  (t.steps ?? []).filter(x => !x.done && !sittings.some(s => s.stepId === x.id && s.done));

/**
 * The scheduler's task, as the runner builds it. `total`: the whole task's
 * length (a length the student set, or the estimate, never less than what's
 * already planned). The rest is copied straight onto the task.
 */
export function schedTaskFor(t: PrepTodo, o: {
  sittings: PrepSitting[]; sessions: PrepSession[]; logged: number; total: number;
  due: number; rank: number; from?: number; until?: number;
}): SchedTask & { carryFloor: number } {
  const mine = o.sessions.filter(s => s.todoId === t.id);
  // A block something carries on from is over: the one after it stands for the work.
  const sittings = o.sittings.filter(x => { const s = mine.find(y => y.id === x.id); return !s || !carriedTo(s, mine); });
  const isCarry = (id: string) => { const s = mine.find(y => y.id === id); return !!s && chainOf(s, mine)[0] !== s; };
  const ahead = sittings.filter(x => !x.done && isCarry(x.id));
  const steps = t.steps?.length ? openSteps(t, o.sittings).map(x => { const c = ahead.find(y => y.stepId === x.id); return { id: x.id, minutes: c ? c.end - c.start : x.minutes }; }) : undefined;
  const carryFloor = ahead.length ? o.logged + ahead.reduce((n, x) => n + x.end - x.start, 0) : 0;
  return {
    id: t.id, label: t.text, rank: o.rank,
    total: steps ? steps.reduce((n, x) => n + x.minutes, 0) : Math.max(o.total, carryFloor),
    logged: o.logged, due: o.due,
    sittings: sittings.map(s => ({ id: s.id, start: s.start, end: s.end, done: s.done, pinned: s.pinned, started: s.started, ...(isCarry(s.id) ? { soon: true } : {}), ...(s.stepId ? { stepId: s.stepId } : {}) })),
    ...(steps ? { steps } : {}),
    ...(t.sittingCount && !steps ? { count: t.sittingCount } : {}),
    ...(t.priority === 'high' ? { high: true } : {}),
    ...(t.remaining && !steps ? { explicit: { minutes: t.remaining.minutes, basis: t.remaining.basis, ...(t.remaining.at ? { at: t.remaining.at } : {}) } } : {}),
    ...(o.from !== undefined ? { from: o.from } : {}),
    ...(o.until !== undefined ? { until: o.until } : {}),
    carryFloor,
  };
}

/**
 * What the runner's carry-over would do before it schedules (carryOver.ts
 * `carryPlan`, same arguments), per task: minutes it would plan again, and
 * blocks it would take off or check off. The forecast applies these to its
 * copy; the runner saves them.
 */
export function pendingCarry(a: Parameters<typeof carryPlan>[0]): { add: Map<string, { fromId: string; minutes: number; stepId?: string }[]>; remove: Set<string>; finish: Set<string>; count: number } {
  const plan = carryPlan(a);
  const add = new Map<string, { fromId: string; minutes: number; stepId?: string }[]>();
  for (const c of plan.add) add.set(c.todo.id, [...(add.get(c.todo.id) ?? []), { fromId: c.from.id, minutes: c.minutes, ...(c.from.stepId ? { stepId: c.from.stepId } : {}) }]);
  return { add, remove: new Set(plan.remove.map(s => s.id)), finish: new Set(plan.finish), count: plan.add.length + plan.remove.length + plan.finish.length };
}
export type { CarryTodo };

/** Canvas assignments due within this many days get a task (taskSchedule adoptCanvas). */
export const ADOPT_DAYS = 21;
/**
 * Whether the runner adopts a Canvas assignment as a task on a run at `now`
 * (or on a later run, once it's within ADOPT_DAYS): "Schedule imported
 * assignments" on, due and not past, not handed in or marked done, not
 * linked to a task already, and its course matched to an active Soma course.
 * 'now': adopted on the next run; 'later': once it's close enough; null: never.
 */
export function adoptable(a: { dueAt?: string | null; submitted?: boolean; done?: boolean; linked?: boolean; hasSubject: boolean }, autoImported: boolean, now: number): 'now' | 'later' | null {
  if (!autoImported || !a.dueAt || a.submitted || a.done || a.linked || !a.hasSubject) return null;
  const due = Date.parse(a.dueAt);
  if (!Number.isFinite(due) || due < now) return null;
  return due > now + ADOPT_DAYS * 86_400_000 ? 'later' : 'now';
}
