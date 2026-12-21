import { test, expect, type Page } from '@playwright/test';
import { linksTo, assignmentRefKey } from '../src/lib/assignmentIdentity';
import { completionIdFor, dismissedInSoma, doneInSoma, recordCanvasDone } from '../src/lib/canvasCompletion';
import { mergeDeepSync, SNAPSHOT_VERSION, type CanvasSnapshot } from '../src/lib/canvasDeepSync';
import { forecastFrom, type ForecastSource, type CanvasSource } from '../src/lib/forecast';
import type { CanvasAssignment, Todo } from '../src/types';

/**
 * Stage 4E Phase A (2026-12-06): account state the website, the extension,
 * the scheduler and the forecast share. D3: Canvas work marked done in Soma is
 * a decision on the account. H2: an assignment is its Canvas site and id.
 */

test.use({ timezoneId: 'America/Los_Angeles' });

const A = 'school.instructure.com', B = 'other.instructure.com';
const work = (id: number, more: Partial<CanvasAssignment> = {}): CanvasAssignment => ({ id, name: `Homework ${id}`, courseId: 61, courseName: 'COMPSCI 61A', dueAt: '2026-12-09T07:59:00.000Z', htmlUrl: '', status: 'not_started', ...more });

test('H2: a task is linked to an assignment by site and id; a task with no site still counts (never a second copy)', () => {
  expect(linksTo({ assignmentId: 7, canvasHost: A }, { id: 7, host: A })).toBe(true);
  expect(linksTo({ assignmentId: 7, canvasHost: 'SCHOOL.instructure.com' }, { id: 7, host: A })).toBe(true);
  expect(linksTo({ assignmentId: 7, canvasHost: B }, { id: 7, host: A })).toBe(false);
  expect(linksTo({ assignmentId: 7 }, { id: 7, host: A })).toBe(true);           // legacy row: no site
  expect(linksTo({ assignmentId: 7, canvasHost: A }, { id: 7 })).toBe(true);     // feed item: no site
  expect(linksTo({ assignmentId: 8, canvasHost: A }, { id: 7, host: A })).toBe(false);
  expect(linksTo({}, { id: 7, host: A })).toBe(false);
  expect(assignmentRefKey({ id: 7, host: 'School.Instructure.com' })).toBe(`${A}|7`);
});

test('H2: two Canvas sites with the same assignment id stay two assignments, each with its site', () => {
  const snap = (host: string, name: string): CanvasSnapshot => ({ kind: 'canvas', host, syncedAt: '2026-12-07T16:00:00Z', courses: [{ id: 61, name: 'CS' }], groups: [], assignments: [{ id: 7, courseId: 61, name, dueAt: '2026-12-09T07:59:00.000Z', htmlUrl: '', submittedAt: null }] } as unknown as CanvasSnapshot);
  const now = new Date('2026-12-07T17:00:00Z');
  const both = mergeDeepSync([], { [A]: snap(A, 'Lab A'), [B]: snap(B, 'Lab B') }, now);
  expect(both.map(a => [a.host, a.id, a.name]).sort()).toEqual([[B, 7, 'Lab B'], [A, 7, 'Lab A']].sort());
  // A calendar-feed item (no site) is enriched only when one site has its id; with two, the sites' own entries stand for it.
  const feed = [work(7, { name: 'Feed copy' })];
  expect(mergeDeepSync(feed, { [A]: snap(A, 'Lab A') }, now).map(a => [a.host, a.name])).toEqual([[A, 'Feed copy']]);
  expect(mergeDeepSync(feed, { [A]: snap(A, 'Lab A'), [B]: snap(B, 'Lab B') }, now)).toHaveLength(2);
});

test('D3: done in Soma = handed in, marked here, or its linked task is done (any device)', () => {
  const a = work(7, { host: A });
  expect(doneInSoma(a, [])).toBe(false);
  expect(doneInSoma({ ...a, submittedAt: '2026-12-07T00:00:00Z' }, [])).toBe(true);
  expect(doneInSoma(a, [], { 7: 'done' })).toBe(true);
  expect(doneInSoma(a, [{ assignmentId: 7, canvasHost: A, status: 'done' }])).toBe(true);
  expect(doneInSoma(a, [{ assignmentId: 7, canvasHost: B, status: 'done' }])).toBe(false);   // another school's assignment 7
  expect(doneInSoma(a, [{ assignmentId: 7, canvasHost: A, status: 'nothing' }])).toBe(false);
});

