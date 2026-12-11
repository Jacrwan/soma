import { takenTime, writeSlots, type SlotWrite } from './slotWrites';
import { deadlineOf, detailsFromRow } from './taskDetails';
import { supabase } from './supabase';
import { storage } from './storage';
import { readPlan, dateAt, localDate, utcIso, type History, type Snapshot } from '../components/DashboardV2/liveData';
import { getProposals } from './proposalStore';
import { estimateFor, originalFor, planningAndLine } from './estimates';
import type { AssignmentEstimate } from './estimator';
import { rangeOf } from './clockRange';
import { placeInSeries, reorderSeries } from './series';
import { heldOn, pinBlock, pinKey, pinnedKeys } from './pinnedBlocks';
import { eventKey, skippedKeys } from './skippedEvents';
import { basisOfRows, sittingIdFor } from './sittingIds';
import { adoptedTask, adoptionIdFor, handedInToClose, toAdopt } from './canvasLifecycle';
import { canvasSnapshots } from './canvasDeepSync';
import { readMirror } from './activeTimerMirror';
import { asTodoKind, type Todo, type TodoSession } from '../types';
import { dueMoment, effectiveRank, isManaged, plannedOn, remainingEffort, resolvePrefs, schedule, type SchedTask } from './taskScheduler';
import { formatClock } from './timeFormat';
import { calendarReason, HANDED_IN_REASON, landedWords, leftWords, reasonOf, SERIES_REASON } from './moveReasons';
import { listMoves, logMoves, type MoveEntry } from './moveLog';
import { checkMoveAt } from './placementRules';
import type { RemainingEffort } from './taskScheduler';
import { carriedTo, carryPlan, carryReason, chainOf, loggedPerBlock, startedBlocks } from './carryOver';
import { freeTime } from './aiPlanning';
import { goesNext, type Held } from './goesNext';
import { slideIn, type SlideBlock } from './slide';
import { keptSince, MAX_SKIPS, skipsOf } from './skips';
import { comesBefore, UNDATED } from './workOrder';
import { activeWindow, windowOf } from './clockRange';
import { loadKept } from './dayVersions';
import { GRACE_MIN } from './dayReclaim';
import { syncAvailability } from './availability';
import { loggedFor, openSteps, prepSittings, schedTaskFor } from './planPrep';

/**
 * Runs the task scheduler (lib/taskScheduler.ts) on the student's real plan
 * and saves what it decides: new sittings, moved ones, and ones no longer
 * needed. No AI. It runs only through the reschedule queue (reschedule.ts):
 * on dashboard load, after any change to the plan, when a sitting is missed,
 * after every edit on the Tasks page, and when a course site or Canvas moves
 * a due date.
 */

export const TASKS_CHANGED = 'soma_tasks_changed';
const DAY_MS = 86_400_000;
/** How far ahead sittings are placed. */
const MAX_DAYS = 60;
/** Canvas assignments due within this many days get a task without asking (when the setting is on). */

export type TaskSitting = { id: string; date: string; start: Date; end: Date; done: boolean; pinned: boolean; started: boolean; stepId?: string };
export type TaskInfo = {
  todo: Todo;
  /** Minutes the whole task takes: what the student set, else Soma's guess. */
  total: number;
  /** Where the total came from, when it's a guess. */
  basis?: string;
  logged: number;
  /** What's left: remainingEffort's minutes (0 when unresolved: see `effort`). */
  left: number;
  /** The shared remaining-effort answer (taskScheduler.remainingEffort, Stage 4C). */
  effort: RemainingEffort;
  /** Checked-off sittings cover the whole task (or no steps are open): checking off the last one finishes it. Focus time alone never does. */
  covered: boolean;
  sittings: TaskSitting[];
  managed: boolean;
  rank: number;
};
export type RescheduleResult = {
  moved: { todoId: string; title: string; from: Date | null; to: Date; /** For What changed: which block, how long, and why. */ sessionId?: string; fromEnd?: Date; toEnd?: Date; reason?: string; trigger?: MoveEntry['trigger'] }[];
  created: number;
  removed: number;
  atRisk: Record<string, number>;
  /** The names of the tasks in atRisk, for the dashboard note. */
  atRiskTitles?: string[];
  /** Blocks an event now covers that couldn't move without breaking a rule: the student decides (2026-11-30). */
  needsYou?: string[];
  finishBy: Record<string, Date>;
  skipped?: string;
  /** Writes refused because the rows changed since they were read (another device or tab): the next run plans from the new rows. */
  stale?: number;
  /**
   * Time opened up today (a block moved off it, say) and a later sitting could
   * use it. Soma doesn't move it there itself; the dashboard asks.
   */
  ahead?: AheadOffer;
};
/** `sessionId` missing: a new sitting for a task that doesn't fit. */
export type AheadOffer = { todoId: string; title: string; sessionId?: string; from?: Date; start: Date; end: Date; opened: number };

/** Focus logged on a task: its own sessions by id, older ones by title in its course (planPrep.ts). */
export const loggedOn = (todo: Todo, history: History[]) => loggedFor(todo, history);

/**
 * With no length set, time already planned on it counts: blocks the student
 * accepted earlier (often 2h where the guess says 1h) are never trimmed to a guess.
 */
export function totalFor(todo: Todo, snapshot: Pick<Snapshot, 'subjects' | 'history'> & { todos?: Todo[] }, planned = 0): { minutes: number; basis?: string } {
  if (todo.estimatedMinutes) return { minutes: todo.estimatedMinutes };
  const g = guessFor(todo, snapshot);
  return planned > g.minutes ? { minutes: planned, basis: 'the time already planned for it' } : g;
}
function guessFor(todo: Todo, snapshot: Pick<Snapshot, 'subjects' | 'history'> & { todos?: Todo[] }): { minutes: number; basis?: string } {
  const e = estimateOf(todo, snapshot);
  if (!e) return { minutes: 60, basis: 'a guess' };
  // The shared estimator's planning length; the basis is its range and explanation.
  return planningAndLine(e);
}
/** The shared estimator's answer for a task in a Soma course; none without one (the 60-minute guess). */
function estimateOf(todo: Todo, snapshot: Pick<Snapshot, 'subjects' | 'history'> & { todos?: Todo[] }): AssignmentEstimate | null {
  const subject = snapshot.subjects.find(s => s.id === todo.subjectId);
  if (!subject) return null;
  return estimateFor({ taskId: todo.id, title: todo.text, subjectId: subject.id, subjectName: subject.name, assignmentId: todo.assignmentId, canvasHost: todo.canvasHost }, { history: snapshot.history, todos: snapshot.todos ?? EMPTY }, canvasSnapshots());
}

/**
 * Stage 4B: a task Soma plans gets its first prediction when it is first
 * committed to the plan (this run), if none was kept and no work has
 * happened: nothing logged, no sitting done or started, no length the
 * student set (that length is theirs, not a prediction), no steps (their
 * minutes are the student's). Written once (storage keeps it only while the
 * column is empty); never from viewing, never after work began.
 */
export function needsFirstPrediction(todo: Todo, sittings: { done?: boolean; started?: boolean }[], logged: number): boolean {
  return todo.status !== 'done' && !todo.originalEstimate && !todo.estimatedMinutes && !todo.steps?.length
    && logged <= 0 && !sittings.some(s => s.done || s.started);
}
const EMPTY: Todo[] = [];

/**
 * The Focus timer running now, if it's this student's: its course, task and
 * start. Its session is saved only when it stops, so until then history
 * doesn't show it (2026-11-17: a sitting focused on past its end time read as
 * missed and moved away mid-study).
 */
function liveFocus(userId: string): { subjectId: string; task: string; start: number } | null {
  const m = readMirror();
  if (!m || (m.userId && m.userId !== userId)) return null;
  const start = Date.parse(m.sessionStartTimeISO);
  return Number.isFinite(start) ? { subjectId: m.subjectId, task: m.task, start } : null;
}

function sittingsOf(todo: Todo, sessions: TodoSession[], history: History[], pins: Set<string>, live: ReturnType<typeof liveFocus> = null, todos: Todo[] = [todo], now = Date.now()): TaskSitting[] {
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  // Focus time counts for it (carryOver.ts startedBlocks, 2026-12-10): it stays where it is.
  const started = startedBlocks(todo, sessions, history, todos, live, now);
  // Shared with the forecast (planPrep.ts). Kept to a day the student named (dayKey) holds too.
  return prepSittings(todo, sessions, history, { at: ms => ms, now, live, held: s => heldOn(pins, todo.id, s.date, hm(new Date(s.startTime!))) })
    .map(s => ({ id: s.id, date: s.row.date, start: new Date(s.startMs), end: new Date(s.endMs), done: s.done, pinned: s.pinned, started: started.has(s.id), ...(s.stepId ? { stepId: s.stepId } : {}) }));
}

/** Two sittings of one task can't start at the same moment (todo_sessions_todo_date_start_unique). */
const SAME_SLOT = 'Two study blocks for this task landed on the same time, so some didn’t move. Refresh and try again.';

/** Scheduler ids for blocks moved off a calendar event: `block:<session id>`. */
const BLOCK = 'block:';
type Clash = { sessionId: string; todoId: string; title: string; /** The events now on it. */ events: string[]; start: number; end: number; pinned: boolean };

/**
 * Event times as they were last seen here, per event and date ("gym@2026-11-19"
 * → "17:00–18:00"), and the dates that read covered. Browser storage, per
 * account, like pins and skips.
 */
