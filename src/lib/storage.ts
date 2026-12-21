import { DETAILS_MESSAGE, DETAILS_MISSING, detailsFromRow, detailsToRow } from './taskDetails';
import { supabase } from './supabase';
import { Subject, TimeBlock, TimerSession, CanvasAssignment, CanvasCourse, Todo, TodoSession, GoogleCalendarEvent, ChatMessage, ChatSession, asTodoKind } from '../types';
import { mergeDeepSync, clearLocalSnapshots, subjectForCourse, canvasOriginOf } from './canvasDeepSync';
import { clearCachedGradeBooks } from './gradeBooks';
import { KNOWN_KINDS } from './estimateContent';
import { linkForSession, missingNewColumns, originalEstimateColumns, sessionLinkColumns, validOriginalEstimate, originalEstimateFromRow, type OriginalEstimate } from './estimationRecords';

const SOMA_TODOS_KEY = 'soma_todos';
const SOMA_BLOCKS_KEY = 'soma_blocks';
const SOMA_SETTINGS_KEY = 'soma_settings';

// Supabase returns timestamptz as UTC ISO strings, but sometimes without a timezone suffix.
// Without 'Z' or '+HH:MM', new Date() treats the string as LOCAL time — causing wrong positions.
// This ensures strings like "2026-06-27T17:00:00" are always parsed as UTC.
function ensureUtcSuffix(ts: string): string {
  return ts.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(ts) ? ts : ts + 'Z';
}

import type { SchedulePrefs } from './taskScheduler';

export interface SomaSettings {
  /** The hours Soma may schedule study in, 24-hour HH:MM. Calendar events and
   *  existing blocks inside the window still count as busy. `off` lifts the
   *  limit (any hour) and keeps start/end for when it's turned back on. */
  studyWindow: { start: string; end: string; off?: boolean };
  /** Within-day reclaim may run past study hours when the day isn't done.
   *  Off (default): personal time stays free; leftover work waits for catch-up. */
  invadePersonalTime?: boolean;
  /** When Soma has to split work to fit it in, no piece is shorter than `min` minutes. */
  chunks?: { min: number };
  /** Settings → Scheduling: how the task scheduler places sittings (lib/taskScheduler.ts). */
  schedule?: SchedulePrefs;
  theme: 'dark' | 'light';
  /** Clock display preference. Stored times stay canonical 24-hour `HH:MM`. */
  timeFormat?: '12h' | '24h';
  canvasIcalUrl?: string;
  googleToken?: string;
  googleRefreshToken?: string;
  onboardingCompleted?: boolean;
  /** The dashboard tour shown once after onboarding. */
  walkthroughCompleted?: boolean;
  educationLevel?: string;
  /** Picked from src/data/universities.json; only asked of college and grad students. */
  university?: { name: string; country: string };
  birthYear?: number;
  bossState?: unknown; // Bosses feature state blob (synced as-is)
  /** The dashboard's widgets; read through readLayout (lib/dashboardLayout.ts), never trusted as-is. */
  dashboardLayout?: unknown;
  /** The layout was saved since the Daily brief existed: it's only there if the student keeps it. */
  dashboardBrief?: boolean;
  /** The last update card this account saw (lib/updates.ts). */
  updateSeen?: string;
  /** Habits and their check-offs; read through readHabits (lib/habits.ts), never trusted as-is. */
  habits?: unknown;
  /** Course websites re-checked for new dates; read through readSites (lib/courseSites.ts), never trusted as-is. */
  courseSites?: unknown;
}


const DEFAULT_SETTINGS: SomaSettings = {
  studyWindow: { start: '08:00', end: '23:00' },
  chunks: { min: 30 },
  theme: 'light',
  timeFormat: '12h',
};

// Replaced by studyWindow, and settings that never did anything (session
// length, break length, AI verbosity). Dropped on read so a save doesn't
// carry them forward.
const RETIRED_SETTINGS = ['availability', 'schoolHours', 'workHours', 'personalHours', 'schoolHoursEnabled', 'workHoursEnabled', 'personalHoursEnabled', 'studyPrefs', 'aiPrefs', 'routine'];
function withDefaults(raw: Record<string, unknown>): SomaSettings {
  const kept = Object.fromEntries(Object.entries(raw).filter(([k]) => !RETIRED_SETTINGS.includes(k)));
  return { ...DEFAULT_SETTINGS, studyWindow: legacyWindow(raw) ?? DEFAULT_SETTINGS.studyWindow, ...kept } as SomaSettings;
}
/** The widest span of the old per-day personal hours, so nobody's window
 *  silently resets to the default when the old grid goes away. */
function legacyWindow(raw: Record<string, unknown>): SomaSettings['studyWindow'] | undefined {
  if (raw.studyWindow || raw.personalHoursEnabled === false) return undefined;
  const week = (raw.personalHours ?? raw.availability) as Record<string, { start?: string; end?: string }> | undefined;
  const days = Object.values(week ?? {}).filter(d => d?.start && d?.end);
  if (!days.length) return undefined;
  return { start: days.map(d => d.start!).sort()[0], end: days.map(d => d.end!).sort().reverse()[0] };
}

// ── localStorage helpers (Canvas cache, tokens, session state) ────────────

const KEYS = {
  subjects: 'soma_subjects',
  timerSessions: 'soma_sessions',
  assignmentStatus: 'canvas_assignment_status',
  clearedAssignments: 'canvas_cleared_assignments',
  cachedCourses: 'soma_cached_courses',
  cachedAssignments: 'soma_canvas_cache',
  cacheTimestamp: 'soma_canvas_cache_timestamp',
  canvasIcalUrl: 'soma_canvas_ical_url',
  cachedIcalAssignments: 'soma_ical_assignments',
  googleClientId: 'soma_google_client_id',
  googleEvents: 'soma_google_events',
  googleCacheTimestamp: 'soma_google_cache_timestamp',
  localOwner: 'soma_local_owner',
  chatSessions: 'soma_chat_sessions',
  activeSessionId: 'soma_active_session_id',
};

function get<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function set(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

function coursesFromAssignments(assignments: CanvasAssignment[]): CanvasCourse[] {
  const byId = new Map<number, CanvasCourse>();
  for (const assignment of assignments) {
    if (!assignment.courseName) continue;
    byId.set(assignment.courseId, {
      id: assignment.courseId,
      name: assignment.courseName,
      courseCode: assignment.courseName,
    });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeIcalAssignment(a: CanvasAssignment): CanvasAssignment {
  const bracketMatch = a.name.match(/\s+\[([^\]]+)\]\s*$/);
  if (!bracketMatch) return a;

  const courseName = bracketMatch[1].trim();
  const name = a.name.slice(0, bracketMatch.index).trim();
  if (!courseName || !name) return a;

  return {
    ...a,
    name,
    courseName,
  };
}

function normalizeIcalAssignments(assignments: CanvasAssignment[]): CanvasAssignment[] {
  return assignments.map(normalizeIcalAssignment);
}

async function uid(): Promise<string> {
  const { data: { user },error } = await supabase.auth.getUser();
  if(error || !user)throw new Error('auth_required');
  return user.id;
}

// In-memory token cache — populated by loadTokens() at auth time.
// Never written to localStorage; source of truth is Supabase settings.
let _canvasIcalUrl = '';
/** settings.courseSites as of sign-in or this tab's last change; undefined until loaded. */
let _courseSites: unknown = undefined;
let _googleToken = '';
let _googleRefreshToken = '';

// Resolves once loadTokens() has finished (success or failure) at least once.
// Components that read the in-memory token cache synchronously on mount
// (getCanvasIcalUrl, etc.) can race ahead of loadTokens() resolving — this
// lets them re-check after the real value is in, instead of getting stuck
// showing "not connected" for the rest of the session.
let _resolveTokensLoaded: () => void;
const _tokensLoadedPromise = new Promise<void>(resolve => { _resolveTokensLoaded = resolve; });

// Bounds a promise to at most `ms` — if it hangs (no response, not even an
// error) rather than rejecting outright, this still lets callers move on.
// Used so a stalled network call can never block whenTokensLoaded() forever.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      v => { clearTimeout(timer); resolve(v); },
      e => { clearTimeout(timer); reject(e); },
    );
  });
}