test('D3: marking done with no task saves one done record per assignment, with no length, estimate or Focus; unmarking removes only that record', async () => {
  const saved: Todo[] = [], deleted: string[] = [];
  const store = { saveTodo: async (t: Todo) => { const i = saved.findIndex(x => x.id === t.id); if (i >= 0) saved[i] = t; else saved.push(t); }, deleteTodo: async (id: string) => { deleted.push(id); } };
  const a = work(7, { host: A });
  // Two devices at once: the same id, so one row.
  const [r1, r2] = await Promise.all([recordCanvasDone(store, 'u1', a, 'cs', true, [], '2026-12-07'), recordCanvasDone(store, 'u1', a, 'cs', true, [], '2026-12-07')]);
  expect([r1, r2]).toEqual(['created', 'created']);
  expect(saved).toHaveLength(1);
  const rec = saved[0];
  expect(rec).toMatchObject({ status: 'done', assignmentId: 7, canvasHost: A, canvasCourseId: 61, subjectId: 'cs', autoSchedule: false });
  expect(rec.id).toBe(await completionIdFor('u1', a));
  for (const k of ['estimatedMinutes', 'originalEstimate', 'steps', 'remaining'] as const) expect(rec[k]).toBeUndefined();
  // Per account and per site.
  expect(await completionIdFor('u2', a)).not.toBe(rec.id);
  expect(await completionIdFor('u1', { ...a, host: B })).not.toBe(rec.id);
  // A task the student has is theirs to check off (the caller's path): no record.
  expect(await recordCanvasDone(store, 'u1', work(8, { host: A }), 'cs', true, [{ id: 'mine', text: 'HW 8', status: 'nothing', date: '', assignmentId: 8, canvasHost: A }], '2026-12-07')).toBe('linked');
  expect(saved).toHaveLength(1);
  // Unmarked: Soma's record goes; a student's own task is never deleted here.
  expect(await recordCanvasDone(store, 'u1', a, 'cs', false, [rec], '2026-12-07')).toBe('removed');
  expect(deleted).toEqual([rec.id]);
  expect(await recordCanvasDone(store, 'u1', work(8, { host: A }), 'cs', false, [{ id: 'mine', text: 'HW 8', status: 'done', date: '', assignmentId: 8, canvasHost: A }], '2026-12-07')).toBe('linked');
  expect(deleted).toEqual([rec.id]);
});

const source = (more: Partial<ForecastSource> = {}): ForecastSource => ({
  now: '2026-12-07T17:00:00.000Z', timezone: 'America/Los_Angeles', todos: [], sessions: [], history: [], subjects: [{ id: 'cs', name: 'CS 61A', canvasCourseId: 61 }],
  canvas: [], settings: { studyWindow: { start: '18:00', end: '20:00' } }, busy: [], calendar: 'ok', complete: { todos: true, sessions: true, history: true }, ...more,
});
const site = (host: string): CanvasSource => ({ kind: 'canvas', host, syncedAt: '2026-12-07T16:30:00.000Z', courses: [{ id: 61, name: 'COMPSCI 61A' }], groups: [],
  assignments: [{ id: 7, courseId: 61, name: 'Homework 7', dueAt: '2026-12-09T07:59:00.000Z', workflowState: 'unsubmitted', submittedAt: null, submissionTypes: ['online_upload'], lockAt: null }] } as unknown as CanvasSource);

test('D3 + H2: the forecast leaves out work marked done on the account, and only on that site', () => {
  const doneRecord = { id: 'rec', text: 'Homework 7', status: 'done', subjectId: 'cs', assignmentId: 7, canvasHost: A, dueDate: '2026-12-09T07:59:00.000Z', autoSchedule: false };
  const open = forecastFrom(source({ canvas: [site(A)] }));
  expect(open.tasks.some(t => t.id === `canvas:${A}|61|7`)).toBe(true);
  const marked = forecastFrom(source({ canvas: [site(A)], todos: [doneRecord] }));
  expect(marked.tasks.filter(t => /canvas:/.test(t.id))).toEqual([]);
  expect(marked.planningMinutes).toBe(0);
  // The same id on another school's site is other work: still counted.
  const two = forecastFrom(source({ canvas: [site(A), site(B)], todos: [doneRecord] }));
  expect(two.tasks.map(t => t.id).filter(id => id.startsWith('canvas:'))).toEqual([`canvas:${B}|61|7`]);
});

// ── Mocked browser: one account on two devices ──────────────────────────────

type Row = Record<string, unknown>;
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 11, 7, 15, 0);   // Mon Dec 7, 3 PM
const dueTonight = new Date(2026, 11, 7, 23, 59).toISOString();
const snapshot = { v: 1, kind: 'canvas', host: A, syncedAt: new Date(2026, 11, 7, 14, 0).toISOString(), courses: [{ id: 61, name: 'COMPSCI 61A', courseCode: 'CS 61A' }], groups: [],
  assignments: [{ id: 7, courseId: 61, name: 'Homework 7', dueAt: dueTonight, htmlUrl: `https://${A}/courses/61/assignments/7`, submittedAt: null, workflowState: 'unsubmitted' }] };