const SEEN_KEY = 'soma_seen_event_times';
type Seen = { times: Record<string, string>; dates: Set<string> };
function seenEvents(userId: string): Seen | null {
  try {
    const stored = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null') as { userId: string; times: Record<string, string>; dates: string[] } | null;
    if (!stored || stored.userId !== userId || !stored.times || !Array.isArray(stored.dates)) return null;
    return { times: stored.times, dates: new Set(stored.dates) };
  } catch { return null; }
}
function rememberEvents(userId: string, old: Seen | null, now: Record<string, string>, dates: Set<string>, today: string) {
  const keep = (d: string) => d >= today && !dates.has(d);
  // Dates this run read are replaced whole (a deleted event drops out); past dates go.
  const times = Object.fromEntries(Object.entries(old?.times ?? {}).filter(([k]) => keep(k.slice(k.lastIndexOf('@') + 1))));
  const all = [...[...(old?.dates ?? [])].filter(keep), ...dates];
  try { localStorage.setItem(SEEN_KEY, JSON.stringify({ userId, times: { ...times, ...now }, dates: all })); } catch { /* not remembered on this device */ }
}

/**
 * Blocks a calendar event moved onto (2026-11-19: the owner moved gym in
 * Google Calendar to 5 PM and "Review: CS 61A lecture" stayed under it).
 * Before, only tasks with a due date ever moved, and nothing ran when the
 * calendar changed. A block moves when an event on it is new or has moved
 * since the last run here, whoever placed it. A block the student already
 * had over an event (accepted with the overlap, or a class they may skip)
 * stays, and so does every clash on the first run on a device, which has
 * nothing to compare with. Never: a task's sitting (the task
 * scheduler has those), a block that's begun, checked off or had Focus,
 * or an event the student said they're skipping.
 */
function calendarClashes(userId: string, snapshot: Snapshot, managed: Set<string>, origin: Date, now: number, pins: Set<string>): { clashes: Clash[]; remember: () => void } {
  const skipped = skippedKeys(userId), seen = seenEvents(userId);
  const dateOf = (day: number) => localDate(dateAt(origin, day));
  const span = (b: { day: number; time: string }) => { const [a, z] = rangeOf(b.time); return [b.day * 1440 + a, b.day * 1440 + z] as const; };
  const events = snapshot.blocks.filter(b => b.external && b.time && !skipped.has(eventKey(b.id, dateOf(b.day))));
  const read = new Set(snapshot.blocks.map(b => dateOf(b.day)));
  // Remembered only once the run has saved its moves (2026-11-30): a run that
  // failed halfway used to forget the clash, and the block stayed under the event.
  const remember = () => rememberEvents(userId, seen, Object.fromEntries(snapshot.blocks.filter(e => e.external && !e.manual && e.time).map(e => [eventKey(e.id, dateOf(e.day)), e.time])), read, dateOf(0));
  // Only on a date the last run read: a day just coming into view isn't a change.
  const movedOnto = (e: typeof events[number]) => {
    const date = dateOf(e.day);
    return !!seen && !e.manual && seen.dates.has(date) && seen.times[eventKey(e.id, date)] !== e.time;
  };
  const clashes = snapshot.blocks.flatMap(b => {
    if (b.external || !b.todoId || !b.sessionId || managed.has(b.todoId) || !b.time || b.state !== 'Planned') return [];
    const [a, z] = span(b);
    if (a < now) return [];
    const on = events.filter(e => { const [x, y] = span(e); return x < z && y > a; });
    if (!on.length) return [];
    const session = snapshot.sessions.find(s => s.id === b.sessionId);
    if (!session?.startTime || !session.endTime) return [];
    const pinned = !!session.pinned || pins.has(pinKey(b.todoId, session.date, b.time.slice(0, 5)));
    if (!on.some(movedOnto)) return [];
    // Started (Focus time counts for it, as on the day view): it stays.
    if ((b.focusedSeconds ?? 0) > 0) return [];
    return [{ sessionId: b.sessionId, todoId: b.todoId, title: b.title, events: on.filter(movedOnto).map(e => e.title), start: a, end: z, pinned }];
  });
  return { clashes, remember };
}

/** Priority uses the student's own deadline when there is one. */
const rankOf = (t: Todo) => effectiveRank({ ...t, dueDate: deadlineOf(t) ?? undefined });
/** Steps not checked off, and not done through their sitting. */
export { openSteps };

/** Every open task with a due date, with its sittings and what's left, in priority order. */
export function tasksFrom(snapshot: Pick<Snapshot, 'todos' | 'sessions' | 'subjects' | 'history'>, userId: string, now = new Date()): TaskInfo[] {
  const settings = storage.getSomaSettings();
  const auto = settings.schedule?.autoImported ?? true;
  const today = localDate(now), pins = pinnedKeys(userId), live = liveFocus(userId);
  return snapshot.todos.filter(t => t.status !== 'done' && t.dueDate).map(todo => {
    const sittings = sittingsOf(todo, snapshot.sessions, snapshot.history, pins, live, snapshot.todos, +now);
    const logged = loggedOn(todo, snapshot.history);
    const managed = isManaged(todo, auto, today), rank = rankOf(todo);
    const doneMin = sittings.filter(s => s.done).reduce((n, s) => n + Math.round((+s.end - +s.start) / 60000), 0);
    if (todo.steps?.length) {
      const open = openSteps(todo, sittings);
      const effort = remainingEffort({ total: 0, logged, doneMinutes: doneMin, steps: open });
      return { todo, total: todo.steps.reduce((n, x) => n + x.minutes, 0), logged, left: effort.minutes, effort, covered: !open.length, sittings, managed, rank };
    }
    const { minutes: total, basis } = totalFor(todo, snapshot, plannedOn(sittings, logged));
    // One rule for what's left (Stage 4C): the scheduler's and the forecast's.
    const effort = remainingEffort({ total, logged, doneMinutes: doneMin, explicit: todo.remaining });
    // Checked-off sittings cover the whole of it (with an amount the student gave: all of that too).
    const covered = !sittings.some(s => !s.done) && doneMin > 0 && doneMin >= (todo.remaining ? effort.total : total);
    return { todo, total, basis, logged, left: effort.minutes, effort, covered, sittings, managed, rank };
  }).sort((a, b) => a.rank - b.rank);
}

/**
 * Canvas assignments live in this browser's cache, not as tasks. With
 * "Schedule imported assignments" on, each one due in the next three weeks,
 * not handed in or marked done, gets a task linked by its assignment id
 * (Deadlines already shows a linked task once, as the assignment).
 */
async function adoptCanvas(userId: string, todos: Todo[]): Promise<number> {
  // The shared decision (canvasLifecycle.ts, Stage 4E): the extension adopts by the same rules after a sync.
  const picks = toAdopt(storage.getCachedAssignments(), todos, storage.getSubjects(), true, Date.now(), storage.getAssignmentStatus());
  for (const { a, subject } of picks) {
    // Deterministic id: this device and the extension adopting at once make one task, not two.
    const task = adoptedTask(a, subject.id, await adoptionIdFor(userId, a), localDate(new Date()));
    await storage.saveTodo(task);
    todos.push(task);
  }
  return picks.length;
}

/**
 * What's already planned: the work done so far, plus sittings still to come.
 * Work done is the larger of Focus logged and sittings checked off, the way
 * what's left is counted: a sitting focused through and then ticked is one
 * hour, not two. Added together (until 2026-11-15) they doubled a guessed
 * task's length, so ticking its only sitting left it open with another
 * sitting to place.
 */
export { plannedOn } from './taskScheduler';

/**
 * Work handed in on Canvas is finished: its task is checked off and its
 * sittings still ahead come off the plan. Nothing did this before
 * (2026-11-15): the due card went, but the sittings stayed and each one,
 * once missed, moved to the next open time until the due date passed.
 * Only `status` is written, so nothing else on the row can be overwritten.
 */
async function closeHandedIn(userId: string, todos: Todo[]): Promise<{ closed: number; cleared: Omit<MoveEntry, 'id' | 'at'>[] }> {
  const cleared: Omit<MoveEntry, 'id' | 'at'>[] = [];
  const cached = storage.getCachedAssignments();
  let closed = 0;
  for (const t of todos) {
    // The same assignment on the same site (Stage 4E H2): another school's
    // assignment with this id isn't it. A task with no site closes only when
    // every assignment it could be is handed in.
    if (!handedInToClose([t], cached).length) continue;
    const { error } = await supabase.from('todos').update({ status: 'done' }).eq('id', t.id).eq('user_id', userId);
    if (error) throw new Error(error.message);
    t.status = 'done';
    const { data, error: readError } = await supabase.from('todo_sessions').select('*').eq('todo_id', t.id).eq('user_id', userId);
    if (readError) throw new Error(readError.message);
    const rows = (data ?? []) as Record<string, unknown>[];
    for (const r of rows) if (!r.done_at && r.start_time && r.end_time && +new Date(utcIso(String(r.start_time))) > Date.now()) cleared.push({ title: t.text, todoId: t.id, sessionId: String(r.id), from: { start: utcIso(String(r.start_time)), end: utcIso(String(r.end_time)) }, to: null, trigger: 'scheduler', status: 'moved', reason: HANDED_IN_REASON });
    await clearFutureSittings(userId, rows.map(r => ({
      id: String(r.id), todoId: t.id, date: String(r.date),
      startTime: r.start_time ? utcIso(String(r.start_time)) : undefined,
      ...(r.done_at ? { doneAt: String(r.done_at) } : {}),
    })));
    closed++;
  }
  return { closed, cleared };
}

/**
 * The student's tasks, read by id. Not storage.fetchAllTodos(): that asks
 * Supabase auth who is signed in, and runs alongside Ask Soma's own loads.
 */
