// Kept free of runtime imports except the shared estimator and scheduler, so
// it bundles into the extension (extension/build-forecast.mjs) unchanged.
import {
  schedule, resolvePrefs, plannedOn, guessRank,
  type SchedTask, type BusyBlock, type ResolvedPrefs, type ScheduleResult, type SchedulePrefs, type Window,
} from './taskScheduler';
import {
  canvasDirectory, normalizeHistory, estimateAssignment, targetOf, assignmentKey, isOutstanding, GENERIC_RANGE,
  type SessionRow, type TaskRow, type CanvasSnapshotLike, type AssignmentMeta, type EstimateSource,
} from './estimator';

/**
 * Workload forecast (Stage 3, 2026-12-05). No AI, no network, no storage:
 * data in, one structured answer out. The app (src/lib/forecastData.ts) and
 * the extension (extension/forecast-service.js, through the bundle
 * extension/forecast.js) both call `forecastFrom` with what they read, so
 * equal inputs give equal forecasts.
 *
 * What it answers, for a window (default: now until the start of the local
 * day seven days after today):
 * - how much work there is (a range, plus the one planning length the
 *   scheduler works with), how much study time is open, how much of the work
 *   the plan can place, and what can't be placed before it's due;
 * - per task: whether it fits, fits only if it goes quicker, or doesn't fit
 *   even then; per course and per day;
 * - a few changes that the same scheduler shows would help.
 *
 * How (each step reuses what Soma already has):
 * 1. normalize: Soma tasks and Canvas assignments become one list of tasks;
 *    a Canvas assignment with a Soma task is that task (stable identity:
 *    site + course + assignment id, never the title). Estimates come from
 *    the shared estimator (estimator.ts); a length the student set wins.
 * 2. simulate: the app's scheduler (taskScheduler.ts `schedule`, pure) runs
 *    on that copy; nothing is saved. Its placements plus the sittings that
 *    stay give each task's planned time before its deadline.
 * 3. risk: remaining work minus planned time before the deadline is what
 *    can't be placed. Run again with every estimate at its low and high end
 *    to tell "fits only if it goes quicker" from "doesn't fit even then".
 * 4. capacity: study hours in the window, less calendar events and other
 *    blocks (merged first, so overlaps count once). A task's own sittings are
 *    not subtracted: they are its work being done, not something in the way.
 * 5. recommendations: each candidate change is run through the same
 *    simulation and kept only if it lowers what can't be placed.
 *
 * Times: the scheduler counts minutes from day 0's local midnight. Here a
 * minute is a local clock minute (day × 1440 + minute of the day, in the
 * given time zone), so study hours stay where the student set them across a
 * daylight saving change. Instants (ISO strings) are converted with Intl.
 */

export const FORECAST_VERSION = 'forecast-v1';
/** Rolling window: today plus the next six local days. */
export const HORIZON_DAYS = 7;
/** The scheduler looks this far ahead (as the app's runner does). */
export const MAX_SIM_DAYS = 60;
/** Canvas work overdue by more than this isn't counted: without Canvas's lock date it may be closed. */
export const OVERDUE_DAYS = 7;
/** A Canvas sync older than this is stale: deadlines or new work may have changed since. */
export const STALE_HOURS = 12;
/** A change must free at least this much before deadlines to be suggested. */
export const MIN_IMPROVEMENT = 15;
/** Extra study hours are only ever suggested inside these clock times. */
export const EARLIEST_START = 7 * 60, LATEST_END = 23 * 60;

const DAY = 1440;

// ── Input (what the app and the extension read) ───────────────────────────

export type RawTodo = {
  id: string; text: string; status: string;
  subjectId?: string | null;
  dueDate?: string | null;
  /** The student's own deadline (Task details); wins over the course's. */
  myDue?: string | null;
  kind?: string | null;
  assignmentId?: number | null;
  canvasHost?: string | null;
  canvasCourseId?: number | null;
  /** A length the student set. */
  estimatedMinutes?: number | null;
  /** Its place in the priority list as the app works it out (effectiveRank). */
  rank: number;
  priority?: string | null;
  autoSchedule?: boolean | null;
  workFrom?: string | null;
  workUntil?: string | null;
  sittingCount?: number | null;
  steps?: { id: string; minutes: number; done?: boolean }[] | null;
};
export type RawSession = { id: string; todoId: string; start?: string | null; end?: string | null; done?: boolean; pinned?: boolean; stepId?: string | null };
export type RawBusy = { start: string; end: string; label?: string; /** Counts toward the daily study limit (another study block). */ study?: boolean };
export type CanvasSource = CanvasSnapshotLike & {
  syncedAt?: string;
  courses?: { id: number; name: string; courseCode?: string }[];
  assignments?: {
    id: number; courseId: number; name?: string; groupId: number | null; dueAt?: string | null; htmlUrl?: string;
    submittedAt?: string | null; workflowState?: string; excused?: boolean; missing?: boolean; submissionTypes?: string[];
  }[];
  /** Courses whose assignments couldn't all be read (canvas.js). */
  incomplete?: { courseId: number; reason: string }[];
};
export type ForecastSource = {
  now: string;
  timezone: string;
  /** Another window (the weekly notice: Monday to Sunday). Default: the rolling 7 days. */
  window?: { startDate: string; days: number };
  todos: RawTodo[];
  sessions: RawSession[];
  history: SessionRow[];
  subjects: { id: string; name: string; canvasCourseId?: number | null; archived?: boolean }[];
  canvas: CanvasSource[];
  /** The synced settings; null when the student never set study hours (the default is assumed). */
  settings: { studyWindow?: Window; chunks?: { min: number }; schedule?: SchedulePrefs } | null;
  /** Calendar events and every block that isn't a task's sitting. */
  busy: RawBusy[];
  calendar: 'ok' | 'failed' | 'none';
  /** The Focus timer running now. */
  live?: { todoId?: string | null; subjectId?: string | null; taskText?: string | null; start: string } | null;
  /** Whether every row was read (a capped or failed read is partial). */
  complete: { todos: boolean; sessions: boolean; history: boolean };
};

// ── Output ────────────────────────────────────────────────────────────────

