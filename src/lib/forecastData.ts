import { supabase } from './supabase';
import { readPlan, dateAt, type Snapshot } from '../components/DashboardV2/liveData';
import { canvasSnapshots } from './canvasDeepSync';
import { estimateModeNow } from './estimateAccess';
import { getProposals } from './proposalStore';
import { readMirror } from './activeTimerMirror';
import { deadlineOf } from './taskDetails';
import { rangeOf } from './clockRange';
import { effectiveRank } from './taskScheduler';
import { acceptAhead, runScheduler, TASKS_CHANGED } from './taskSchedule';
import { access } from './entitlements';
import { availabilityFor, saveAvailability, AVAILABILITY_CHANGED } from './availability';
import { heldOn, pinnedKeys } from './pinnedBlocks';
import { forecastFrom, MAX_SIM_DAYS, type ForecastSource, type ForecastRecommendation, type WorkloadForecast } from './forecast';
import type { Todo } from '../types';

/**
 * The app's side of the workload forecast (src/lib/forecast.ts): read, hand
 * over, keep one answer. Every screen that shows the forecast (the dashboard
 * widget and Insights) uses `loadForecast` and this one cache, so they never
 * disagree or work it out twice. Viewing writes nothing.
 *
 * Freshness: an answer is kept 2 minutes per account and dropped when tasks
 * change in this tab (Soma's own events), when a change is applied here, or
 * on sign-out. Changes made on another device or in the extension show
 * within those 2 minutes (or on reload).
 */

const TTL = 2 * 60 * 1000;
export const FORECAST_CHANGED = 'soma_forecast_changed';
type Entry = { userId: string; at: number; forecast: WorkloadForecast | null; error?: string };
let cache: Entry | null = null;
let inFlight: { userId: string; gen: number; promise: Promise<Entry> } | null = null;
let gen = 0;

export function invalidateForecast() {
  cache = null; inFlight = null; gen++;
  window.dispatchEvent(new Event(FORECAST_CHANGED));
}
if (typeof window !== 'undefined') {
  for (const e of [TASKS_CHANGED, 'soma_todos_changed', AVAILABILITY_CHANGED]) window.addEventListener(e, () => invalidateForecast());
  // Signing out leaves nothing of that account's forecast behind (the cache is per account anyway).
  supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') { lastCalendar = null; invalidateForecast(); } });
}

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

type Hours = ForecastSource['settings'];
type HoursSource = NonNullable<ForecastSource['availabilitySource']>;

/**
 * The last calendar read that worked, per account, for a few hours: when a
 * read fails, those events still hold their time ('stale') rather than the
 * week reading as free. In memory only; gone on reload or sign-out.
 */