/** A new browser profile, set up as the suite's (playwright.config storageState), in the test's time zone. */
const fresh = { timezoneId: 'America/Los_Angeles', baseURL: 'http://127.0.0.1:5179', storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5179', localStorage: [{ name: 'soma_updates_off', value: '1' }, { name: 'soma_plan_earlier', value: '1' }, { name: 'soma_week_off', value: '1' }] }] } };
/** The signed-in dashboard on one device: its own browser storage, the account's rows shared. */
async function device(page: Page, tables: Record<string, Row[]>, autoImported: boolean) {
  await page.clock.setFixedTime(now);
  await page.addInitScript(([a, snap, version]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    localStorage.setItem('soma_canvas_deep_sync', JSON.stringify({ [(snap as { host: string }).host]: { ...(snap as object), v: version } }));
  }, [account, snapshot, SNAPSHOT_VERSION] as const);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', studyWindow: { start: '08:00', end: '23:00' }, schedule: { autoImported } } } });
    // eq, is.null and not.is.null on any column, as PostgREST filters a write (Stage 4E D4 needs the last two).
    const conds = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'on_conflict', 'offset'].includes(k));
    const hit = (r: Row) => conds.every(([k, v]) => v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v === 'is.null' ? r[k] == null : v === 'not.is.null' ? r[k] != null : true);
    const list = (rows: Row[]) => req.headers().prefer?.includes('return=representation') || url.searchParams.has('select') ? rows : null;
    if (req.method() === 'DELETE') { const gone = (tables[table] ?? []).filter(hit); tables[table] = (tables[table] ?? []).filter(r => !hit(r)); return route.fulfill({ json: list(gone) }); }
    if (req.method() === 'PATCH') { const body = req.postDataJSON() as Row; const changed: Row[] = []; tables[table] = (tables[table] ?? []).map(r => hit(r) ? (changed.push({ ...r, ...body }), { ...r, ...body }) : r); return route.fulfill({ json: list(changed) }); }
    if (req.method() === 'GET') {
      let rows = tables[table] ?? [];
      for (const key of ['id', 'todo_id', 'date']) { const f = url.searchParams.get(key); if (f?.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === f.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    if (req.method() === 'POST') { const row = req.postDataJSON(); for (const item of Array.isArray(row) ? row : [row]) { const old = (tables[table] ?? []).find(r => r.id === item.id); tables[table] = [...(tables[table] ?? []).filter(r => r.id !== item.id), { ...old, ...item }]; } }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'free' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
}

test('D3 (browser): Canvas work checked off on device A is not adopted or shown as due on device B', async ({ browser }) => {
  const tables: Record<string, Row[]> = { subjects: [{ id: 'cs', user_id: account.id, name: 'COMPSCI 61A', color: '#42a5f5', archived: false, canvas_course_id: 61 }], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], brain_dump_items: [] };
  // Device A doesn't import assignments as tasks, so the work is Canvas-only there.
  const a = await (await browser.newContext(fresh)).newPage();
  await device(a, tables, false);
  await a.goto('/dashboard');
  // Due today with no time: one loose end, checked off there.
  await a.getByRole('button', { name: /1 loose end/ }).click();
  await a.getByRole('button', { name: 'It’s done: Homework 7' }).click();
  await expect.poll(() => tables.todos.filter(t => t.assignment_id === 7)).toHaveLength(1);
  const rec = tables.todos.find(t => t.assignment_id === 7)!;
  expect(rec).toMatchObject({ status: 'done', canvas_host: A, auto_schedule: false, subject_id: 'cs' });
  expect(rec.estimated_minutes ?? null).toBeNull();
  expect(rec.original_estimate_planning_minutes ?? null).toBeNull();
  expect(tables.timer_sessions).toEqual([]);

  // Device B: a fresh browser that imports assignments. Its runner sees the decision and adopts nothing.
  const b = await (await browser.newContext(fresh)).newPage();
  await device(b, tables, true);
  await b.goto('/dashboard');
  await expect(b.getByRole('heading', { name: 'Monday, December 7, 2026' })).toBeVisible();
  await b.waitForTimeout(1500);
  // Not asked again as a loose end, not adopted as a task, nothing scheduled.
  await expect(b.getByRole('button', { name: /loose end/ })).toHaveCount(0);
  expect(tables.todos.filter(t => t.assignment_id === 7).map(t => t.id)).toEqual([rec.id]);
  expect(tables.todo_sessions).toEqual([]);
});

// ── Stage 4E Phase B: D4, a deleted Canvas-linked task stays deleted ─────────

test('D4: dismissed is handled, not done; the forecast neither counts it nor adopts it again', () => {
  const a = work(7, { host: A });
  expect(dismissedInSoma(a, [{ assignmentId: 7, canvasHost: A, dismissedAt: '2026-12-07T00:00:00Z' }])).toBe(true);
  expect(dismissedInSoma(a, [{ assignmentId: 7, canvasHost: B, dismissedAt: '2026-12-07T00:00:00Z' }])).toBe(false);
  expect(dismissedInSoma(a, [{ assignmentId: 7, canvasHost: A }])).toBe(false);
  expect(doneInSoma(a, [{ assignmentId: 7, canvasHost: A, status: 'nothing' }])).toBe(false);
  const gone = { id: 'gone', text: 'Homework 7', status: 'nothing', subjectId: 'cs', assignmentId: 7, canvasHost: A, dueDate: '2026-12-09T07:59:00.000Z', autoSchedule: true, dismissed: true };
  const f = forecastFrom(source({ canvas: [site(A)], todos: [gone] }));
  expect(f.tasks.filter(t => t.id === 'gone' || t.id.startsWith('canvas:'))).toEqual([]);
  expect(f.planningMinutes).toBe(0);
});

test('D4 (browser): deleting a Canvas-linked task keeps a tombstone; another device doesn’t adopt or show it; a plain task is still deleted', async ({ browser }) => {
  const future = (h: number) => new Date(2026, 11, 7, h, 0).toISOString();
  const tables: Record<string, Row[]> = {
    subjects: [{ id: 'cs', user_id: account.id, name: 'COMPSCI 61A', color: '#42a5f5', archived: false, canvas_course_id: 61 }],
    todos: [
      { id: 'hw7', user_id: account.id, text: 'Homework 7', status: 'nothing', subject_id: 'cs', assignment_id: 7, canvas_host: A, due_date: dueTonight, date: '2026-12-07', auto_schedule: true, kind: 'homework', original_estimate_planning_minutes: 45 },
      { id: 'mine', user_id: account.id, text: 'Read notes', status: 'nothing', subject_id: 'cs', date: '2026-12-07', kind: 'reading' },
    ],
    todo_sessions: [
      { id: 'done1', todo_id: 'hw7', user_id: account.id, date: '2026-12-07', start_time: future(9), end_time: future(10), done_at: future(10) },
      { id: 'next1', todo_id: 'hw7', user_id: account.id, date: '2026-12-07', start_time: future(18), end_time: future(19), done_at: null },
    ],
    timer_sessions: [{ id: 'f1', user_id: account.id, subject_id: 'cs', task_text: 'Homework 7', todo_id: 'hw7', duration_seconds: 1800, date: '2026-12-07' }],
    active_timer: [], brain_dump_items: [],
  };
  const a = await (await browser.newContext(fresh)).newPage();
  await device(a, tables, true);
  a.on('dialog', d => void d.accept());
  await a.goto('/tasks');
  const later = a.getByRole('button', { name: 'Maybe later' });
  await a.getByRole('button', { name: 'Details: Homework 7' }).waitFor();
  if (await later.isVisible()) await later.click();
  await a.getByRole('button', { name: 'Details: Homework 7' }).click();
  await a.getByRole('button', { name: 'Delete task' }).click();
  await expect.poll(() => tables.todos.find(t => t.id === 'hw7')?.dismissed_at ?? null).not.toBeNull();
  // Kept, as it was: status, first estimate and Focus time. Its blocks go, as Delete task always took them (unchanged).
  expect(tables.todos.find(t => t.id === 'hw7')).toMatchObject({ status: 'nothing', original_estimate_planning_minutes: 45 });
  expect(tables.timer_sessions).toHaveLength(1);
  expect(tables.todo_sessions).toEqual([]);
  await expect(a.getByRole('button', { name: 'Details: Homework 7' })).toHaveCount(0);

  // A plain task is deleted for good, as before.
  await a.getByRole('button', { name: 'Details: Read notes' }).click();
  await a.getByRole('button', { name: 'Delete task' }).click();
  await expect.poll(() => tables.todos.some(t => t.id === 'mine')).toBe(false);

  // Another device that imports assignments: not adopted again, not a loose end, nothing planned.
  const b = await (await browser.newContext(fresh)).newPage();
  await device(b, tables, true);
  await b.goto('/dashboard');
  await expect(b.getByRole('heading', { name: 'Monday, December 7, 2026' })).toBeVisible();
  await b.waitForTimeout(1500);
  await expect(b.getByRole('button', { name: /loose end/ })).toHaveCount(0);
  expect(tables.todos.filter(t => t.assignment_id === 7).map(t => t.id)).toEqual(['hw7']);
  expect(tables.todo_sessions).toEqual([]);
});