export type RiskLevel = 'fits' | 'fits-if-quicker' | 'at-risk' | 'overdue' | 'needs-review' | 'self-planned' | 'unknown';
export type TaskForecast = {
  id: string;
  source: 'soma' | 'canvas';
  todoId?: string;
  assignmentKey?: string;
  title: string;
  courseKey: string | null;
  courseName: string | null;
  url?: string;
  /** The deadline as given, and its local day. */
  dueAt: string;
  dueDate: string;
  dueInWindow: boolean;
  overdue: boolean;
  level: RiskLevel;
  /** Fits as planned, but not if it takes as long as the high end. */
  tightIfLonger: boolean;
  estimateSource: 'set' | 'steps' | 'planned' | 'guess' | EstimateSource;
  /** Remaining work: planning length, and the range around it. */
  remainingMinutes: number;
  remainingRange: { lowerMinutes: number; upperMinutes: number };
  loggedMinutes: number;
  /** Planned time before the deadline (from now). */
  scheduledOnTimeMinutes: number;
  /** Of that, inside the window. */
  scheduledInWindowMinutes: number;
  /** This task's share of the window's work: all of it when due in the window, else what the plan puts in the window. */
  windowMinutes: number;
  windowRange: { lowerMinutes: number; upperMinutes: number };
  /** Planning minutes with no time before the deadline. */
  unallocatedMinutes: number;
  /** Same, with every estimate at its low end. */
  unallocatedIfQuickerMinutes: number;
  /** Sittings after the deadline (kept there by the student): not counted as on-time work. */
  afterDeadlineMinutes: number;
};
export type DailyForecast = {
  date: string; weekday: number;
  /** Open study time that day (study hours less events and other blocks). */
  availableMinutes: number;
  /** Forecast work the plan puts on that day. */
  scheduledMinutes: number;
  /** Remaining work of tasks due that day (not when it's done). */
  dueMinutes: number;
  dueRange: { lowerMinutes: number; upperMinutes: number };
  dueCount: number;
};
export type CourseForecast = {
  courseKey: string | null; courseName: string | null;
  windowMinutes: number; lowerMinutes: number; upperMinutes: number;
  scheduledMinutes: number; unallocatedMinutes: number; taskCount: number;
};
export type RecommendationKind = 'start-today' | 'split' | 'start-earlier' | 'more-hours';
export type ForecastRecommendation = {
  id: string;
  kind: RecommendationKind;
  taskId?: string;
  todoId?: string;
  taskTitle?: string;
  /** more-hours: the weekday and its new study hours. */
  weekday?: number;
  hours?: { start: string; end: string };
  previousHours?: { start: string; end: string };
  /** The first date it changes, local. */
  date?: string;
  /** start-today: the sitting it adds (pinned: the student chose it). */
  slot?: { start: string; end: string };
  unallocatedBefore: number;
  unallocatedAfter: number;
  reducedMinutes: number;
  /** Tasks that would fit after it. */
  resolves: string[];
  /** Whether Soma can make this change here (a Canvas assignment needs adding first). */
  applicable: boolean;
};
export type ForecastStatus = 'empty' | 'on-track' | 'deadline-risk' | 'over-capacity' | 'incomplete';
export type ForecastDataStatus = {
  complete: boolean;
  canvas: { state: 'ok' | 'partial' | 'stale' | 'none'; sites: { host: string; syncedAt: string | null; stale: boolean; incompleteCourses: number }[] };
  calendar: 'ok' | 'failed' | 'none';
  availability: 'set' | 'assumed';
  tasks: 'ok' | 'partial';
  history: 'ok' | 'partial';
  undated: { count: number; lowerMinutes: number; upperMinutes: number };
  /** Canvas work overdue longer than OVERDUE_DAYS, not counted. */
  oldOverdue: number;
  /** Due after the scheduler's 60 days. */
  beyondHorizon: number;
  needsReview: number;
};
export type WorkloadForecast = {
  windowStart: string; windowEnd: string;
  startDate: string; endDate: string;
  timezone: string;
  status: ForecastStatus;
  workloadRange: { lowerMinutes: number; upperMinutes: number };
  planningMinutes: number;
  availableMinutes: number;
  scheduledMinutes: number;
  unallocatedMinutes: number;
  /** Tasks due after the window that don't fit before their own deadline. */
  laterRisks: number;
  dailyBreakdown: DailyForecast[];
  courseBreakdown: CourseForecast[];
  tasks: TaskForecast[];
  taskRisks: TaskForecast[];
  recommendations: ForecastRecommendation[];
  dataStatus: ForecastDataStatus;
  /** Same for equal inputs, whatever the time: an applied change is checked against it. */
  fingerprint: string;
  methodologyVersion: string;
};

// ── Local time ────────────────────────────────────────────────────────────

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsOf(ms: number, tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return { y: p.year, m: p.month, d: p.day, hh: p.hour % 24, mm: p.minute };
}
const dayNumber = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
const ymdOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const dayNumberOf = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return dayNumber(y, m, d); };
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** A local clock for one time zone, with today as day 0. */
export function localClock(timezone: string, nowMs: number) {
  const now = partsOf(nowMs, timezone);
  const day0 = dayNumber(now.y, now.m, now.d);
  const wall = (ms: number) => { const p = partsOf(ms, timezone); return (dayNumber(p.y, p.m, p.d) - day0) * DAY + p.hh * 60 + p.mm; };
  /** A local clock minute back to an instant (the earlier one in a repeated hour). */
  const msOf = (w: number) => {
    const day = Math.floor(w / DAY), min = w - day * DAY;
    const [y, m, d] = ymdOf(day0 + day).split('-').map(Number);
    let guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
    for (let i = 0; i < 3; i++) { const off = wall(guess) - w; if (!off) break; guess -= off * 60000; }
    return guess;
  };
  return {
    day0, wall, msOf,
    iso: (w: number) => new Date(msOf(w)).toISOString(),
    dateOf: (day: number) => ymdOf(day0 + day),
    dayOfDate: (ymd: string) => dayNumberOf(ymd) - day0,
    weekdayOf: (day: number) => new Date((day0 + day) * 86_400_000).getUTCDay(),
    /** A deadline: a date alone is that day's 11:59 PM, local. */
    deadline: (due: string) => due.length <= 10 ? (dayNumberOf(due) - day0) * DAY + 23 * 60 + 59 : wall(Date.parse(due)),
  };
}
export type LocalClock = ReturnType<typeof localClock>;

// ── Intervals ─────────────────────────────────────────────────────────────