async function readTodos(userId: string): Promise<Todo[]> {
  const out: Todo[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('todos').select('*').eq('user_id', userId).order('id').range(from, from + 999);
    if (error) throw new Error('Could not load your tasks. Please retry.');
    for (const r of (data ?? []) as Record<string, unknown>[]) out.push({
      id: String(r.id), text: String(r.text ?? ''), status: (r.status as Todo['status']) ?? 'nothing', date: String(r.date ?? ''),
      subjectId: (r.subject_id as string | null) ?? undefined, dueDate: (r.due_date as string | null) ?? undefined,
      estimatedMinutes: (r.estimated_minutes as number | null) ?? undefined, kind: asTodoKind(r.kind),
      assignmentId: (r.assignment_id as number | null) ?? undefined, rank: (r.rank as number | null) ?? undefined,
      ...(typeof r.canvas_host === 'string' && r.canvas_host ? { canvasHost: r.canvas_host } : {}),
      autoSchedule: (r.auto_schedule as boolean | null) ?? undefined, ...detailsFromRow(r),
      ...(typeof r.dismissed_at === 'string' && r.dismissed_at ? { dismissedAt: r.dismissed_at } : {}),
    });
    if (!data || data.length < 1000) return out;
  }
}

/** Tasks the student just made high priority: the next run moves each one's next block up. */
const raised = new Set<string>();
export const raise = (todoId: string) => { raised.add(todoId); };

let last: RescheduleResult | null = null;
/** Today's open minutes at the last run, to tell time opening up from time passing. */
let openToday: { date: string; minutes: number } | null = null;
const aheadKey = (userId: string, date: string) => `soma_ahead_declined:${userId}:${date}`;
/** "Not today": no more work-ahead offers for the rest of the day. */
export function declineAhead(userId: string) {
  try { localStorage.setItem(aheadKey(userId, localDate(new Date())), '1'); } catch { /* the offer just comes back */ }
}
const aheadDeclined = (userId: string, date: string) => { try { return localStorage.getItem(aheadKey(userId, date)) === '1'; } catch { return false; } };
/** What the last run decided (at-risk minutes and finish days), for the Tasks page. */
export const lastSchedule = () => last;

/** The first open time today or after for `minutes`, within study hours and before `due`. */
export function firstOpen(userId: string, snapshot: Snapshot, origin: Date, minutes: number, due = Infinity, now = new Date()): { start: Date; end: Date } | null {
  const waiting = getProposals(userId).filter(p => p.time).map(p => ({ ...p, external: false }));
  const days = freeTime({ ...snapshot, blocks: [...snapshot.blocks, ...waiting] }, origin, storage.getSomaSettings(), now, 7, 15);
  const { brk, maxPerDay } = resolvePrefs(storage.getSomaSettings());
  // A day at the student's limit is full.
  const planned = (day: number) => snapshot.blocks.filter(b => b.day === day && !b.external && b.time).reduce((n, b) => n + b.minutes, 0);
  const study = snapshot.blocks.filter(b => !b.external && b.time).map(b => { const [a, z] = rangeOf(b.time); return [b.day * 1440 + a, b.day * 1440 + z]; });
  for (const [day, { free }] of days.entries()) for (const slot of maxPerDay && planned(day) + minutes > maxPerDay ? [] : free) {
    // A break after the study before it, and before the study after.
    const [from, to] = rangeOf(slot), at = day * 1440;
    const a = study.reduce((m, [, z]) => z > at + m - brk && z <= at + m ? z + brk - at : m, from);
    const z = study.reduce((m, [s]) => s >= at + m && s < at + m + brk ? s - brk - at : m, to);
    if (z - a < minutes) continue;
    const start = dateAt(origin, day); start.setMinutes(a);
    const end = new Date(+start + minutes * 60_000);
    return +end <= due ? { start, end } : null;
  }
  return null;
}

/** How urgent a task is: by its deadline or the student's own order; work with neither comes after. */
export const urgencyOf = (t?: Todo): number => { const due = t && deadlineOf(t); return !t ? UNDATED * 2 : due || t.rank != null || t.priority ? effectiveRank({ ...t, dueDate: due ?? undefined }) : UNDATED - (t.auto?.lead ?? 0); };

type Next = { start: Date; end: Date; moves: { block: Snapshot['blocks'][number]; start: Date; end: Date }[] };
/**
 * Its place by priority today (goesNext.ts): less urgent study in the way
 * moves to its own next open time, before its own deadline; what can't, stays.
 * A pinned block keeps its spot (owner, 2026-12-03).
 */
function nextByPriority(userId: string, snapshot: Snapshot, origin: Date, now: Date, work: { todo: Todo; minutes: number; due: number; sessionId?: string }): Next | null {
  const settings = storage.getSomaSettings(), { brk } = resolvePrefs(settings), kept = loadKept(userId, localDate(origin));
  const nowMin = Math.ceil((+now - +origin) / 60_000);
  const [, close] = settings.studyWindow.off ? [0, 1440] : windowOf(activeWindow(settings.studyWindow));
  const limit = Math.min(1440, close, work.due === Infinity ? 1440 : Math.floor((work.due - +origin) / 60_000));
  const todoOf = (b: { todoId?: string }) => snapshot.todos.find(t => t.id === b.todoId);
  const mine = { subjectId: work.todo.subjectId, title: work.todo.text };
  const today = snapshot.blocks.filter(b => b.day === 0 && b.time && b.sessionId !== work.sessionId);
  const waiting = getProposals(userId).filter(p => p.time && p.day === 0);
  const pins = pinnedKeys(userId);
  const pinned = (b: { sessionId?: string; todoId?: string; time: string }) => (!!snapshot.sessions.find(s => s.id === b.sessionId)?.pinned || pins.has(pinKey(b.todoId ?? '', localDate(origin), b.time.split('–')[0])));
  const held: Held[] = [
    ...today.map(b => {
      const [start, end] = rangeOf(b.time);
      const movable = !pinned(b) && !b.external && !!b.sessionId && !!b.todoId && b.state === 'Planned' && start >= nowMin && !(b.focusedSeconds ?? 0) && !b.examPlanId && !kept.has(b.sessionId)
        && b.todoId !== work.todo.id && !comesBefore({ subjectId: b.subjectId, title: b.title, covers: b.covers?.map(c => c.id) }, mine, snapshot.items);
      return { id: String(b.id), start, end, rank: urgencyOf(todoOf(b)), movable, study: !b.external && b.state !== 'Completed' && end > nowMin };
    }),
    ...waiting.map(p => { const [start, end] = rangeOf(p.time); return { id: String(p.id), start, end, rank: -Infinity, movable: false, study: true }; }),
  ];
  const blocked = new Set<string>(), rank = urgencyOf(work.todo);
  for (let tries = 0; tries < 8; tries++) {
    const at = goesNext(held, { len: work.minutes, rank }, nowMin, limit, brk, blocked);
    if (!at) return null;
    const time = (m: number) => { const d = new Date(origin); d.setMinutes(m); return d; };
    const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const start = time(at.start), end = time(at.start + work.minutes);
    const out = new Set(at.move);
    let board: Snapshot = { ...snapshot, blocks: [...snapshot.blocks.filter(b => !out.has(String(b.id)) && b.sessionId !== work.sessionId), { id: 'next', title: '', subject: '', color: 'blue', state: 'Planned', day: 0, time: `${hm(start)}–${hm(end)}`, minutes: work.minutes }] };
    const moves: Next['moves'] = [];
    let failed: string | undefined;
    for (const id of at.move) {
      const block = today.find(b => String(b.id) === id)!, todo = todoOf(block), d = todo && deadlineOf(todo);
      const spot = firstOpen(userId, board, origin, block.minutes, d ? +dueMoment(d) : Infinity, now);
      if (!spot) { failed = id; break; }
      moves.push({ block, ...spot });
      board = { ...board, blocks: [...board.blocks, { ...block, day: Math.round((+dateAt(spot.start, 0) - +origin) / DAY_MS), time: `${hm(spot.start)}–${hm(spot.end)}` }] };
    }
    if (failed) { blocked.add(failed); continue; }
    return { start, end, moves };
  }
  return null;
}

/** Save a block's new time, on the account and in the snapshot; one the student placed stays theirs there. */
async function moveBlockTo(userId: string, snapshot: Snapshot, origin: Date, block: { sessionId?: string; todoId?: string; title: string }, start: Date, end: Date): Promise<{ from: { start: string; end: string } }> {
  const session = snapshot.sessions.find(s => s.id === block.sessionId)!;
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const was = new Date(session.startTime!), from = { start: session.startTime!, end: session.endTime! };
  const theirs = !!session.pinned || pinnedKeys(userId).has(pinKey(session.todoId, localDate(was), hm(was)));
  const row = { date: localDate(start), start_time: start.toISOString(), end_time: end.toISOString() };
  const { error } = await supabase.from('todo_sessions').update(row).eq('id', session.id).eq('user_id', userId);
  if (error) throw new Error(error.message);
  if (theirs) pinBlock(userId, pinKey(session.todoId, row.date, hm(start)));
  Object.assign(session, { date: row.date, startTime: row.start_time, endTime: row.end_time });
  const live = snapshot.blocks.find(b => b.sessionId === session.id);
  if (live) Object.assign(live, { day: Math.round((+dateAt(start, 0) - +origin) / DAY_MS), time: `${hm(start)}–${hm(end)}`, ended: false });
  return { from };
}
async function makeWay(userId: string, snapshot: Snapshot, origin: Date, next: Next, title: string): Promise<Omit<MoveEntry, 'id' | 'at'>[]> {
  const out: Omit<MoveEntry, 'id' | 'at'>[] = [];
  for (const m of next.moves) {
    const { from } = await moveBlockTo(userId, snapshot, origin, m.block, m.start, m.end);
    out.push({ title: m.block.title, todoId: m.block.todoId, sessionId: m.block.sessionId, from, to: { start: m.start.toISOString(), end: m.end.toISOString() }, trigger: 'scheduler', status: 'moved', reason: reasonOf(leftWords({ code: 'bumped', for: title }), landedWords({ code: 'open' })) });
  }
  return out;
}