// In-memory caches for Supabase-backed data.
// Populated by loadSubjects() / loadTodos() at auth time.
// getSubjects() / getTodos() read from here synchronously;
// setSubjects() / setTodos() update here and diff-sync to Supabase async.
let _subjects: Subject[] = [];
let canvasSubjectSync: Promise<Subject[]> = Promise.resolve([]);
let _todos: Todo[] = [];
/** Canvas-linked tasks the student deleted (Stage 4E D4): kept so nothing recreates them, never shown. */
let _dismissed: Todo[] = [];
/** stage4e_dismissal_migration.sql not run: deleting is deleting, as before. */
const missingDismissed = (e: { code?: string; message?: string }) => e.code === 'PGRST204' || e.code === '42703' || /dismissed_at/.test(e.message ?? '');

function todoFromRow(r: Record<string, unknown>): Todo {
  return {
    id: r.id as string,
    text: r.text as string,
    status: (r.status as Todo['status']) ?? 'nothing',
    subjectId: (r.subject_id as string | null) ?? undefined,
    assignmentId: (r.assignment_id as number | null) ?? undefined,
    date: r.date as string,
    estimatedMinutes: (r.estimated_minutes as number | null) ?? undefined,
    dueDate: (r.due_date as string | null) ?? undefined,
    kind: asTodoKind(r.kind),
    ...(typeof r.chosen_kind === 'string' && (KNOWN_KINDS as readonly string[]).includes(r.chosen_kind) ? { chosenKind: r.chosen_kind } : {}),
    notes: (r.notes as string | null) ?? undefined,
    order: (r.order as number | null) ?? undefined,
    rank: (r.rank as number | null) ?? undefined,
    autoSchedule: (r.auto_schedule as boolean | null) ?? undefined,
    ...detailsFromRow(r),
    ...(typeof r.canvas_host === 'string' ? { canvasHost: r.canvas_host } : {}),
    ...(typeof r.canvas_course_id === 'number' ? { canvasCourseId: r.canvas_course_id } : {}),
    ...((e => e ? { originalEstimate: e } : {})(originalEstimateFromRow(r))),
    ...((x => x ? { remaining: x } : {})(remainingFromRow(r))),
    ...(typeof r.remaining_deferred === 'string' && r.remaining_deferred ? { remainingDeferred: r.remaining_deferred.slice(0, 120) } : {}),
    ...(typeof r.dismissed_at === 'string' && r.dismissed_at ? { dismissedAt: r.dismissed_at } : {}),
  };
}

/** What the student said is left (remaining_effort_migration.sql); anything malformed is ignored, never guessed. */
export function remainingFromRow(r: Record<string, unknown>): Todo['remaining'] | undefined {
  const m = r.remaining_minutes, b = r.remaining_basis_minutes, at = r.remaining_set_at;
  if (typeof m !== 'number' || typeof b !== 'number' || typeof at !== 'string') return undefined;
  if (!Number.isFinite(m) || m < 0 || m > 6000 || !Number.isFinite(b) || b < 0 || Number.isNaN(Date.parse(at))) return undefined;
  return { minutes: Math.round(m), basis: Math.round(b), at };
}
const REMAINING_MIGRATION = 'Run remaining_effort_migration.sql in Supabase to save how much is left.';
const missingRemaining = (e: { code?: string; message?: string }) => e.code === 'PGRST204' || e.code === '42703' || /remaining_/.test(e.message ?? '');
const deferKey = (userId: string) => `soma_remaining_deferred:${userId}`;

// ── Utility ───────────────────────────────────────────────────────────────

export function inferSubjectId(
  text: string,
  subjects: Subject[],
  assignments: CanvasAssignment[],
): string | undefined {
  const lower = text.toLowerCase();
  for (const s of subjects) {
    if (s.name.length > 1 && lower.includes(s.name.toLowerCase())) return s.id;
  }
  for (const a of assignments) {
    if (a.courseName.length > 1 && lower.includes(a.courseName.toLowerCase())) {
      const match = subjectForCourse(subjects, a.courseId, a.courseName);
      if (match) return match.id;
    }
  }
  return undefined;
}

// ── storage object ────────────────────────────────────────────────────────

/** Whether timer_sessions has the pauses column (timer_sessions_pauses_migration.sql). */
let pausesColumn = true;
// estimation_foundations_migration.sql's columns; false once the database says they aren't there yet.
let newColumns = true;

/** The task (and Canvas assignment) a focus session was for: this browser's tasks first, else the database. Never a guess. */
async function sessionLinkFor(session: TimerSession) {
  const local = linkForSession(storage.getTodos(), session.subjectId, session.task, session.todoId);
  if (local.todoId || !session.task) return local;
  const { data, error } = await supabase.from('todos').select('*').eq('subject_id', session.subjectId).eq('text', session.task).limit(2);
  if (error || !data) return {};
  return linkForSession((data as Record<string, unknown>[]).map(todoFromRow), session.subjectId, session.task);
}
const missingPauses = (e: { message?: string; code?: string }) => e.code === '42703' || e.code === 'PGRST204' || /pauses/.test(e.message ?? '');