type Seg = [number, number];
function merge(segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  for (const [a, z] of [...segs].filter(([a, z]) => z > a).sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], z); else out.push([a, z]);
  }
  return out;
}
function minus(set: Seg[], cut: Seg[]): Seg[] {
  let out = set;
  for (const [a, z] of cut) {
    const next: Seg[] = [];
    for (const [x, y] of out) {
      if (y <= a || x >= z) { next.push([x, y]); continue; }
      if (x < a) next.push([x, a]);
      if (y > z) next.push([z, y]);
    }
    out = next;
  }
  return out;
}
const overlap = (a: number, z: number, x: number, y: number) => Math.max(0, Math.min(z, y) - Math.max(a, x));
const total = (segs: Seg[]) => segs.reduce((n, [a, z]) => n + z - a, 0);

// ── 1. Normalize: one canonical snapshot ─────────────────────────────────

export type ForecastTaskInput = {
  id: string;
  source: 'soma' | 'canvas';
  todoId?: string;
  assignmentKey?: string;
  title: string;
  courseKey: string | null;
  courseName: string | null;
  url?: string;
  dueAt: string;
  due: number;
  rank: number;
  estimateSource: TaskForecast['estimateSource'];
  /** Whole-task lengths: planning, low and high (equal when the student set it). */
  planning: number; lower: number; upper: number;
  logged: number;
  sittings: { id: string; start: number; end: number; done: boolean; pinned: boolean; started: boolean; stepId?: string }[];
  steps?: { id: string; minutes: number }[];
  count?: number; high?: boolean; from?: number; until?: number;
  /** The student plans it themselves (Schedule it turned off): Soma adds no sittings. */
  selfPlanned: boolean;
  /** Logged at least the whole estimate and still open: how much is left isn't known. */
  overEstimate: boolean;
};
export type ForecastInput = {
  nowWall: number;
  clock: LocalClock;
  timezone: string;
  windowStart: number; windowEnd: number;
  simDays: number;
  prefs: ResolvedPrefs;
  settings: { studyWindow: Window; chunks?: { min: number }; schedule?: SchedulePrefs };
  tasks: ForecastTaskInput[];
  busy: BusyBlock[];
  dataStatus: ForecastDataStatus;
};

const DEFAULT_WINDOW: Window = { start: '08:00', end: '23:00' };
const lower = (s: string | null | undefined) => (s ?? '').toLowerCase();
const utcMs = (s: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);