/** From when missed days are picked up by themselves: work missed before this stays where it was. */
const SLIDE_SINCE = '2026-12-03', SLIDE_DAYS = 14, MISSED_A_DAY = 3;
/**
 * Missed work goes back by priority (slide.ts, 2026-12-03): today's right
 * after it's missed, and from earlier days too, so a day or a week off leaves
 * a plan and not a pile. It takes the earliest time not held by something as
 * urgent; what it takes time from slides down. At most three a day with no due
 * date. Left to the scheduler and the reclaim: what an open gap today takes.
 * Skipped three times, it waits for the student instead (a loose end).
 */
async function missedGoesNext(userId: string, snapshot: Snapshot, origin: Date, now: Date, scheduled: Set<string>, live: ReturnType<typeof liveFocus>): Promise<number> {
  const nowMin = Math.ceil((+now - +origin) / 60_000), today = localDate(origin), kept = loadKept(userId, today);
  const running = live && snapshot.blocks.find(b => b.day === 0 && b.time && b.subjectId === live.subjectId && b.title === live.task && b.state !== 'Completed');
  // Focus still on past its end holds the day, as for the reclaim.
  if (running && rangeOf(running.time)[1] <= nowMin) return 0;
  const settings = storage.getSomaSettings(), { brk, maxPerDay } = resolvePrefs(settings);
  const personal = new Set(snapshot.subjects.filter(s => s.name === 'Personal commitment').map(s => s.id));
  const todoOf = (id?: string) => snapshot.todos.find(t => t.id === id);
  const open = (t?: Todo): t is Todo => !!t && t.status !== 'done' && !personal.has(t.subjectId ?? '');
  type Missed = { todo: Todo; sessionId: string; title: string; minutes: number; past: boolean };
  const missedToday: Missed[] = snapshot.blocks.filter(b => b.day === 0 && b.time && !b.external && b.sessionId && b.todoId && b.state === 'Planned' && !(b.focusedSeconds ?? 0) && !b.examPlanId && !kept.has(b.sessionId)
    && rangeOf(b.time)[1] + (scheduled.has(b.todoId) ? 0 : GRACE_MIN) <= nowMin)
    .flatMap(b => { const todo = todoOf(b.todoId); return open(todo) ? [{ todo, sessionId: b.sessionId!, title: b.title, minutes: b.minutes, past: false }] : []; });
  const since = today >= SLIDE_SINCE ? SLIDE_SINCE : '', oldest = localDate(dateAt(origin, -SLIDE_DAYS));
  const didOn = (t: Todo, date: string) => snapshot.history.filter(h => h.date === date && h.task_text === t.text && (!t.subjectId || h.subject_id === t.subjectId)).reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0);
  const ahead = new Set(snapshot.blocks.filter(b => b.day >= 0 && !b.external && b.todoId && !(b.day === 0 && b.time && rangeOf(b.time)[1] <= nowMin)).flatMap(b => [b.todoId!, `${b.subjectId}:${b.title.trim().toLowerCase()}`]));
  const newest = new Map<string, TodoSession>();
  for (const x of snapshot.sessions) {
    const t = todoOf(x.todoId);
    if (!open(t) || x.doneAt || !x.startTime || !x.endTime || x.date >= today || x.date < oldest || x.date < since || scheduled.has(t.id) || ahead.has(t.id) || ahead.has(`${t.subjectId}:${t.text.trim().toLowerCase()}`)) continue;
    if (+new Date(x.endTime) > +now || didOn(t, x.date) >= 300 || carriedTo(x, snapshot.sessions.filter(y => y.todoId === t.id))) continue;
    if ((newest.get(t.id)?.startTime ?? '') < x.startTime) newest.set(t.id, x);
  }
  const moves = newest.size ? await listMoves(userId) : [];
  const missedBefore: Missed[] = [...newest.values()].flatMap(x => {
    const todo = todoOf(x.todoId)!;
    if (skipsOf(moves, todo.id, keptSince(userId, todo.id)) >= MAX_SKIPS) return [];
    return [{ todo, sessionId: x.id, title: todo.text, minutes: Math.round((+new Date(x.endTime!) - +new Date(x.startTime!)) / 60_000), past: true }];
  });
  if (!missedToday.length && !missedBefore.length) return 0;

  const abs = (d: Date) => Math.round((+d - +origin) / 60_000), time = (m: number) => { const d = new Date(origin); d.setMinutes(m); return d; };
  const horizon = 7, prefs = resolvePrefs(settings);
  const windows = Array.from({ length: horizon + 1 }, (_, i) => i - 1).flatMap(d => {
    const w = prefs.windowFor(((origin.getDay() + d) % 7 + 7) % 7);
    if (!w) return [];
    // "Use personal time" lets today's missed work run past study hours.
    const z = d === 0 && settings.invadePersonalTime ? Math.max(w[1], 1440) : w[1];
    return d * 1440 + z > nowMin ? [[Math.max(d * 1440 + w[0], nowMin), d * 1440 + z] as [number, number]] : [];
  });
  // Pinned keeps its spot; missed itself, it moves like any other.
  const pins = pinnedKeys(userId), pinnedAt = (b: Snapshot['blocks'][number]) => !!snapshot.sessions.find(x => x.id === b.sessionId)?.pinned || pins.has(pinKey(b.todoId ?? '', localDate(dateAt(origin, b.day)), b.time.split('–')[0]));
  const board = (): SlideBlock[] => [
    ...snapshot.blocks.filter(b => b.day >= 0 && b.day < horizon && b.time && b.state !== 'Completed' && !(missedToday.some(m => m.sessionId === b.sessionId))).map(b => {
      const [s0, e0] = rangeOf(b.time), start = b.day * 1440 + s0, t = todoOf(b.todoId), d = t && deadlineOf(t);
      return { id: String(b.id), start, end: b.day * 1440 + e0, rank: urgencyOf(t), study: !b.external && b.day * 1440 + e0 > nowMin, ...(d ? { due: abs(dueMoment(d)) } : {}),
        movable: !pinnedAt(b) && !b.external && !!b.sessionId && !!b.todoId && b.state === 'Planned' && start >= nowMin && !(b.focusedSeconds ?? 0) && !b.examPlanId && !kept.has(b.sessionId) };
    }),
    ...getProposals(userId).filter(p => p.time && p.day >= 0).map(p => { const [x, y] = rangeOf(p.time); return { id: String(p.id), start: p.day * 1440 + x, end: p.day * 1440 + y, rank: -Infinity, movable: false, study: true }; }),
  ];
  // Missed work without a due date already put on each day from before it.
  const came = new Map<number, number>();
  for (const e of moves) if (e.status === 'moved' && e.from && e.to && e.trigger === 'reclaim' && localDate(new Date(e.from.start)) < localDate(new Date(e.at)) && e.to.start >= origin.toISOString()) {
    const d = Math.floor(abs(new Date(e.to.start)) / 1440); came.set(d, (came.get(d) ?? 0) + 1);
  }
  const entries: Omit<MoveEntry, 'id' | 'at'>[] = [];
  for (const m of [...missedToday, ...missedBefore].sort((x, y) => urgencyOf(x.todo) - urgencyOf(y.todo))) {
    // A step waits for the ones before it.
    const step = snapshot.sessions.find(x => x.id === m.sessionId)?.stepId;
    if (step && openSteps(m.todo, snapshot.sessions.filter(x => x.todoId === m.todo.id).map(x => ({ stepId: x.stepId, done: !!x.doneAt })))[0]?.id !== step) continue;
    const d = deadlineOf(m.todo), due = d ? +dueMoment(d) : Infinity;
    const mine = { subjectId: m.todo.subjectId, title: m.todo.text };
    const before = (id: string) => { const b = snapshot.blocks.find(x => String(x.id) === id); return !!b && comesBefore({ subjectId: b.subjectId, title: b.title, covers: b.covers?.map(c => c.id) }, mine, snapshot.items); };
    const rules = { now: nowMin, brk, windows, most: maxPerDay };
    const work = { id: m.sessionId, len: m.minutes, rank: urgencyOf(m.todo), keep: before, ...(due > +now && due !== Infinity ? { due: abs(new Date(due)) } : {}) };
    if (due <= +now && due !== Infinity) continue;   // past due: the student's call
    const limited = m.past && due === Infinity;
    // With a due date it may go over three a day, but only rather than be late.
    const at = slideIn(board(), work, { ...rules, full: m.past ? day => (came.get(day) ?? 0) >= MISSED_A_DAY : undefined }) ?? (limited ? null : slideIn(board(), work, rules));
    if (!at) continue;
    const day = Math.floor(at.start / 1440);
    // An open gap today: the scheduler and the reclaim take those for today's.
    if (!m.past && !at.moves.length && (day === 0 || scheduled.has(m.todo.id))) continue;
    const names = at.moves.flatMap(x => { const b = snapshot.blocks.find(y => String(y.id) === x.id); return b ? [b.title] : []; });
    for (const x of at.moves) {
      const b = snapshot.blocks.find(y => String(y.id) === x.id)!;
      const { from } = await moveBlockTo(userId, snapshot, origin, b, time(x.start), time(x.end));
      entries.push({ title: b.title, todoId: b.todoId, sessionId: b.sessionId, from, to: { start: time(x.start).toISOString(), end: time(x.end).toISOString() }, trigger: 'scheduler', status: 'moved', reason: reasonOf(leftWords({ code: 'bumped', for: m.title }), 'Next time by priority') });
    }
    const { from } = await moveBlockTo(userId, snapshot, origin, { sessionId: m.sessionId, todoId: m.todo.id, title: m.title }, time(at.start), time(at.end));
    if (m.past) {
      came.set(day, (came.get(day) ?? 0) + 1);
      const hm = (x: Date) => `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`, subject = snapshot.subjects.find(x => x.id === m.todo.subjectId);
      if (!snapshot.blocks.some(b => b.sessionId === m.sessionId)) snapshot.blocks.push({ id: m.sessionId, sessionId: m.sessionId, todoId: m.todo.id, subjectId: m.todo.subjectId, title: m.title, subject: subject?.name ?? 'Personal', color: 'blue', state: 'Planned', day, time: `${hm(time(at.start))}–${hm(time(at.end))}`, minutes: m.minutes } as Snapshot['blocks'][number]);
    }
    entries.push({ title: m.title, todoId: m.todo.id, sessionId: m.sessionId, from, to: { start: time(at.start).toISOString(), end: time(at.end).toISOString() }, trigger: 'reclaim', status: 'moved', reason: reasonOf(leftWords({ code: 'missed' }), names.length ? `More urgent than ${names.map(n => `“${n}”`).join(' and ')}` : 'Earliest time by priority') });
  }
  if (entries.length) await logMoves(userId, entries);
  return entries.length;
}