export const storage = {
  getUserId: uid,
  async assertUser(expectedId:string):Promise<void>{if(await uid()!==expectedId)throw new Error('account_changed');},

  // ── Subjects (Supabase, write-through cache) ─────────────────────────
  getSubjects(): Subject[] {
    return _subjects;
  },

  setSubjects(next: Subject[]): void {
    const prev = _subjects;
    _subjects = next;
    void (async () => {
      try {
        const id = await uid();
        const prevMap = new Map(prev.map(s => [s.id, s]));
        const nextSet = new Set(next.map(s => s.id));
        for (const s of next) {
          const p = prevMap.get(s.id);
          if (!p || p.name !== s.name || p.color !== s.color || p.archived !== s.archived ||
              p.order !== s.order || p.source !== s.source || p.totalTimeToday !== s.totalTimeToday ||
              p.canvasCourseId !== s.canvasCourseId) {
            await supabase.from('subjects').upsert({
              id: s.id,
              user_id: id,
              name: s.name,
              color: s.color as string,
              source: s.source ?? 'manual',
              archived: s.archived ?? false,
              order: s.order ?? null,
              total_time_today: s.totalTimeToday,
              canvas_course_id: s.canvasCourseId ?? null,
              updated_at: new Date().toISOString(),
            });
          }
        }
        for (const s of prev) {
          if (!nextSet.has(s.id)) {
            await supabase.from('subjects').delete().eq('id', s.id).eq('user_id', id);
          }
        }
      } catch (err) {
        console.error('[storage] setSubjects sync failed:', err);
      }
    })();
  },

  async saveSubject(subject: Subject): Promise<void> {
    const userId = await uid();
    const { error } = await supabase.from('subjects').upsert({id:subject.id,user_id:userId,name:subject.name,color:subject.color,source:subject.source ?? 'manual',archived:subject.archived ?? false,order:subject.order ?? null,total_time_today:subject.totalTimeToday,canvas_course_id:subject.canvasCourseId ?? null});
    if(error)throw new Error(error.message);
  },
  async deleteSubject(subjectId: string): Promise<void> {
    const userId = await uid();
    const { data,error }=await supabase.from('subjects').delete().eq('id',subjectId).eq('user_id',userId).select('id');
    if(error)throw new Error(error.message);
    if(!data?.length)throw new Error('Subject not found. Nothing was deleted.');
  },

  async fetchSubjects(): Promise<Subject[]> {
    const id = await uid();
    const { data, error } = await supabase
      .from('subjects')
      .select('*')
      .eq('user_id', id)
      .order('order', { ascending: true, nullsFirst: false });
    if (error) throw new Error(error.message);
    const subjects: Subject[] = (data ?? []).map(r => ({
      id: r.id as string,
      name: r.name as string,
      color: r.color as Subject['color'],
      source: (r.source as 'manual' | 'canvas') ?? 'manual',
      archived: r.archived ?? false,
      order: (r.order as number | null) ?? undefined,
      totalTimeToday: (r.total_time_today as number) ?? 0,
      canvasCourseId: (r.canvas_course_id as number | null) ?? undefined,
    }));
    _subjects = subjects;
    return subjects;
  },

  // All Canvas entry points use the same awaited, insert-only sync. Serialize
  // calls in this tab so a double-click cannot create duplicate courses.
  syncCanvasSubjects(assignments: CanvasAssignment[]): Promise<Subject[]> {
    const sync = async (): Promise<Subject[]> => {
      const existing = await storage.fetchSubjects();
      const subjects = [...existing];
      const colors: Subject['color'][] = [
        '#ef5350', '#42a5f5', '#66bb6a', '#ab47bc',
        '#ffa726', '#26c6da', '#ec407a', '#8d6e63',
      ];
      // A course the student already has (same id, name, or department and
      // number) is linked to the Canvas course instead of made twice. Its
      // name, colour and source stay theirs, so disconnecting Canvas never
      // archives a course they made.
      const linked: Subject[] = [];
      for (const assignment of normalizeIcalAssignments(assignments)) {
        const name = assignment.courseName.trim();
        if (!name) continue;
        const match = subjectForCourse(subjects, assignment.courseId, name);
        if (match) {
          if (!match.canvasCourseId && assignment.courseId) {
            const link = { ...match, canvasCourseId: assignment.courseId };
            subjects[subjects.indexOf(match)] = link;
            linked.push(link);
          }
          continue;
        }
        subjects.push({
          id: crypto.randomUUID(), name,
          color: colors[subjects.length % colors.length],
          totalTimeToday: 0, source: 'canvas', canvasCourseId: assignment.courseId,
        });
      }
      if (linked.length) {
        const userId = await uid();
        for (const s of linked) {
          const { error } = await supabase.from('subjects').update({ canvas_course_id: s.canvasCourseId })
            .eq('id', s.id).eq('user_id', userId);
          if (error) throw new Error(error.message);
        }
        const ids = new Map(linked.map(s => [s.id, s.canvasCourseId]));
        _subjects = _subjects.map(s => ids.has(s.id) ? { ...s, canvasCourseId: ids.get(s.id) } : s);
      }
      const created = subjects.slice(existing.length);
      if (created.length) {
        const userId = await uid();
        const { error } = await supabase.from('subjects').insert(created.map(s => ({
          id: s.id, user_id: userId, name: s.name, color: s.color,
          source: s.source, canvas_course_id: s.canvasCourseId,
          archived: false, total_time_today: 0,
        })));
        if (error) throw new Error(error.message);
        // Preserve edits made to existing subjects while the save was pending.
        _subjects = [..._subjects, ...created];
      }
      if (linked.length || created.length) window.dispatchEvent(new Event('soma_subjects_changed'));
      return _subjects;
    };
    canvasSubjectSync = canvasSubjectSync.catch(() => []).then(sync);
    return canvasSubjectSync;
  },

  async loadSubjects(): Promise<void> {
    try {
      const remote = await storage.fetchSubjects();
      if (remote.length === 0) {
        const local: Subject[] = get(KEYS.subjects, []);
        if (local.length > 0) {
          _subjects = local;
          const id = await uid();
          await supabase.from('subjects').upsert(
            local.map(s => ({
              id: s.id,
              user_id: id,
              name: s.name,
              color: s.color as string,
              source: s.source ?? 'manual',
              archived: s.archived ?? false,
              order: s.order ?? null,
              total_time_today: s.totalTimeToday,
              canvas_course_id: s.canvasCourseId ?? null,
            })),
            { onConflict: 'id' },
          );
          localStorage.removeItem(KEYS.subjects);
        }
      }
    } catch (err) {
      console.error('[storage] loadSubjects failed:', err);
      // Fall back to localStorage if Supabase unavailable
      _subjects = get(KEYS.subjects, []);
    }
  },

  // ── Timer sessions (localStorage) ───────────────────────────────────
  getTimerSessions: (): TimerSession[] => get(KEYS.timerSessions, []),
  setTimerSessions: (v: TimerSession[]) => set(KEYS.timerSessions, v),

  // ── Canvas (localStorage) ────────────────────────────────────────────
  getCanvasIcalUrl: (): string => _canvasIcalUrl,
  /** The saved course websites without a request, so a timer can skip work when there are none. */
  getCachedCourseSites: (): unknown => _courseSites,
  setCachedCourseSites: (v: unknown) => { _courseSites = v; },
  setCanvasIcalUrl: (v: string): void => {
    _canvasIcalUrl = v;
    void (async () => {
      try {
        const s = await storage.getSettings();
        await storage.saveSettings({ ...s, canvasIcalUrl: v });
      } catch (err) { console.error('[storage] ical url persist failed:', err); }
    })();
  },

  // Both reads include what the Canvas extension synced (canvasDeepSync.ts),
  // so every page and the AI see descriptions, points and submissions.
  // The calendar feed is gone: Canvas reaches Soma only through the extension,
  // so a feed cached by an earlier version is ignored.
  getCachedIcalAssignments: () => mergeDeepSync([]),
  setCachedIcalAssignments: (v: import('../types').CanvasAssignment[]) => {
    const normalized = normalizeIcalAssignments(v);
    set(KEYS.cachedIcalAssignments, normalized);
    set(KEYS.cachedAssignments, normalized);
    set(KEYS.cachedCourses, coursesFromAssignments(normalized));
  },

  getAssignmentStatus: (): Record<number, string> => get(KEYS.assignmentStatus, {}),
  setAssignmentStatus: (v: Record<number, string>) => set(KEYS.assignmentStatus, v),

  getClearedAssignments: (): Record<number, boolean> => get(KEYS.clearedAssignments, {}),
  setClearedAssignments: (v: Record<number, boolean>) => set(KEYS.clearedAssignments, v),

  getCachedCourses: (): CanvasCourse[] => get(KEYS.cachedCourses, []),
  setCachedCourses: (v: CanvasCourse[]) => set(KEYS.cachedCourses, v),

  getCachedAssignments: (): CanvasAssignment[] => mergeDeepSync([]),
  setCachedAssignments: (v: CanvasAssignment[]) => set(KEYS.cachedAssignments, normalizeIcalAssignments(v)),

  getCacheTimestamp: (): number | null => get<number | null>(KEYS.cacheTimestamp, null),
  setCacheTimestamp: (v: number) => set(KEYS.cacheTimestamp, v),

  // ── Google Calendar (localStorage) ──────────────────────────────────
  getGoogleToken: (): string => _googleToken,
  getGoogleRefreshToken: (): string => _googleRefreshToken,
  setGoogleToken: (v: string, refreshToken?: string): void => {
    _googleToken = v;
    if (refreshToken) _googleRefreshToken = refreshToken;
    void (async () => {
      try {
        const s = await storage.getSettings();
        await storage.saveSettings({
          ...s,
          googleToken: v,
          ...(refreshToken ? { googleRefreshToken: refreshToken } : {}),
        });
      } catch (err) { console.error('[storage] google token persist failed:', err); }
    })();
  },

  // Call once after auth resolves. Populates the in-memory token/data caches
  // from Supabase and performs one-time migrations away from localStorage.
  async loadTokens(): Promise<void> {
    const fetchWithTimeout = (ms: number) => {
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('loadTokens timeout')), ms)
      );
      return Promise.race([storage.getSettings(), timeout]);
    };

    try {
      // A slow/cold Supabase connection can miss a short timeout; retry once
      // with more headroom before giving up. Silently falling back to "no
      // Canvas connected" here previously made a *working* integration look
      // disconnected in the UI for the rest of the session.
      let s: SomaSettings;
      try {
        s = await fetchWithTimeout(6000);
      } catch {
        s = await fetchWithTimeout(10000);
      }
      _canvasIcalUrl = s.canvasIcalUrl ?? '';
      _courseSites = s.courseSites ?? [];
      _googleToken = s.googleToken ?? '';
      _googleRefreshToken = s.googleRefreshToken ?? '';
      // One-time migration: move plaintext Google token out of localStorage
      const migrateKey = (key: string): string => {
        const raw = localStorage.getItem(key);
        if (!raw) return '';
        localStorage.removeItem(key);
        try { return JSON.parse(raw) as string; } catch { return ''; }
      };
      const lsGoogle = migrateKey('soma_google_token');
      if (lsGoogle && !_googleToken) {
        _googleToken = lsGoogle;
        await storage.saveSettings({ ...s, googleToken: _googleToken });
      }
    } catch (err) {
      console.error('[storage] loadTokens failed after retry:', err);
    }
    // Load subjects before todos (todo migration uses subjects for subjectId inference).
    // whenTokensLoaded() only resolves after this too — a Documents page that
    // read getSubjects() on mount hit the exact same race as the original
    // Canvas bug (subjects genuinely not loaded yet), because this used to
    // resolve before loadSubjects()/loadTodos() ran at all.
    //
    // Neither call had a timeout before this: a stalled network request (not
    // even an error, just no response) left it awaiting forever, which meant
    // _resolveTokensLoaded() below never ran — every page gated on
    // whenTokensLoaded() (Canvas's "Checking your Canvas connection…",
    // Documents, Settings, AI) would hang indefinitely instead of eventually
    // showing *something*. withTimeout guarantees this function always
    // finishes, whether or not the underlying calls ever do.
    await withTimeout(storage.loadSubjects(), 10_000).catch(err => console.error('[storage] loadSubjects:', err));
    await withTimeout(storage.loadTodos(), 10_000).catch(err => console.error('[storage] loadTodos:', err));
    _resolveTokensLoaded();
  },

  // Resolves once the initial loadTokens() pass has finished (success or
  // failure). Components that read getCanvasIcalUrl()/etc. synchronously on
  // mount can use this to re-check after the real value lands, instead of
  // being stuck with whatever was in memory at their own mount time.
  whenTokensLoaded(): Promise<void> {
    return _tokensLoadedPromise;
  },

  getGoogleClientId: (): string => get(KEYS.googleClientId, ''),
  setGoogleClientId: (v: string) => set(KEYS.googleClientId, v),

  getCachedGoogleEvents: (): GoogleCalendarEvent[] => get(KEYS.googleEvents, []),
  setCachedGoogleEvents: (v: GoogleCalendarEvent[]) => set(KEYS.googleEvents, v),

  getGoogleCacheTimestamp: (): number | null => get<number | null>(KEYS.googleCacheTimestamp, null),
  setGoogleCacheTimestamp: (v: number) => set(KEYS.googleCacheTimestamp, v),

  // ── AI chat sessions localStorage — read-only, used for one-time migration to Supabase ──
  getChatSessions: (): ChatSession[] => get(KEYS.chatSessions, []),

  getActiveSessionId: (): string => get(KEYS.activeSessionId, ''),
  setActiveSessionId: (v: string) => set(KEYS.activeSessionId, v),

  // ── AI chat sessions (Supabase) ──────────────────────────────────────
  async fetchChatSessions(): Promise<ChatSession[]> {
    const userId = await uid();
    const { data, error } = await supabase
      .from('chat_sessions')
      .select('id, date, title, messages, created_at, subject_key')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(r => ({
      id: r.id as string,
      date: r.date as string,
      title: r.title as string,
      messages: (r.messages as ChatMessage[]) ?? [],
      createdAt: r.created_at as string,
      subjectKey: (r.subject_key as string | null) ?? undefined,
    }));
  },

  /** One chat by id, or null when it isn't saved yet. */
  async fetchChatSession(id: string): Promise<ChatSession | null> {
    const userId = await uid();
    const { data, error } = await supabase
      .from('chat_sessions')
      .select('id, date, title, messages, created_at, subject_key')
      .eq('id', id)
      .eq('user_id', userId)
      .limit(1);
    if (error) throw new Error(error.message);
    const r = (data ?? []).find(row => row.id === id);
    return r ? {
      id: r.id as string,
      date: r.date as string,
      title: r.title as string,
      messages: (r.messages as ChatMessage[]) ?? [],
      createdAt: r.created_at as string,
      subjectKey: (r.subject_key as string | null) ?? undefined,
    } : null;
  },

  async upsertChatSession(session: ChatSession, expectedUserId?:string): Promise<void> {
    const userId = await uid();
    if(expectedUserId && userId!==expectedUserId)throw new Error('account_changed');
    const payload = {
      id: session.id,
      user_id: userId,
      date: session.date,
      title: session.title,
      messages: session.messages,
      created_at: session.createdAt,
      subject_key: session.subjectKey ?? null,
      updated_at: new Date().toISOString(),
    };
    const {error}=await supabase.from('chat_sessions').upsert(payload);
    if(error)throw new Error(error.message);
  },

  async deleteChatSession(sessionId: string): Promise<void> {
    const userId = await uid();
    await supabase.from('chat_sessions').delete().eq('id', sessionId).eq('user_id', userId);
  },

  async migrateChatSessions(sessions: ChatSession[]): Promise<void> {
    if (sessions.length === 0) return;
    const userId = await uid();
    await supabase.from('chat_sessions').upsert(
      sessions.map(s => ({
        id: s.id,
        user_id: userId,
        date: s.date,
        title: s.title,
        messages: s.messages,
        created_at: s.createdAt,
        subject_key: s.subjectKey ?? null,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'id' },
    );
  },

  // ── Time blocks (localStorage) ───────────────────────────────────────
  getTimeBlocks: (): TimeBlock[] => get(SOMA_BLOCKS_KEY, []),
  setTimeBlocks: (v: TimeBlock[]) => set(SOMA_BLOCKS_KEY, v),

  // ── Todos (Supabase, write-through cache) ────────────────────────────
  getTodos(): Todo[] {
    return _todos;
  },
  /** Canvas-linked tasks the student deleted (Stage 4E D4), as last read. Only for "is this assignment already handled". */
  getDismissedTodos(): Todo[] {
    return _dismissed;
  },

  setTodos(next: Todo[]): void {
    const prev = _todos;
    _todos = next;
    void (async () => {
      try {
        const prevMap = new Map(prev.map(t => [t.id, t]));
        const nextSet = new Set(next.map(t => t.id));
        for (const t of next) {
          const p = prevMap.get(t.id);
          if (!p || p.text !== t.text || p.status !== t.status || p.subjectId !== t.subjectId ||
              p.dueDate !== t.dueDate || p.notes !== t.notes || p.order !== t.order ||
              p.estimatedMinutes !== t.estimatedMinutes || p.date !== t.date ||
              p.rank !== t.rank || p.autoSchedule !== t.autoSchedule ||
              JSON.stringify(detailsToRow(p)) !== JSON.stringify(detailsToRow(t))) {
            await storage.saveTodo(t);
          }
        }
        for (const t of prev) {
          if (!nextSet.has(t.id)) {
            await storage.deleteTodo(t.id);
          }
        }
      } catch (err) {
        console.error('[storage] setTodos sync failed:', err);
      }
    })();
  },

  async fetchAllTodos(): Promise<Todo[]> {
    const id = await uid();
    const todos: Todo[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase.from('todos').select('*').eq('user_id', id)
        .order('id').range(from, from + pageSize - 1);
      if (error) throw error;
      todos.push(...(data ?? []).map(r => todoFromRow(r as Record<string, unknown>)));
      if (!data || data.length < pageSize) break;
    }
    await storage.assertUser(id);
    _todos = todos.filter(t => !t.dismissedAt);
    _dismissed = todos.filter(t => !!t.dismissedAt);
    return _todos;
  },

  async loadTodos(): Promise<void> {
    try {
      const remote = await storage.fetchAllTodos();
      if (remote.length === 0) {
        const local: Todo[] = get(SOMA_TODOS_KEY, []);
        if (local.length > 0) {
          // Apply legacy migration (done boolean → status, infer subjectId)
          const assignments = storage.getCachedAssignments();
          const migrated = local.map(t => {
            const legacyDone = (t as unknown as { done?: boolean }).done;
            const status: Todo['status'] = t.status ?? (legacyDone ? 'done' : 'nothing');
            const subjectId = t.subjectId ?? inferSubjectId(t.text, _subjects, assignments);
            return { ...t, status, subjectId };
          });
          _todos = migrated;
          await Promise.all(migrated.map(t => storage.saveTodo(t)));
          localStorage.removeItem(SOMA_TODOS_KEY);
        }
      }
    } catch (err) {
      console.error('[storage] loadTodos failed:', err);
      _todos = get(SOMA_TODOS_KEY, []);
    }
  },

  // ── Settings sync (localStorage) ─────────────────────────────────────
  getSomaSettings(): SomaSettings {
    const rawStr = localStorage.getItem(SOMA_SETTINGS_KEY);
    if (!rawStr) return DEFAULT_SETTINGS;
    try {
      const raw = JSON.parse(rawStr) as Record<string, unknown>;
      return withDefaults(raw);
    } catch {
      return DEFAULT_SETTINGS;
    }
  },
  setSomaSettings: (v: SomaSettings) => set(SOMA_SETTINGS_KEY, v),

  // ── Todos (Supabase) ─────────────────────────────────────────────────
  async fetchTodos(date: string): Promise<Todo[]> {
    const id = await uid();
    const { data } = await supabase
      .from('todos')
      .select('*')
      .eq('user_id', id)
      .eq('date', date);
    return (data ?? []).map(r => todoFromRow(r as Record<string, unknown>));
  },

  async saveTodo(todo: Todo): Promise<void> {
    const id = await uid();
    // A Canvas assignment's site and course: as set (the extension knows its page), else from the synced snapshots when only one site has it.
    const origin = todo.canvasHost ? { host: todo.canvasHost, courseId: todo.canvasCourseId } : todo.assignmentId ? canvasOriginOf(todo.assignmentId) : undefined;
    const row = {
      id: todo.id,
      user_id: id,
      text: todo.text,
      subject_id: todo.subjectId ?? null,
      assignment_id: todo.assignmentId ?? null,
      estimated_minutes: todo.estimatedMinutes ?? null,
      status: todo.status,
      date: todo.date,
      due_date: todo.dueDate ?? null,
      kind: todo.kind ?? null,
      notes: todo.notes ?? null,
      order: todo.order ?? null,
      // Sent only when set, so saving a task still works before
      // task_scheduler_migration.sql has run.
      ...(todo.rank !== undefined ? { rank: todo.rank } : {}),
      ...(todo.autoSchedule !== undefined ? { auto_schedule: todo.autoSchedule } : {}),
      ...detailsToRow(todo),
      // Only when picked, so saving works before kind_choice_migration.sql.
      ...(todo.chosenKind !== undefined ? { chosen_kind: todo.chosenKind } : {}),
      // Only when known, so saving works before estimation_foundations_migration.sql.
      ...(origin && newColumns ? { canvas_host: origin.host, ...(origin.courseId ? { canvas_course_id: origin.courseId } : {}) } : {}),
    };
    let { error } = await supabase.from('todos').upsert(row);
    if (error && missingNewColumns(error) && 'canvas_host' in row) {
      newColumns = false;
      const { canvas_host: _h, canvas_course_id: _c, ...rest } = row as Record<string, unknown>;
      void _h; void _c;
      ({ error } = await supabase.from('todos').upsert(rest));
    }
    if (error && /chosen_kind/.test(error.message)) throw new Error('Run kind_choice_migration.sql in Supabase to save the kind of work.');
    if (error && /priority/.test(error.message)) throw new Error('Run task_priority_migration.sql in Supabase to change a priority.');
    if (error && DETAILS_MISSING.test(error.message)) throw new Error(DETAILS_MESSAGE);
    if (error) throw new Error(/rank|auto_schedule/.test(error.message) ? 'Run task_scheduler_migration.sql in Supabase to save task priority and scheduling.' : error.message);
  },

  /**
   * Delete a task. One linked to a Canvas assignment is dismissed instead
   * (Stage 4E D4): the row stays with dismissed_at set, so adoption and sync
   * on any device see the assignment is handled and don't add it back. Its
   * status, estimates and Focus time are kept; its sittings not yet done
   * come off the plan. `hard` deletes the row whatever it is (Soma's own
   * Canvas done record being unmarked). Before stage4e_dismissal_migration.sql,
   * every task is deleted, as before.
   */
  async deleteTodo(todoId: string, opts: { hard?: boolean } = {}): Promise<void> {
    const id = await uid();
    // Only a task known to be linked is tried (the row decides again, in the same statement).
    if (!opts.hard && [..._todos, ..._dismissed].find(x => x.id === todoId)?.assignmentId != null) {
      const at = new Date().toISOString();
      // Decided by the row itself, in one statement: only a linked task is kept.
      const { data: kept, error: keepError } = await supabase.from('todos').update({ dismissed_at: at })
        .eq('id', todoId).eq('user_id', id).not('assignment_id', 'is', null).select('id');
      if (keepError && !missingDismissed(keepError)) throw new Error('Could not delete the task. Please retry.');
      if (!keepError && kept?.length) {
        const { error: planError } = await supabase.from('todo_sessions').delete().eq('todo_id', todoId).eq('user_id', id).is('done_at', null);
        if (planError) console.error('[storage] dismissed task sittings:', planError.message);
        const t = _todos.find(x => x.id === todoId);
        _todos = _todos.filter(x => x.id !== todoId);
        if (t) _dismissed = [..._dismissed.filter(x => x.id !== todoId), { ...t, dismissedAt: at }];
        return;
      }
    }
    const {data,error}=await supabase.from('todos').delete().eq('id', todoId).eq('user_id', id).select('id');
    if(error)throw new Error(error.message);
    if(!data?.length)throw new Error('Task not found. Nothing was deleted.');
  },

  /** Bring back a dismissed task (Stage 4E D4): the student added the assignment again. */
  async restoreTodo(todoId: string): Promise<void> {
    const id = await uid();
    const { data, error } = await supabase.from('todos').update({ dismissed_at: null }).eq('id', todoId).eq('user_id', id).select('*');
    if (error) throw new Error('Could not bring the task back. Please retry.');
    const row = data?.[0] as Record<string, unknown> | undefined;
    if (!row) return;
    _dismissed = _dismissed.filter(x => x.id !== todoId);
    _todos = [..._todos.filter(x => x.id !== todoId), todoFromRow(row)];
  },

  async saveTodoSession(session: { id?: string; todoId: string; date: string; startTime?: string; endTime?: string }): Promise<string> {
    const userId = await uid();
    const id = session.id ?? crypto.randomUUID();
    // Convert to real UTC — JS parses no-timezone strings as local, .toISOString() gives UTC
    const toUtc = (iso: string) => new Date(iso).toISOString();
    const startUtc = session.startTime ? toUtc(session.startTime) : null;
    const endUtc   = session.endTime   ? toUtc(session.endTime)   : null;
    const sessionData = {
      id,
      todo_id: session.todoId,
      user_id: userId,
      date: session.date,
      start_time: startUtc,
      end_time: endUtc,
    };
    const { error } = await supabase.from('todo_sessions').upsert(sessionData, { onConflict: 'todo_id,date,start_time' });
    if (error) {
      console.error('[sessions] save error:', error);
      throw error;
    }
    return id;
  },

  async deleteTodoSession(id: string): Promise<void> {
    const userId = await uid();
    const {data,error}=await supabase.from('todo_sessions').delete().eq('id', id).eq('user_id', userId).select('id');
    if(error)throw new Error(error.message);
    if(!data?.length)throw new Error('Session not found. Nothing was deleted.');
  },

  async updateTodoSession(id: string, updates: { startTime?: string; endTime?: string }): Promise<void> {
    const userId = await uid();
    const toUtc = (iso: string) => new Date(iso).toISOString();
    const patch: Record<string, unknown> = {};
    if (updates.startTime !== undefined) {
      patch.start_time = updates.startTime ? toUtc(updates.startTime) : null;
      if(updates.startTime){const d=new Date(updates.startTime);patch.date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
    }
    if (updates.endTime !== undefined) patch.end_time = updates.endTime ? toUtc(updates.endTime) : null;
    if (Object.keys(patch).length === 0) return;
    const {data,error}=await supabase.from('todo_sessions').update(patch).eq('id', id).eq('user_id', userId).select('id');
    if(error)throw new Error(error.message);
    if(!data?.length)throw new Error('Session not found. Nothing was updated.');
  },

  async fetchTodoSessionById(id:string):Promise<TodoSession> {
    const userId=await uid();
    const {data,error}=await supabase.from('todo_sessions').select('id,todo_id,date,start_time,end_time').eq('id',id).eq('user_id',userId).single();
    if(error || !data)throw new Error('Session not found or could not be loaded.');
    return {id:data.id,todoId:data.todo_id,date:data.date,startTime:data.start_time ? ensureUtcSuffix(data.start_time) : undefined,endTime:data.end_time ? ensureUtcSuffix(data.end_time) : undefined};
  },

  async fetchTodoSessions(date: string): Promise<TodoSession[]> {
    const userId = await uid();
    const { data, error } = await supabase
      .from('todo_sessions')
      .select('id, todo_id, date, start_time, end_time, todos(text, subject_id)')
      .eq('user_id', userId)
      .eq('date', date);
    if(error)throw new Error(error.message);
    return (data ?? []).map((r: Record<string, unknown>) => ({
      id: r.id as string,
      todoId: r.todo_id as string,
      date: r.date as string,
      startTime: typeof r.start_time === 'string' ? ensureUtcSuffix(r.start_time) : undefined,
      endTime: typeof r.end_time === 'string' ? ensureUtcSuffix(r.end_time) : undefined,
      todoText: (r.todos as Record<string, unknown> | null)?.text as string | undefined,
      subjectId: (r.todos as Record<string, unknown> | null)?.subject_id as string | undefined,
    }));
  },

  /** Every scheduled block of the plan (the dashboard's blocks), for the calendar. */
  async fetchPlannedSessions(): Promise<TodoSession[]> {
    const userId = await uid();
    const out: TodoSession[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from('todo_sessions').select('id, todo_id, date, start_time, end_time').eq('user_id', userId).order('id').range(offset, offset + 999);
      if (error) throw new Error(error.message);
      for (const r of (data ?? []) as Record<string, unknown>[]) {
        if (typeof r.start_time !== 'string' || typeof r.end_time !== 'string') continue;
        out.push({ id: String(r.id), todoId: String(r.todo_id), date: String(r.date), startTime: ensureUtcSuffix(r.start_time), endTime: ensureUtcSuffix(r.end_time) });
      }
      if (!data || data.length < 1000) return out;
    }
  },

  async fetchTodoSessionsByTodoId(todoId: string): Promise<TodoSession[]> {
    const userId = await uid();
    const { data, error } = await supabase
      .from('todo_sessions')
      .select('id, todo_id, date, start_time, end_time, todos(text, subject_id)')
      .eq('user_id', userId)
      .eq('todo_id', todoId)
      .order('start_time', { ascending: true });
    if(error)throw new Error(error.message);
    return (data ?? []).map((r: Record<string, unknown>) => ({
      id: r.id as string,
      todoId: r.todo_id as string,
      date: r.date as string,
      startTime: typeof r.start_time === 'string' ? ensureUtcSuffix(r.start_time) : undefined,
      endTime: typeof r.end_time === 'string' ? ensureUtcSuffix(r.end_time) : undefined,
      todoText: (r.todos as Record<string, unknown> | null)?.text as string | undefined,
      subjectId: (r.todos as Record<string, unknown> | null)?.subject_id as string | undefined,
    }));
  },

  async deleteAllTodoSessions(todoId: string): Promise<void> {
    const userId = await uid();
    await supabase.from('todo_sessions').delete().eq('todo_id', todoId).eq('user_id', userId);
  },

  async fetchIncompleteTodos(): Promise<Todo[]> {
    const id = await uid();
    const { data, error } = await supabase
      .from('todos')
      .select('*')
      .eq('user_id', id)
      .neq('status', 'done');
    if(error)throw new Error(error.message);
    return (data ?? []).map(r => todoFromRow(r as Record<string, unknown>));
  },

  // ── Active timer (Supabase) ──────────────────────────────────────────
  async getActiveTimer(): Promise<{
    subject_id: string;
    subject_name: string | null;
    task_text: string | null;
    session_start_time: string;
    start_time: string;
    accumulated_seconds: number;
    is_paused: boolean;
  } | null> {
    const id = await uid();
    const { data } = await supabase
      .from('active_timer')
      .select('subject_id, subject_name, task_text, session_start_time, start_time, accumulated_seconds, is_paused')
      .eq('user_id', id)
      .maybeSingle();
    return data ?? null;
  },

  async upsertActiveTimer(row: {
    subject_id: string;
    subject_name: string | null;
    task_text: string | null;
    session_start_time: string;
    start_time: string;
    accumulated_seconds: number;
    is_paused: boolean;
  }): Promise<void> {
    const id = await uid();
    const { error } = await supabase.from('active_timer').upsert({
      user_id: id,
      ...row,
      session_start_time: new Date(row.session_start_time).toISOString(),
      start_time: new Date(row.start_time).toISOString(),
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
  },

  async deleteActiveTimer(): Promise<void> {
    const id = await uid();
    const { error } = await supabase.from('active_timer').delete().eq('user_id', id);
    if (error) throw new Error(error.message);
  },

  // ── Timer sessions (Supabase) ────────────────────────────────────────
  async deleteTimerSession(sessionId: string): Promise<void> {
    const id = await uid();
    const { error } = await supabase.from('timer_sessions').delete().eq('id', sessionId).eq('user_id', id);
    if (error) throw new Error(error.message);
    window.dispatchEvent(new Event('soma_insights_changed'));
  },

  /**
   * Correct a recorded session. Start, end and duration are written together
   * because everything downstream reads a different one of them: Insights
   * totals the duration, the Calendar draws the span, and the AI is told when
   * the work happened. Writing the duration alone, as this used to, left a
   * session that claimed 90 minutes while still ending three hours after it
   * started.
   */
  async updateTimerSession(
    sessionId: string,
    patch: { startTime: string; endTime: string; durationSeconds: number },
  ): Promise<void> {
    const id = await uid();
    const start = new Date(patch.startTime), end = new Date(patch.endTime);
    if (Number.isNaN(+start) || Number.isNaN(+end)) throw new Error('That is not a valid time.');
    if (+end <= +start) throw new Error('End time must be later than start time.');
    const seconds = Math.max(0, Math.round(patch.durationSeconds));
    if (seconds > 24 * 60 * 60) throw new Error('A session cannot be longer than a day.');
    const { error } = await supabase
      .from('timer_sessions')
      .update({
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        duration_seconds: seconds,
        date: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`,
      })
      .eq('id', sessionId)
      .eq('user_id', id);
    if (error) throw new Error(error.message);
    window.dispatchEvent(new Event('soma_insights_changed'));
  },

  async deleteTimerSessionsByTask(taskText: string, subjectId: string): Promise<void> {
    const id = await uid();
    const { error } = await supabase
      .from('timer_sessions')
      .delete()
      .eq('user_id', id)
      .eq('task_text', taskText)
      .eq('subject_id', subjectId);
    if (error) throw new Error(error.message);
    window.dispatchEvent(new Event('soma_insights_changed'));
  },

  async deleteTimerSessionsBySubject(subjectId: string): Promise<void> {
    const id = await uid();
    const { error } = await supabase
      .from('timer_sessions')
      .delete()
      .eq('user_id', id)
      .eq('subject_id', subjectId);
    if (error) throw new Error(error.message);
    window.dispatchEvent(new Event('soma_insights_changed'));
  },

  /**
   * Every recorded study session, for surfaces that draw actual study time
   * rather than the plan (the Calendar). This is the synced source of truth:
   * `soma_blocks` in localStorage holds only this device's copy, so a session
   * added by hand, corrected, or deleted would not be reflected there.
   */
  async fetchTimerSessions(): Promise<TimerSession[]> {
    const id = await uid();
    const rows: TimerSession[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const page = (columns: string) => supabase
        .from('timer_sessions')
        .select(columns)
        .eq('user_id', id)
        .order('id')
        .range(from, from + pageSize - 1);
      let { data, error } = await page(pausesColumn ? 'id,subject_id,task_text,start_time,end_time,duration_seconds,pauses' : 'id,subject_id,task_text,start_time,end_time,duration_seconds');
      // Before timer_sessions_pauses_migration.sql runs there is no pauses column.
      if (error && pausesColumn && missingPauses(error)) { pausesColumn = false; ({ data, error } = await page('id,subject_id,task_text,start_time,end_time,duration_seconds')); }
      if (error) throw new Error(error.message);
      for (const r of data ?? []) {
        const row = r as unknown as Record<string, unknown>;
        if (!row.start_time) continue;
        rows.push({
          id: String(row.id),
          subjectId: String(row.subject_id ?? ''),
          task: String(row.task_text ?? ''),
          startTime: ensureUtcSuffix(String(row.start_time)),
          endTime: row.end_time ? ensureUtcSuffix(String(row.end_time)) : '',
          durationSeconds: Number(row.duration_seconds ?? 0),
          ...(Array.isArray(row.pauses) ? { pauses: row.pauses as [number, number][] } : {}),
        });
      }
      if (!data || data.length < pageSize) break;
    }
    return rows;
  },

  /**
   * The estimate first made for a task, written once: a task that already has
   * one keeps it (estimationRecords.ts). estimated_minutes stays the live
   * planning length. Returns whether it was written. Before
   * estimation_foundations_migration.sql there is nowhere to keep it: false.
   */
  async recordOriginalEstimate(todoId: string, estimate: OriginalEstimate): Promise<boolean> {
    if (!validOriginalEstimate(estimate) || !newColumns) return false;
    const id = await uid();
    const { data, error } = await supabase.from('todos').update(originalEstimateColumns(estimate))
      .eq('id', todoId).eq('user_id', id).is('original_estimate_planning_minutes', null).select('id');
    if (error && missingNewColumns(error)) { newColumns = false; return false; }
    if (error) throw new Error(error.message);
    return !!data?.length;
  },

  /**
   * The student said how much is left on a task (Stage 4C). Kept apart from
   * the original estimate and from estimated_minutes; `basis` is the task's
   * progress at that moment so only later work counts against it. A later
   * answer wins: an older one (another device, a retry) is refused, and a
   * task already done keeps done. Returns whether it was written.
   */
  async setRemaining(todoId: string, minutes: number, basis: number, at = new Date()): Promise<boolean> {
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 6000 || !Number.isFinite(basis) || basis < 0) throw new Error('That amount can’t be saved.');
    const id = await uid();
    const iso = at.toISOString();
    const { data, error } = await supabase.from('todos')
      .update({ remaining_minutes: Math.round(minutes), remaining_basis_minutes: Math.round(basis), remaining_set_at: iso, remaining_deferred: null })
      .eq('id', todoId).eq('user_id', id).neq('status', 'done')
      .or(`remaining_set_at.is.null,remaining_set_at.lt.${iso}`).select('id');
    if (error && missingRemaining(error)) throw new Error(REMAINING_MIGRATION);
    if (error) throw new Error('Could not save how much is left. Please retry.');
    if (data?.length) _todos = _todos.map(t => t.id === todoId ? { ...t, remaining: { minutes: Math.round(minutes), basis: Math.round(basis), at: iso }, remainingDeferred: undefined } : t);
    return !!data?.length;
  },

  /**
   * "Later" to the how-much-is-left question: remembered by its revision so
   * no device asks it again until something changes. Changes nothing else.
   * Before the migration: this device only.
   */
  async deferRemaining(todoId: string, revision: string): Promise<void> {
    const key = revision.slice(0, 120);
    const id = await uid();
    const local = () => { try { const all = JSON.parse(localStorage.getItem(deferKey(id)) ?? '{}') as Record<string, string>; all[todoId] = key; localStorage.setItem(deferKey(id), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200)))); } catch { /* asked again next time */ } };
    local();
    const { error } = await supabase.from('todos').update({ remaining_deferred: key }).eq('id', todoId).eq('user_id', id);
    if (error && !missingRemaining(error)) throw new Error('Could not save that. Please retry.');
    _todos = _todos.map(t => t.id === todoId ? { ...t, remainingDeferred: key } : t);
  },
  /** Revisions deferred on this device (before the migration, or until the server copy loads). */
  deferredHere(userId: string): Record<string, string> {
    try { const v = JSON.parse(localStorage.getItem(deferKey(userId)) ?? '{}'); return v && typeof v === 'object' ? v as Record<string, string> : {}; } catch { return {}; }
  },

  async saveTimerSession(session: TimerSession, subjectName: string): Promise<void> {
    const id = await uid();
    const row = {
      id: session.id,
      user_id: id,
      subject_id: session.subjectId,
      subject_name: subjectName,
      task_text: session.task || null,
      start_time: new Date(session.startTime).toISOString(),
      end_time: new Date(session.endTime).toISOString(),
      duration_seconds: session.durationSeconds,
      date: (() => { const d = new Date(session.startTime); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })(),
      // Which task and Canvas assignment (estimationRecords.ts). Older rows have none.
      ...(newColumns ? sessionLinkColumns(await sessionLinkFor(session)) : {}),
    };
    // Pauses are extra: a session is never lost because the column isn't there yet.
    const withPauses = pausesColumn && session.pauses?.length ? { ...row, pauses: session.pauses } : row;
    let { error } = await supabase.from('timer_sessions').upsert(withPauses);
    if (error && withPauses !== row && missingPauses(error)) { pausesColumn = false; ({ error } = await supabase.from('timer_sessions').upsert(row)); }
    if (error && missingNewColumns(error)) {
      newColumns = false;
      const { todo_id: _t, canvas_host: _h, canvas_course_id: _c, canvas_assignment_id: _a, ...bare } = row as Record<string, unknown>;
      void _t; void _h; void _c; void _a;
      ({ error } = await supabase.from('timer_sessions').upsert(pausesColumn && session.pauses?.length ? { ...bare, pauses: session.pauses } : bare));
    }
    if (error) throw new Error(error.message);
    window.dispatchEvent(new Event('soma_insights_changed'));
  },

  // ── Elapsed time (Supabase) ──────────────────────────────────────────
  async getElapsed(date: string): Promise<Record<string, number>> {
    const id = await uid();
    const { data } = await supabase
      .from('elapsed_time')
      .select('subject_id, minutes')
      .eq('user_id', id)
      .eq('date', date);
    return Object.fromEntries((data ?? []).map(r => [r.subject_id, r.minutes]));
  },

  async saveElapsed(date: string, subjectId: string, minutes: number): Promise<void> {
    const id = await uid();
    await supabase.from('elapsed_time').upsert(
      { user_id: id, date, subject_id: subjectId, minutes },
      { onConflict: 'user_id,date,subject_id' },
    );
  },

  // ── Settings (Supabase) ──────────────────────────────────────────────
  async getSettings(): Promise<SomaSettings> {
    const id = await uid();
    const { data } = await supabase
      .from('settings')
      .select('data')
      .eq('user_id', id)
      .single();
    if (!data?.data) return DEFAULT_SETTINGS;
    return withDefaults(data.data as Record<string, unknown>);
  },

  /**
   * Merged into what's stored, never a replacement. Settings → Save sent only
   * this browser's copy, and that wiped the Canvas feed link and everything
   * else kept only on the server. A failed read refuses to write, since
   * guessing would overwrite real settings with defaults.
   */
  async saveSettings(settings: Partial<SomaSettings>): Promise<void> {
    const id = await uid();
    const { data: row, error: readError } = await supabase.from('settings').select('data').eq('user_id', id).maybeSingle();
    if (readError) throw new Error(readError.message);
    const stored = (row?.data ?? {}) as Record<string, unknown>;
    const { error } = await supabase.from('settings').upsert({ user_id: id, data: { ...stored, ...settings } });
    if (error) throw new Error(error.message);
  },

  /**
   * Canvas and Google caches in this browser belong to whoever was signed in
   * when they were written. Another account signing in here starts without
   * them; its own copies come back from the server. Before this, a new
   * account opened already showing the last account's courses and deadlines.
   * A browser with no owner recorded yet (from before 2026-10-30) keeps its
   * cache for whoever signs in first.
   */
  claimLocalCache(userId: string): void {
    try {
      const owner = localStorage.getItem(KEYS.localOwner);
      if (owner === userId) return;
      if (!owner) { localStorage.setItem(KEYS.localOwner, userId); return; }
      localStorage.removeItem(KEYS.cachedAssignments);
      localStorage.removeItem(KEYS.cachedIcalAssignments);
      localStorage.removeItem(KEYS.cachedCourses);
      localStorage.removeItem(KEYS.cacheTimestamp);
      localStorage.removeItem(KEYS.googleEvents);
      localStorage.removeItem(KEYS.googleCacheTimestamp);
      clearLocalSnapshots();
      // Older features' copies, which carried no account (2026-12-03).
      for (const k of ['soma_brief_text', 'soma_brief_date', KEYS.timerSessions, SOMA_BLOCKS_KEY, KEYS.assignmentStatus, KEYS.clearedAssignments, 'soma_subjects', 'soma_todos', 'soma_chat_sessions', 'soma_chat_history', 'soma_google_token', 'soma_canvas_ical_url', 'soma_active_session_id', 'soma_ob_canvas']) localStorage.removeItem(k);
      for (const k of Object.keys(localStorage)) if (k.startsWith('soma_elapsed_')) localStorage.removeItem(k);
      _subjects = []; _todos = []; _dismissed = [];
      _canvasIcalUrl = ''; _courseSites = undefined; _googleToken = ''; _googleRefreshToken = '';
      // This browser's settings copy belongs to the last account too: its
      // habits, dashboard layout, study hours and profile. Until 2026-11-17 it
      // stayed, so the next account saw the last one's habits (and Soma did),
      // and checking one saved the whole list into the new account. Only how
      // the screen looks stays; the rest comes back from the new account's
      // own settings.
      const { theme, timeFormat } = storage.getSomaSettings();
      localStorage.setItem(SOMA_SETTINGS_KEY, JSON.stringify({ theme, timeFormat }));
      localStorage.setItem(KEYS.localOwner, userId);
    } catch { /* storage blocked: nothing cached to leak */ }
  },

  // ── Clear all local browser data ────────────────────────────────────
  clearLocalData(): void {
    // Canvas cache
    localStorage.removeItem(KEYS.cachedAssignments);
    localStorage.removeItem(KEYS.cachedIcalAssignments);
    localStorage.removeItem(KEYS.cachedCourses);
    localStorage.removeItem(KEYS.cacheTimestamp);
    localStorage.removeItem(KEYS.canvasIcalUrl);
    localStorage.removeItem(KEYS.assignmentStatus);
    localStorage.removeItem(KEYS.clearedAssignments);
    clearLocalSnapshots();
    clearCachedGradeBooks();
    // Remove Canvas-sourced subjects — write-through syncs deletion to Supabase
    const manualOnly = _subjects.filter(s => s.source !== 'canvas');
    storage.setSubjects(manualOnly);
    // Google
    localStorage.removeItem(KEYS.googleEvents);
    localStorage.removeItem(KEYS.googleCacheTimestamp);
    localStorage.removeItem(KEYS.googleClientId);
    // Bosses progress
    localStorage.removeItem('soma_boss_state');
    localStorage.removeItem('soma_boss_progress'); // legacy key
    // Study plan cache
    localStorage.removeItem('soma_canvas_study_plan_preview');
    // App preferences / theme
    localStorage.removeItem(SOMA_SETTINGS_KEY);
    // In-memory token cache
    _canvasIcalUrl = '';
    _courseSites = undefined;
    _googleToken = '';
  },

  async cleanupTestBlocks(taskName: string): Promise<void> {
    const allBlocks = storage.getTimeBlocks();
    const toDelete = allBlocks.filter(b => b.task === taskName && b.timerSessionId);
    if (toDelete.length === 0) return;
    storage.setTimeBlocks(allBlocks.filter(b => !(b.task === taskName && b.timerSessionId)));
  },

};