export function normalize(src: ForecastSource): ForecastInput {
  const nowMs = Date.parse(src.now);
  const clock = localClock(src.timezone, nowMs);
  const nowWall = clock.wall(nowMs);
  const startDay = src.window ? clock.dayOfDate(src.window.startDate) : 0;
  const days = src.window?.days ?? HORIZON_DAYS;
  const windowStart = Math.max(nowWall, startDay * DAY), windowEnd = (startDay + days) * DAY;
  const settings = { studyWindow: src.settings?.studyWindow && typeof src.settings.studyWindow.start === 'string' ? src.settings.studyWindow : DEFAULT_WINDOW, chunks: src.settings?.chunks, schedule: src.settings?.schedule };
  const prefs = resolvePrefs(settings);

  // Canvas: every site's assignments, and how complete each site's data is.
  const sites = src.canvas.filter(s => !s.kind || s.kind === 'canvas');
  const canvasSites = sites.map(s => {
    const synced = s.syncedAt ? Date.parse(s.syncedAt) : NaN;
    return { host: lower(s.host), syncedAt: s.syncedAt ?? null, stale: !Number.isFinite(synced) || nowMs - synced > STALE_HOURS * 3_600_000, incompleteCourses: (s.incomplete ?? []).length };
  });
  const dir = canvasDirectory(sites);
  const subjects = src.subjects;
  const subjectById = new Map(subjects.map(s => [s.id, s]));
  const subjectForCourse = (courseId: number) => subjects.find(s => s.canvasCourseId === courseId) ?? null;

  type Hit = { host: string; a: NonNullable<CanvasSource['assignments']>[number]; courseName: string | null };
  const byId = new Map<number, Hit[]>();
  for (const s of sites) {
    const host = lower(s.host);
    const names = new Map((s.courses ?? []).map(c => [c.id, c.name]));
    for (const a of s.assignments ?? []) byId.set(a.id, [...(byId.get(a.id) ?? []), { host, a, courseName: names.get(a.courseId) ?? null }]);
  }
  const canvasOf = (host: string | null | undefined, id: number | null | undefined): Hit | undefined => {
    if (!id) return undefined;
    const hits = (byId.get(id) ?? []).filter(h => !host || h.host === lower(host));
    return hits.length === 1 ? hits[0] : undefined;
  };
  const metaOf = (h: Hit, todo?: RawTodo): AssignmentMeta => ({
    host: h.host, courseId: h.a.courseId, assignmentId: h.a.id, title: h.a.name ?? '', courseName: h.courseName ?? undefined,
    ...(h.a.groupId ? { groupId: h.a.groupId } : {}),
    dueAt: h.a.dueAt ?? null,
    submission: { state: h.a.workflowState, submittedAt: h.a.submittedAt ?? null, excused: !!h.a.excused, missing: !!h.a.missing },
    ...(h.a.submissionTypes?.length ? { submissionTypes: h.a.submissionTypes } : {}),
    ...(todo ? { todoId: todo.id, todoDone: todo.status === 'done' } : {}),
  });

  // Estimates: the shared estimator on this student's history, one normalization.
  const taskRows: TaskRow[] = src.todos.map(t => ({ id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null, assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null }));
  const obs = normalizeHistory(src.history, taskRows, dir.groupOfTask);

  // Focus time on a task: its own sessions by id, and older ones (no task id) by course and title.
  const mine = (t: RawTodo) => (h: SessionRow) => h.todo_id ? h.todo_id === t.id : !!t.subjectId && h.subject_id === t.subjectId && h.task_text === t.text;
  const live = src.live ? { ...src.live, startMs: Date.parse(src.live.start) } : null;

  const tasks: ForecastTaskInput[] = [];
  const linked = new Set<string>();
  const undated: { lower: number; upper: number }[] = [];
  let beyondHorizon = 0, oldOverdue = 0;
  const horizonEnd = MAX_SIM_DAYS * DAY;
  const simulated = new Set<string>();

  for (const t of [...src.todos].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const hit = t.assignmentId ? canvasOf(t.canvasHost, t.assignmentId) : undefined;
    const key = hit ? assignmentKey(metaOf(hit)) : undefined;
    if (key) {
      // One assignment, one task: a second open task for it isn't counted again.
      if (linked.has(key) && t.status !== 'done') continue;
      linked.add(key);
    }
    if (t.status === 'done') continue;
    // Handed in, graded or excused on Canvas: nothing left, whatever the task says.
    if (hit && !isOutstanding(metaOf(hit, t), nowMs)) continue;
    const subject = t.subjectId ? subjectById.get(t.subjectId) ?? null : null;
    if (subject?.archived) continue;
    const dueStr = t.myDue || hit?.a.dueAt || t.dueDate || null;
    const group = dir.groupOf(t.canvasHost ?? hit?.host, t.assignmentId);
    const est = subject
      ? estimateAssignment({ taskId: t.id, title: t.text, subjectId: subject.id, subjectName: subject.name, ...(group ? { group: group.name, groupKey: group.key } : {}) }, obs)
      : null;
    const sessions = src.sessions.filter(s => s.todoId === t.id && s.start && s.end);
    const hist = src.history.filter(mine(t));
    const logged = Math.round(hist.reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0) / 60);
    const sittings = sessions.map(s => {
      const a = utcMs(s.start!), z = utcMs(s.end!);
      const started = hist.some(h => h.start_time && h.end_time && utcMs(h.start_time) < z && utcMs(h.end_time) > a)
        || (!!live && (live.todoId ? live.todoId === t.id : live.subjectId === t.subjectId && live.taskText === t.text) && live.startMs < z && nowMs > a);
      return { id: s.id, start: clock.wall(a), end: clock.wall(z), done: !!s.done, pinned: !!s.pinned, started, ...(s.stepId ? { stepId: s.stepId } : {}), _a: a, _z: z };
    }).sort((p, q) => p.start - q.start);
    const steps = t.steps?.length ? t.steps.filter(x => !x.done && !sittings.some(s => s.stepId === x.id && s.done)).map(x => ({ id: x.id, minutes: x.minutes })) : undefined;
    // Lengths as the app's runner works them out (taskSchedule totalFor).
    let planning: number, lo: number, hi: number, source: TaskForecast['estimateSource'];
    if (steps) { planning = lo = hi = steps.reduce((n, x) => n + x.minutes, 0); source = 'steps'; }
    else if (t.estimatedMinutes) { planning = lo = hi = t.estimatedMinutes; source = 'set'; }
    else {
      const guess = est ? est.planningMinutes : 60;
      [lo, hi] = est ? [est.lowerMinutes, est.upperMinutes] : GENERIC_RANGE;
      source = est ? est.source : 'guess';
      const planned = plannedOn(sittings.map(s => ({ start: new Date(s._a), end: new Date(s._z), done: s.done, started: s.started })), logged, nowMs);
      planning = guess;
      if (planned > guess) { planning = planned; source = 'planned'; }
      lo = Math.min(lo, planning); hi = Math.max(hi, planning);
    }
    if (!dueStr) { undated.push({ lower: lo, upper: hi }); continue; }
    const due = clock.deadline(dueStr);
    if (due > horizonEnd) { beyondHorizon++; continue; }
    const doneMin = sittings.filter(s => s.done).reduce((n, s) => n + s.end - s.start, 0);
    const progress = Math.max(logged, doneMin);
    tasks.push({
      id: t.id, source: 'soma', todoId: t.id, ...(key ? { assignmentKey: key } : {}),
      title: t.text, courseKey: subject?.id ?? (hit ? `canvas:${hit.host}|${hit.a.courseId}` : null), courseName: subject?.name ?? hit?.courseName ?? null,
      ...(hit?.a.htmlUrl ? { url: hit.a.htmlUrl } : {}),
      dueAt: dueStr, due, rank: t.rank, estimateSource: source, planning, lower: lo, upper: hi, logged,
      sittings: sittings.map(({ _a, _z, ...s }) => s),
      ...(steps ? { steps } : {}),
      ...(t.sittingCount && !steps ? { count: t.sittingCount } : {}),
      ...(t.priority === 'high' ? { high: true } : {}),
      ...(t.workFrom ? { from: clock.dayOfDate(t.workFrom.slice(0, 10)) * DAY } : {}),
      ...(t.workUntil ? { until: clock.dayOfDate(t.workUntil.slice(0, 10)) * DAY + DAY } : {}),
      selfPlanned: t.autoSchedule === false,
      overEstimate: !steps && progress >= planning,
    });
    simulated.add(t.id);
  }

  // Canvas work with no Soma task: each outstanding assignment once.
  for (const s of sites) {
    const host = lower(s.host);
    const names = new Map((s.courses ?? []).map(c => [c.id, c.name]));
    for (const a of s.assignments ?? []) {
      const h: Hit = { host, a, courseName: names.get(a.courseId) ?? null };
      const meta = metaOf(h);
      const key = assignmentKey(meta);
      if (linked.has(key)) continue;
      linked.add(key);
      if (!isOutstanding(meta, nowMs)) continue;
      const subject = subjectForCourse(a.courseId);
      if (subject?.archived) continue;
      const est = estimateAssignment(targetOf(meta, subject), obs);
      if (!a.dueAt) { undated.push({ lower: est.lowerMinutes, upper: est.upperMinutes }); continue; }
      const due = clock.deadline(a.dueAt);
      if (due < nowWall - OVERDUE_DAYS * DAY) { oldOverdue++; continue; }
      if (due > horizonEnd) { beyondHorizon++; continue; }
      tasks.push({
        id: `canvas:${key}`, source: 'canvas', assignmentKey: key, title: a.name ?? '',
        courseKey: subject?.id ?? `canvas:${host}|${a.courseId}`, courseName: subject?.name ?? h.courseName,
        ...(a.htmlUrl ? { url: a.htmlUrl } : {}),
        dueAt: a.dueAt, due, rank: guessRank({ dueDate: a.dueAt, text: a.name ?? '' }), estimateSource: est.source,
        planning: est.planningMinutes, lower: est.lowerMinutes, upper: est.upperMinutes, logged: 0, sittings: [],
        selfPlanned: false, overEstimate: false,
      });
    }
  }

  // Busy: calendar events and blocks, plus sittings of anything not forecast here.
  const busy: BusyBlock[] = [];
  for (const b of src.busy) {
    const a = Date.parse(b.start), z = Date.parse(b.end);
    if (!(z > a)) continue;
    busy.push({ start: clock.wall(a), end: clock.wall(z), study: !!b.study, ...(b.label ? { label: b.label } : {}) });
  }
  for (const s of src.sessions) {
    if (simulated.has(s.todoId) || !s.start || !s.end) continue;
    const a = utcMs(s.start), z = utcMs(s.end);
    if (z > a) busy.push({ start: clock.wall(a), end: clock.wall(z), study: true });
  }
  busy.sort((p, q) => p.start - q.start || p.end - q.end);

  const furthest = Math.max(0, ...tasks.map(t => Math.ceil(Math.max(t.due, 0) / DAY) + 1));
  const simDays = Math.min(MAX_SIM_DAYS, Math.max(Math.ceil(windowEnd / DAY), furthest));
  const lowerSum = undated.reduce((n, u) => n + u.lower, 0), upperSum = undated.reduce((n, u) => n + u.upper, 0);
  const canvasState: ForecastDataStatus['canvas']['state'] = !canvasSites.length ? 'none'
    : canvasSites.some(s => s.incompleteCourses) ? 'partial' : canvasSites.some(s => s.stale) ? 'stale' : 'ok';
  const dataStatus: ForecastDataStatus = {
    complete: false,
    canvas: { state: canvasState, sites: canvasSites },
    calendar: src.calendar,
    availability: src.settings?.studyWindow ? 'set' : 'assumed',
    tasks: src.complete.todos && src.complete.sessions ? 'ok' : 'partial',
    history: src.complete.history ? 'ok' : 'partial',
    undated: { count: undated.length, lowerMinutes: lowerSum, upperMinutes: upperSum },
    oldOverdue, beyondHorizon,
    needsReview: tasks.filter(t => t.overEstimate).length,
  };
  // A task past its estimate and still open: what's left isn't known, so "on track" can't be said either.
  dataStatus.complete = (canvasState === 'ok' || canvasState === 'none') && src.calendar !== 'failed' && dataStatus.tasks === 'ok' && dataStatus.history === 'ok' && !dataStatus.needsReview;
  tasks.sort((a, b) => a.rank - b.rank || a.due - b.due || (a.id < b.id ? -1 : 1));
  return { nowWall, clock, timezone: src.timezone, windowStart, windowEnd, simDays, prefs, settings, tasks, busy, dataStatus };
}