/**
 * Just made high: its next block goes to the earliest time there is, today
 * over less important work that still makes its own due date, else the first
 * open time. Pinned blocks, its own and others', stay.
 */
async function moveUp(userId: string, snapshot: Snapshot, origin: Date, now: Date, todoId: string): Promise<number> {
  const pins = pinnedKeys(userId), todo = snapshot.todos.find(t => t.id === todoId && t.status !== 'done');
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const next = todo && snapshot.sessions.filter(s => s.todoId === todoId && !s.doneAt && s.startTime && s.endTime && +new Date(s.startTime) > +now).sort((a, b) => a.startTime!.localeCompare(b.startTime!))[0];
  if (!todo || !next || next.pinned || pins.has(pinKey(todoId, localDate(new Date(next.startTime!)), hm(new Date(next.startTime!))))) return 0;
  const was = new Date(next.startTime!), minutes = Math.round((+new Date(next.endTime!) - +was) / 60_000), d = deadlineOf(todo);
  const due = d ? +dueMoment(d) : Infinity;
  const over = nextByPriority(userId, snapshot, origin, now, { todo, minutes, due, sessionId: next.id });
  const at = over ?? firstOpen(userId, { ...snapshot, blocks: snapshot.blocks.filter(b => b.sessionId !== next.id) }, origin, minutes, due, now);
  if (!at || +at.start >= +was) return 0;
  if (over) await logMoves(userId, await makeWay(userId, snapshot, origin, over, todo.text));
  const { from } = await moveBlockTo(userId, snapshot, origin, { sessionId: next.id, todoId, title: todo.text }, at.start, at.end);
  await logMoves(userId, [{ title: todo.text, todoId, sessionId: next.id, from, to: { start: at.start.toISOString(), end: at.end.toISOString() }, trigger: 'scheduler', status: 'moved', reason: reasonOf(leftWords({ code: 'priority' }), over ? `Ahead of ${over.moves.map(m => `“${m.block.title}”`).join(' and ')}` : 'First open time') }]);
  return 1;
}

/**
 * Started, not checked off, and its time is over: what's left is planned again
 * (carryOver.ts). First in a run, so the scheduler sees the new block; the
 * snapshot is brought up to date in place. One the student took off the plan
 * isn't put back.
 */
