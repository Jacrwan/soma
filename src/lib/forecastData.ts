import { supabase } from './supabase';
import { storage } from './storage';
import { readPlan, dateAt, type Snapshot } from '../components/DashboardV2/liveData';
import { canvasSnapshots } from './canvasDeepSync';
import { getProposals } from './proposalStore';
import { readMirror } from './activeTimerMirror';
import { deadlineOf } from './taskDetails';
import { rangeOf } from './clockRange';
import { effectiveRank } from './taskScheduler';
import { acceptAhead, runScheduler, TASKS_CHANGED } from './taskSchedule';
import { access } from './entitlements';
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
  for (const e of [TASKS_CHANGED, 'soma_todos_changed']) window.addEventListener(e, () => invalidateForecast());
  // Signing out leaves nothing of that account's forecast behind (the cache is per account anyway).
  supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') invalidateForecast(); });
}

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

type Hours = ForecastSource['settings'];
/** This device's copy of the study hours, if the student ever set them (else Soma's default is assumed, and said so). */
function localHours(): Hours {
  try {
    const raw = JSON.parse(localStorage.getItem('soma_settings') ?? 'null');
    if (!raw || !(raw.studyWindow || raw.studyStart)) return null;
    const s = storage.getSomaSettings();
    return { studyWindow: s.studyWindow, chunks: s.chunks, schedule: s.schedule };
  } catch { return null; }
}
/**
 * The synced settings row, as the extension reads it, so the app and the
 * Canvas card plan with the same hours. This device's copy if it can't be read.
 */
async function syncedHours(userId: string): Promise<Hours> {
  const { data, error } = await supabase.from('settings').select('data').eq('user_id', userId).maybeSingle();
  const d = (data?.data ?? null) as { studyWindow?: { start?: unknown }; chunks?: { min: number }; schedule?: unknown } | null;
  if (error) return localHours();
  return d && d.studyWindow && typeof d.studyWindow.start === 'string' ? { studyWindow: d.studyWindow as never, chunks: d.chunks, schedule: d.schedule as never } : null;
}

/** The plan and everything around it, as the forecast's input. */
export function sourceFrom(snapshot: Snapshot, userId: string, now = new Date(), window?: ForecastSource['window'], hours: Hours = localHours()): ForecastSource {
  const origin = dateAt(now, 0);
  const iso = (day: number, minute: number) => new Date(+dateAt(origin, day) + minute * 60000).toISOString();
  // Other blocks hold their time: calendar events, older Day View plans, Soma's suggestions waiting for a yes.
  // A task's sittings come separately (sessions), so its own blocks aren't in the way of it.
  const busy = [
    ...snapshot.blocks.filter(b => b.time && !b.sessionId),
    ...getProposals(userId).filter(p => p.time),
  ].map(b => { const [a, z] = rangeOf(b.time); return { start: iso(b.day, a), end: iso(b.day, z), study: !b.external && !String(b.id).startsWith('google:'), label: b.title }; });
  const live = readMirror();
  const rank = (t: Todo) => effectiveRank({ ...t, dueDate: deadlineOf(t) ?? undefined });
  return {
    now: now.toISOString(), timezone: timezone(), ...(window ? { window } : {}),
    todos: snapshot.todos.map(t => ({
      id: t.id, text: t.text, status: t.status, subjectId: t.subjectId ?? null, dueDate: t.dueDate ?? null, myDue: t.myDue ?? null,
      kind: t.kind ?? null, assignmentId: t.assignmentId ?? null, canvasHost: t.canvasHost ?? null, canvasCourseId: t.canvasCourseId ?? null,
      estimatedMinutes: t.estimatedMinutes ?? null, rank: rank(t), priority: t.priority ?? null,
      autoSchedule: t.autoSchedule ?? null, workFrom: t.workFrom ?? null, workUntil: t.workUntil ?? null, sittingCount: t.sittingCount ?? null,
      steps: t.steps?.map(s => ({ id: s.id, minutes: s.minutes, done: !!s.done })) ?? null,
    })),
    sessions: snapshot.sessions.map(s => ({ id: s.id, todoId: s.todoId, start: s.startTime ?? null, end: s.endTime ?? null, done: !!s.doneAt, pinned: !!s.pinned, stepId: s.stepId ?? null })),
    history: snapshot.history,
    subjects: snapshot.subjects.map(s => ({ id: s.id, name: s.name, canvasCourseId: s.canvasCourseId ?? null, archived: !!s.archived })),
    canvas: canvasSnapshots(),
    settings: hours,
    busy,
    calendar: snapshot.calendarError ? 'failed' : 'ok',
    live: live && (!live.userId || live.userId === userId) ? { subjectId: live.subjectId, taskText: live.task, start: live.sessionStartTimeISO } : null,
    // readPlan reads every row (paged) or fails: nothing is cut off.
    complete: { todos: true, sessions: true, history: true },
  };
}

async function compute(userId: string, now = new Date(), window?: ForecastSource['window']): Promise<WorkloadForecast> {
  const [snapshot, hours] = await Promise.all([readPlan(userId, dateAt(now, 0), 0, MAX_SIM_DAYS + 1), syncedHours(userId).catch(localHours)]);
  return forecastFrom(sourceFrom(snapshot, userId, now, window, hours));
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
    .then(entry => { if (mine === gen) cache = entry; return entry; });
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
      // From the synced row (not this device's copy), so nothing else in the schedule is overwritten.
      const remote = await storage.getSettings();
      const day = String(still.weekday), days = { ...(remote.schedule?.days ?? {}) } as Record<string, Record<string, unknown>>;
      const schedule = { ...(remote.schedule ?? {}), days: { ...days, [day]: { ...(days[day] ?? {}), start: still.hours.start, end: still.hours.end } } } as typeof remote.schedule;
      await storage.saveSettings({ schedule });
      storage.setSomaSettings({ ...storage.getSomaSettings(), schedule });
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