// ── 2. Simulate: the app's scheduler on a copy ────────────────────────────

type Scenario = 'planning' | 'lower' | 'upper';
type TaskOutcome = {
  remaining: number;
  onTime: number;
  inWindow: number;
  afterDeadline: number;
  unallocated: number;
  sittings: { start: number; end: number; done: boolean }[];
};
export type Simulation = { result: ScheduleResult; outcomes: Map<string, TaskOutcome> };

const lengthOf = (t: ForecastTaskInput, s: Scenario) => s === 'lower' ? t.lower : s === 'upper' ? t.upper : t.planning;

/** The scheduler's input, as the app's runner builds it (taskSchedule.runScheduler), for one scenario. */
export function schedulerInput(input: ForecastInput, scenario: Scenario = 'planning') {
  const tasks: SchedTask[] = [];
  const busy = [...input.busy];
  for (const t of input.tasks) {
    if (t.selfPlanned) {
      // Soma doesn't place these: their own sittings hold their time.
      for (const s of t.sittings) if (!s.done) busy.push({ start: s.start, end: s.end, study: true, label: t.title });
      continue;
    }
    tasks.push({
      id: t.id, label: t.title, rank: t.rank,
      total: t.steps ? t.planning : lengthOf(t, scenario), logged: t.logged, due: t.due,
      sittings: t.sittings.map(s => ({ id: s.id, start: s.start, end: s.end, done: s.done, pinned: s.pinned, started: s.started, ...(s.stepId ? { stepId: s.stepId } : {}) })),
      ...(t.steps ? { steps: t.steps } : {}),
      ...(t.count ? { count: t.count } : {}),
      ...(t.high ? { high: true } : {}),
      ...(t.from !== undefined ? { from: t.from } : {}),
      ...(t.until !== undefined ? { until: t.until } : {}),
    });
  }
  return { tasks, busy, prefs: input.prefs, now: input.nowWall, days: input.simDays, weekday0: input.clock.weekdayOf(0) };
}

export function simulate(input: ForecastInput, scenario: Scenario = 'planning'): Simulation {
  const result = schedule(schedulerInput(input, scenario));
  const removed = new Set(result.remove.map(r => r.id));
  const placed = new Map<string, { start: number; end: number }[]>();
  const moved = new Map<string, { start: number; end: number }>();
  for (const p of result.place) {
    if (p.id) moved.set(p.id, p);
    else placed.set(p.taskId, [...(placed.get(p.taskId) ?? []), p]);
  }
  const now = input.nowWall;
  const outcomes = new Map<string, TaskOutcome>();
  for (const t of input.tasks) {
    const after = [
      ...t.sittings.filter(s => !removed.has(s.id)).map(s => { const m = moved.get(s.id); return { start: m?.start ?? s.start, end: m?.end ?? s.end, done: s.done, started: s.started, kept: !m }; }),
      ...(placed.get(t.id) ?? []).map(p => ({ start: p.start, end: p.end, done: false, started: false, kept: false })),
    ];
    const len = t.steps ? t.planning : lengthOf(t, scenario);
    const doneMin = t.sittings.filter(s => s.done).reduce((n, s) => n + s.end - s.start, 0);
    const remaining = t.steps ? t.planning : t.overEstimate && scenario === 'planning' ? 0 : Math.max(0, len - Math.max(t.logged, doneMin));
    const overdue = t.due <= now;
    let onTime = 0, inWindow = 0, afterDeadline = 0;
    for (const s of after) {
      if (s.done || s.end <= now) continue;
      // Its time has come but nobody started it: counted whole, as the scheduler does.
      const a = s.start < now && !s.started ? s.start : Math.max(s.start, now);
      const span = s.end - a;
      const before = overdue ? span : overlap(a, s.end, a, t.due);
      onTime += before;
      afterDeadline += span - before;
      inWindow += overdue ? overlap(a, s.end, input.windowStart, input.windowEnd) : overlap(a, Math.min(s.end, t.due), input.windowStart, input.windowEnd);
    }
    let unallocated = Math.max(0, remaining - onTime);
    // A rest too small to be a sitting isn't placed and isn't at risk (scheduler's rule).
    if (unallocated < 5 || (unallocated < input.prefs.shortest && unallocated < len)) unallocated = 0;
    outcomes.set(t.id, { remaining, onTime, inWindow, afterDeadline, unallocated, sittings: after.map(s => ({ start: s.start, end: s.end, done: s.done })) });
  }
  return { result, outcomes };
}