async function carryOver(userId: string, snapshot: Snapshot, origin: Date, now: Date, scheduled: Set<string>, live: ReturnType<typeof liveFocus>): Promise<{ added: number; removed: number }> {
  const since = dateAt(origin, -1);
  const personal = new Set(snapshot.subjects.filter(s => s.name === 'Personal commitment').map(s => s.id));
  const todos = snapshot.todos.filter(t => !personal.has(t.subjectId ?? ''));
  const plan = carryPlan({ sessions: snapshot.sessions, todos, logs: snapshot.history, now: +now, since: +since, live, scheduled });
  if (!plan.add.length && !plan.remove.length && !plan.finish.length) return { added: 0, removed: 0 };
  const entries: Omit<MoveEntry, 'id' | 'at'>[] = [];
  let added = 0, removed = 0;
  for (const s of plan.remove) {
    const { error } = await supabase.from('todo_sessions').delete().eq('id', s.id).eq('user_id', userId);
    if (error) throw new Error(error.message);
    snapshot.sessions = snapshot.sessions.filter(x => x.id !== s.id);
    snapshot.blocks = snapshot.blocks.filter(b => b.sessionId !== s.id);
    entries.push({ title: snapshot.todos.find(t => t.id === s.todoId)?.text ?? '', todoId: s.todoId, sessionId: s.id, from: { start: s.startTime!, end: s.endTime! }, to: null, trigger: 'scheduler', status: 'moved', reason: 'You finished it' });
    removed++;
  }
  for (const id of plan.finish) {
    const at = new Date().toISOString();
    const { error } = await supabase.from('todo_sessions').update({ done_at: at }).eq('id', id).eq('user_id', userId);
    if (error) throw new Error(error.message);
    const s = snapshot.sessions.find(x => x.id === id);
    if (s) s.doneAt = at;
    removed++;
  }
  const log = plan.add.length ? await listMoves(userId) : [];
  for (const c of plan.add) {
    // Made before and not here: the student took it off.
    const last = log.find(e => e.sessionId === c.id);
    if (last?.to) continue;
    const todo = snapshot.todos.find(t => t.id === c.todo.id)!, d = deadlineOf(todo), due = d ? +dueMoment(d) : Infinity;
    // Before the next steps: the ones still ahead give their time up, and the scheduler moves them after it.
    const later = c.from.stepId ? new Set(snapshot.sessions.filter(s => s.todoId === todo.id && s.stepId !== c.from.stepId && !s.doneAt && !s.pinned && +new Date(s.startTime ?? 0) > +now).map(s => s.id)) : null;
    const board = later ? { ...snapshot, blocks: snapshot.blocks.filter(b => !b.sessionId || !later.has(b.sessionId)) } : snapshot;
    const next = nextByPriority(userId, board, origin, now, { todo, minutes: c.minutes, due: due > +now ? due : Infinity });
    const at = next ?? firstOpen(userId, later ? { ...snapshot, blocks: snapshot.blocks.filter(b => !b.sessionId || !later.has(b.sessionId)) } : snapshot, origin, c.minutes, due > +now ? due : Infinity, now);
    if (!at) continue;
    if (next) entries.push(...await makeWay(userId, snapshot, origin, next, todo.text));
    const row = { id: c.id, user_id: userId, todo_id: todo.id, date: localDate(at.start), start_time: at.start.toISOString(), end_time: at.end.toISOString(), ...(c.from.stepId ? { step_id: c.from.stepId } : {}) };
    const { error } = await supabase.from('todo_sessions').insert(row);
    if (error) { if (error.code === '23505') continue; throw new Error(error.message); }
    const hm = (x: Date) => `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
    const was = snapshot.blocks.find(b => b.todoId === todo.id);
    snapshot.sessions.push({ id: c.id, todoId: todo.id, date: row.date, startTime: row.start_time, endTime: row.end_time, ...(c.from.stepId ? { stepId: c.from.stepId } : {}) });
    snapshot.blocks.push({ ...(was ?? { subject: '', color: 'blue' }), id: c.id, todoId: todo.id, sessionId: c.id, subjectId: todo.subjectId, title: todo.text, time: `${hm(at.start)}–${hm(at.end)}`, minutes: c.minutes, state: 'Planned', day: Math.round((+dateAt(at.start, 0) - +origin) / DAY_MS), focusedSeconds: 0, actualSeconds: 0 });
    entries.push({ title: todo.text, todoId: todo.id, sessionId: c.id, from: null, to: { start: row.start_time, end: row.end_time }, trigger: 'scheduler', status: 'moved', reason: reasonOf(carryReason(c), next ? 'It comes first by priority' : 'First open time') });
    added++;
  }
  await logMoves(userId, entries);
  return { added, removed };
}

/**
 * One scheduler run. Call it only from the reschedule queue
 * (`rescheduleTasks` in reschedule.ts): the queue makes sure one run at a time
 * touches the plan, in every tab, and that a trigger is answered by a run
 * that read the plan after it came (2026-11-30: this used to hand a trigger
 * the run already under way).
 */
/**
 * A new sitting's id, the same on every device that plans the same task from
 * the same rows (Stage 4C). Two clients (two tabs on two computers, or the
 * app and the extension) running the scheduler on the same data at once
 * insert the same id, and the second insert is ignored by the primary key:
 * the database, not a client comparison, keeps one. `basis` is the task's
 * sittings as read; any change gives new ids, and the run after it sees the
 * rows already saved.
 */
export { sittingIdFor } from './sittingIds';
/** The rows a task's plan was made from: ids, times and check-offs, in order (sittingIds.basisOfRows). */
export const basisOf = (sessions: TodoSession[], taskId: string) => basisOfRows(sessions, taskId);

export async function runScheduler(userId: string): Promise<RescheduleResult> {
  const empty: RescheduleResult = { moved: [], created: 0, removed: 0, atRisk: {}, finishBy: {} };
  // The account's study hours first (availability.ts): the same ones the
  // extension and the forecast plan with. Can't reach it: this device's copy.
  await syncAvailability(userId).catch(() => null);
  const settings = storage.getSomaSettings();
  const prefs = resolvePrefs(settings);
  const auto = settings.schedule?.autoImported ?? true;
  const now = new Date(), origin = dateAt(now, 0), today = localDate(origin);

  let todos = await readTodos(userId);
  const { closed, cleared } = await closeHandedIn(userId, todos);
  if (cleared.length) void logMoves(userId, cleared);
  if (auto && await adoptCanvas(userId, todos)) todos = await readTodos(userId);
  // Dismissed tasks (Stage 4E D4) stay in `todos` only so adoption sees the assignment is handled.
  const managed = todos.filter(t => !t.dismissedAt && isManaged(t, auto, today));
  let carried = { added: 0, removed: 0 };
  const nothing = () => {
    last = empty;
    // The pages read the plan again: a task was just finished.
    if (closed) window.dispatchEvent(new Event('soma_todos_changed'));
    if (!closed && !carried.added && !carried.removed) return empty;
    const out = { ...empty, created: carried.added, removed: closed + carried.removed };
    if (carried.added || carried.removed) window.dispatchEvent(new CustomEvent(TASKS_CHANGED, { detail: out }));
    return out;
  };

  const furthest = Math.max(0, ...managed.map(t => Math.ceil((+dueMoment(deadlineOf(t)!) - +origin) / DAY_MS) + 1));
  const days = Math.min(MAX_DAYS, Math.max(7, furthest));
  const snapshot = await readPlan(userId, origin, 0, days);
  // Half a calendar would read as open time and put work over classes.
  if (snapshot.calendarError) return managed.length ? { ...empty, skipped: snapshot.calendarError } : nothing();

  // What moves their priority is worked out with the plan.
  for (const t of todos) t.auto = snapshot.todos.find(x => x.id === t.id)?.auto;
  const ids = new Set(managed.map(t => t.id));
  const abs = (d: Date) => Math.round((+d - +origin) / 60000);
  const pins = pinnedKeys(userId);
  carried = await carryOver(userId, snapshot, origin, now, ids, liveFocus(userId));
  carried.added += await missedGoesNext(userId, snapshot, origin, now, ids, liveFocus(userId));
  const up = new Set(raised);
  raised.clear();
  for (const id of up) carried.added += await moveUp(userId, snapshot, origin, now, id);
  const { clashes, remember } = calendarClashes(userId, snapshot, ids, origin, abs(now), pins);
  if (!managed.length && !clashes.length) { remember(); return nothing(); }
  const live = liveFocus(userId);
  const info = new Map(managed.map(t => [t.id, { todo: t, sittings: sittingsOf(t, snapshot.sessions, snapshot.history, pins, live, snapshot.todos, +now) }]));
  const dayStart = (date: string) => abs(new Date(`${date}T00:00:00`));
  // The scheduler's task, built the way the forecast builds it (planPrep.ts).
  const tasks: SchedTask[] = managed.map(t => {
    const all = info.get(t.id)!.sittings;
    const logged = loggedOn(t, snapshot.history), total = totalFor(t, snapshot, plannedOn(all, logged)).minutes;
    if (needsFirstPrediction(t, all, logged)) {
      const e = estimateOf(t, snapshot);
      if (e) { t.originalEstimate = originalFor(e); void storage.recordOriginalEstimate(t.id, t.originalEstimate).catch(() => {}); }
    }
    const { carryFloor: _f, ...task } = schedTaskFor(t, {
      sittings: all.map(s => ({ id: s.id, start: abs(s.start), end: abs(s.end), done: s.done, pinned: s.pinned, started: s.started, ...(s.stepId ? { stepId: s.stepId } : {}) })),
      sessions: snapshot.sessions, logged, total, due: abs(dueMoment(deadlineOf(t)!)), rank: rankOf(t),
      ...(t.workFrom ? { from: dayStart(t.workFrom) } : {}),
      ...(t.workUntil ? { until: dayStart(t.workUntil) + 1440 } : {}),
    });
    return task;
  });
  // Everything else on the plan holds its time, and so do Soma's suggestions
  // still waiting: new blocks, moves (the time the student asked for), and
  // every piece of a split one (2026-11-16: a sitting landed in a waiting
  // move's slot, and Accept failed with "That time overlaps").
  const waiting = getProposals(userId).filter(p => p.time)
    .flatMap(p => [p, ...(p.extra ?? []).filter(x => x.time).map(x => ({ ...p, day: x.day, time: x.time }))]);
  // A block a calendar event now sits on isn't in the way: it's moving.
  const clashing = new Set(clashes.map(c => c.sessionId));
  const busy = [...snapshot.blocks.filter(b => b.time && !(b.todoId && ids.has(b.todoId)) && !(b.sessionId && clashing.has(b.sessionId))), ...waiting]
    .map(b => { const [a, z] = rangeOf(b.time); return { start: b.day * 1440 + a, end: b.day * 1440 + z, study: !b.external, label: b.title }; });
  // Each goes to the first open time after where it was, whole, on its day or
  // the next few, after every task with a due date has had its turn.
  // Never past the block's own due time (2026-11-30: it used to look 8 days ahead whatever was due).
  const dueOfClash = (c: Clash) => { const t = todos.find(x => x.id === c.todoId), d = t && deadlineOf(t); return d ? abs(dueMoment(d)) : Infinity; };
  for (const c of clashes) tasks.push({
    id: BLOCK + c.sessionId, rank: Number.MAX_SAFE_INTEGER, total: c.end - c.start, logged: 0,
    due: Math.min((Math.floor(c.start / 1440) + 8) * 1440 - 1, dueOfClash(c)), from: c.start, count: 1,
    sittings: [{ id: c.sessionId, start: c.start, end: c.end }],
  });

  const runWith = (first?: 'take' | 'open') => schedule({ tasks: first ? tasks.map(t => up.has(t.id) ? { ...t, first } : t) : tasks, busy, prefs, now: abs(now), days, weekday0: origin.getDay() });
  let result = runWith();
  if (up.size) {
    // High goes first unless that would leave anything else without time before it's due.
    const before = result, shortOf = (r: typeof result, id: string) => r.atRisk.find(x => x.taskId === id)?.short ?? 0;
    const late = (r: typeof result) => r.atRisk.some(x => !up.has(x.taskId) && x.short > shortOf(before, x.taskId)) || r.remove.some(x => !up.has(x.taskId) && !before.remove.some(y => y.id === x.id));
    const tries = (['take', 'open'] as const).map(m => runWith(m)).find(r => !late(r));
    if (tries) result = tries;
  }
  const clash = (taskId: string) => taskId.startsWith(BLOCK) ? clashes.find(c => BLOCK + c.sessionId === taskId) : undefined;
  // A block under an event moves whole or not at all: never shortened, and
  // never dropped without a word. One that can't move is the student's call.
  const needsYou: Omit<MoveEntry, 'id' | 'at'>[] = [];
  const iso = (m: number) => new Date(origin.getFullYear(), origin.getMonth(), origin.getDate(), 0, m).toISOString();
  for (const c of clashes) {
    const p = result.place.find(x => x.taskId === BLOCK + c.sessionId && x.id);
    if (p && p.end - p.start >= c.end - c.start) continue;
    if (p) result.place = result.place.filter(x => x !== p);
    needsYou.push({ title: c.title, sessionId: c.sessionId, todoId: c.todoId, from: { start: iso(c.start), end: iso(c.end) }, to: null, trigger: 'calendar', status: 'needs-you',
      reason: 'A calendar event is on it now, and there’s no open time for all of it before it’s due. Move it yourself, shorten it, or skip the event.' });
  }
  // A student's block is never deleted here: one with nowhere to go stays put.
  result.remove = result.remove.filter(r => !clash(r.taskId));
  result.atRisk = result.atRisk.filter(r => !clash(r.taskId));
  if (result.ahead && clash(result.ahead.taskId)) delete result.ahead;
  const moment = (minute: number) => new Date(origin.getFullYear(), origin.getMonth(), origin.getDate(), 0, minute);

  const fail = (e: { message: string; code?: string } | null) => { if (e) throw new Error(takenTime(e) ? SAME_SLOT : /step_id/.test(e.message) ? 'Run task_details_migration.sql in Supabase to schedule steps.' : /done_at|pinned/.test(e.message) ? 'Run task_scheduler_migration.sql in Supabase to schedule tasks.' : e.message); };
  // What changed (moveLog.ts): sittings taken off and added are changes too.
  const logged: Omit<MoveEntry, 'id' | 'at'>[] = [];
  const wd = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short' });
  const dueWords = (t: Todo | undefined, endAbs: number) => {
    const d = t && deadlineOf(t);
    if (!d || abs(dueMoment(d)) < endAbs) return undefined;
    const at = dueMoment(d), far = +at - +now > 6 * DAY_MS;
    const day = far ? at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : wd(at);
    return d.length > 10 ? `${day} ${formatClock(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`)}` : day;
  };
  // Signed out or switched account while planning: nothing of this run is saved.
  if (await storage.getUserId().catch(() => null) !== userId) return { ...empty, skipped: 'account' };
  // Every write below is conditional on the row still being as it was read
  // (Stage 4C): a client planning from older rows can't undo a newer plan.
  // A refused write is left for the next run, which reads the new rows.
  let stale = 0;
  /** The database answered with the rows it changed, and there were none. */
  const refused = (rows: unknown) => Array.isArray(rows) && rows.length === 0;
  const wasAt = (taskId: string, id: string) => info.get(taskId)?.sittings.find(x => x.id === id);
  for (const r of result.remove) {
    const s0 = wasAt(r.taskId, r.id);
    let del = supabase.from('todo_sessions').delete().eq('id', r.id).eq('user_id', userId).is('done_at', null);
    if (s0) del = del.eq('start_time', s0.start.toISOString());
    const { data: gone, error } = await del.select('id');
    fail(error);
    if (refused(gone)) { stale++; continue; }
    const t = info.get(r.taskId), s = t?.sittings.find(x => x.id === r.id);
    if (t && s && r.left) logged.push({ title: t.todo.text, todoId: r.taskId, sessionId: r.id, from: { start: s.start.toISOString(), end: s.end.toISOString() }, to: null, trigger: 'scheduler', status: 'moved',
      reason: reasonOf(leftWords(r.left), r.left.code === 'done' || r.left.code === 'joined' ? undefined : result.atRisk.some(x => x.taskId === r.taskId) ? 'No open time left before it’s due' : 'Its other sittings cover it') });
  }
  const moved: RescheduleResult['moved'] = [];
  let created = 0;
  // Every move passes the placement rules (placementRules.ts) before it's
  // saved; one that doesn't stays where it is and the student is told.
  const taskDue = (taskId: string) => { const t = info.get(taskId)?.todo, d = t && deadlineOf(t); return d ? abs(dueMoment(d)) : Infinity; };
  const holdBack = (title: string, todoId: string, sessionId: string, from: { start: number; end: number }, why: string, trigger: MoveEntry['trigger']) =>
    needsYou.push({ title, sessionId, todoId, from: { start: iso(from.start), end: iso(from.end) }, to: null, trigger, status: 'needs-you', reason: `Soma wanted to move it but didn’t: ${why}. Move it yourself if it needs to change.` });
  // A task's own sittings are written after the loop, in an order that never puts two on one time (slotWrites.ts).
  const slotWrites: SlotWrite[] = [], startOf = new Map<string, string>();
  for (const p of result.place) {
    const start = moment(p.start), end = moment(p.end);
    if (p.id) {
      const c0 = clash(p.taskId);
      const was = c0 ? { start: c0.start, end: c0.end, pinned: c0.pinned } : (s => s && { start: abs(s.start), end: abs(s.end), pinned: s.pinned })(info.get(p.taskId)?.sittings.find(s => s.id === p.id));
      const why = checkMoveAt({ start: p.start, end: p.end, dueAbs: c0 ? dueOfClash(c0) : taskDue(p.taskId), covered: !!c0, ...(c0 ? { wasMinutes: c0.end - c0.start } : {}) }, abs(now));
      if (why) {
        holdBack(c0 ? c0.title : info.get(p.taskId)?.todo.text ?? '', c0 ? c0.todoId : p.taskId, p.id, was ?? { start: p.start, end: p.end }, why, c0 ? 'calendar' : 'scheduler');
        continue;
      }
    }
    // step_id only for tasks with steps, so scheduling works before task_details_migration.sql.
    const row = { date: localDate(start), start_time: start.toISOString(), end_time: end.toISOString(), ...(p.stepId ? { step_id: p.stepId } : {}) };
    const c = clash(p.taskId);
    if (c) {
      if (!p.id) continue;
      const { error } = await supabase.from('todo_sessions').update(row).eq('id', p.id).eq('user_id', userId);
      fail(error);
      // A time the student chose stays theirs at its new time.
      if (c.pinned) pinBlock(userId, pinKey(c.todoId, row.date, `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`));
      moved.push({ todoId: c.todoId, title: c.title, from: moment(c.start), to: start, sessionId: c.sessionId, fromEnd: moment(c.end), toEnd: end, trigger: 'calendar', reason: calendarReason(c.events, landedWords({ code: 'open' }, dueWords(todos.find(t => t.id === c.todoId), p.end), wd(start))) });
      continue;
    }
    const task = info.get(p.taskId)!.todo;
    const why = reasonOf(p.left ? leftWords(p.left) : 'Its time changed', landedWords(p.landed ?? { code: 'open' }, dueWords(task, p.end), wd(start)));
    if (p.id) {
      const id = p.id, was = info.get(p.taskId)?.sittings.find(s => s.id === id);
      startOf.set(id, (was?.start ?? start).toISOString());
      // Conditional (Stage 4C): only if nobody checked it off or moved it since it was read.
      let hit: unknown = null;
      slotWrites.push({ id, write: async () => {
        let upd = supabase.from('todo_sessions').update(row).eq('id', id).eq('user_id', userId).is('done_at', null);
        if (was) upd = upd.eq('start_time', startOf.get(id)!);
        const r = await upd.select('id'); hit = r.data; return { error: r.error };
      }, done: () => {
        if (refused(hit)) { stale++; return; }
        moved.push({ todoId: p.taskId, title: task.text, from: was?.start ?? null, to: start, sessionId: id, ...(was ? { fromEnd: was.end } : {}), toEnd: end, trigger: 'scheduler', reason: why });
      } });
    } else {
      // Deterministic id (sittingIds.ts): another device saving this very sitting makes one row, not two.
      const newId = await sittingIdFor(userId, p.taskId, basisOf(snapshot.sessions, p.taskId), row.start_time, row.end_time);
      let added: unknown = null;
      slotWrites.push({ write: async () => {
        const r = await supabase.from('todo_sessions').upsert({ id: newId, user_id: userId, todo_id: p.taskId, ...row }, { onConflict: 'id', ignoreDuplicates: true }).select('id');
        added = r.data; return { error: r.error };
      }, done: () => {
        if (refused(added)) { stale++; return; }
        logged.push({ title: task.text, todoId: p.taskId, sessionId: newId, from: null, to: { start: start.toISOString(), end: end.toISOString() }, trigger: 'scheduler', status: 'moved', reason: why });
        created++;
      } });
    }
  }
  // Set aside: a second past where it is, a time nothing else ever has.
  await writeSlots(slotWrites, async id => {
    const aside = new Date(+new Date(startOf.get(id)!) + 1000).toISOString();
    const r = await supabase.from('todo_sessions').update({ start_time: aside }).eq('id', id).eq('user_id', userId).is('done_at', null);
    // The conditional write that follows expects the time it was set aside to.
    if (!r.error) startOf.set(id, aside);
    return r;
  }, fail, SAME_SLOT);
  // A block moved off an event keeps its series in order (2026-11-21,
  // reworked 2026-11-22): the series' blocks trade slots, so the 11-02 review
  // goes where the 11-04 one was and that one takes its new slot. No new
  // times, nothing pushed later (series.ts).
  const offEvents = moved.filter(m => clashes.some(c => c.todoId === m.todoId));
  if (offEvents.length) {
    const fresh = await readPlan(userId, origin, 0, days);
    if (!fresh.calendarError) {
      const at = (b: { day: number; time: string }) => b.day * 1440 + rangeOf(b.time)[0];
      const plain = fresh.blocks.filter(b => !b.external && b.todoId && b.sessionId && b.time && b.state === 'Planned' && !ids.has(b.todoId));
      const pinnedHere = (b: typeof plain[number]) => !!fresh.sessions.find(sn => sn.id === b.sessionId)?.pinned || pins.has(pinKey(b.todoId!, localDate(dateAt(origin, b.day)), b.time.slice(0, 5)));
      const board = plain.map(b => ({ id: b.sessionId!, title: b.title, subjectId: b.subjectId, covers: b.covers?.map(c => c.id), start: at(b), end: b.day * 1440 + rangeOf(b.time)[1], movable: at(b) >= abs(now) && !(b.actualSeconds ?? 0) && !pinnedHere(b), ...((d => d ? { due: abs(dueMoment(d)) } : {})(deadlineOf(todos.find(t => t.id === b.todoId) ?? {}))) }));
      const touched = new Set(offEvents.flatMap(m => { const b = plain.find(x => x.todoId === m.todoId); const p = b && placeInSeries({ title: b.title, subjectId: b.subjectId, covers: b.covers?.map(c => c.id) }, fresh.items); return p ? [p.key] : []; }));
      const swaps = reorderSeries(board, fresh.items).filter(sw => { const b = plain.find(x => x.sessionId === sw.id)!; return touched.has(placeInSeries({ title: b.title, subjectId: b.subjectId, covers: b.covers?.map(c => c.id) }, fresh.items)?.key ?? ''); });
      // Trades are made together or not at all: half a trade would put two blocks in one slot.
      const tradeOk = swaps.every(sw => { const card = board.find(x => x.id === sw.id)!; return !checkMoveAt({ start: sw.to[0], end: sw.to[1], dueAbs: card.due, wasMinutes: card.end - card.start }, abs(now)); });
      for (const sw of tradeOk ? swaps : []) {
        const b = plain.find(x => x.sessionId === sw.id)!;
        const start = moment(sw.to[0]), end = moment(sw.to[1]);
        const { error } = await supabase.from('todo_sessions').update({ date: localDate(start), start_time: start.toISOString(), end_time: end.toISOString() }).eq('id', b.sessionId!).eq('user_id', userId);
        fail(error);
        const m = moved.find(x => x.sessionId === b.sessionId);
        if (m) { m.to = start; m.toEnd = end; m.reason = reasonOf((m.reason ?? '').split('\n')[0], 'In order with the rest of its series'); }
        else moved.push({ todoId: b.todoId!, title: b.title, from: moment(at(b)), to: start, sessionId: b.sessionId, fromEnd: moment(b.day * 1440 + rangeOf(b.time)[1]), toEnd: end, trigger: 'calendar', reason: SERIES_REASON });
      }
    }
  }
  // Offer the work-ahead only when today's open time grew since the last run.
  const before = openToday?.date === today ? openToday.minutes : null;
  openToday = { date: today, minutes: result.todayOpen };
  const opened = before === null ? 0 : result.todayOpen - before;
  const offer = result.ahead && opened >= prefs.shortest && !aheadDeclined(userId, today) ? result.ahead : undefined;
  const out: RescheduleResult = {
    ...(stale ? { stale } : {}),
    moved, created: created + carried.added, removed: result.remove.length + closed + carried.removed,
    ...(offer ? { ahead: {
      todoId: offer.taskId, title: info.get(offer.taskId)!.todo.text, opened,
      ...(offer.id ? { sessionId: offer.id, from: moment(offer.from!) } : {}),
      start: moment(offer.start), end: moment(offer.end),
    } } : {}),
    atRisk: Object.fromEntries(result.atRisk.map(r => [r.taskId, r.short])),
    atRiskTitles: result.atRisk.map(r => info.get(r.taskId)?.todo.text ?? '').filter(Boolean),
    finishBy: Object.fromEntries(Object.entries(result.finishBy).map(([id, m]) => [id, moment(m)])),
  };
  remember();
  // What changed, with why (moveLog.ts): moves, then sittings added and taken off.
  const isoOf = (d: Date) => d.toISOString();
  await logMoves(userId, [
    ...moved.filter(m => m.from && m.fromEnd && m.toEnd).map(m => ({ title: m.title, todoId: m.todoId, sessionId: m.sessionId, from: { start: isoOf(m.from!), end: isoOf(m.fromEnd!) }, to: { start: isoOf(m.to), end: isoOf(m.toEnd!) }, trigger: m.trigger ?? 'scheduler', status: 'moved' as const, reason: m.reason ?? 'Its time changed' })),
    ...logged,
    ...needsYou,
  ]);
  if (needsYou.length) out.needsYou = needsYou.map(n => n.title);
  last = out;
  window.dispatchEvent(new CustomEvent(TASKS_CHANGED, { detail: out }));
  if (closed) window.dispatchEvent(new Event('soma_todos_changed'));
  return out;
}

/**
 * Check off (or uncheck) one sitting of a scheduled task. The task is done
 * when nothing is left; until then it's in progress.
 */
export async function setSittingDone(userId: string, snapshot: Snapshot, todo: Todo, sessionId: string, done: boolean) {
  const { error } = await supabase.from('todo_sessions').update({ done_at: done ? new Date().toISOString() : null }).eq('id', sessionId).eq('user_id', userId);
  if (error) throw new Error(/done_at/.test(error.message) ? 'Run task_scheduler_migration.sql in Supabase to check off one sitting.' : error.message);
  // Checking off either part of a piece of work that carried on finishes both; unchecking opens the parts again.
  const target = snapshot.sessions.find(s => s.id === sessionId);
  const parts = target ? chainOf(target, snapshot.sessions) : [], at = parts.findIndex(s => s.id === sessionId);
  const did = loggedPerBlock(todo, snapshot.sessions, snapshot.history, snapshot.todos);
  // A part after this one that nobody worked on isn't needed; left in, the task read as having that much more to do.
  const unneeded = (s: TodoSession, i: number) => done && i > at && !s.doneAt && !(did.get(s.id) ?? 0);
  const chain = new Set(parts.filter((s, i) => s.id !== sessionId && (done ? !unneeded(s, i) : !!s.doneAt)).map(s => s.id));
  for (const id of chain) {
    const { error: e } = await supabase.from('todo_sessions').update({ done_at: done ? new Date().toISOString() : null }).eq('id', id).eq('user_id', userId);
    if (e) throw new Error(e.message);
  }
  const ahead = new Set(parts.filter(unneeded).map(s => s.id));
  for (const id of ahead) {
    const { error: e } = await supabase.from('todo_sessions').delete().eq('id', id).eq('user_id', userId);
    if (e) throw new Error(e.message);
  }
  const sessions = snapshot.sessions.filter(s => !ahead.has(s.id)).map(s => s.id === sessionId || chain.has(s.id) ? { ...s, doneAt: done ? new Date().toISOString() : undefined } : s);
  const [task] = tasksFrom({ ...snapshot, sessions, todos: [{ ...todo, status: 'nothing' }] }, userId);
  // Steps are the task's parts: every one checked off finishes it, due date or not (2026-12-10).
  const allSteps = !!todo.steps?.length && !openSteps(todo, sessions.filter(s => s.todoId === todo.id).map(s => ({ stepId: s.stepId, done: !!s.doneAt }))).length;
  // Otherwise done when the checked-off sittings cover it, never because Focus time ran
  // past the estimate (Stage 4C: exhausted is not finished).
  const status: Todo['status'] = allSteps || (task && task.covered) ? 'done' : sessions.some(s => s.todoId === todo.id && s.doneAt) || task?.logged ? 'in_progress' : 'nothing';
  if (status !== todo.status) await storage.saveTodo({ ...todo, status });
  if (status === 'done') await clearFutureSittings(userId, sessions.filter(s => s.todoId === todo.id));
}

/** A finished task's sittings still ahead, never started or checked, come off the plan. */
export async function clearFutureSittings(userId: string, sessions: TodoSession[]) {
  const now = Date.now();
  for (const s of sessions) {
    if (s.doneAt || !s.startTime || +new Date(s.startTime) <= now) continue;
    const { error } = await supabase.from('todo_sessions').delete().eq('id', s.id).eq('user_id', userId);
    if (error) throw new Error(error.message);
  }
}

/** Yes to a work-ahead offer: the sitting moves into today (or a new one goes there), pinned. */
export async function acceptAhead(userId: string, offer: AheadOffer) {
  const row = { date: localDate(offer.start), start_time: offer.start.toISOString(), end_time: offer.end.toISOString() };
  const { error } = offer.sessionId
    ? await supabase.from('todo_sessions').update(row).eq('id', offer.sessionId).eq('user_id', userId)
    : await supabase.from('todo_sessions').insert({ id: crypto.randomUUID(), user_id: userId, todo_id: offer.todoId, ...row });
  if (error) throw new Error(error.message);
  const hhmm = `${String(offer.start.getHours()).padStart(2, '0')}:${String(offer.start.getMinutes()).padStart(2, '0')}`;
  pinBlock(userId, pinKey(offer.todoId, row.date, hhmm));
  openToday = null;
}

/** Pin or unpin a sitting: pinned ones never move. */
export async function setSittingPinned(userId: string, sessionId: string, pinned: boolean) {
  const { error } = await supabase.from('todo_sessions').update({ pinned }).eq('id', sessionId).eq('user_id', userId);
  if (error) throw new Error(/pinned/.test(error.message) ? 'Run task_scheduler_migration.sql in Supabase to pin sittings.' : error.message);
}

/**
 * Times the student chose for a task's sittings in the session picker (Task
 * details, 2026-12-05): each is pinned, upcoming sittings not in the list come
 * off, done ones stay. Never on top of another task's block. Same rows the
 * extension writes (extension/schedule.js saveSessions).
 */
export async function placeByHand(userId: string, todoId: string, chosen: { id?: string | null; start: Date; end: Date; stepId?: string }[], all: TodoSession[], now = new Date()) {
  const list = [...chosen].sort((a, b) => +a.start - +b.start);
  if (list.some(s => +s.end <= +now)) throw new Error('One of the sessions is in the past.');
  if (list.some((s, i) => i && +s.start < +list[i - 1].end)) throw new Error('Two sessions overlap.');
  const others = all.filter(x => x.todoId !== todoId && x.startTime && x.endTime);
  if (list.some(s => others.some(o => +new Date(o.startTime!) < +s.end && +new Date(o.endTime!) > +s.start))) throw new Error('Something else is planned then. Pick an open time.');
  const fail = (e: { message: string } | null) => { if (e) throw new Error(/step_id/.test(e.message) ? 'Run task_details_migration.sql in Supabase to schedule steps.' : /pinned/.test(e.message) ? 'Run task_scheduler_migration.sql in Supabase to pin sittings.' : e.message); };
  const mine = all.filter(x => x.todoId === todoId && x.endTime && +new Date(x.endTime) > +now && !x.doneAt);
  const keep = new Set(list.map(s => s.id).filter(Boolean));
  for (const s of mine) if (!keep.has(s.id)) fail((await supabase.from('todo_sessions').delete().eq('id', s.id).eq('user_id', userId)).error);
  for (const s of list) {
    const row = { date: localDate(s.start), start_time: s.start.toISOString(), end_time: s.end.toISOString(), pinned: true,
      // step_id only when steps are involved, so this works before task_details_migration.sql.
      ...(s.stepId || mine.some(m => m.id === s.id && m.stepId) ? { step_id: s.stepId ?? null } : {}) };
    if (s.id && mine.some(m => m.id === s.id)) fail((await supabase.from('todo_sessions').update(row).eq('id', s.id).eq('user_id', userId)).error);
    else fail((await supabase.from('todo_sessions').insert({ id: crypto.randomUUID(), user_id: userId, todo_id: todoId, ...row })).error);
  }
}