const STALE_CALENDAR_MS = 6 * 60 * 60 * 1000;
let lastCalendar: { userId: string; at: number; busy: ForecastSource['busy'] } | null = null;
/** A sitting held by this browser's day/time holds (the runner's `heldOn`). */
function heldAt(pins: Set<string>, s: Snapshot['sessions'][number]): boolean {
  if (!s.startTime) return false;
  const d = new Date(s.startTime);
  return heldOn(pins, s.todoId, s.date, `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
}

/** The plan and everything around it, as the forecast's input. */
export function sourceFrom(snapshot: Snapshot, userId: string, now = new Date(), window?: ForecastSource['window'], hours: Hours = null, hoursSource: HoursSource = hours ? 'synced' : 'default'): ForecastSource {
  const origin = dateAt(now, 0);
  const iso = (day: number, minute: number) => new Date(+dateAt(origin, day) + minute * 60000).toISOString();
  // Other blocks hold their time: calendar events, older Day View plans, Soma's suggestions waiting for a yes.
  // A task's sittings come separately (sessions), so its own blocks aren't in the way of it.
  const toBusy = (b: { day: number; time: string; title: string; external?: boolean; id: string | number }) => { const [a, z] = rangeOf(b.time); return { start: iso(b.day, a), end: iso(b.day, z), study: !b.external && !String(b.id).startsWith('google:'), label: b.title }; };
  const isEvent = (b: Snapshot['blocks'][number]) => !!b.external || String(b.id).startsWith('google:');
  const own = [...snapshot.blocks.filter(b => b.time && !b.sessionId && !isEvent(b)), ...getProposals(userId).filter(p => p.time)].map(toBusy);
  const events = snapshot.blocks.filter(b => b.time && isEvent(b)).map(toBusy);
  // The calendar's state (forecast.ts CalendarState).
  let calendar: ForecastSource['calendar'], calendarReadAt: string | undefined, busy: ForecastSource['busy'] = [...own, ...events];
  if (snapshot.calendarError) {
    const last = lastCalendar && lastCalendar.userId === userId && +now - lastCalendar.at < STALE_CALENDAR_MS ? lastCalendar : null;
    calendar = last ? 'stale' : 'failed';
    if (last) { busy = [...own, ...last.busy]; calendarReadAt = new Date(last.at).toISOString(); }
  } else if (snapshot.calendarConnected === 0) calendar = 'none';
  else {
    calendar = events.length ? 'ok' : 'empty';
    lastCalendar = { userId, at: +now, busy: events };
  }
  const live = readMirror();
  const pins = pinnedKeys(userId);
  const rank = (t: Todo) => effectiveRank({ ...t, dueDate: deadlineOf(t) ?? undefined });
  return {
    now: now.toISOString(), timezone: timezone(), ...(window ? { window } : {}),
    todos: snapshot.todos.map(t => ({
      id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null, dueDate: t.dueDate ?? null, myDue: t.myDue ?? null,
      kind: t.kind ?? null, assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null,
      estimatedMinutes: t.estimatedMinutes ?? null, rank: rank(t), priority: t.priority ?? null,
      ...(t.originalEstimate ? { original: t.originalEstimate } : {}),
      ...(t.chosenKind ? { chosenKind: t.chosenKind } : {}),
      ...(t.remaining ? { remaining: t.remaining } : {}),
      autoSchedule: t.autoSchedule ?? null, workFrom: t.workFrom ?? null, workUntil: t.workUntil ?? null, sittingCount: t.sittingCount ?? null,
      steps: t.steps?.map(s => ({ id: s.id, minutes: s.minutes, done: !!s.done })) ?? null,
    })).concat((snapshot.dismissed ?? []).map(t => ({
      // Deleted while linked to Canvas work (Stage 4E D4): only marks the assignment handled.
      id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null, dueDate: t.dueDate ?? null, myDue: null, kind: t.kind ?? null,
      assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null,
      estimatedMinutes: null, rank: 0, priority: null, autoSchedule: false, workFrom: null, workUntil: null, sittingCount: null, steps: null, dismissed: true,
    }))),
    // Pinned: on the row, or held by this browser's day/time holds (pinnedBlocks.ts), as the runner reads it.
    sessions: snapshot.sessions.map(s => ({ id: s.id, todoId: s.todoId, start: s.startTime ?? null, end: s.endTime ?? null, done: !!s.doneAt, pinned: !!s.pinned || heldAt(pins, s), stepId: s.stepId ?? null })),
    history: snapshot.history,
    subjects: snapshot.subjects.map(s => ({ id: s.id, name: s.name, canvasCourseId: s.canvasCourseId ?? null, archived: !!s.archived })),
    canvas: canvasSnapshots(),
    settings: hours,
    availabilitySource: hoursSource,
    busy,
    calendar,
    ...(calendarReadAt ? { calendarReadAt } : {}),
    live: live && (!live.userId || live.userId === userId) ? { subjectId: live.subjectId, taskText: live.task, start: live.sessionStartTimeISO } : null,
    // readPlan reads every row (paged) or fails: nothing is cut off.
    complete: { todos: true, sessions: true, history: true },
  };
}

async function compute(userId: string, now = new Date(), window?: ForecastSource['window']): Promise<WorkloadForecast> {
  // The account's study hours (availability.ts), read without writing: viewing changes nothing.
  const [snapshot, hours] = await Promise.all([readPlan(userId, dateAt(now, 0), 0, MAX_SIM_DAYS + 1), availabilityFor(userId, { write: false })]);
  // Pro's content-aware and adaptive estimates: entitlements decide (estimateAccess.ts), never the engine.
  return forecastFrom({ ...sourceFrom(snapshot, userId, now, window, hours.availability, hours.source), ...estimateModeNow() });
}

/**
 * The forecast for the signed-in student (one request at a time, kept 2
 * minutes). null signed out. `fresh`: skip the cache (before applying a change).
 */
export async function loadForecast(userId: string | null, { fresh = false } = {}): Promise<Entry | null> {
  if (!userId || access('workloadForecast', { signedIn: true }) !== 'ok') return null;
  if (!fresh && cache && cache.userId === userId && Date.now() - cache.at < TTL) return cache;
  if (!fresh && inFlight && inFlight.userId === userId && inFlight.gen === gen) return inFlight.promise;
  const mine = gen;
  const promise = compute(userId)
    .then(forecast => ({ userId, at: Date.now(), forecast }))
    .catch((e: Error) => ({ userId, at: Date.now(), forecast: null, error: e.message || 'Couldn’t work out your week.' }))
    // Settled: the next ask after the cache expires works it out again (Stage 5B: a finished request
    // used to be answered from forever, so a forecast left open never caught up with the clock).
    .then(entry => { if (mine === gen) cache = entry; if (inFlight?.promise === promise) inFlight = null; return entry; });
  inFlight = { userId, gen: mine, promise };
  return promise;
}

export const cachedForecast = (userId: string | null) => (userId && cache?.userId === userId ? cache : null);

/** Signing out: nothing of this account's forecast stays. */
export function forgetForecast() { invalidateForecast(); }

// ── Applying a change (only when the student presses it) ──────────────────

const applying = new Set<string>();
export type ApplyResult = { ok: true; forecast: WorkloadForecast | null } | { ok: false; reason: 'stale' | 'busy' | 'unavailable' | 'error'; message: string; forecast?: WorkloadForecast | null };

/**
 * Apply one recommendation the student saw (`seen`: the forecast it came
 * from). First the plan is read again: if anything that decides it changed
 * (a deadline, an event, a sitting, the study hours), or the change no
 * longer helps, nothing is written and the fresh forecast comes back.
 * One at a time: a second press while one is saving does nothing.
 */
export async function applyRecommendation(userId: string, seen: WorkloadForecast, rec: ForecastRecommendation): Promise<ApplyResult> {
  if (!rec.applicable) return { ok: false, reason: 'unavailable', message: 'Add this assignment to Soma first, then make the change.' };
  if (applying.has(userId)) return { ok: false, reason: 'busy', message: 'Already making a change.' };
  applying.add(userId);
  try {
    const latest = await loadForecast(userId, { fresh: true });
    const now = latest?.forecast;
    const still = now?.recommendations.find(r => r.id === rec.id);
    if (!now || now.fingerprint !== seen.fingerprint || !still) {
      if (latest) cache = latest;
      window.dispatchEvent(new Event(FORECAST_CHANGED));
      return { ok: false, reason: 'stale', message: 'Your plan changed since this was worked out. Here’s the updated forecast.', forecast: now ?? null };
    }
    const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
    if (still.kind === 'split' && still.todoId) fail((await supabase.from('todos').update({ sitting_count: null }).eq('id', still.todoId).eq('user_id', userId)).error);
    else if (still.kind === 'start-earlier' && still.todoId) fail((await supabase.from('todos').update({ work_from: null }).eq('id', still.todoId).eq('user_id', userId)).error);
    else if (still.kind === 'start-today' && still.todoId && still.slot) {
      await acceptAhead(userId, { todoId: still.todoId, title: still.taskTitle ?? '', start: new Date(still.slot.start), end: new Date(still.slot.end), opened: 0 });
    } else if (still.kind === 'more-hours' && still.hours && still.weekday !== undefined) {
      // Through the one path that writes study hours (availability.ts), from the account's current hours.
      const cur = await availabilityFor(userId);
      if (!cur.availability || cur.offline || cur.pending || cur.conflict) return { ok: false, reason: 'unavailable', message: 'Your study hours couldn’t be synced just now. Try again in a moment.' };
      const a = cur.availability;
      const day = String(still.weekday), days = { ...(a.schedule?.days ?? {}) } as Record<string, Record<string, unknown>>;
      const schedule = { ...(a.schedule ?? {}), days: { ...days, [day]: { ...(days[day] ?? {}), start: still.hours.start, end: still.hours.end } } } as NonNullable<typeof a.schedule>;
      const saved = await saveAvailability(userId, { ...a, schedule });
      if (!saved.synced) return { ok: false, reason: 'error', message: 'Saved on this device; Soma will sync it to your account when it can.' };
    } else return { ok: false, reason: 'unavailable', message: 'Soma can’t make this change here.' };
    // The plan follows the change through the usual scheduler run.
    await runScheduler(userId).catch(() => undefined);
    invalidateForecast();
    const after = await loadForecast(userId);
    return { ok: true, forecast: after?.forecast ?? null };
  } catch (e) {
    return { ok: false, reason: 'error', message: (e as Error).message || 'Couldn’t make the change.' };
  } finally {
    applying.delete(userId);
  }
}