// ── 4. Capacity ──────────────────────────────────────────────────────────

/** Open study time per window day: study hours, less events and other blocks (merged), less the daily limit. */
export function capacity(input: ForecastInput): { perDay: number[]; segs: Seg[] } {
  const { windowStart, windowEnd, prefs, clock } = input;
  const firstDay = Math.floor(windowStart / DAY), lastDay = Math.ceil(windowEnd / DAY);
  let hours: Seg[] = [];
  for (let d = firstDay - 1; d < lastDay; d++) {
    const w = prefs.windowFor(clock.weekdayOf(d));
    if (w) hours.push([d * DAY + w[0], d * DAY + w[1]]);
  }
  hours = merge(hours).map(([a, z]) => [Math.max(a, windowStart), Math.min(z, windowEnd)] as Seg).filter(([a, z]) => z > a);
  const blocked = merge(input.busy.map(b => [b.start, b.end] as Seg));
  const segs = minus(hours, blocked);
  const perDay: number[] = [];
  for (let d = Math.floor(windowStart / DAY); d < Math.ceil(windowEnd / DAY); d++) {
    let open = segs.reduce((n, [a, z]) => n + overlap(a, z, d * DAY, (d + 1) * DAY), 0);
    if (prefs.maxPerDay) {
      const otherStudy = total(merge(input.busy.filter(b => b.study).map(b => [b.start, b.end] as Seg)).map(([a, z]) => [Math.max(a, d * DAY), Math.min(z, (d + 1) * DAY)] as Seg).filter(([a, z]) => z > a));
      open = Math.min(open, Math.max(0, prefs.maxPerDay - otherStudy));
    }
    perDay.push(open);
  }
  return { perDay, segs };
}

// ── 3. Risk, and the whole forecast ──────────────────────────────────────

function analyse(input: ForecastInput, sims: Record<Scenario, Simulation>) {
  const now = input.nowWall;
  const tasks: TaskForecast[] = input.tasks.map(t => {
    const p = sims.planning.outcomes.get(t.id)!, lo = sims.lower.outcomes.get(t.id)!, up = sims.upper.outcomes.get(t.id)!;
    const overdue = t.due <= now;
    const dueInWindow = t.due <= input.windowEnd;
    const doneMin = t.sittings.filter(s => s.done).reduce((n, s) => n + s.end - s.start, 0);
    const progress = t.steps ? 0 : Math.max(t.logged, doneMin);
    const remLo = Math.min(p.remaining, Math.max(0, t.lower - progress)), remHi = Math.max(p.remaining, Math.max(0, t.upper - progress));
    const windowMinutes = overdue || dueInWindow ? p.remaining : p.inWindow;
    const share = p.remaining ? windowMinutes / p.remaining : 0;
    let level: RiskLevel;
    if (t.overEstimate) level = 'needs-review';
    else if (t.selfPlanned) level = p.unallocated ? 'self-planned' : 'fits';
    else if (overdue) level = 'overdue';
    else if (!p.unallocated) level = 'fits';
    else level = lo.unallocated ? 'at-risk' : 'fits-if-quicker';
    // Without the whole calendar, "fits" can't be confirmed; "doesn't fit" stands (events only take time away).
    if (level === 'fits' && input.dataStatus.calendar === 'failed') level = 'unknown';
    return {
      id: t.id, source: t.source, ...(t.todoId ? { todoId: t.todoId } : {}), ...(t.assignmentKey ? { assignmentKey: t.assignmentKey } : {}),
      title: t.title, courseKey: t.courseKey, courseName: t.courseName, ...(t.url ? { url: t.url } : {}),
      dueAt: t.dueAt, dueDate: input.clock.dateOf(Math.floor(Math.max(t.due, -1e9) / DAY)), dueInWindow, overdue, level,
      tightIfLonger: level === 'fits' && up.unallocated > 0,
      estimateSource: t.estimateSource,
      remainingMinutes: p.remaining, remainingRange: { lowerMinutes: remLo, upperMinutes: remHi },
      loggedMinutes: t.logged,
      scheduledOnTimeMinutes: p.onTime, scheduledInWindowMinutes: p.inWindow,
      windowMinutes, windowRange: { lowerMinutes: Math.round(remLo * share), upperMinutes: Math.round(remHi * share) },
      unallocatedMinutes: p.unallocated, unallocatedIfQuickerMinutes: lo.unallocated, afterDeadlineMinutes: p.afterDeadline,
    };
  });
  return tasks;
}

/** What can't be placed before deadlines, all tasks (the window's and later ones). */
const shortfall = (sim: Simulation) => [...sim.outcomes.values()].reduce((n, o) => n + o.unallocated, 0);

export function forecast(input: ForecastInput, opts: { recommendations?: boolean } = {}): WorkloadForecast {
  const sims = { planning: simulate(input, 'planning'), lower: simulate(input, 'lower'), upper: simulate(input, 'upper') };
  const tasks = analyse(input, sims);
  const cap = capacity(input);
  const firstDay = Math.floor(input.windowStart / DAY);
  const inWin = (t: TaskForecast) => t.overdue || t.dueInWindow;

  const counted = tasks.filter(t => t.level !== 'needs-review');
  const planningMinutes = counted.reduce((n, t) => n + t.windowMinutes, 0);
  const scheduledMinutes = counted.reduce((n, t) => n + t.scheduledInWindowMinutes, 0);
  const unallocatedMinutes = counted.filter(inWin).reduce((n, t) => n + t.unallocatedMinutes, 0);
  const workloadRange = { lowerMinutes: counted.reduce((n, t) => n + t.windowRange.lowerMinutes, 0), upperMinutes: counted.reduce((n, t) => n + t.windowRange.upperMinutes, 0) };
  const availableMinutes = cap.perDay.reduce((a, b) => a + b, 0);

  const dailyBreakdown: DailyForecast[] = cap.perDay.map((available, i) => {
    const d = firstDay + i, a = d * DAY, z = (d + 1) * DAY;
    let scheduled = 0;
    for (const t of input.tasks) {
      const o = sims.planning.outcomes.get(t.id)!;
      if (t.overEstimate) continue;
      for (const s of o.sittings) {
        if (s.done) continue;
        const from = Math.max(s.start, input.nowWall), to = t.due <= input.nowWall ? s.end : Math.min(s.end, t.due);
        scheduled += overlap(from, to, Math.max(a, input.windowStart), Math.min(z, input.windowEnd));
      }
    }
    const due = counted.filter(t => !t.overdue && t.dueDate === input.clock.dateOf(d));
    return {
      date: input.clock.dateOf(d), weekday: input.clock.weekdayOf(d), availableMinutes: available, scheduledMinutes: scheduled,
      dueMinutes: due.reduce((n, t) => n + t.remainingMinutes, 0),
      dueRange: { lowerMinutes: due.reduce((n, t) => n + t.remainingRange.lowerMinutes, 0), upperMinutes: due.reduce((n, t) => n + t.remainingRange.upperMinutes, 0) },
      dueCount: due.length,
    };
  });

  const courses = new Map<string, CourseForecast>();
  for (const t of counted) {
    if (!t.windowMinutes) continue;
    const k = t.courseKey ?? '';
    const c = courses.get(k) ?? { courseKey: t.courseKey, courseName: t.courseName, windowMinutes: 0, lowerMinutes: 0, upperMinutes: 0, scheduledMinutes: 0, unallocatedMinutes: 0, taskCount: 0 };
    c.windowMinutes += t.windowMinutes; c.lowerMinutes += t.windowRange.lowerMinutes; c.upperMinutes += t.windowRange.upperMinutes;
    c.scheduledMinutes += t.scheduledInWindowMinutes; c.unallocatedMinutes += inWin(t) ? t.unallocatedMinutes : 0; c.taskCount++;
    courses.set(k, c);
  }
  const courseBreakdown = [...courses.values()].sort((a, b) => b.windowMinutes - a.windowMinutes || String(a.courseName).localeCompare(String(b.courseName)));

  const RISKY: RiskLevel[] = ['at-risk', 'fits-if-quicker', 'overdue', 'needs-review', 'self-planned'];
  const taskRisks = tasks.filter(t => RISKY.includes(t.level) && (inWin(t) || t.unallocatedMinutes > 0)).sort((a, b) => a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0);
  const laterRisks = tasks.filter(t => !inWin(t) && t.unallocatedMinutes > 0 && t.level !== 'needs-review').length;
  const windowRisk = tasks.some(t => inWin(t) && (t.unallocatedMinutes > 0 || t.level === 'overdue'));
  const status: ForecastStatus = planningMinutes > availableMinutes && planningMinutes > 0 ? 'over-capacity'
    : windowRisk ? 'deadline-risk'
    : !input.dataStatus.complete ? 'incomplete'
    : planningMinutes === 0 ? 'empty' : 'on-track';

  const fingerprint = fingerprintOf(input);
  const base: WorkloadForecast = {
    windowStart: input.clock.iso(input.windowStart), windowEnd: input.clock.iso(input.windowEnd),
    startDate: input.clock.dateOf(firstDay), endDate: input.clock.dateOf(Math.ceil(input.windowEnd / DAY) - 1),
    timezone: input.timezone, status, workloadRange, planningMinutes, availableMinutes, scheduledMinutes, unallocatedMinutes, laterRisks,
    dailyBreakdown, courseBreakdown, tasks, taskRisks, recommendations: [], dataStatus: input.dataStatus, fingerprint, methodologyVersion: FORECAST_VERSION,
  };
  if (opts.recommendations !== false) base.recommendations = recommend(input, sims.planning, tasks, cap.segs);
  return base;
}

/** Read, normalize, forecast: the one entry point for the app and the extension. */
export const forecastFrom = (src: ForecastSource, opts?: { recommendations?: boolean }) => forecast(normalize(src), opts);

// ── 5. Recommendations: candidate changes, checked by the same simulation ──

type Candidate = { id: string; kind: RecommendationKind; disruption: number; apply: (i: ForecastInput) => ForecastInput; rec: Omit<ForecastRecommendation, 'unallocatedBefore' | 'unallocatedAfter' | 'reducedMinutes' | 'resolves'> };

function withTask(input: ForecastInput, id: string, change: (t: ForecastTaskInput) => ForecastTaskInput): ForecastInput {
  return { ...input, tasks: input.tasks.map(t => t.id === id ? change(t) : t) };
}
function withHours(input: ForecastInput, weekday: number, w: Window): ForecastInput {
  const schedule = { ...(input.settings.schedule ?? {}), days: { ...(input.settings.schedule?.days ?? {}), [String(weekday)]: w } };
  const settings = { ...input.settings, schedule };
  return { ...input, settings, prefs: resolvePrefs(settings) };
}

/**
 * Policy (deterministic): for each task that doesn't fit before its
 * deadline, earliest deadline first (at most five), try
 * - start-today: a sitting in today's open time (the scheduler keeps today
 *   as planned, so it never does this itself; the student can);
 * - split: drop the number of sittings the student set;
 * - start-earlier: drop the start day the student set;
 * - more-hours: one more hour on one weekday before the deadline, only
 *   between 7 AM and 11 PM and only where the hour isn't taken by an event.
 * Each is simulated with the same scheduler. Kept if it frees at least
 * MIN_IMPROVEMENT minutes before deadlines and leaves no other task worse.
 * Ranked: most minutes freed, then most tasks made to fit, then the
 * smallest change (one task before the study hours), then id. At most three.
 * Never: a time with an event on it (the simulation treats events as busy),
 * work after a deadline (it doesn't count), or moving a pinned or started
 * sitting (the scheduler keeps those).
 */
function recommend(input: ForecastInput, base: Simulation, tasks: TaskForecast[], open: Seg[]): ForecastRecommendation[] {
  const before = shortfall(base);
  if (!before) return [];
  const short = tasks.filter(t => t.unallocatedMinutes > 0 && (t.level === 'at-risk' || t.level === 'fits-if-quicker' || t.level === 'overdue'))
    .sort((a, b) => input.tasks.find(x => x.id === a.id)!.due - input.tasks.find(x => x.id === b.id)!.due).slice(0, 5);
  const now = input.nowWall, today = Math.floor(now / DAY);
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  const add = (c: Candidate) => { if (!seen.has(c.id)) { seen.add(c.id); candidates.push(c); } };

  // Today's open time, around every forecast sitting already planned.
  const planned = merge([...base.outcomes.values()].flatMap(o => o.sittings.filter(s => !s.done).map(s => [s.start, s.end + input.prefs.brk] as Seg)));
  const todayOpen = minus(open.map(([a, z]) => [Math.max(a, now), Math.min(z, (today + 1) * DAY)] as Seg).filter(([a, z]) => z > a), planned)
    .map(([a, z]) => [Math.ceil(a / 5) * 5, z] as Seg).filter(([a, z]) => z - a >= input.prefs.shortest);

  for (const tf of short) {
    const t = input.tasks.find(x => x.id === tf.id)!;
    const isTodo = !!t.todoId;
    const seg = todayOpen.find(([a]) => a < t.due || t.due <= now);
    if (seg && !t.steps) {
      const len = Math.min(tf.unallocatedMinutes, input.prefs.longest, seg[1] - seg[0], t.due > now ? t.due - seg[0] : Infinity);
      if (len >= Math.min(input.prefs.shortest, tf.unallocatedMinutes)) {
        const slot = { start: seg[0], end: seg[0] + Math.round(len / 5) * 5 };
        add({ id: `start-today:${t.id}`, kind: 'start-today', disruption: 1,
          apply: i => withTask(i, t.id, x => ({ ...x, sittings: [...x.sittings, { id: `rec:${t.id}`, start: slot.start, end: slot.end, done: false, pinned: true, started: false }] })),
          rec: { id: `start-today:${t.id}`, kind: 'start-today', taskId: t.id, ...(t.todoId ? { todoId: t.todoId } : {}), taskTitle: t.title, date: input.clock.dateOf(today), slot: { start: input.clock.iso(slot.start), end: input.clock.iso(slot.end) }, applicable: isTodo } });
      }
    }
    if (t.count) add({ id: `split:${t.id}`, kind: 'split', disruption: 1, apply: i => withTask(i, t.id, x => { const { count: _c, ...rest } = x; return rest; }),
      rec: { id: `split:${t.id}`, kind: 'split', taskId: t.id, ...(t.todoId ? { todoId: t.todoId } : {}), taskTitle: t.title, applicable: isTodo } });
    if (t.from !== undefined && t.from > now) add({ id: `start-earlier:${t.id}`, kind: 'start-earlier', disruption: 1, apply: i => withTask(i, t.id, x => { const { from: _f, ...rest } = x; return rest; }),
      rec: { id: `start-earlier:${t.id}`, kind: 'start-earlier', taskId: t.id, ...(t.todoId ? { todoId: t.todoId } : {}), taskTitle: t.title, applicable: isTodo } });
    // One more hour on a day before the deadline (not today: today is as planned).
    if (!input.settings.studyWindow.off) {
      const lastDay = Math.min(Math.floor((t.due - 1) / DAY), input.simDays - 1);
      const tried = new Set<number>();
      for (let d = today + 1; d <= lastDay && tried.size < 7; d++) {
        const wd = input.clock.weekdayOf(d);
        if (tried.has(wd)) continue;
        tried.add(wd);
        const w = input.prefs.windowFor(wd);
        if (!w || w[1] > DAY) continue;   // a day off, or hours past midnight: left as they are
        const options: Seg[] = [];
        if (w[1] < LATEST_END) options.push([w[0], Math.min(LATEST_END, w[1] + 60)]);
        if (w[0] > EARLIEST_START) options.push([Math.max(EARLIEST_START, w[0] - 60), w[1]]);
        for (const [a, z] of options) {
          const extra: Seg = a < w[0] ? [d * DAY + a, d * DAY + w[0]] : [d * DAY + w[1], d * DAY + z];
          // The added hour has an event on it that day: not a real hour.
          if (total(minus([extra], merge(input.busy.map(b => [b.start, b.end] as Seg)))) < 30) continue;
          const hours = { start: hhmm(a), end: hhmm(z) };
          const id = `more-hours:${wd}:${hours.start}-${hours.end}`;
          add({ id, kind: 'more-hours', disruption: 2, apply: i => withHours(i, wd, hours),
            rec: { id, kind: 'more-hours', weekday: wd, hours, previousHours: { start: hhmm(w[0]), end: hhmm(w[1]) }, date: input.clock.dateOf(d), applicable: true } });
        }
      }
    }
  }

  const baseShort = new Map([...base.outcomes].map(([id, o]) => [id, o.unallocated]));
  const kept: (ForecastRecommendation & { _d: number })[] = [];
  for (const c of candidates) {
    const sim = simulate(c.apply(input), 'planning');
    const after = shortfall(sim);
    // No other task may end up worse.
    const worse = [...sim.outcomes].some(([id, o]) => o.unallocated > (baseShort.get(id) ?? 0) + 4);
    if (worse || before - after < MIN_IMPROVEMENT) continue;
    const resolves = [...sim.outcomes].filter(([id, o]) => !o.unallocated && (baseShort.get(id) ?? 0) > 0).map(([id]) => id);
    kept.push({ ...c.rec, unallocatedBefore: before, unallocatedAfter: after, reducedMinutes: before - after, resolves, _d: c.disruption });
  }
  return kept.sort((a, b) => b.reducedMinutes - a.reducedMinutes || b.resolves.length - a.resolves.length || a._d - b._d || (a.id < b.id ? -1 : 1))
    .slice(0, 3).map(({ _d, ...r }) => r);
}

// ── Fingerprint ──────────────────────────────────────────────────────────

/** FNV-1a over the inputs that decide the plan (not the clock time, so it holds between refreshes). */
export function fingerprintOf(input: ForecastInput): string {
  const shape = {
    day: input.clock.dateOf(0), tz: input.timezone, w: [input.windowEnd - Math.floor(input.windowStart / DAY) * DAY],
    s: input.settings,
    t: input.tasks.map(t => [t.id, t.due, t.planning, t.lower, t.upper, t.logged, t.count ?? 0, t.from ?? -1, t.until ?? -1, t.high ? 1 : 0, t.selfPlanned ? 1 : 0,
      t.steps?.map(x => [x.id, x.minutes]) ?? 0, t.sittings.map(s => [s.id, s.start, s.end, s.done ? 1 : 0, s.pinned ? 1 : 0, s.started ? 1 : 0])]),
    b: input.busy.map(b => [b.start, b.end, b.study ? 1 : 0]),
  };
  const text = JSON.stringify(shape);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** The priority order the app's runner uses, for consumers that build RawTodo.rank (the extension). */
export { effectiveRank } from './taskScheduler';

// ── The weekly notice's window ───────────────────────────────────────────

/** The coming Monday's date, local (on a Sunday: tomorrow). */
export function nextMonday(timezone: string, nowMs: number): string {
  const c = localClock(timezone, nowMs);
  const wd = c.weekdayOf(0);
  return c.dateOf(wd === 0 ? 1 : 8 - wd);
}
