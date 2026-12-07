import { adoptionIdFor } from '../src/lib/canvasLifecycle';
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { subjectForCourse as appSubjectForCourse } from '../src/lib/canvasDeepSync';
import { METHOD_VERSION, estimateAssignment, extractFeatures, formatRange, normalizeHistory } from '../src/lib/estimator';
import { estimateFor } from '../src/lib/estimates';
import { createExtensionSessionHandler } from '../api/_extensionSession';

/**
 * Soma on Canvas (2026-12-05): the extension signs in to Soma on its own
 * (api/_extensionSession.ts → bridge.js → extension/soma-api.js) and shows a
 * panel on Canvas assignment pages (extension/panel.js) with an estimate,
 * Add to Soma, and Soma's Focus timer.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const SUPA = 'https://soma-regression.supabase.co';
type Row = Record<string, unknown>;

// ── Courses match the app's (the estimate itself: tests/estimator.spec.ts) ──

function extensionEstimate() {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/estimate.js'), ctx);
  return ctx.somaEstimate as {
    subjectForCourse: (s: Row[], id: number, name: string) => Row | undefined;
  };
}

test('the extension matches courses exactly as the app does', () => {
  const ext = extensionEstimate();
  const subjects = [
    { id: 'a', name: 'Physics 7A', canvas_course_id: null, archived: false },
    { id: 'b', name: 'My CS class', canvas_course_id: 61, archived: false },
    { id: 'c', name: 'Biology 101', canvas_course_id: null, archived: false },
  ];
  const appSubjects = subjects.map(s => ({ ...s, canvasCourseId: s.canvas_course_id ?? undefined }));
  for (const [id, name] of [[61, 'COMPSCI 61A'], [7, 'PHYSICS 7A - LEC 001 - Fall 2026'], [8, 'biology 101'], [9, 'Chemistry 1A']] as const) {
    expect(ext.subjectForCourse(subjects, id, name)?.id).toBe(appSubjectForCourse(appSubjects, id, name)?.id);
  }
});

// ── The sign-in code route ──────────────────────────────────────────────────

function response() {
  let status = 0, body: unknown;
  const res = { setHeader() {}, status(s: number) { status = s; return res; }, json(b: unknown) { body = b; return res; } };
  return { res, result: () => ({ status, body }) };
}
const claims = (c: Row) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;

test('the sign-in code is only for the caller’s own verified account', async () => {
  const minted: string[] = [];
  const handler = createExtensionSessionHandler({
    authenticate: async token => { if (token.startsWith('bad')) throw new Error('no'); return { id: 'u1', email: token.includes('noemail') ? null : 'student@example.com' }; },
    mint: async email => { minted.push(email); return 'hash_abcdefghijkl'; },
    limited: () => false,
  });
  const call = async (headers: Row, body: unknown = {}, method = 'POST') => { const r = response(); await handler({ method, headers, body }, r.res); return r.result(); };

  expect((await call({})).status).toBe(401);
  expect((await call({ authorization: 'Bearer bad' })).status).toBe(401);
  expect((await call({ authorization: 'Bearer ok' }, {}, 'GET')).status).toBe(405);
  // A connected app (Claude connector) can't mint a sign-in.
  expect((await call({ authorization: `Bearer ${claims({ client_id: 'claude' })}` })).status).toBe(403);
  expect((await call({ authorization: `Bearer ${claims({ noemail: 1 })}noemail` })).status).toBe(400);
  // Whatever the body says, the code is for the token's own account.
  const ok = await call({ authorization: `Bearer ${claims({ sub: 'u1' })}` }, { email: 'someone-else@example.com', userId: 'u2' });
  expect(ok).toEqual({ status: 200, body: { tokenHash: 'hash_abcdefghijkl' } });
  expect(minted).toEqual(['student@example.com']);

  const limited = createExtensionSessionHandler({ authenticate: async () => ({ id: 'u1', email: 'a@b.c' }), mint: async () => 'x', limited: () => true });
  const r = response(); await limited({ method: 'POST', headers: { authorization: 'Bearer ok' } }, r.res);
  expect(r.result().status).toBe(429);
});

// ── soma-api.js in the background worker ────────────────────────────────────

type Db = { todos: Row[]; todo_sessions: Row[]; subjects: Row[]; timer_sessions: Row[]; active_timer: Row[]; settings?: Row[]; canvas_snapshots?: Row[]; user_marks?: Row[]; calls: string[]; beforeWrite?: (method: string, table: string, url: URL) => void; failTables?: string[]; refreshes: number; revoked: boolean; noLinkColumns?: boolean };

/** A page standing in for the service worker: chrome.storage stubbed, Supabase routed to an in-memory db. */
async function worker(page: Page, db: Db, opts: { planner?: boolean; calendar?: Row[] | 'fail'; beforeApi?: string; plan?: string | 'fail'; onCalendar?: () => Promise<void> } = {}) {
  await page.route('https://ext.test/**', r => r.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  await page.route(`${SUPA}/**`, async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    db.calls.push(`${req.method()} ${url.pathname}${url.search}`);
    if (url.pathname === '/auth/v1/verify') {
      const body = req.postDataJSON() as Row;
      // A second account, for account isolation.
      if (body.token_hash === 'good_code_u2_4567') return route.fulfill({ json: { access_token: 'a1', refresh_token: 'r1', expires_in: 3600, user: { id: 'u2', email: 'friend@example.com' } }, headers });
      if (body.token_hash !== 'good_code_123456') return route.fulfill({ status: 403, json: { msg: 'expired' }, headers });
      return route.fulfill({ json: { access_token: 'a1', refresh_token: 'r1', expires_in: 3600, user: { id: 'u1', email: 'student@example.com' } }, headers });
    }
    if (url.pathname === '/auth/v1/token') {
      db.refreshes++;
      if (db.revoked) return route.fulfill({ status: 400, json: { msg: 'Invalid Refresh Token' }, headers });
      return route.fulfill({ json: { access_token: 'a2', refresh_token: 'r2', expires_in: 3600, user: { id: 'u1', email: 'student@example.com' } }, headers });
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, body: '', headers });
    expect(req.headers().authorization).toMatch(/^Bearer a[12]$/);
    const table = url.pathname.split('/').pop() as keyof Db;
    // A table the database doesn't have (a migration not run): PostgREST answers 404 PGRST205.
    if (!Array.isArray(db[table])) return route.fulfill({ status: 404, json: { code: 'PGRST205', message: `Could not find the table 'public.${String(table)}' in the schema cache` }, headers });
    const rows = db[table] as Row[];
    // Filters as PostgREST reads them: eq, is.null, not.is.null, lt (timestamps), or=(…), and JSON paths (payload->>owner).
    const val = (r: Row, k: string) => k.includes('->>') ? ((r[k.split('->>')[0]] ?? {}) as Row)[k.split('->>')[1]] : r[k];
    const test1 = (r: Row, k: string, v: string) => v.startsWith('eq.') ? String(val(r, k)) === v.slice(3) : v === 'is.null' ? val(r, k) == null
      : v === 'not.is.null' ? val(r, k) != null : v.startsWith('neq.') ? String(val(r, k)) !== v.slice(4) : v.startsWith('lt.') ? Date.parse(String(val(r, k))) < Date.parse(v.slice(3)) : true;
    const conds = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'on_conflict', 'or'].includes(k));
    const ors = (url.searchParams.get('or') ?? '').replace(/^\(|\)$/g, '').split(',').filter(Boolean).map(c => { const m = /^(.+?)\.(eq\..*|is\.null)$/.exec(c)!; return [m[1], m[2]] as [string, string]; });
    const match = (r: Row) => conds.every(([k, v]) => test1(r, k, v)) && (!ors.length || ors.some(([k, v]) => test1(r, k, v)));
    if (db.failTables?.includes(String(table))) return route.fulfill({ status: 500, json: { message: 'boom' }, headers });
    const aliased = (r: Row) => (url.searchParams.get('select') ?? '').includes('owner:payload->>owner') ? { ...r, owner: val(r, 'payload->>owner') ?? r.owner ?? null } : r;
    if (req.method() === 'GET') return route.fulfill({ json: rows.filter(match).map(aliased), headers });
    // Another client writing between this one's read and its write (Stage 4E D1).
    if (req.method() !== 'GET') db.beforeWrite?.(req.method(), String(table), url);
    const representation = (req.headers().prefer ?? '').includes('return=representation');
    if (req.method() === 'DELETE') {
      const gone = rows.filter(match);
      db[table] = rows.filter(r => !match(r)) as never;
      return representation ? route.fulfill({ json: gone, headers }) : route.fulfill({ status: 204, body: '', headers });
    }
    if (req.method() === 'PATCH') {
      const patch = req.postDataJSON() as Row; const hit = rows.filter(match); for (const r of hit) Object.assign(r, patch);
      return (req.headers().prefer ?? '').includes('return=representation') ? route.fulfill({ json: hit, headers }) : route.fulfill({ status: 204, body: '', headers });
    }
    const body = req.postDataJSON() as Row;
    // Before estimation_foundations_migration.sql: PostgREST refuses unknown columns.
    const added = ['todo_id', 'canvas_host', 'canvas_course_id', 'canvas_assignment_id', 'original_estimate_planning_minutes'].find(k => k in body);
    if (db.noLinkColumns && added) return route.fulfill({ status: 400, json: { code: 'PGRST204', message: `Could not find the '${added}' column of '${table}' in the schema cache` }, headers });
    const conflict = url.searchParams.get('on_conflict');
    const at = conflict ? rows.findIndex(r => r[conflict] === body[conflict]) : -1;
    const ignored = at >= 0 && (req.headers().prefer ?? '').includes('ignore-duplicates');
    if (at >= 0) { if (!ignored) rows[at] = { ...rows[at], ...body }; } else rows.push(body);
    return representation ? route.fulfill({ status: 201, json: ignored ? [] : [body], headers }) : route.fulfill({ status: 201, body: '', headers });
  });
  await page.addInitScript(() => {
    const store: Record<string, unknown> = {};
    (window as unknown as { chrome: unknown }).chrome = { storage: { local: {
      get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter(x => x in store).map(x => [x, store[x]])),
      set: async (o: Record<string, unknown>) => { Object.assign(store, o); },
      remove: async (k: string | string[]) => { for (const x of Array.isArray(k) ? k : [k]) delete store[x]; },
    } } };
    (window as unknown as { __store: unknown }).__store = store;
  });
  // Soma's calendar route (the worker reaches it with its host permission; here, CORS stands in).
  await page.route('https://somastudy.app/api/google-calendar-events', async route => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, body: '', headers });
    db.calls.push('POST calendar');
    if (opts.onCalendar) await opts.onCalendar();
    if (opts.calendar === 'fail') return route.fulfill({ status: 500, json: { error: 'x' }, headers });
    return route.fulfill({ json: { events: opts.calendar ?? [] }, headers });
  });
  // The plan (Stage 4A: content-aware estimates are Pro), as somastudy.app/api/stripe answers it.
  await page.route('https://somastudy.app/api/stripe', route => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, body: '', headers });
    db.calls.push('POST plan');
    if (opts.plan === 'fail') return route.fulfill({ status: 503, json: { error: 'x' }, headers });
    return route.fulfill({ json: { status: opts.plan ?? 'free' }, headers });
  });
  await page.goto('https://ext.test/');
  for (const f of ['estimate.js', 'estimator.js', 'entitlements.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
  if (opts.beforeApi) await page.addScriptTag({ content: opts.beforeApi });
  await page.addScriptTag({ content: read('extension/soma-api.js') });
  if (opts.planner) for (const f of ['scheduler.js', 'schedule.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
}
const api = (page: Page, msg: Row, sender?: Row) => page.evaluate(([m, s]) => (self as unknown as { somaApi: { handle: (m: unknown, s: unknown) => Promise<Row> } }).somaApi.handle(m, s), [msg, sender ?? null] as const);
const connect = (page: Page, args: Row) => page.evaluate(a => (self as unknown as { somaApi: { connect: (a: unknown) => Promise<Row> } }).somaApi.connect(a).then(r => ({ ok: true, r }), e => ({ ok: false, e: String(e) })), args);
const emptyDb = (): Db => ({ todos: [], todo_sessions: [], subjects: [], timer_sessions: [], active_timer: [], settings: [], canvas_snapshots: [], calls: [], refreshes: 0, revoked: false });

test('connect: a good code from Soma signs the extension in; a bad one or a strange address does not', async ({ page }) => {
  const db = emptyDb();
  await worker(page, db);
  expect(await api(page, { type: 'soma_account' })).toEqual({ ok: true, account: null });
  expect((await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: 'https://evil.example.com', anonKey: 'anon-key-123' })).ok).toBe(false);
  expect((await connect(page, { tokenHash: 'wrong_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' })).ok).toBe(false);
  expect(db.calls.filter(c => c.includes('evil'))).toEqual([]);
  expect(await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' })).toEqual({ ok: true, r: { email: 'student@example.com' } });
  expect(await api(page, { type: 'soma_account' })).toEqual({ ok: true, account: { email: 'student@example.com' } });
});

test('estimate and Add to Soma: history in the course, a linked task, scheduled before it’s due', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  // Three finished homework tasks (a 4th, unfinished, doesn't count).
  db.todos = [['h0', 'Homework 0', 90, 'done'], ['h1', 'Homework 1', 80, 'done'], ['h2', 'Homework 2', 100, 'done'], ['h9', 'Homework 9', 300, 'in_progress']].map(([id, text]) => ({ id, user_id: 'u1', text, subject_id: 'cs', status: id === 'h9' ? 'in_progress' : 'done' }));
  db.timer_sessions = [['Homework 0', 90, 3], ['Homework 1', 80, 4], ['Homework 2', 100, 5], ['Homework 9', 300, 6]].map(([task_text, m, d]) => ({ id: `s-${task_text}`, user_id: 'u1', subject_id: 'cs', task_text, duration_seconds: Number(m) * 60, date: `2026-11-0${d}` }));
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' });
  // The shared estimator's answer, as the app would give it for these rows.
  const expected = estimateAssignment({ title: 'Homework 3', subjectId: 'cs', subjectName: 'CS 61A' }, normalizeHistory(db.timer_sessions as never, db.todos.map(t => ({ id: String(t.id), text: String(t.text), status: String(t.status), subjectId: 'cs' }))));
  expect(expected).toMatchObject({ source: 'course-type', sampleSize: 3 });
  expect(info).toMatchObject({ ok: true, subject: { id: 'cs', name: 'CS 61A' }, todo: null, estimate: {
    minutes: expected.planningMinutes, lower: expected.lowerMinutes, upper: expected.upperMinutes, range: formatRange(expected),
    explanation: 'Based on your last 3 homework assignments in CS 61A', source: 'course-type', sampleSize: 3,
  } });

  expect(await api(page, { type: 'soma_add', assignmentId: 900, title: 'Homework 3', dueAt: '2026-12-09T07:59:00Z', subjectId: 'cs' })).toMatchObject({ ok: true, already: false });
  db.todos = db.todos.filter(t => !String(t.id).startsWith('h'));
  expect(db.todos).toHaveLength(1);
  expect(db.todos[0]).toMatchObject({ user_id: 'u1', text: 'Homework 3', subject_id: 'cs', assignment_id: 900, due_date: '2026-12-09T07:59:00Z', kind: 'homework', status: 'nothing', auto_schedule: true });
  // The estimate the card showed is kept as its first prediction; no length is set for the student.
  expect(db.todos[0]).toMatchObject({ original_estimate_low_minutes: expected.lowerMinutes, original_estimate_high_minutes: expected.upperMinutes, original_estimate_planning_minutes: expected.planningMinutes, estimate_method: `${METHOD_VERSION}:course-type;pre=${expected.lowerMinutes}/${expected.upperMinutes}/${expected.planningMinutes}` });
  expect(db.todos[0].estimated_minutes).toBeUndefined();
  // Pressed twice (two tabs): still one task.
  expect(await api(page, { type: 'soma_add', assignmentId: 900, title: 'Homework 3', dueAt: '2026-12-09T07:59:00Z', subjectId: 'cs' })).toMatchObject({ ok: true, already: true });
  expect(db.todos).toHaveLength(1);
  expect(await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' })).toMatchObject({ todo: { text: 'Homework 3', done: false }, nextAt: null });
  // Once Soma has planned a sitting, the panel shows when.
  db.todo_sessions.push({ user_id: 'u1', todo_id: db.todos[0].id, start_time: '2026-12-07T23:00:00+00:00' });
  expect(await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' })).toMatchObject({ nextAt: '2026-12-07T23:00:00+00:00' });
  expect(db.calls.some(c => c.includes('todo_sessions') && c.includes('done_at=is.null') && c.includes('order=start_time.asc'))).toBe(true);
});

test('estimates: signed out, nothing is estimated and no history is read (fixture E)', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  await worker(page, db);
  expect(await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' })).toMatchObject({ ok: false, signedOut: true });
  expect(db.calls.filter(c => /timer_sessions|todos|subjects/.test(c))).toEqual([]);
});

test('estimates: history is read once per account, read again after Focus stops, and dropped on sign-out', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const reads = () => db.calls.filter(c => c.startsWith('GET /rest/v1/timer_sessions')).length;
  const info = () => api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' });
  // A free account (no subscription row) gets estimates: a range, never a single number.
  expect(await info()).toMatchObject({ ok: true, estimate: { range: '1–2h', explanation: 'Typical for homework; Soma learns your pace', minutes: 105 } });
  await info();
  expect(reads()).toBe(1);
  await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subject: 'CS 61A', task: 'Homework 3' });
  await api(page, { type: 'soma_timer', action: 'stop' });
  await info();
  expect(reads()).toBe(2);
  const cached = () => page.evaluate(() => (self as unknown as { somaApi: { internals: { historyCache: () => unknown } } }).somaApi.internals.historyCache());
  expect(await cached()).toMatchObject({ userId: 'u1' });
  // Signed out (or another account signs in): nothing of the old account is kept.
  await api(page, { type: 'soma_disconnect' });
  expect(await cached()).toBeNull();
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  await info();
  expect(reads()).toBe(3);
});

test('estimates: viewing the card writes nothing, not even a first estimate (Stage 4A); it is kept only when the task is added', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  const cols = { original_estimate_low_minutes: null, original_estimate_high_minutes: null, original_estimate_planning_minutes: null, estimate_method: null, estimated_at: null };
  db.todos = [
    { id: 't1', user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900, ...cols },
    { id: 't2', user_id: 'u1', text: 'Homework 4', status: 'nothing', subject_id: 'cs', assignment_id: 901, ...cols },
    { id: 't3', user_id: 'u1', text: 'Homework 5', status: 'done', subject_id: 'cs', assignment_id: 902, ...cols },
  ];
  db.timer_sessions = [{ id: 's1', user_id: 'u1', subject_id: 'cs', task_text: 'Homework 4', todo_id: 't2', duration_seconds: 1200, date: '2026-12-01' }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const view = (assignmentId: number, title: string) => api(page, { type: 'soma_info', assignmentId, courseId: 61, courseName: 'COMPSCI 61A', title });
  const patches = () => db.calls.filter(c => c.startsWith('PATCH /rest/v1/todos'));
  const info = await view(900, 'Homework 3');
  expect(info).toMatchObject({ ok: true });
  await view(900, 'Homework 3'); await view(901, 'Homework 4'); await view(902, 'Homework 5');
  expect(patches()).toHaveLength(0);
  expect(db.todos.map(t => t.original_estimate_planning_minutes)).toEqual([null, null, null]);
});

// ── Canvas-wide estimates (Stage 2): the batch service ─────────────────────

const CANVAS = { tab: { id: 1, url: 'https://school.instructure.com/' }, url: 'https://school.instructure.com/' };
const batch = (page: Page, items: unknown, sender: Row | null = CANVAS) => api(page, { type: 'soma_estimates', items }, sender ?? undefined);
const item = (assignmentId: number, title: string, more: Row = {}) => ({ courseId: 61, assignmentId, title, courseName: 'COMPSCI 61A', dueAt: '2026-12-09T07:59:00Z', ...more });
const historyReads = (db: Db) => db.calls.filter(c => c.startsWith('GET /rest/v1/timer_sessions')).length;
/** Canvas data this browser synced; `db` also connects those sites to the account (canvas_snapshots rows), as the app does on Connect. */
const setSnapshots = (page: Page, snapshots: Record<string, unknown>, db?: Db) => {
  if (db) db.canvas_snapshots = Object.keys(snapshots).map(host => ({ user_id: 'u1', host }));
  return page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, snapshots);
};

test('batch: twenty assignments, one history read; each once, keyed by course + assignment; same titles in two courses stay apart', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const items = Array.from({ length: 20 }, (_, i) => item(900 + i, i % 2 ? `Lab ${i}` : `Homework ${i}`));
  items.push(item(900, 'Homework 0'));                                          // the same one twice
  items.push(item(900, 'Homework 0', { courseId: 62, courseName: 'BIO 1A' }));  // same id and title, another course
  const r = await batch(page, items) as { ok: boolean; results: Record<string, Row> };
  expect(r.ok).toBe(true);
  expect(historyReads(db)).toBe(1);
  expect(Object.keys(r.results)).toHaveLength(21);
  expect(r.results['61:900']).toMatchObject({ kind: 'estimate', range: '1–2h', lower: 60, upper: 120, source: 'typical' });
  expect(r.results['61:901']).toMatchObject({ kind: 'estimate', source: 'typical', explanation: 'Typical for a lab; Soma learns your pace' });
  expect(r.results['62:900']).toMatchObject({ kind: 'estimate' });
  // Only what a chip needs: no planning length, no history, no account details.
  expect(Object.keys(r.results['61:900']).sort()).toEqual(['confidence', 'explanation', 'kind', 'lower', 'range', 'sampleSize', 'source', 'upper']);
  // Nothing written by showing estimates.
  expect(db.calls.filter(c => c.includes('/rest/v1/') && !c.startsWith('GET'))).toEqual([]);
});

test('batch: only from a Canvas tab; a school’s own domain only once allowed; the site is the tab’s, never the message’s', async ({ page }) => {
  const db = emptyDb();
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  expect(await batch(page, [item(1, 'Homework 1')], null)).toMatchObject({ ok: false, error: 'not from Canvas' });
  expect(await batch(page, [item(1, 'Homework 1')], { url: 'https://school.instructure.com/' })).toMatchObject({ ok: false });  // no tab: not a content script
  expect(await batch(page, [item(1, 'Homework 1')], { tab: { id: 1, url: 'https://evil.example/' } })).toMatchObject({ ok: false, error: 'not from Canvas' });
  const bcourses = { tab: { id: 2, url: 'https://bcourses.berkeley.edu/courses/1' } };
  expect(await batch(page, [item(1, 'Homework 1')], bcourses)).toMatchObject({ ok: false, error: 'not from Canvas' });
  await page.evaluate(() => { (window as unknown as { chrome: Record<string, unknown> }).chrome.permissions = { contains: async (p: { origins: string[] }) => p.origins[0] === 'https://bcourses.berkeley.edu/*' }; });
  expect(await batch(page, [item(1, 'Homework 1', { host: 'evil.example' })], bcourses)).toMatchObject({ ok: true, results: { '61:1': { kind: 'estimate' } } });
  // Malformed: not a list, bad ids, no title → refused or skipped, never a crash.
  expect(await batch(page, 'everything', CANVAS)).toMatchObject({ ok: false, error: 'bad request' });
  expect(await batch(page, [{ courseId: -1, assignmentId: 2, title: 'x' }, { courseId: 61, assignmentId: 'x', title: 'y' }, { courseId: 61, assignmentId: 3 }, null], CANVAS)).toEqual({ ok: true, results: {}, method: METHOD_VERSION });
});

test('batch: signed out, nothing is read or estimated', async ({ page }) => {
  const db = emptyDb();
  await worker(page, db);
  expect(await batch(page, [item(1, 'Homework 1')])).toMatchObject({ ok: false, signedOut: true });
  expect(db.calls.filter(c => c.includes('/rest/v1/'))).toEqual([]);
});

test('batch: one assignment failing doesn’t lose the others', async ({ page }) => {
  const db = emptyDb();
  // The estimator throws on one assignment (a stand-in for any per-item failure).
  await worker(page, db, { beforeApi: `{ const real = self.somaEstimator; self.somaEstimator = { ...real, estimateAssignment: (t, h) => { if (t.title === 'Broken') throw new Error('x'); return real.estimateAssignment(t, h); } }; }` });
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const r = await batch(page, [item(1, 'Homework 1'), item(2, 'Broken'), item(3, 'Lab 3')]) as { results: Record<string, Row> };
  expect(r.results['61:2']).toEqual({ kind: 'error' });
  expect(r.results['61:1']).toMatchObject({ kind: 'estimate' });
  expect(r.results['61:3']).toMatchObject({ kind: 'estimate' });
});

test('batch cache: reused across renders; read again after Focus stops, a set length, new Canvas data or a new method; dropped on sign-out', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  db.todos = [{ id: 't1', user_id: 'u1', text: 'Homework 1', status: 'nothing', subject_id: 'cs', assignment_id: 1, canvas_host: 'school.instructure.com' }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const one = async () => ((await batch(page, [item(1, 'Homework 1')])) as { results: Record<string, Row> }).results['61:1'];
  const rev = () => page.evaluate(() => (window as unknown as { __store: Record<string, unknown> }).__store.somaEstimatesRev);
  expect(await one()).toMatchObject({ kind: 'estimate' });
  await one(); await one();
  expect(historyReads(db)).toBe(1);
  // Focus stops: history is read again, and chips on screen are told (a counter, nothing personal).
  const before = await rev();
  await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subject: 'CS 61A', task: 'Homework 1' });
  await api(page, { type: 'soma_timer', action: 'stop' });
  expect(await rev()).not.toBe(before);
  await one();
  expect(historyReads(db)).toBe(2);
  // A length set in Soma (seen on the next read): shown as theirs.
  db.todos[0].estimated_minutes = 80;
  await page.evaluate(() => (self as unknown as { somaApi: { internals: { dropHistory: () => void } } }).somaApi.internals.dropHistory());
  expect(await one()).toMatchObject({ kind: 'set', range: '1h 20m', explanation: 'The length you set in Soma' });
  // Done in Soma: no estimate.
  db.todos[0].status = 'done';
  await page.evaluate(() => (self as unknown as { somaApi: { internals: { dropHistory: () => void } } }).somaApi.internals.dropHistory());
  expect(await one()).toEqual({ kind: 'done' });
  // Changed on Canvas (renamed into a lab): estimated again, not served from the cache.
  db.todos = [];
  await page.evaluate(() => (self as unknown as { somaApi: { internals: { dropHistory: () => void } } }).somaApi.internals.dropHistory());
  const reads = historyReads(db);
  expect(await one()).toMatchObject({ source: 'typical', explanation: /homework/ });
  expect(((await batch(page, [item(1, 'Lab 1')])) as { results: Record<string, Row> }).results['61:1']).toMatchObject({ explanation: /lab/ });
  expect(historyReads(db)).toBe(reads + 1);
  // A new estimator method: the cached history is not reused.
  await page.evaluate(() => { const c = (self as unknown as { somaApi: { internals: { historyCache: () => { method: string } } } }).somaApi.internals.historyCache(); c.method = 'range-v0'; });
  await one();
  expect(historyReads(db)).toBe(reads + 2);
  // Signed out: gone; the next account starts fresh.
  await api(page, { type: 'soma_disconnect' });
  expect(await page.evaluate(() => (self as unknown as { somaApi: { internals: { historyCache: () => unknown } } }).somaApi.internals.historyCache())).toBeNull();
  expect(await batch(page, [item(1, 'Homework 1')])).toMatchObject({ ok: false, signedOut: true });
});

test('same assignment, same history: the card, the scheduler, the chips and the app pick the same group-level estimate', async ({ page }) => {
  const db = emptyDb();
  const host = 'school.instructure.com';
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  // Three finished "Set N" in the Problem Sets group (30 min each); three finished homeworks elsewhere (2h each).
  const done = [
    ...[1, 2, 3].map(i => ({ id: `g${i}`, text: `Set ${i}`, assignment_id: 100 + i, minutes: 30 })),
    ...[1, 2, 3].map(i => ({ id: `k${i}`, text: `Homework ${i}`, assignment_id: 200 + i, minutes: 120 })),
  ];
  db.todos = [
    ...done.map(t => ({ id: t.id, user_id: 'u1', text: t.text, status: 'done', subject_id: 'cs', assignment_id: t.assignment_id, canvas_host: host })),
    { id: 'target', user_id: 'u1', text: 'Homework 9', status: 'nothing', subject_id: 'cs', assignment_id: 109, canvas_host: host, due_date: '2026-12-20T07:59:00Z' },
  ];
  db.timer_sessions = done.map((t, i) => ({ id: `s${i}`, user_id: 'u1', subject_id: 'cs', task_text: t.text, todo_id: t.id, duration_seconds: t.minutes * 60, date: `2026-11-1${i}` }));
  const snapshots = { [host]: { kind: 'canvas', host, groups: [{ id: 10, courseId: 61, name: 'Problem Sets' }, { id: 11, courseId: 61, name: 'Homework' }],
    assignments: [...[101, 102, 103, 109].map(id => ({ id, courseId: 61, groupId: 10 })), ...[201, 202, 203].map(id => ({ id, courseId: 61, groupId: 11 }))] } };
  await worker(page, db);
  await setSnapshots(page, snapshots, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const meta = { courseId: 61, assignmentId: 109, title: 'Homework 9', courseName: 'COMPSCI 61A', groupId: 10, groupName: 'Problem Sets', dueAt: '2026-12-20T07:59:00Z' };
  const card = await api(page, { type: 'soma_info', assignmentId: 109, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 9', meta }, CANVAS) as { estimate: Row };
  const chips = ((await batch(page, [meta])) as { results: Record<string, Row> }).results['61:109'];
  const scheduler = await page.evaluate(() => (self as unknown as { somaApi: { internals: { estimateForTodo: (t: unknown, s: unknown) => Promise<unknown> } } }).somaApi.internals.estimateForTodo(
    { id: 'target', text: 'Homework 9', subject_id: 'cs', assignment_id: 109, canvas_host: 'school.instructure.com' }, { id: 'cs', name: 'CS 61A' })) as Row;
  const app = estimateFor({ taskId: 'target', title: 'Homework 9', subjectId: 'cs', subjectName: 'CS 61A', assignmentId: 109, canvasHost: host },
    { history: db.timer_sessions as never, todos: db.todos.map(t => ({ id: String(t.id), text: String(t.text), status: t.status, subjectId: 'cs', date: '', assignmentId: Number(t.assignment_id), canvasHost: host })) as never }, Object.values(snapshots) as never);
  expect(app).toMatchObject({ source: 'course-group', sampleSize: 3, explanation: 'Based on your last 3 in Problem Sets' });
  // The kind alone (homework, 2h each) would have said much more.
  expect(estimateFor({ title: 'Homework 9', subjectId: 'cs', subjectName: 'CS 61A' }, { history: db.timer_sessions as never, todos: db.todos.map(t => ({ id: String(t.id), text: String(t.text), status: t.status, subjectId: 'cs', date: '' })) as never })).toMatchObject({ source: 'course-type', lowerMinutes: 120 });
  for (const e of [card.estimate, chips]) expect(e).toMatchObject({ source: 'course-group', lower: app.lowerMinutes, upper: app.upperMinutes, explanation: app.explanation });
  expect(scheduler).toMatchObject({ source: app.source, lowerMinutes: app.lowerMinutes, upperMinutes: app.upperMinutes, planningMinutes: app.planningMinutes });
  expect(card.estimate.minutes).toBe(app.planningMinutes);
});

test('another person’s Canvas in this browser is not counted: only sites (and the Canvas student) the account connected in Soma', async ({ page }) => {
  // The extension belongs to the browser. A friend's school synced here (the app holds it as pending, never saved)
  // must not shape this account's estimates, chips or forecast.
  const db = emptyDb();
  const mine = 'school.instructure.com', theirs = 'friend.instructure.com';
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  db.todos = [1, 2, 3].map(i => ({ id: `g${i}`, user_id: 'u1', text: `Set ${i}`, status: 'done', subject_id: 'cs', assignment_id: 100 + i, canvas_host: mine }));
  db.timer_sessions = [1, 2, 3].map(i => ({ id: `s${i}`, user_id: 'u1', subject_id: 'cs', task_text: `Set ${i}`, todo_id: `g${i}`, duration_seconds: 1800, date: `2026-11-1${i}` }));
  const snap = (host: string) => ({ kind: 'canvas', host, groups: [{ id: 10, courseId: 61, name: 'Problem Sets' }], assignments: [101, 102, 103, 109].map(id => ({ id, courseId: 61, groupId: 10 })) });
  await worker(page, db);
  await setSnapshots(page, { [mine]: snap(mine), [theirs]: snap(theirs) });
  db.canvas_snapshots = [{ user_id: 'u1', host: mine }, { user_id: 'u2', host: theirs }];
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const hosts = () => page.evaluate(() => (self as unknown as { somaApi: { internals: { accountSnapshots: (u: string) => Promise<{ host: string }[]> } } }).somaApi.internals.accountSnapshots('u1').then(r => r.map(s => s.host)));
  expect(await hosts()).toEqual([mine]);
  // Same Canvas site, another Canvas student (Stage 4C): the account connected student A there.
  const A = 'a'.repeat(32), B = 'b'.repeat(32);
  await setSnapshots(page, { [mine]: { ...snap(mine), owner: B } });
  db.canvas_snapshots = [{ user_id: 'u1', host: mine, owner: A }];
  expect(await hosts()).toEqual([]);
  await setSnapshots(page, { [mine]: { ...snap(mine), owner: A } });
  expect(await hosts()).toEqual([mine]);
  // The account knows its student but this snapshot doesn't say (older extension): fail closed.
  await setSnapshots(page, { [mine]: snap(mine) });
  expect(await hosts()).toEqual([]);
  // Saved before owners existed: the site alone, as before.
  db.canvas_snapshots = [{ user_id: 'u1', host: mine }];
  expect(await hosts()).toEqual([mine]);
  // Nothing connected: no Canvas site counts (the app holds them all as pending).
  db.canvas_snapshots = [];
  expect(await hosts()).toEqual([]);
  // A failed read counts none either, never everything in the browser.
  await page.route(`${SUPA}/rest/v1/canvas_snapshots**`, r => r.fulfill({ status: 500, json: { message: 'x' }, headers: { 'Access-Control-Allow-Origin': '*' } }));
  expect(await hosts()).toEqual([]);
  // Read-only: checking never writes.
  expect(db.calls.filter(c => c.includes('/rest/v1/') && !c.startsWith('GET'))).toEqual([]);
});

for (const plan of ['active', 'free', 'fail'] as const) {
  test(`content-aware (Stage 4A, plan ${plan}): card, chips, scheduler and app agree; only Pro gets the content ratio`, async ({ page }) => {
    const db = emptyDb();
    const host = 'school.instructure.com';
    db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
    const done = [1, 2, 3, 4].map(i => ({ id: `g${i}`, text: `Set ${i}`, assignment_id: 100 + i, minutes: 55 + i * 3 }));
    db.todos = [
      ...done.map(t => ({ id: t.id, user_id: 'u1', text: t.text, status: 'done', subject_id: 'cs', assignment_id: t.assignment_id, canvas_host: host })),
      { id: 'target', user_id: 'u1', text: 'Set 9', status: 'nothing', subject_id: 'cs', assignment_id: 109, canvas_host: host, due_date: '2026-12-20T07:59:00Z' },
    ];
    db.timer_sessions = done.map((t, i) => ({ id: `s${i}`, user_id: 'u1', subject_id: 'cs', task_text: t.text, todo_id: t.id, duration_seconds: t.minutes * 60, date: `2026-11-1${i}` }));
    const feats = (n: number) => extractFeatures({ title: 'Set', description: `<p>Problems 1-${n}</p>` });
    const snapshots = { [host]: { kind: 'canvas', host, groups: [{ id: 10, courseId: 61, name: 'Problem Sets' }],
      assignments: [...[101, 102, 103, 104].map(id => ({ id, courseId: 61, groupId: 10, features: feats(6) })), { id: 109, courseId: 61, groupId: 10, features: feats(12) }] } };
    await worker(page, db, { plan });
    await setSnapshots(page, snapshots, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const meta = { courseId: 61, assignmentId: 109, title: 'Set 9', courseName: 'COMPSCI 61A', groupId: 10, groupName: 'Problem Sets', dueAt: '2026-12-20T07:59:00Z' };
    const card = await api(page, { type: 'soma_info', assignmentId: 109, courseId: 61, courseName: 'COMPSCI 61A', title: 'Set 9', meta }, CANVAS) as { estimate: Row };
    const chips = ((await batch(page, [meta])) as { results: Record<string, Row> }).results['61:109'];
    const scheduler = await page.evaluate(() => (self as unknown as { somaApi: { internals: { estimateForTodo: (t: unknown, s: unknown) => Promise<unknown> } } }).somaApi.internals.estimateForTodo(
      { id: 'target', text: 'Set 9', subject_id: 'cs', assignment_id: 109, canvas_host: 'school.instructure.com' }, { id: 'cs', name: 'CS 61A' })) as Row;
    const pro = plan === 'active';
    const app = estimateFor({ taskId: 'target', title: 'Set 9', subjectId: 'cs', subjectName: 'CS 61A', assignmentId: 109, canvasHost: host },
      { history: db.timer_sessions as never, todos: db.todos.map(t => ({ id: String(t.id), text: String(t.text), status: t.status, subjectId: 'cs', date: '', assignmentId: Number(t.assignment_id), canvasHost: host })) as never },
      Object.values(snapshots) as never, { contentAware: pro });
    expect(!!app.content?.applied).toBe(pro);
    if (pro) expect(app.explanation).toBe('12 problems; your last 4 in Problem Sets had about 6');
    for (const e of [card.estimate, chips]) expect(e).toMatchObject({ lower: app.lowerMinutes, upper: app.upperMinutes, explanation: app.explanation });
    expect(scheduler).toMatchObject({ lowerMinutes: app.lowerMinutes, upperMinutes: app.upperMinutes, planningMinutes: app.planningMinutes });
    expect(card.estimate.minutes).toBe(app.planningMinutes);
    // The plan is asked once for all of it (kept 10 minutes), and viewing wrote nothing.
    expect(db.calls.filter(c => c === 'POST plan')).toHaveLength(1);
    expect(db.calls.filter(c => c.startsWith('PATCH') || c.startsWith('POST /rest'))).toHaveLength(0);
  });
}

for (const plan of ['active', 'free', 'fail'] as const) {
  test(`adaptive (Stage 4B, plan ${plan}): card, chips, scheduler and app agree; only Pro gets the correction; viewing writes nothing`, async ({ page }) => {
    const db = emptyDb();
    const host = 'school.instructure.com';
    db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
    // Eight finished homework sets, each predicted 60–90 before its work began, each taking 105 (steady under-prediction).
    const T = Date.UTC(2026, 10, 1, 17);
    const done = Array.from({ length: 8 }, (_, i) => ({ id: `h${i}`, text: `Homework ${i + 1}`, assignment_id: 300 + i, start: T + i * 86_400_000 }));
    db.todos = [
      ...done.map(t => ({ id: t.id, user_id: 'u1', text: t.text, status: 'done', subject_id: 'cs', assignment_id: t.assignment_id, canvas_host: host,
        original_estimate_low_minutes: 60, original_estimate_high_minutes: 90, original_estimate_planning_minutes: 85, estimate_method: 'range-v3:course-type', estimated_at: new Date(t.start - 3_600_000).toISOString() })),
      { id: 'target', user_id: 'u1', text: 'Homework 9', status: 'nothing', subject_id: 'cs', assignment_id: 309, canvas_host: host, due_date: '2026-12-20T07:59:00Z' },
    ];
    db.timer_sessions = done.map((t, i) => ({ id: `s${i}`, user_id: 'u1', subject_id: 'cs', task_text: t.text, todo_id: t.id, duration_seconds: 105 * 60, date: new Date(t.start).toISOString().slice(0, 10), start_time: new Date(t.start).toISOString().replace('Z', '') }));
    await worker(page, db, { plan });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const meta = { courseId: 61, assignmentId: 309, title: 'Homework 9', courseName: 'COMPSCI 61A', dueAt: '2026-12-20T07:59:00Z' };
    const card = await api(page, { type: 'soma_info', assignmentId: 309, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 9', meta }, CANVAS) as { estimate: Row };
    const chips = ((await batch(page, [meta])) as { results: Record<string, Row> }).results['61:309'];
    const scheduler = await page.evaluate(() => (self as unknown as { somaApi: { internals: { estimateForTodo: (t: unknown, s: unknown) => Promise<unknown> } } }).somaApi.internals.estimateForTodo(
      { id: 'target', text: 'Homework 9', subject_id: 'cs', assignment_id: 309, canvas_host: 'school.instructure.com' }, { id: 'cs', name: 'CS 61A' })) as Row;
    const pro = plan === 'active';
    const todos = db.todos.map(t => ({ id: String(t.id), text: String(t.text), status: t.status, subjectId: 'cs', date: '', assignmentId: Number(t.assignment_id), canvasHost: host,
      ...(t.original_estimate_planning_minutes ? { originalEstimate: { low: t.original_estimate_low_minutes, high: t.original_estimate_high_minutes, planning: t.original_estimate_planning_minutes, method: t.estimate_method, at: t.estimated_at } } : {}) }));
    const app = estimateFor({ taskId: 'target', title: 'Homework 9', subjectId: 'cs', subjectName: 'CS 61A', assignmentId: 309, canvasHost: host },
      { history: db.timer_sessions as never, todos: todos as never }, [], { contentAware: pro, adaptive: pro });
    expect(!!app.adaptive?.applied).toBe(pro);
    for (const e of [card.estimate, chips]) expect(e).toMatchObject({ lower: app.lowerMinutes, upper: app.upperMinutes, explanation: app.explanation });
    expect(scheduler).toMatchObject({ lowerMinutes: app.lowerMinutes, upperMinutes: app.upperMinutes, planningMinutes: app.planningMinutes });
    expect(db.calls.filter(c => c.startsWith('PATCH') || c.startsWith('POST /rest'))).toHaveLength(0);
  });
}

test('Focus: start, pause and stop share Soma’s timer row and save the sitting under Soma’s own id', async ({ page }) => {
  const db = emptyDb();
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const started = await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subjectName: 'CS 61A', task: 'Homework 3' });
  expect(started).toMatchObject({ ok: true, timer: { subjectId: 'cs', task: 'Homework 3', paused: false } });
  expect(db.active_timer).toHaveLength(1);
  expect(db.active_timer[0]).toMatchObject({ user_id: 'u1', subject_id: 'cs', task_text: 'Homework 3', is_paused: false, accumulated_seconds: 0 });

  // Started 25 minutes ago (as if in the app, or on a phone).
  const start = new Date(Date.now() - 25 * 60_000).toISOString();
  Object.assign(db.active_timer[0], { session_start_time: start, start_time: start });
  // A second start doesn't replace a running session.
  expect(await api(page, { type: 'soma_timer', action: 'start', subjectId: 'bio', task: 'Other' })).toMatchObject({ timer: { task: 'Homework 3' } });
  const paused = await api(page, { type: 'soma_timer', action: 'pause' }) as { timer: { paused: boolean; elapsed: number } };
  expect(paused.timer.paused).toBe(true);
  expect(paused.timer.elapsed).toBeGreaterThanOrEqual(25 * 60);
  expect(db.active_timer[0].is_paused).toBe(true);

  expect(await api(page, { type: 'soma_timer', action: 'stop' })).toEqual({ ok: true, timer: null });
  expect(db.active_timer).toHaveLength(0);
  expect(db.timer_sessions).toHaveLength(1);
  const s = db.timer_sessions[0];
  expect(s).toMatchObject({ user_id: 'u1', subject_id: 'cs', subject_name: 'CS 61A', task_text: 'Homework 3', start_time: new Date(start).toISOString() });
  expect(Number(s.duration_seconds)).toBeGreaterThanOrEqual(25 * 60);
  // TimerContext's finishSession id: a stop in the app as well saves the same row, not a second one.
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cs:${new Date(start).toISOString()}`)));
  const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  expect(s.id).toBe(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`);
});

test('links: a task added from Canvas keeps its site and course; its focus session records the task and assignment', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  // The site comes from the browser's record of the page, not from the message.
  const added = await api(page, { type: 'soma_add', assignmentId: 900, courseId: 61, title: 'Homework 3', dueAt: null, subjectId: 'cs', canvas_host: 'evil.example.com' }, { tab: { url: 'https://school.instructure.com/courses/61/assignments/900' } }) as { id: string };
  expect(db.todos[0]).toMatchObject({ id: added.id, assignment_id: 900, canvas_host: 'school.instructure.com', canvas_course_id: 61 });
  await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subjectName: 'CS 61A', task: 'Homework 3', todoId: added.id });
  expect(db.active_timer[0].todo_id).toBe(added.id);
  const start = new Date(Date.now() - 10 * 60_000).toISOString();
  Object.assign(db.active_timer[0], { session_start_time: start, start_time: start });
  await api(page, { type: 'soma_timer', action: 'stop' });
  expect(db.timer_sessions[0]).toMatchObject({ todo_id: added.id, canvas_host: 'school.instructure.com', canvas_course_id: 61, canvas_assignment_id: 900 });
});

test('links: no task id guessed when two tasks share a title; before the migration, sessions save without the new columns', async ({ page }) => {
  const db = emptyDb();
  db.todos = [
    { id: '11111111-1111-4111-8111-111111111111', user_id: 'u1', subject_id: 'cs', text: 'Homework 3', assignment_id: null },
    { id: '22222222-2222-4222-8222-222222222222', user_id: 'u1', subject_id: 'cs', text: 'Homework 3', assignment_id: null },
  ];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subjectName: 'CS 61A', task: 'Homework 3' });
  { const at = new Date(Date.now() - 60_000).toISOString(); Object.assign(db.active_timer[0], { session_start_time: at, start_time: at }); }
  await api(page, { type: 'soma_timer', action: 'stop' });
  expect(db.timer_sessions[0].todo_id).toBeUndefined();
  expect(db.timer_sessions[0].task_text).toBe('Homework 3');

  // A database without the new columns: everything still saves, as before.
  db.noLinkColumns = true;
  const one = '11111111-1111-4111-8111-111111111111';
  db.todos = [db.todos[0]];
  expect(await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subjectName: 'CS 61A', task: 'Homework 3', todoId: one })).toMatchObject({ ok: true });
  { const at = new Date(Date.now() - 120_000).toISOString(); Object.assign(db.active_timer[0], { session_start_time: at, start_time: at }); }
  expect(await api(page, { type: 'soma_timer', action: 'stop' })).toEqual({ ok: true, timer: null });
  expect(db.timer_sessions).toHaveLength(2);
  expect(db.timer_sessions[1].todo_id).toBeUndefined();
  const added = await api(page, { type: 'soma_add', assignmentId: 901, courseId: 61, title: 'Lab 2', dueAt: null, subjectId: 'cs' }, { tab: { url: 'https://school.instructure.com/courses/61/assignments/901' } });
  expect(added).toMatchObject({ ok: true, already: false });
  expect(db.todos.find(t => t.assignment_id === 901)?.canvas_host).toBeUndefined();
});

test('Focus: a change made elsewhere between read and write is never overwritten', async ({ page }) => {
  const db = emptyDb();
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  await api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subjectName: 'CS 61A', task: 'Homework 3' });
  // The app writes the row between this extension's read and its write.
  await page.route(`${SUPA}/rest/v1/active_timer?select=*&user_id=eq.u1&limit=1`, async route => {
    const read = { ...db.active_timer[0] };
    Object.assign(db.active_timer[0], { task_text: 'Essay', updated_at: new Date(Date.now() + 5000).toISOString() });
    await route.fulfill({ json: [read], headers: { 'Access-Control-Allow-Origin': '*' } });
  }, { times: 1 });
  const r = await api(page, { type: 'soma_timer', action: 'pause' }) as { timer: { task: string; paused: boolean } };
  expect(db.active_timer[0]).toMatchObject({ task_text: 'Essay', is_paused: false });
  expect(r.timer).toMatchObject({ task: 'Essay', paused: false });
  // Stop on a stale read saves nothing and leaves the other session running.
  await page.route(`${SUPA}/rest/v1/active_timer?select=*&user_id=eq.u1&limit=1`, async route => {
    const read = { ...db.active_timer[0] };
    Object.assign(db.active_timer[0], { updated_at: new Date(Date.now() + 9000).toISOString() });
    await route.fulfill({ json: [read], headers: { 'Access-Control-Allow-Origin': '*' } });
  }, { times: 1 });
  await api(page, { type: 'soma_timer', action: 'stop' });
  expect(db.timer_sessions).toHaveLength(0);
  expect(db.active_timer).toHaveLength(1);
});

test('the session refreshes on its own, and a refused refresh signs the extension out', async ({ page }) => {
  const db = emptyDb();
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  type Internals = { readAuth: () => Promise<Row>; writeAuth: (a: Row, fresh: boolean) => Promise<void> };
  const expire = () => page.evaluate(async () => {
    const i = (self as unknown as { somaApi: { internals: Internals } }).somaApi.internals;
    await i.writeAuth({ ...(await i.readAuth()), expiresAt: Date.now() + 1000 }, false);
  });
  // The session is kept where content scripts can't read it: not in chrome.storage.local.
  const local = () => page.evaluate(() => JSON.stringify((window as unknown as { __store: unknown }).__store));
  expect(await local()).not.toContain('"a1"');
  expect(await local()).not.toContain('"r1"');
  expect(await local()).toContain('somaSignedIn');
  await expire();
  expect(await api(page, { type: 'soma_timer', action: 'get' })).toEqual({ ok: true, timer: null });
  expect(db.refreshes).toBe(1);
  await expire();
  db.revoked = true;
  expect(await api(page, { type: 'soma_timer', action: 'get' })).toMatchObject({ ok: false, signedOut: true });
  expect(await api(page, { type: 'soma_account' })).toEqual({ ok: true, account: null });
});

// ── Scheduling from the extension (extension/schedule.js) ──────────────────

test('the bundled scheduler is the app’s, as built from src/lib/taskScheduler.ts', async () => {
  const { bundle } = await import('../extension/build-scheduler.mjs');
  // Out of date: run `npm run build:extension-scheduler` and commit extension/scheduler.js.
  expect(await bundle()).toBe(read('extension/scheduler.js'));
});

const day = (n: number, hh: number, mm = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); d.setHours(hh, mm, 0, 0); return d; };
const mins = (r: Row) => (Date.parse(String(r.end_time)) - Date.parse(String(r.start_time))) / 60000;
const sched = (db: Db) => db.todo_sessions.filter(s => s.todo_id === db.todos[0]?.id);

async function plannerWorld(page: Page, db: Db, calendar?: Row[] | 'fail', onCalendar?: () => Promise<void>) {
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  db.settings = [{ user_id: 'u1', data: { studyWindow: { start: '08:00', end: '23:00' }, schedule: { finishEarly: 0 } } }];
  await worker(page, db, { planner: true, calendar, onCalendar });
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
}

test('4E H2: another school’s task with the same assignment id is not this one; a legacy task with no site still counts', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const tab = { tab: { url: 'https://school.instructure.com/courses/61/assignments/900' } };
  db.todos = [{ id: 'theirs', user_id: 'u1', text: 'Lab 900', status: 'done', subject_id: 'cs', assignment_id: 900, canvas_host: 'other.instructure.com' }];
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' }, tab);
  expect(info).toMatchObject({ ok: true, todo: null });
  const added = await api(page, { type: 'soma_add', assignmentId: 900, courseId: 61, title: 'Homework 3', dueAt: null, subjectId: 'cs' }, tab);
  expect(added).toMatchObject({ ok: true, already: false });
  expect(db.todos.find(t => t.id === added.id)).toMatchObject({ assignment_id: 900, canvas_host: 'school.instructure.com' });
  // Now this site's task is found, done or not, and adding again is "already".
  expect(await api(page, { type: 'soma_add', assignmentId: 900, courseId: 61, title: 'Homework 3', dueAt: null, subjectId: 'cs' }, tab)).toMatchObject({ ok: true, already: true, id: added.id });
  expect(await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' }, tab)).toMatchObject({ ok: true, todo: { id: added.id } });

  // A legacy task (saved before sites were recorded) is never copied.
  const db2 = emptyDb();
  db2.subjects = db.subjects;
  const page2 = await page.context().newPage();
  await worker(page2, db2);
  await connect(page2, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  db2.todos = [{ id: 'old', user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900 }];
  expect(await api(page2, { type: 'soma_add', assignmentId: 900, courseId: 61, title: 'Homework 3', dueAt: null, subjectId: 'cs' }, tab)).toMatchObject({ ok: true, already: true, id: 'old' });
});

test('4E D3: Canvas work marked done in Soma on another device shows done on its Canvas page', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  // The record the app keeps when there was no task (canvasCompletion.recordCanvasDone).
  db.todos = [{ id: 'rec', user_id: 'u1', text: 'Homework 3', status: 'done', subject_id: 'cs', assignment_id: 900, canvas_host: 'school.instructure.com', auto_schedule: false }];
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' }, { tab: { url: 'https://school.instructure.com/courses/61/assignments/900' } });
  expect(info).toMatchObject({ ok: true, todo: { id: 'rec', done: true } });
});

// ── Stage 4E Phase A: the extension's planner writes like the app's runner ──

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hw3 = (extra: Row = {}): Row => ({ id: 't1', user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900, due_date: day(3, 23, 59).toISOString(), estimated_minutes: 60, auto_schedule: true, kind: 'homework', ...extra });
const info3 = (page: Page, dueAt = day(3, 23, 59).toISOString()) => api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3', dueAt });
/** The planner's own answer (the panel only gets a summary of it). */
const plan3 = (page: Page) => page.evaluate(() => (self as unknown as { somaPlanner: { refresh: (id: string, s: null, o: unknown) => Promise<Row> } }).somaPlanner.refresh('t1', null, { force: true }));

test('4E D1: a sitting checked off on another device between the read and the write is never moved or deleted', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  db.todos = [hw3()];
  const was = { start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString() };
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(day(-1, 0)), ...was, done_at: null, pinned: false }];
  // The planner read s1 as missed; the app checks it off before the move lands.
  db.beforeWrite = (method, table) => { if (table === 'todo_sessions') { const s = db.todo_sessions.find(x => x.id === 's1'); if (s && !s.done_at) s.done_at = new Date().toISOString(); } };
  const r = await plan3(page);
  const s1 = db.todo_sessions.find(x => x.id === 's1')!;
  expect(s1).toMatchObject({ ...was });
  expect(s1.done_at).toBeTruthy();
  expect(r).toMatchObject({ planned: true, wrote: true });
  expect(r.stale).toBeGreaterThanOrEqual(1);
  // Every move and delete was conditional on the row as read.
  const writes = db.calls.filter(c => /^(PATCH|DELETE) \/rest\/v1\/todo_sessions/.test(c));
  expect(writes.length).toBeGreaterThan(0);
  for (const w of writes) expect(w).toContain('done_at=is.null');
});

test('4E D1: an extra sitting checked off meanwhile is not deleted; one moved elsewhere meanwhile is not moved back', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  db.todos = [hw3()];
  // Two upcoming hours for a one-hour task: the planner takes one off.
  db.todo_sessions = [
    { id: 'a', user_id: 'u1', todo_id: 't1', date: ymd(day(1, 0)), start_time: day(1, 10).toISOString(), end_time: day(1, 11).toISOString(), done_at: null, pinned: false },
    { id: 'b', user_id: 'u1', todo_id: 't1', date: ymd(day(2, 0)), start_time: day(2, 10).toISOString(), end_time: day(2, 11).toISOString(), done_at: null, pinned: false },
  ];
  db.beforeWrite = (method, table, url) => {
    if (table !== 'todo_sessions' || method !== 'DELETE') return;
    const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
    const s = db.todo_sessions.find(x => x.id === id);
    if (s) s.done_at = new Date().toISOString();
  };
  await info3(page);
  expect(db.todo_sessions.map(s => s.id).sort()).toEqual(['a', 'b']);

  // Moved by the app meanwhile: the start no longer matches, so the planner's move is refused.
  const db2 = emptyDb();
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db2);
  db2.todos = [hw3()];
  db2.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(day(-1, 0)), start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString(), done_at: null, pinned: false }];
  const theirs = day(2, 15).toISOString();
  db2.beforeWrite = (method, table) => { if (table === 'todo_sessions' && method === 'PATCH') { const s = db2.todo_sessions.find(x => x.id === 's1')!; if (s.start_time !== theirs) { s.start_time = theirs; s.end_time = day(2, 16).toISOString(); } } };
  await info3(page2);
  expect(db2.todo_sessions.find(x => x.id === 's1')!.start_time).toBe(theirs);
});

test('4E D1: two clients planning the same new task at once leave one set of sittings, not two', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db);
  db.todos = [hw3()];
  await Promise.all([info3(page), info3(page2)]);
  const mine = sched(db);
  expect(mine.reduce((n, s) => n + mins(s), 0)).toBe(60);
  expect(new Set(mine.map(s => s.id)).size).toBe(mine.length);
  // New sittings carry the runner's deterministic id (v5-shaped), not a random one.
  for (const s of mine) expect(String(s.id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('4E D1: signed out while planning, nothing of that plan is written', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db, [], async () => { await page.evaluate(() => (self as unknown as { somaApi: { handle: (m: unknown) => Promise<unknown> } }).somaApi.handle({ type: 'soma_disconnect' })); });
  db.todos = [hw3()];
  await info3(page);
  expect(sched(db)).toEqual([]);
});

test('4E D2: the account’s day holds and pins (user_marks) keep a sitting where the student put it', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  // Due tomorrow night now; its sitting is on day 4, which the student named ("do it Thursday").
  const due = day(1, 23, 59).toISOString();
  db.todos = [hw3({ due_date: due })];
  const at = { start_time: day(4, 10).toISOString(), end_time: day(4, 11).toISOString() };
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(day(4, 0)), ...at, done_at: null, pinned: false }];
  db.user_marks = [{ user_id: 'u1', kind: 'pin', key: `t1@${ymd(day(4, 0))}`, on_date: ymd(day(4, 0)) }];
  await info3(page, due);
  expect(db.todo_sessions.find(x => x.id === 's1')).toMatchObject(at);

  // A time pin (key with the time) holds the same way.
  db.user_marks = [{ user_id: 'u1', kind: 'pin', key: `t1@${ymd(day(4, 0))}T10:00`, on_date: ymd(day(4, 0)) }];
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db);
  await info3(page2, due);
  expect(db.todo_sessions.find(x => x.id === 's1')).toMatchObject(at);

  // Without a hold it moves before the due date (the control).
  db.user_marks = [];
  const page3 = await page.context().newPage();
  await plannerWorld(page3, db);
  await info3(page3, due);
  expect(Date.parse(String(db.todo_sessions.find(x => x.id === 's1')!.end_time))).toBeLessThanOrEqual(Date.parse(due));
});

test('4E D2: holds that can’t be read: the plan is worked out but nothing is written; no holds table: plans as before', async ({ page }) => {
  const db = emptyDb();
  db.user_marks = [];
  db.failTables = ['user_marks'];
  await plannerWorld(page, db);
  db.todos = [hw3()];
  const was = { start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString() };
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(day(-1, 0)), ...was, done_at: null, pinned: false }];
  const r = await plan3(page);
  expect(db.todo_sessions.find(x => x.id === 's1')).toMatchObject(was);
  expect(r).toMatchObject({ planned: true, wrote: false, skipped: 'holds' });

  const db2 = emptyDb(); // no user_marks table at all (404)
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db2);
  db2.todos = [hw3()];
  db2.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(day(-1, 0)), ...was, done_at: null, pinned: false }];
  await info3(page2);
  expect(Date.parse(String(db2.todo_sessions.find(x => x.id === 's1')!.start_time))).toBeGreaterThan(Date.now() - 60000);
});

test('4E D6: Focus logged under the task’s id counts after a rename; old sessions without an id still count by title', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  db.todos = [hw3()];
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(day(-1, 0)), start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString(), done_at: null, pinned: false }];
  // 30 minutes two days ago under the task's old name, saved with its id.
  db.timer_sessions = [{ user_id: 'u1', subject_id: 'cs', todo_id: 't1', task_text: 'HW three', start_time: day(-2, 9).toISOString(), end_time: day(-2, 9, 30).toISOString(), duration_seconds: 1800 }];
  await info3(page);
  const ahead = sched(db).filter(s => !s.done_at && Date.parse(String(s.end_time)) > Date.now());
  expect(ahead.reduce((n, s) => n + mins(s), 0)).toBe(30);

  // A legacy session (no todo_id) under the current title counts; one for another task's id doesn't.
  const db2 = emptyDb();
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db2);
  db2.todos = [hw3()];
  db2.todo_sessions = [{ ...db.todo_sessions[0], start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString() }];
  db2.timer_sessions = [
    { user_id: 'u1', subject_id: 'cs', todo_id: null, task_text: 'Homework 3', start_time: day(-2, 9).toISOString(), end_time: day(-2, 9, 30).toISOString(), duration_seconds: 1800 },
    { user_id: 'u1', subject_id: 'cs', todo_id: 'other', task_text: 'Homework 3', start_time: day(-3, 9).toISOString(), end_time: day(-3, 9, 30).toISOString(), duration_seconds: 1800 },
  ];
  await info3(page2);
  const ahead2 = sched(db2).filter(s => !s.done_at && Date.parse(String(s.end_time)) > Date.now());
  expect(ahead2.reduce((n, s) => n + mins(s), 0)).toBe(30);
});

test('schedule: Add to Soma places its sittings before it’s due, around the calendar and other blocks', async ({ page }) => {
  const db = emptyDb();
  const lecture = { summary: 'Lecture', start: { dateTime: day(2, 8).toISOString() }, end: { dateTime: day(2, 23).toISOString() } };
  db.todo_sessions = [{ id: 'other', user_id: 'u1', todo_id: 'x', date: '', start_time: day(1, 8).toISOString(), end_time: day(1, 23).toISOString() }];
  await plannerWorld(page, db, [lecture]);
  const due = day(3, 23, 59).toISOString();
  const r = await api(page, { type: 'soma_add', assignmentId: 900, title: 'Homework 3', dueAt: due, subjectId: 'cs', minutes: 90 });
  expect(r).toMatchObject({ ok: true, already: false, short: 0 });
  const mine = sched(db);
  expect(mine.reduce((n, s) => n + mins(s), 0)).toBe(90);
  for (const s of mine) {
    expect(Date.parse(String(s.end_time))).toBeLessThanOrEqual(Date.parse(due));
    expect(Date.parse(String(s.start_time))).toBeGreaterThanOrEqual(Date.now() - 60000);
    // Not on day 1 (another block all day) or day 2 (an event all day).
    expect([day(1, 0).toDateString(), day(2, 0).toDateString()]).not.toContain(new Date(String(s.start_time)).toDateString());
  }
  expect(r.nextAt).toBe(mine.map(s => String(s.start_time)).sort()[0]);
});

test('schedule: a sitting that passed without Focus moves before it’s due; one that was focused stays', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  db.todos = [{ id: 't1', user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900, due_date: day(3, 23, 59).toISOString(), estimated_minutes: 60, auto_schedule: true, kind: 'homework' }];
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: '', start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString(), done_at: null, pinned: false }];
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3', dueAt: day(3, 23, 59).toISOString() });
  const s1 = db.todo_sessions.find(s => s.id === 's1')!;
  expect(Date.parse(String(s1.start_time))).toBeGreaterThan(Date.now() - 60000);
  expect(mins(s1)).toBe(60);
  expect(info).toMatchObject({ ok: true, nextAt: s1.start_time, schedule: { planned: true, short: 0 } });

  // Focused during the missed time: it was done then, so nothing moves.
  const db2 = emptyDb();
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db2);
  db2.todos = [{ ...db.todos[0] }];
  db2.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: '', start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString(), done_at: null, pinned: false }];
  db2.timer_sessions = [{ user_id: 'u1', subject_id: 'cs', task_text: 'Homework 3', start_time: day(-1, 10).toISOString(), end_time: day(-1, 11).toISOString(), duration_seconds: 3600 }];
  await api(page2, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' });
  expect(db2.todo_sessions.find(s => s.id === 's1')!.start_time).toBe(day(-1, 10).toISOString());
});

test('schedule: when the due date moves earlier, sittings after it move before it', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  // Was due in 5 days with a sitting on day 4; Canvas now says it's due tomorrow night.
  const due = day(1, 23, 59).toISOString();
  db.todos = [{ id: 't1', user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900, due_date: due, estimated_minutes: 60, auto_schedule: true, kind: 'homework' }];
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: '', start_time: day(4, 10).toISOString(), end_time: day(4, 11).toISOString(), done_at: null, pinned: false }];
  await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3', dueAt: due });
  const mine = sched(db);
  expect(mine.reduce((n, x) => n + mins(x), 0)).toBe(60);
  for (const x of mine) expect(Date.parse(String(x.end_time))).toBeLessThanOrEqual(Date.parse(due));
});

test('schedule: with no study time left before it’s due, nothing lands after the due date and the shortfall is told', async ({ page }) => {
  const db = emptyDb();
  // Every hour from now until well past the due date is taken.
  const busy = { summary: 'Trip', start: { dateTime: day(-1, 0).toISOString() }, end: { dateTime: day(4, 0).toISOString() } };
  await plannerWorld(page, db, [busy]);
  const due = day(2, 23, 59).toISOString();
  const r = await api(page, { type: 'soma_add', assignmentId: 900, title: 'Homework 3', dueAt: due, subjectId: 'cs', minutes: 120 });
  expect(r).toMatchObject({ ok: true, already: false });
  expect(Number(r.short)).toBe(120);
  for (const x of sched(db)) expect(Date.parse(String(x.end_time))).toBeLessThanOrEqual(Date.parse(due));
});

test('schedule: if the calendar can’t be read, nothing is placed or moved', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db, 'fail');
  const r = await api(page, { type: 'soma_add', assignmentId: 900, title: 'Homework 3', dueAt: day(3, 23, 59).toISOString(), subjectId: 'cs', minutes: 90 });
  expect(r).toMatchObject({ ok: true, nextAt: null });
  expect(sched(db)).toHaveLength(0);
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3' });
  expect(info).toMatchObject({ schedule: { planned: false, reason: 'calendar' } });
});

test('schedule: not added yet, the card previews where it would go and whether it fits, writing nothing', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Homework 3', dueAt: day(3, 23, 59).toISOString() });
  expect(info).toMatchObject({ todo: null, nextAt: null, schedule: { planned: true, short: 0 } });
  expect(typeof (info.schedule as Row).nextAt).toBe('string');
  expect(db.todos).toHaveLength(0);
  expect(db.todo_sessions).toHaveLength(0);
  // Seven days of open time for Pick a time.
  expect(((info.schedule as Row).days as { list: unknown[] }).list).toHaveLength(7);
  // A project (4h typical) due in an hour: says how much won't fit.
  const tight = await api(page, { type: 'soma_info', assignmentId: 901, courseId: 61, courseName: 'COMPSCI 61A', title: 'Final project', dueAt: new Date(Date.now() + 60 * 60000).toISOString() });
  expect(((tight.schedule as Row).short as number)).toBeGreaterThan(0);
});

test('schedule: Pick a time adds the task with a pinned sitting there, and the rest is planned around it', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  const start = day(2, 15).toISOString();
  const r = await api(page, { type: 'soma_pick', assignmentId: 900, title: 'Homework 3', dueAt: day(3, 23, 59).toISOString(), subjectId: 'cs', start, minutes: 60, guess: 90 });
  expect(r).toMatchObject({ ok: true });
  expect(db.todos).toHaveLength(1);
  const pinned = sched(db).find(s => s.pinned)!;
  expect(pinned).toMatchObject({ start_time: start, end_time: day(2, 16).toISOString() });
  // 90 minutes in all: the pick covers 60, other sittings the rest.
  expect(sched(db).reduce((n, s) => n + mins(s), 0)).toBe(90);
  // Never on top of another block.
  const again = await api(page, { type: 'soma_pick', assignmentId: 900, title: 'Homework 3', dueAt: day(3, 23, 59).toISOString(), subjectId: 'cs', start: day(2, 15, 30).toISOString(), minutes: 30, guess: 90 });
  expect(again).toMatchObject({ ok: false, error: 'Something else is planned then.' });
});

test('schedule: sessions placed by hand are the plan: pinned, named ones become steps, the length is theirs', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  db.todos = [{ id: 'x', user_id: 'u1', text: 'Physics reading', status: 'nothing', subject_id: 'cs' }];
  db.todo_sessions = [{ id: 'other', user_id: 'u1', todo_id: 'x', date: '', start_time: day(2, 18).toISOString(), end_time: day(2, 19).toISOString() }];
  // The calendar shows the other block by its name.
  const info = await api(page, { type: 'soma_info', assignmentId: 900, courseId: 61, courseName: 'COMPSCI 61A', title: 'Essay 2', dueAt: day(4, 23, 59).toISOString() });
  const cal = (info.schedule as Row).calendar as { days: unknown[]; blocks: Row[]; sessions: Row[] };
  expect(cal.days.length).toBeGreaterThanOrEqual(14);
  expect(cal.blocks).toContainEqual(expect.objectContaining({ label: 'Physics reading', kind: 'block' }));
  expect(cal.sessions.length).toBeGreaterThan(0);

  const r = await api(page, { type: 'soma_sessions', assignmentId: 900, title: 'Essay 2', dueAt: day(4, 23, 59).toISOString(), subjectId: 'cs', split: true,
    sessions: [{ start: day(2, 15).toISOString(), minutes: 60, title: 'Outline' }, { start: day(3, 15).toISOString(), minutes: 90, title: '' }] });
  expect(r).toMatchObject({ ok: true, saved: 2 });
  const todo = db.todos.find(t => t.text === 'Essay 2')!;
  expect(todo).toMatchObject({ estimated_minutes: 150, sitting_count: 2 });
  expect((todo.steps as Row[]).map(x => x.title)).toEqual(['Outline', 'Session 2']);
  const mine = db.todo_sessions.filter(x => x.todo_id === todo.id);
  expect(mine).toHaveLength(2);
  expect(mine.every(x => x.pinned === true)).toBe(true);
  expect(mine.map(x => x.step_id).sort()).toEqual((todo.steps as Row[]).map(x => x.id).sort());
  // Never on top of another block.
  const clash = await api(page, { type: 'soma_sessions', assignmentId: 900, title: 'Essay 2', dueAt: day(4, 23, 59).toISOString(), subjectId: 'cs', split: false,
    sessions: [{ start: day(2, 18, 30).toISOString(), minutes: 60 }] });
  expect(clash).toMatchObject({ ok: false, error: 'Something else is planned then.' });
  // Placed again as one session: it replaces the two.
  expect(await api(page, { type: 'soma_sessions', assignmentId: 900, title: 'Essay 2', dueAt: day(4, 23, 59).toISOString(), subjectId: 'cs', split: false,
    sessions: [{ start: day(3, 9).toISOString(), minutes: 120 }] })).toMatchObject({ ok: true, saved: 1 });
  expect(db.todo_sessions.filter(x => x.todo_id === todo.id)).toHaveLength(1);
  expect(db.todos.find(t => t.id === todo.id)).toMatchObject({ estimated_minutes: 120, sitting_count: 1, steps: null });
});

test('a new Soma course from the card: named after the Canvas course, not linked by its id, never a duplicate', async ({ page }) => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#ef5350', archived: false }];
  await worker(page, db);
  await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  const r = await api(page, { type: 'soma_course', name: 'Span 4 Hon P' });
  expect(r).toMatchObject({ ok: true, name: 'Span 4 Hon P' });
  expect(db.subjects).toHaveLength(2);
  expect(db.subjects[1]).toMatchObject({ user_id: 'u1', name: 'Span 4 Hon P', color: '#42a5f5', archived: false });
  expect(db.subjects[1].canvas_course_id).toBeUndefined();
  expect(await api(page, { type: 'soma_course', name: 'span 4 hon p' })).toMatchObject({ ok: true, id: r.id });
  expect(db.subjects).toHaveLength(2);
});

// ── The panel on a Canvas assignment page ───────────────────────────────────

type CanvasData = { assignment?: Row; course?: Row; groups?: Row[] | null; settings?: Row; path?: string; pill?: boolean };
async function canvasPage(page: Page, replies: Record<string, unknown>, data: CanvasData = {}) {
  const sent: Row[] = [];
  await page.route('https://school.instructure.com/**', route => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/api/v1/courses/61/assignments/900') return route.fulfill({ contentType: 'application/json', body: 'while(1);' + JSON.stringify({ id: 900, name: 'Homework 3 <img src=x onerror=alert(1)>', due_at: '2026-12-09T07:59:00Z', submission_types: ['online_upload'], points_possible: 10, ...data.assignment }) });
    if (p === '/api/v1/courses/61') return route.fulfill({ json: { id: 61, name: 'COMPSCI 61A', ...data.course } });
    if (p === '/api/v1/courses/61/assignment_groups') return data.groups ? route.fulfill({ json: data.groups }) : route.fulfill({ status: 404, json: {} });
    return route.fulfill({ contentType: 'text/html', body: '<html><body><div id="application" class="ic-app"><div id="assignment_show"><h1 class="assignment-title">Homework 3</h1><ul class="student-assignment-overview"><li>Due Dec 9</li></ul><div class="description">Do it.</div></div></div></body></html>' });
  });
  await page.exposeFunction('__reply', (msg: Row) => {
    sent.push(msg);
    const r = replies[msg.type === 'soma_timer' ? `timer_${msg.action}` : String(msg.type)];
    return (typeof r === 'function' ? (r as (m: Row[]) => unknown)(sent) : r) ?? { ok: false };
  });
  await page.addInitScript(settings => {
    (window as unknown as { chrome: unknown }).chrome = {
      runtime: { sendMessage: (m: unknown) => (window as unknown as { __reply: (m: unknown) => Promise<unknown> }).__reply(m) },
      storage: { onChanged: { addListener: (f: unknown) => { const w = window as unknown as { __ls?: unknown[] }; (w.__ls ||= []).push(f); } }, ...(settings ? { local: { get: async () => ({ settings }), set: async () => {} } } : {}) },
    };
  }, data.settings ?? null);
  await page.goto(`https://school.instructure.com${data.path ?? '/courses/61/assignments/900'}`);
  for (const f of ['estimate.js', 'estimator.js', 'canvas-meta.js', 'facts.js', 'session-picker.js', 'panel.js', ...(data.pill ? ['focus-pill.js'] : [])]) await page.addScriptTag({ content: read(`extension/${f}`) });
  return sent;
}

test('panel signed out: only Connect Soma, no estimate and no Canvas reads; Not now puts it away', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/v1/')) reads.push(r.url()); });
  const sent = await canvasPage(page, { soma_account: { ok: true, account: null } });
  const card = page.locator('#soma-panel');
  const link = card.getByRole('link', { name: 'Connect Soma' });
  await expect(link).toHaveAttribute('href', 'https://somastudy.app/?ref=extension&extension=connect');
  // In the page, under the title and due date, not floating over it.
  expect(await page.evaluate(() => document.querySelector('.student-assignment-overview')?.nextElementSibling?.id)).toBe('soma-panel');
  // No generic estimate, no grade facts, nothing read from Canvas for them.
  await expect(card.getByText('Estimated time')).toBeHidden();
  await expect(card.getByText(/\d+h|\d+ min/)).toHaveCount(0);
  expect(reads).toEqual([]);
  expect(sent.map(m => m.type)).toEqual(['soma_account']);
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(card).toHaveCount(0);
});

test('panel: signing out elsewhere clears the card to Connect, with nothing personal left', async ({ page }) => {
  await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: { minutes: 115, lower: 90, upper: 120, range: '1h 30m–2h', explanation: 'Based on your last 5 homework assignments', source: 'type', sampleSize: 5 }, logged: 0 },
    timer_get: { ok: true, timer: null },
  });
  const card = page.locator('#soma-panel');
  await expect(card.getByText('1h 30m–2h', { exact: true })).toBeVisible();
  await page.evaluate(() => { for (const f of (window as unknown as { __ls: ((c: unknown, a: string) => void)[] }).__ls) f({ somaSignedIn: { oldValue: { gen: 'x' } } }, 'local'); });
  await expect(card.getByRole('link', { name: 'Connect Soma' })).toBeVisible();
  await expect(card.getByText('1h 30m–2h', { exact: true })).toBeHidden();
  await expect(card.getByText('CS 61A')).toBeHidden();
});

test('panel signed in: estimate from history, Add to Soma, and Start focus for this assignment', async ({ page }) => {
  const info = { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [{ id: 'cs', name: 'CS 61A' }], todo: null, estimate: { minutes: 115, lower: 90, upper: 120, range: '1h 30m–2h', explanation: 'Based on your last 5 homework assignments in CS 61A', source: 'course-type', sampleSize: 5 }, logged: 0 };
  const running = { subjectId: 'cs', subject: 'CS 61A', task: 'Homework 3 <img src=x onerror=alert(1)>', paused: false, elapsed: 0 };
  const replies: Record<string, unknown> = {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: info,
    // The account has the session once it's started (the card reloads after a start that added the task).
    timer_get: (sent: Row[]) => ({ ok: true, timer: sent.some(m => m.type === 'soma_timer' && m.action === 'start') ? running : null }),
    soma_add: { ok: true, id: 't1', already: false },
    timer_start: { ok: true, timer: running },
  };
  const sent = await canvasPage(page, replies);
  // The range and explanation as the background formatted them: the card works nothing out.
  // Stage 5B (option B, intended change): one strip; the plan and the reasoning sit in the Details drawer.
  await expect(page.getByText('1h 30m–2h', { exact: true })).toBeVisible();
  await expect(page.getByText('Not planned yet')).toBeHidden();
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('button', { name: 'Details' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Based on your last 5 homework assignments in CS 61A.')).toBeVisible();
  await expect(page.getByText('Not planned yet')).toBeVisible();
  await page.getByRole('button', { name: 'Add to Soma schedule' }).click();
  await expect.poll(() => sent.find(m => m.type === 'soma_add')).toMatchObject({ assignmentId: 900, subjectId: 'cs', dueAt: '2026-12-09T07:59:00Z' });
  await page.getByRole('button', { name: 'Start focusing' }).click();
  await expect.poll(() => sent.find(m => m.type === 'soma_timer' && m.action === 'start')).toMatchObject({ subjectId: 'cs', subjectName: 'CS 61A', assignmentId: 900 });
  await expect(page.locator('#soma-panel .strip').getByText('Focusing', { exact: true })).toBeVisible();
  await expect(page.getByRole('timer', { name: 'Focus time' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop and save' })).toBeVisible();
  // Canvas's title is text, never HTML.
  expect(await page.locator('img[src="x"]').count()).toBe(0);
});

test('panel: Focus running on something else: this card can’t start another, and never pauses or stops it (the floating timer does)', async ({ page }) => {
  await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: { id: 't1', text: 'Homework 3 <img src=x onerror=alert(1)>', done: false }, estimate: { minutes: 70, lower: 45, upper: 75, range: '45m–1h 15m', explanation: 'General estimate; Soma learns your pace', source: 'generic', sampleSize: 0 }, logged: 20, nextAt: new Date(new Date().setHours(23, 0, 0, 0)).toISOString() },
    timer_get: { ok: true, timer: { subjectId: 'bio', subject: 'Biology', task: 'Read chapter 4', paused: false, elapsed: 600 } },
  });
  // The next sitting Soma planned for it, on the strip.
  await expect(page.getByText(/^Today 11/)).toBeVisible();
  // Stage 5B (intended change): the other session shows in the floating Focus timer, not in this card.
  const focus = page.getByRole('button', { name: 'Start focusing' });
  await expect(focus).toBeDisabled();
  await expect(focus).toHaveAttribute('title', 'Focus is running on Read chapter 4');
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByText('Next sitting Today, 11', { exact: false })).toBeVisible();
  await expect(page.getByText('General estimate; Soma learns your pace. 20 min focused so far.')).toBeVisible();
});

// ── What the page says about the assignment (extension/facts.js) ──────────

function extensionFacts() {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/facts.js'), ctx);
  return ctx.somaFacts as {
    noPrep: (a: Row) => boolean; isDone: (a: Row) => boolean;
    worth: (g: Row[], id: number, weighted: boolean) => number | null;
    needs: (g: Row[], id: number, weighted: boolean, scale?: unknown) => { letter: string; percent: number; need: number; keep: boolean; up?: boolean }[];
    scaleFrom: (s: unknown) => { letter: string; min: number }[];
  };
}
const bare = (xs: { need: number }[]) => xs.map(({ need: _n, ...rest }) => rest);
const graded = (id: number, points: number, score: number, extra: Row = {}) => ({ id, name: `A${id}`, points_possible: points, submission: { score, workflow_state: 'graded' }, ...extra });
const open = (id: number, points: number, extra: Row = {}) => ({ id, name: `A${id}`, points_possible: points, submission: { score: null, workflow_state: 'unsubmitted' }, ...extra });

test('facts: no-prep items, done, what it is worth, and the score that keeps the letter', () => {
  const f = extensionFacts();
  expect(f.noPrep({ name: 'Participation', submission_types: ['online_upload'] })).toBe(true);
  expect(f.noPrep({ name: 'Week 3 attendance', submission_types: ['none'] })).toBe(true);
  expect(f.noPrep({ name: 'Discussion grade', submission_types: ['not_graded'] })).toBe(true);
  expect(f.noPrep({ name: 'Midterm 1', submission_types: ['on_paper'] })).toBe(false);
  expect(f.noPrep({ name: 'Midterm 1', submission_types: ['none'] })).toBe(false);   // nothing to hand in, plenty to study
  expect(f.noPrep({ name: 'Discussion 4: Ethics', submission_types: ['discussion_topic'] })).toBe(false);
  expect(f.noPrep({ name: 'Essay 2', submission_types: ['online_upload'] })).toBe(false);
  expect(f.isDone({ submission: { workflow_state: 'unsubmitted' } })).toBe(false);
  expect(f.isDone({ submission: { submitted_at: '2026-12-01T00:00:00Z', workflow_state: 'submitted' } })).toBe(true);
  expect(f.isDone({ submission: { excused: true } })).toBe(true);

  // Unweighted: points over all points. 20 of 200 = 10%.
  const flat = [{ id: 1, name: 'Homework', group_weight: 0, assignments: [graded(1, 100, 90), open(2, 20), open(3, 80, { omit_from_final_grade: false })] }];
  expect(f.worth(flat, 2, false)).toBeCloseTo(0.1);
  // 90/100 now (an A- on Canvas's scale). With 20 more points: (90 + 20x) / 120 >= 90% needs x >= 90%; an A (94%) needs 114%: out of reach.
  expect(bare(f.needs(flat, 2, false))).toEqual([{ letter: 'A-', percent: 90, keep: true }]);

  // Weighted: Exams 60%, Homework 40%. Homework 5 is 40 of the group's 80 points: 40% × 40/80 = 20%.
  const weighted = [
    { id: 1, name: 'Exams', group_weight: 60, assignments: [graded(10, 100, 90), open(11, 100)] },
    { id: 2, name: 'Homework', group_weight: 40, assignments: [graded(20, 40, 34), open(5, 40)] },
  ];
  expect(f.worth(weighted, 5, true)).toBeCloseTo(0.2);
  // Now 60×.9 + 40×.85 = 88% (B+). With HW5 at x: 54 + 40(34+40x)/80 = 71 + 20x: B+ (87) needs 80%, A- (90) needs 95%.
  expect(bare(f.needs(weighted, 5, true))).toEqual([{ letter: 'B+', percent: 80, keep: true }, { letter: 'A-', percent: 95, keep: false, up: true }]);
  // A coarser scale: 88% is a B, kept from 45%; an A (94) would need 115%, so it isn't offered.
  expect(bare(f.needs(weighted, 5, true, [{ letter: 'A', min: 94 }, { letter: 'B', min: 80 }, { letter: 'F', min: 0 }]))).toEqual([{ letter: 'B', percent: 45, keep: true }]);
  // Nothing graded yet: nothing to say.
  expect(bare(f.needs([{ id: 1, name: 'H', group_weight: 0, assignments: [open(1, 10), open(2, 10)] }], 1, false))).toEqual([]);
  // A course's own scale (0–1 values).
  expect(f.scaleFrom([{ name: 'P', value: 0.7 }, { name: 'NP', value: 0 }])).toEqual([{ letter: 'P', min: 70 }, { letter: 'NP', min: 0 }]);
});

test('panel: no card on work with nothing to prepare', async ({ page }) => {
  const sent = await canvasPage(page, { soma_account: { ok: true, account: { email: 'student@example.com' } } }, { assignment: { name: 'Participation', submission_types: ['none'] } });
  await page.waitForTimeout(500);
  await expect(page.locator('#soma-panel')).toHaveCount(0);
  expect(sent.map(m => m.type)).toEqual(['soma_account']);
});

test('panel: worth X% of your grade and the score that keeps the letter; the assignment’s group reaches the estimate', async ({ page }) => {
  const groups = [
    { id: 1, name: 'Exams', group_weight: 60, assignments: [graded(10, 100, 90, { name: 'Midterm' }), open(11, 100, { name: 'Final' })] },
    { id: 2, name: 'Problem Sets', group_weight: 40, assignments: [graded(20, 40, 34, { name: 'Homework 2' }), open(900, 40, { name: 'Homework 3 <img src=x onerror=alert(1)>' })] },
  ];
  const sent = await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'Typical for homework; Soma learns your pace', source: 'typical', sampleSize: 0 }, logged: 0 },
    timer_get: { ok: true, timer: null },
  }, { course: { apply_assignment_group_weights: true }, groups, assignment: { points_possible: 40, assignment_group_id: 2 } });
  await page.locator('#soma-panel').getByRole('button', { name: 'Details' }).click();
  const facts = page.locator('#soma-panel').locator('#facts');
  await expect(facts).toContainText('Worth 20% of your grade');
  // The next grade up by default (B+ to A-: 95% of 40), in points; the share of the grade stays a percent.
  const aim = facts.getByRole('textbox', { name: 'Grade to aim for' });
  await expect(aim).toHaveValue('A-');
  await expect(facts).toContainText(/To get\s+you need 38\/40 on this/);
  // Type another grade: keeping the B+ (80%), or an A (out of reach on this alone).
  await aim.fill('b+');
  await aim.press('Enter');
  await expect(facts).toContainText(/To keep your\s+you need 32\/40 on this/);
  await facts.getByRole('textbox', { name: 'Grade to aim for' }).fill('A');
  await facts.getByRole('textbox', { name: 'Grade to aim for' }).press('Enter');
  await expect(facts).toContainText('more than full marks, so not on this one alone');
  // Not a grade: back to what it was.
  await facts.getByRole('textbox', { name: 'Grade to aim for' }).fill('Q');
  await facts.getByRole('textbox', { name: 'Grade to aim for' }).press('Enter');
  await expect(facts.getByRole('textbox', { name: 'Grade to aim for' })).toHaveValue('A');
  // A lower grade than now.
  await facts.getByRole('textbox', { name: 'Grade to aim for' }).fill('C');
  await facts.getByRole('textbox', { name: 'Grade to aim for' }).press('Enter');
  await expect(facts).toContainText(/To keep at least\s+you need 6\/40 on this/);
  // The canonical record (canvas-meta.js): the group by its Canvas id, with its name for display.
  expect(sent.find(m => m.type === 'soma_info')?.meta).toMatchObject({ courseId: 61, assignmentId: 900, groupId: 2, groupName: 'Problem Sets', courseName: 'COMPSCI 61A', dueAt: '2026-12-09T07:59:00Z' });
});

test('panel: the card can be turned off in Settings (on by default)', async ({ page }) => {
  await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'x', source: 'typical', sampleSize: 0 }, logged: 0 },
    timer_get: { ok: true, timer: null },
  }, { settings: { card: false } });
  await expect(page.locator('#soma-panel')).toBeAttached();
  await expect(page.locator('#soma-panel')).toBeHidden();
});

test('panel: once handed in, the time it took and the score, not an estimate or Focus', async ({ page }) => {
  await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: { id: 't1', text: 'Homework 3 <img src=x onerror=alert(1)>', done: true }, estimate: { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'x', source: 'typical', sampleSize: 0 }, logged: 100 },
    timer_get: { ok: true, timer: null },
  }, { assignment: { submission: { submitted_at: '2026-12-01T00:00:00Z', workflow_state: 'graded', score: 9.5 } } });
  const card = page.locator('#soma-panel');
  await expect(card.getByText('Done', { exact: true })).toBeVisible();
  await expect(card.getByText('Took 1h 40m', { exact: true })).toBeVisible();
  await expect(card.getByText('Score 9.5/10')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Start focusing' })).toBeHidden();
  await expect(card.getByRole('button', { name: 'Add to Soma schedule' })).toHaveCount(0);
});

const pickWorld = () => {
  const at = (n: number, hh: number, mm = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); d.setHours(hh, mm); return d.toISOString(); };
  const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const days = Array.from({ length: 14 }, (_, i) => ({ date: local(new Date(at(i, 12))), window: [480, 1380] as [number, number] }));
  const schedule = { planned: true, reason: null, short: 0, nextAt: at(1, 16), sittings: [], finishBy: null, moved: 0, days: null,
    calendar: { days, blocks: [{ start: at(1, 14), end: at(1, 15, 30), label: 'Lecture', kind: 'event' }, { start: at(1, 18, 30), end: at(1, 19, 30), label: 'Physics reading', kind: 'block' }], sessions: [{ id: null, start: at(1, 16), minutes: 90 }] } };
  return { at, schedule };
};

test('panel: fits before it’s due, where Soma would start, and Pick a time shows the plan on a 3-day calendar', async ({ page }) => {
  const { at, schedule } = pickWorld();
  const sent = await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'Typical for homework; Soma learns your pace', source: 'typical', sampleSize: 0 }, logged: 0, nextAt: null, schedule },
    timer_get: { ok: true, timer: null },
    soma_sessions: { ok: true, id: 't1', saved: 1, nextAt: at(1, 17) },
  });
  const card = page.locator('#soma-panel');
  await card.getByRole('button', { name: 'Details' }).click();
  await expect(card.getByText('Fits before it’s due')).toBeVisible();
  await expect(card.getByText(/^Soma would start Tomorrow, 4/)).toBeVisible();
  await card.getByRole('button', { name: 'Pick a time' }).click();
  // Three days, the rest of the plan by name, and this task where Soma would put it.
  await expect(card.getByText('Today', { exact: true })).toBeVisible();
  await expect(card.getByText('Tomorrow', { exact: true })).toBeVisible();
  await expect(card.locator('.ev', { hasText: 'Lecture' })).toBeVisible();
  await expect(card.locator('.ev', { hasText: 'Physics reading' })).toBeVisible();
  const me = card.locator('.me');
  await expect(me).toContainText('This task');
  // Dragged down an hour (45 px): the typed start follows.
  const box = (await me.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 10 + 22, { steps: 3 });
  await page.mouse.move(box.x + box.width / 2, box.y + 10 + 45, { steps: 3 });
  await page.mouse.up();
  await expect(card.getByLabel('Start', { exact: true })).toHaveValue('17:00');
  // On top of another block: can't save until it moves.
  await card.getByLabel('Length in minutes').fill('120');
  await card.getByLabel('Length in minutes').press('Tab');
  await expect(card.getByText(/On top of Physics reading/)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await card.getByLabel('Length in minutes').fill('90');
  await card.getByLabel('Length in minutes').press('Tab');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => sent.find(m => m.type === 'soma_sessions')).toMatchObject({ assignmentId: 900, subjectId: 'cs', split: false, sessions: [{ start: at(1, 17), minutes: 90 }] });
  await expect(card.getByText(/^Set for Tomorrow, 5/)).toBeVisible();
});

test('panel: split into sessions, placed one at a time with the earlier ones highlighted', async ({ page }) => {
  const { at, schedule } = pickWorld();
  const sent = await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'x', source: 'typical', sampleSize: 0 }, logged: 0, nextAt: null, schedule },
    timer_get: { ok: true, timer: null },
    soma_sessions: { ok: true, id: 't1', saved: 3, nextAt: at(1, 16) },
  });
  const card = page.locator('#soma-panel');
  await card.getByRole('button', { name: 'Pick a time' }).click();
  await card.getByText('Split into sessions').click();
  await card.getByRole('combobox', { name: 'How many sessions' }).selectOption('3');
  await expect(card.getByText('Session 1 of 3')).toBeVisible();
  await card.getByPlaceholder('e.g. Outline').fill('Read the prompt');
  await card.getByRole('button', { name: 'Next session' }).click();
  await expect(card.getByText('Session 2 of 3')).toBeVisible();
  // The first one stays on the calendar, highlighted.
  await expect(card.locator('.ev.prev', { hasText: 'Read the prompt' })).toBeVisible();
  await card.getByRole('button', { name: 'Next session' }).click();
  await expect(card.locator('.ev.prev')).toHaveCount(2);
  await card.getByRole('button', { name: 'Save sessions' }).click();
  await expect.poll(() => (sent.find(m => m.type === 'soma_sessions')?.sessions as Row[] | undefined)?.length).toBe(3);
  const saved = sent.find(m => m.type === 'soma_sessions')!;
  expect(saved.split).toBe(true);
  const list = saved.sessions as { start: string; minutes: number; title: string }[];
  expect(list.map(x => x.minutes)).toEqual([30, 30, 30]);
  expect(list[0].title).toBe('Read the prompt');
  for (let i = 1; i < list.length; i++) expect(Date.parse(list[i].start)).toBeGreaterThanOrEqual(Date.parse(list[i - 1].start) + 30 * 60000);
});

test('panel: no Soma course for this Canvas course: asks which, never files it under the first one', async ({ page }) => {
  const sent = await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: null, subjects: [{ id: 'comlit', name: 'COMLIT R1A' }, { id: 'cs', name: 'CS 61A' }], todo: null, estimate: { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'x', source: 'typical', sampleSize: 0 }, logged: 0, nextAt: null },
    timer_get: { ok: true, timer: null },
    soma_course: { ok: true, id: 'new1', name: 'COMPSCI 61A' },
    soma_add: { ok: true, id: 't1', already: false },
  });
  const card = page.locator('#soma-panel');
  const pick = card.getByRole('combobox', { name: 'Which Soma course is this?' });
  await expect(pick).toHaveValue('');
  // Stage 5B: Focus stays enabled and asks for the course instead of starting under a guessed one.
  await card.getByRole('button', { name: 'Start focusing' }).click();
  await expect(card.getByText('Choose which Soma course this is first.')).toBeVisible();
  expect(sent.some(m => m.type === 'soma_timer' && m.action === 'start')).toBe(false);
  await card.getByRole('button', { name: 'Details' }).click();
  await card.getByRole('button', { name: 'Add to Soma schedule' }).click();
  expect(sent.some(m => m.type === 'soma_add')).toBe(false);
  // A new course named after the Canvas one.
  await pick.selectOption({ label: 'New course: COMPSCI 61A' });
  await expect.poll(() => sent.find(m => m.type === 'soma_course')).toMatchObject({ name: 'COMPSCI 61A' });
  await expect(pick).toHaveValue('new1');
  await card.getByRole('button', { name: 'Add to Soma schedule' }).click();
  await expect.poll(() => sent.find(m => m.type === 'soma_add')).toMatchObject({ subjectId: 'new1' });
});

test('panel: on Canvas’s newer assignment view, the card sits under the title in the page, not floating', async ({ page }) => {
  await page.route('https://school.instructure.com/**', route => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/api/v1/courses/61/assignments/900') return route.fulfill({ json: { id: 900, name: 'VHL Repaso para Examen L3', due_at: '2026-12-09T07:59:00Z', submission_types: ['online_upload'], points_possible: 10 } });
    if (p === '/api/v1/courses/61') return route.fulfill({ json: { id: 61, name: 'Span 4 Hon P' } });
    if (p.startsWith('/api/')) return route.fulfill({ status: 404, json: {} });
    // The newer view draws itself after load.
    return route.fulfill({ contentType: 'text/html', body: `<html><body><div id="application" class="ic-app"><div id="content"><div id="root"></div></div></div>
      <script>setTimeout(() => { document.getElementById('root').innerHTML = '<div class="head"><div><h2>VHL Repaso para Examen L3</h2><span>Due: Mon Dec 7, 2026 11:59pm</span></div><div>10 Points Possible</div></div><div class="details">Debido lunes en la noche.</div>'; }, 400);</script></body></html>` });
  });
  const replies: Record<string, unknown> = {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'sp', name: 'Spanish' }, subjects: [], todo: null, estimate: { minutes: 60, range: '45m–1h 15m', explanation: 'x' }, logged: 0 },
    soma_timer: { ok: true, timer: null },
  };
  await page.exposeFunction('__reply', (m: Row) => replies[String(m.type)] ?? { ok: false });
  await page.addInitScript(() => { (window as unknown as { chrome: unknown }).chrome = { runtime: { sendMessage: (m: unknown) => (window as unknown as { __reply: (m: unknown) => Promise<unknown> }).__reply(m) }, storage: { onChanged: { addListener: () => {} } } }; });
  await page.goto('https://school.instructure.com/courses/61/assignments/900');
  for (const f of ['estimate.js', 'facts.js', 'session-picker.js', 'panel.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
  await expect(page.locator('#soma-panel')).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('#soma-panel')!.previousElementSibling?.className)).toBe('head');
  expect(await page.evaluate(() => document.querySelector('#soma-panel')!.classList.contains('floating'))).toBe(false);
});

test('panel: says plainly how much won’t fit before it’s due', async ({ page }) => {
  await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: { id: 't1', text: 'Homework 3 <img src=x onerror=alert(1)>', done: false }, estimate: { minutes: 300, range: '4–5h', explanation: 'x' }, logged: 0, nextAt: null, schedule: { planned: true, short: 150, nextAt: null, sittings: [], days: null } },
    timer_get: { ok: true, timer: null },
  });
  // A real deadline risk is never hidden behind the closed drawer: it opens once, and the range turns amber.
  await expect(page.locator('#soma-panel').getByText('2h 30m won’t fit before it’s due')).toBeVisible();
  await expect(page.locator('#soma-panel .est.risk')).toHaveText('4–5h');
});

test('panel: checked off in Soma but not handed in: done, with no Focus', async ({ page }) => {
  await canvasPage(page, {
    soma_account: { ok: true, account: { email: 'student@example.com' } },
    soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: { id: 't1', text: 'Homework 3 <img src=x onerror=alert(1)>', done: true }, estimate: { minutes: 70, range: '1h 10m', explanation: 'The length you set in Soma' }, logged: 12 },
    timer_get: { ok: true, timer: null },
  }, { assignment: { submission: { workflow_state: 'unsubmitted' } } });
  const card = page.locator('#soma-panel');
  await expect(card.getByText('Took 12 min', { exact: true })).toBeVisible();
  await expect(card.getByText('Done in Soma')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Start focusing' })).toBeHidden();
});

test.describe('5B Canvas toolbar', () => {
  const est = { minutes: 105, lower: 60, upper: 120, range: '1–2h', explanation: 'Typical for homework; Soma learns your pace', source: 'typical', sampleSize: 0 };

  test('coming back mid-session: the course comes from the running session, so it isn’t asked again', async ({ page }) => {
    // No Soma course matches this Canvas course by name, and the task isn't recorded yet: only active_timer knows.
    await canvasPage(page, {
      soma_account: { ok: true, account: { email: 'student@example.com' } },
      soma_info: { ok: true, subject: null, subjects: [{ id: 'cs', name: 'CS 61A' }, { id: 'bio', name: 'Biology' }], todo: null, estimate: est, logged: 0 },
      timer_get: { ok: true, timer: { subjectId: 'cs', subject: 'CS 61A', task: 'Homework 3 <img src=x onerror=alert(1)>', paused: true, elapsed: 300 } },
    });
    const card = page.locator('#soma-panel');
    await expect(card.locator('.strip').getByText('Paused', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Resume' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Stop and save' })).toBeVisible();
    await expect(card.getByRole('combobox', { name: 'Which Soma course is this?' })).toHaveCount(0);
  });

  test('the 5-second refresh never swaps a button out from under keyboard focus', async ({ page }) => {
    const sent = await canvasPage(page, {
      soma_account: { ok: true, account: { email: 'student@example.com' } },
      soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: est, logged: 0 },
      timer_get: { ok: true, timer: null },
    });
    const focus = page.locator('#soma-panel').getByRole('button', { name: 'Start focusing' });
    await focus.focus();
    const before = sent.filter(m => m.type === 'soma_timer' && m.action === 'get').length;
    await expect.poll(() => sent.filter(m => m.type === 'soma_timer' && m.action === 'get').length, { timeout: 8000 }).toBeGreaterThan(before);
    await expect(focus).toBeFocused();
  });

  test('Details is a real disclosure: closed by default, names what it controls, opens and closes by keyboard', async ({ page }) => {
    await canvasPage(page, {
      soma_account: { ok: true, account: { email: 'student@example.com' } },
      soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: null, estimate: est, logged: 0 },
      timer_get: { ok: true, timer: null },
    });
    const card = page.locator('#soma-panel');
    const details = card.getByRole('button', { name: 'Details' });
    await expect(details).toHaveAttribute('aria-expanded', 'false');
    await expect(details).toHaveAttribute('aria-controls', 'drawer');
    await expect(card.locator('#drawer')).toBeHidden();
    await details.focus();
    await page.keyboard.press('Enter');
    await expect(card.locator('#drawer')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Details' })).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Enter');
    await expect(card.locator('#drawer')).toBeHidden();
    // Icon-only controls have a visible tooltip matching their name.
    await expect(card.getByRole('button', { name: 'Pick a time' })).toHaveAttribute('title', 'Pick a time');
  });
});

test.describe('5B floating Focus timer', () => {
  const signedInReply = { ok: true, account: { email: 'student@example.com' } };
  const running = { subjectId: 'bio', subject: 'Biology', task: 'Read chapter 4', todoId: 't9', paused: false, elapsed: 600, link: 'https://school.instructure.com/courses/62/assignments/77' };

  test('a session started on the website shows on any Canvas page: task, course, time, a link to its assignment; Pause, Resume and Stop go through the timer, nothing else is written', async ({ page }) => {
    const replies: Record<string, unknown> = {
      soma_account: signedInReply,
      timer_get: { ok: true, timer: running },
      timer_pause: { ok: true, timer: { ...running, link: undefined, paused: true, elapsed: 610 } },
      timer_resume: { ok: true, timer: { ...running, link: undefined, elapsed: 610 } },
      timer_stop: { ok: true, timer: null },
    };
    const sent = await canvasPage(page, replies, { path: '/courses/61', pill: true });
    const pill = page.locator('#soma-focus-pill');
    const bar = pill.getByRole('complementary', { name: 'Focus timer' });
    await expect(bar).toBeVisible();
    await expect(bar.getByText('Read chapter 4')).toBeVisible();
    await expect(bar.getByText('Biology')).toBeVisible();
    await expect(bar.getByRole('timer', { name: 'Focus time' })).toHaveText(/^00:1\d:\d\d$/);
    await expect(bar.getByRole('link', { name: 'Focus: Read chapter 4. Open the assignment.' })).toHaveAttribute('href', running.link);
    // Reading only, until the student acts.
    expect(sent.every(m => m.type !== 'soma_timer' || m.action === 'get')).toBe(true);
    await bar.getByRole('button', { name: 'Pause focus' }).click();
    await expect(bar.getByText('Paused', { exact: true })).toBeVisible();
    // The link the last read gave stays until the next one.
    await expect(bar.getByRole('link', { name: /Open the assignment/ })).toHaveAttribute('href', running.link);
    await bar.getByRole('button', { name: 'Resume focus' }).click();
    await expect(bar.getByRole('button', { name: 'Pause focus' })).toBeVisible();
    await bar.getByRole('button', { name: 'Stop focus and save' }).click();
    await expect(pill).toBeHidden();
    expect(sent.filter(m => m.type === 'soma_timer' && m.action !== 'get').map(m => m.action)).toEqual(['pause', 'resume', 'stop']);
    expect(sent.some(m => ['soma_add', 'soma_sessions', 'soma_course'].includes(String(m.type)))).toBe(false);
  });

  test('no session, or signed out: nothing shows; a task with no Canvas link opens Soma instead', async ({ page }) => {
    const replies: Record<string, unknown> = { soma_account: signedInReply, timer_get: { ok: true, timer: null } };
    await canvasPage(page, replies, { path: '/courses/61', pill: true });
    await page.waitForTimeout(300);
    await expect(page.locator('#soma-focus-pill')).toBeHidden();
    replies.timer_get = { ok: false, signedOut: true };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#soma-focus-pill')).toBeHidden();
    replies.timer_get = { ok: true, timer: { ...running, link: null } };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const link = page.locator('#soma-focus-pill').getByRole('link', { name: 'Focus: Read chapter 4. Open Soma.' });
    await expect(link).toHaveAttribute('href', 'https://somastudy.app/dashboard');
    await expect(link).toHaveAttribute('target', '_blank');
  });

  test('on the assignment being focused on, the card shows the session and the floating timer stays away; another assignment’s session shows in it', async ({ page }) => {
    const mine = { subjectId: 'cs', subject: 'CS 61A', task: 'Homework 3 <img src=x onerror=alert(1)>', todoId: 't1', paused: false, elapsed: 60 };
    const replies: Record<string, unknown> = {
      soma_account: signedInReply,
      soma_info: { ok: true, subject: { id: 'cs', name: 'CS 61A' }, subjects: [], todo: { id: 't1', text: 'Homework 3 <img src=x onerror=alert(1)>', done: false }, estimate: { minutes: 70, range: '1–1.5h', explanation: 'x' }, logged: 0 },
      timer_get: { ok: true, timer: mine },
    };
    await canvasPage(page, replies, { pill: true });
    await expect(page.locator('#soma-panel').getByRole('button', { name: 'Stop and save' })).toBeVisible();
    await expect(page.locator('#soma-focus-pill')).toBeHidden();
    replies.timer_get = { ok: true, timer: running };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#soma-focus-pill').getByText('Read chapter 4')).toBeVisible();
    await expect(page.locator('#soma-panel').getByRole('button', { name: 'Start focusing' })).toBeDisabled();
  });

  test('timer link: only the task’s own site, course and assignment, and only for a tab on that site', async ({ page }) => {
    const db = emptyDb();
    db.todos = [{ id: 't9', user_id: 'u1', text: 'Read chapter 4', status: 'nothing', subject_id: 'bio', assignment_id: 77, canvas_host: 'school.instructure.com', canvas_course_id: 62 },
      { id: 't8', user_id: 'u1', text: 'Old', status: 'nothing', subject_id: 'bio', assignment_id: 78, canvas_host: null }];
    db.active_timer = [{ user_id: 'u1', subject_id: 'bio', subject_name: 'Biology', task_text: 'Read chapter 4', todo_id: 't9', is_paused: false, accumulated_seconds: 0, start_time: new Date().toISOString(), session_start_time: new Date().toISOString(), updated_at: new Date().toISOString() }];
    await worker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const get = (url: string, link = true) => api(page, { type: 'soma_timer', action: 'get', ...(link ? { link: true } : {}) }, { tab: { url } }) as Promise<{ timer: Row }>;
    expect((await get('https://school.instructure.com/courses/1')).timer.link).toBe('https://school.instructure.com/courses/62/assignments/77');
    expect((await get('https://other.instructure.com/courses/1')).timer.link).toBeNull();
    expect((await get('https://school.instructure.com/courses/1', false)).timer.link).toBeUndefined();
    db.active_timer[0].todo_id = 't8';
    expect((await get('https://school.instructure.com/courses/1')).timer.link).toBeNull();
    // Reading the link writes nothing.
    expect(db.calls.filter(c => /^(POST|PATCH|DELETE) \/rest\//.test(c))).toEqual([]);
  });
});

// ── Connect, in Soma ────────────────────────────────────────────────────────

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };

async function signedIn(page: Page) {
  const minted: string[] = [];
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, account);
  await page.route(`${SUPA}/**`, route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/extension-session', r => { minted.push(r.request().headers().authorization ?? ''); return r.fulfill({ json: { tokenHash: 'good_code_123456' } }); });
  return minted;
}

/** Stand in for bridge.js: present, signed out; answers connect like the real one. */
const fakeBridge = (page: Page) => page.evaluate(() => {
  const got: unknown[] = [];
  (window as unknown as { __got: unknown[] }).__got = got;
  window.addEventListener('message', e => {
    if (e.data?.source !== 'soma-app') return;
    if (e.data.type === 'connect') {
      got.push(e.data);
      window.postMessage({ source: 'soma-extension', type: 'connected', ok: true, account: { email: 'student@example.com' }, error: null }, window.location.origin);
    }
    if (e.data.type === 'disconnect') got.push(e.data);
  });
  window.postMessage({ source: 'soma-extension', type: 'present', version: '1.0.0', account: null }, window.location.origin);
});

test('Settings: Connect signs the extension in as this account, and Sign out signs it out', async ({ page }) => {
  const minted = await signedIn(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Integrations' }).click();
  await fakeBridge(page);
  await expect(page.getByText('Connect to see estimates, Add to Soma and Focus on Canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText('Estimates, Add to Soma and Focus, as student@example.com')).toBeVisible();
  expect(minted).toEqual(['Bearer t']);
  const got = await page.evaluate(() => (window as unknown as { __got: Row[] }).__got);
  expect(got[0]).toMatchObject({ type: 'connect', tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'regression-test-key' });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('Connect to see estimates, Add to Soma and Focus on Canvas')).toBeVisible();
});

test('opened from the Canvas panel’s Connect, Soma connects the extension once signed in', async ({ page }) => {
  const minted = await signedIn(page);
  await page.goto('/?ref=extension&extension=connect');
  await page.waitForURL(/\/dashboard/);
  await fakeBridge(page);
  await page.waitForURL(/\/settings/);
  expect(minted).toHaveLength(1);
  // Only once: the flag is used up.
  expect(await page.evaluate(() => localStorage.getItem('soma_extension_connect'))).toBeNull();
});

// ── Who may use what (extension/entitlements.js, shared with the app) ───────

test('entitlements: signed out asks to sign in; signed-in free users get account features, Pro features ask for Pro', async ({ page }) => {
  await page.route('https://ext.test/**', r => r.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  await page.goto('https://ext.test/');
  await page.addScriptTag({ content: read('extension/entitlements.js') });
  const decide = (feature: string, who: Row) => page.evaluate(([f, w]) => (self as unknown as { somaEntitlements: { decide: (f: string, w: unknown) => string } }).somaEntitlements.decide(f, w), [feature, who] as const);
  expect(await decide('estimates', { signedIn: false, status: 'active' })).toBe('signin');
  expect(await decide('workloadForecast', { signedIn: false })).toBe('signin');
  // Free is not signed out.
  expect(await decide('estimates', { signedIn: true, status: 'free' })).toBe('ok');
  expect(await decide('workloadForecast', { signedIn: true, status: 'trial_expired' })).toBe('ok');
  expect(await decide('adaptiveEstimates', { signedIn: true, status: 'free' })).toBe('pro');
  expect(await decide('adaptiveEstimates', { signedIn: true, status: 'canceled' })).toBe('pro');
  for (const status of ['trialing', 'trial_extended', 'active']) expect(await decide('continuousReplanning', { signedIn: true, status })).toBe('ok');
  expect(await page.evaluate(() => { try { (self as unknown as { somaEntitlements: { decide: (f: string, w: unknown) => string } }).somaEntitlements.decide('nope', { signedIn: true }); return 'no error'; } catch { return 'error'; } })).toBe('error');
});

test('the store build has no development addresses, and ships every file the extension loads', async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['extension/build-release.mjs'], { stdio: 'pipe' });
  const manifest = read('dist-extension/soma-for-canvas/manifest.json');
  expect(manifest).not.toMatch(/localhost|vercel\.app|127\.0\.0\.1/);
  const m = JSON.parse(manifest) as { content_scripts: { js: string[] }[] };
  const loaded = [...m.content_scripts.flatMap(c => c.js), ...(read('dist-extension/soma-for-canvas/background.js').match(/importScripts\(([^)]*)\)/)![1].match(/'[^']+'/g)!.map(x => x.slice(1, -1)))];
  for (const f of new Set(loaded)) expect(() => read(`dist-extension/soma-for-canvas/${f}`), f).not.toThrow();
});

// ── Workload forecast (Stage 3): the background service ────────────────────

/** The worker plus the forecast (extension/forecast.js + forecast-service.js), with notifications and storage events stubbed. */
async function forecastWorker(page: Page, db: Db, opts: Parameters<typeof worker>[2] = {}) {
  await worker(page, db, opts);
  await page.addScriptTag({ content: `(() => {
    const listeners = [], shown = {};
    chrome.storage.onChanged = { addListener: f => listeners.push(f) };
    window.__fire = c => { for (const f of listeners) f(c, 'local'); };
    window.__notes = [];
    chrome.notifications = {
      create: (id, o) => { shown[id] = o; window.__notes.push({ id, ...o }); },
      getAll: cb => cb({ ...shown }), clear: id => { delete shown[id]; }, onClicked: { addListener: () => {} },
    };
    chrome.tabs = { create: () => {} };
  })();` });
  for (const f of ['forecast.js', 'forecast-service.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
}
const forecastDb = () => {
  const db = emptyDb();
  db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
  db.settings = [{ user_id: 'u1', data: { studyWindow: { start: '18:00', end: '20:00' }, schedule: { usual: 120, longest: 120, breakMinutes: 0 } } }];
  return db;
};
/** A 10-hour project due at the end of the next local day. */
const bigProject = (due: string) => ({ id: 'p1', user_id: 'u1', text: 'Project', subject_id: 'cs', status: 'nothing', due_date: due, estimated_minutes: 600, auto_schedule: true });
const reads = (db: Db, table: string) => db.calls.filter(c => c.startsWith(`GET /rest/v1/${table}`)).length;
const fire = (page: Page, c: Row) => page.evaluate(x => (window as unknown as { __fire: (c: unknown) => void }).__fire(x), c);

test.describe('forecast service', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  const tomorrow = () => { const d = new Date(Date.now() + 86_400_000); return d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); };

  test('forecast: only from a Canvas tab with nothing else in the message; signed out it reads nothing', async ({ page }) => {
    const db = forecastDb();
    await forecastWorker(page, db);
    expect(await api(page, { type: 'soma_forecast' }, CANVAS)).toMatchObject({ ok: false, signedOut: true });
    expect(db.calls.filter(c => c.includes('/rest/v1/'))).toEqual([]);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    expect(await api(page, { type: 'soma_forecast' })).toMatchObject({ ok: false, error: 'not from Canvas' });
    expect(await api(page, { type: 'soma_forecast' }, { tab: { id: 1, url: 'https://evil.example/' } })).toMatchObject({ ok: false, error: 'not from Canvas' });
    expect(await api(page, { type: 'soma_forecast', userId: 'someone-else' }, CANVAS)).toMatchObject({ ok: false, error: 'bad request' });
  });

  test('forecast: the card gets a small view (no ids, history or tokens); nothing is written; it’s the app’s forecast for the same rows', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject(tomorrow())];
    await forecastWorker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const r = await api(page, { type: 'soma_forecast' }, CANVAS) as { ok: boolean; forecast: Row };
    expect(r.ok).toBe(true);
    expect(r.forecast).toMatchObject({ status: 'deadline-risk', data: { complete: true, calendar: 'empty', availability: 'set', canvas: 'none' } });
    expect((r.forecast.risks as Row[])[0]).toMatchObject({ title: 'Project', course: 'CS 61A', level: 'at-risk' });
    const text = JSON.stringify(r.forecast);
    for (const secret of ['"p1"', 'u1', 'a1', 'r1', 'fingerprint', 'todoId', 'anon-key']) expect(text).not.toContain(secret);
    expect(db.calls.filter(c => c.includes('/rest/v1/') && !c.startsWith('GET'))).toEqual([]);
    // The same source, worked out by the app's own module here: the same forecast.
    const src = await page.evaluate(() => (self as unknown as { somaForecastService: { sourceOf: () => Promise<{ source: unknown }> } }).somaForecastService.sourceOf().then(x => x.source));
    const fromExt = await page.evaluate(s => (self as unknown as { somaForecast: { forecastFrom: (s: unknown) => unknown } }).somaForecast.forecastFrom(s), src);
    const { forecastFrom } = await import('../src/lib/forecast');
    expect(fromExt).toEqual(JSON.parse(JSON.stringify(forecastFrom(src as never))));
  });

  test('forecast: kept 2 minutes and shared by concurrent asks; a Focus stop, a Canvas sync or a new account drops it', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject(tomorrow())];
    await forecastWorker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    await Promise.all([1, 2, 3].map(() => api(page, { type: 'soma_forecast' }, CANVAS)));
    expect(reads(db, 'todos?')).toBe(1);
    await api(page, { type: 'soma_forecast' }, CANVAS);
    expect(reads(db, 'todos?')).toBe(1);
    for (const change of [{ somaEstimatesRev: { newValue: 2 } }, { snapshots: { newValue: {} } }, { settings: { newValue: {} } }]) {
      const before = reads(db, 'todos?');
      await fire(page, change);
      await api(page, { type: 'soma_forecast' }, CANVAS);
      expect(reads(db, 'todos?'), JSON.stringify(change)).toBe(before + 1);
    }
  });

  test('forecast: an answer worked out for an account that signed out meanwhile is thrown away', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject(tomorrow())];
    await forecastWorker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const r = await page.evaluate(() => {
      const svc = (self as unknown as { somaForecastService: { current: () => Promise<unknown>; drop: () => void } }).somaForecastService;
      const p = svc.current();
      svc.drop();                       // what a sign-out or account switch does (storage change)
      return p;
    });
    expect(r).toBeNull();
  });

  test('forecast: a calendar that fails is unknown availability and partial data, never free time', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject(tomorrow())];
    await forecastWorker(page, db, { calendar: 'fail' });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const r = await api(page, { type: 'soma_forecast' }, CANVAS) as { forecast: { data: Row } };
    expect(r.forecast.data).toMatchObject({ calendar: 'failed', complete: false });
  });

  // Sunday 2026-12-06, Pacific. The coming week: Monday 7 to Sunday 13.
  const SUN = (time: string) => new Date(`2026-12-06T${time}:00-08:00`);
  const weekly = (page: Page, at: Date) => page.evaluate(ms => (self as unknown as { somaForecastService: { weekly: (d: Date) => Promise<unknown> } }).somaForecastService.weekly(new Date(ms)), +at);
  const notes = (page: Page) => page.evaluate(() => (window as unknown as { __notes: Row[] }).__notes);

  test('weekly: Sunday from 6 PM local, once per week and account, generic words, only when the coming week is over or at risk', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject('2026-12-07')];
    await forecastWorker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    // Not Sunday evening: nothing read, nothing sent.
    expect(await weekly(page, SUN('17:59'))).toBeNull();
    expect(await weekly(page, new Date('2026-12-05T20:00:00-08:00'))).toBeNull();
    // Monday 00:30 UTC is still Sunday 4:30 PM in Pacific: not yet.
    expect(await weekly(page, new Date('2026-12-07T00:30:00Z'))).toBeNull();
    expect(await notes(page)).toEqual([]);
    expect(await weekly(page, SUN('19:00'))).toMatchObject({ sent: true });
    const n = await notes(page);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ id: 'somaweek:2026-12-07', message: 'Review your workload in Soma.' });
    expect(JSON.stringify(n[0])).not.toContain('Project');          // nothing about the work on the lock screen
    // The 15-minute alarm runs again: no second notice.
    expect(await weekly(page, SUN('19:15'))).toBeNull();
    expect(await weekly(page, SUN('23:45'))).toBeNull();
    expect(await notes(page)).toHaveLength(1);
  });

  test('weekly: off in the popup, reminders off, or partial data: nothing is sent', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject('2026-12-07')];
    await forecastWorker(page, db, { calendar: 'fail' });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    expect(await weekly(page, SUN('19:00'))).toMatchObject({ sent: false, status: 'deadline-risk' });
    const store = (s: Row) => page.evaluate(x => Object.assign((window as unknown as { __store: Row }).__store, x), s);
    await store({ weeklyNotices: {}, settings: { weekly: false } });
    expect(await weekly(page, SUN('20:00'))).toBeNull();
    await store({ settings: { reminders: false } });
    expect(await weekly(page, SUN('20:00'))).toBeNull();
    expect(await notes(page)).toEqual([]);
  });

  test('weekly (Stage 3.1): one notice per account and week, kept across sign-out and sign-in; another account gets its own; a new week another; the record holds nothing about the work', async ({ page }) => {
    const db = forecastDb();
    db.todos = [bigProject('2026-12-07'), { ...bigProject('2026-12-07'), id: 'p2', user_id: 'u2' }];
    db.subjects.push({ id: 'cs', user_id: 'u2', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false });
    db.settings!.push({ user_id: 'u2', data: db.settings![0].data });
    await forecastWorker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    expect(await weekly(page, SUN('19:00'))).toMatchObject({ sent: true });
    // Signed out and back in the same evening: no second notice (until 2026-12-06 a new sign-in sent it again).
    await api(page, { type: 'soma_disconnect' });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    expect(await weekly(page, SUN('20:30'))).toBeNull();
    expect(await notes(page)).toHaveLength(1);
    // Another account on this browser: its own week, its own notice.
    await api(page, { type: 'soma_disconnect' });
    await connect(page, { tokenHash: 'good_code_u2_4567', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    expect(await weekly(page, SUN('20:45'))).toMatchObject({ sent: true });
    expect(await notes(page)).toHaveLength(2);
    // What's kept: a hashed key per account + week + type, when, and whether one went out. No ids, titles or minutes.
    const kept = await page.evaluate(() => (window as unknown as { __store: Row }).__store.weeklyNotices) as Record<string, Row>;
    expect(Object.keys(kept)).toHaveLength(2);
    for (const [k, v] of Object.entries(kept)) {
      expect(k).toMatch(/^workload-weekly:[0-9a-f]{8}$/);
      expect(Object.keys(v).sort()).toEqual(['at', 'sent']);
    }
    expect(JSON.stringify(kept)).not.toMatch(/u1|u2|Project|2026-12-07/);
    // The next Sunday is a new week: the first account is told again.
    await api(page, { type: 'soma_disconnect' });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    db.todos = [bigProject('2026-12-14')];
    expect(await weekly(page, new Date('2026-12-13T19:00:00-08:00'))).toMatchObject({ sent: true });
    expect(await notes(page)).toHaveLength(3);
  });

  test('weekly: a fine week sends nothing', async ({ page }) => {
    const db = forecastDb();
    db.todos = [{ ...bigProject('2026-12-12'), estimated_minutes: 60 }];
    await forecastWorker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    expect(await weekly(page, SUN('19:00'))).toMatchObject({ sent: false, status: 'on-track' });
    expect(await notes(page)).toEqual([]);
  });
});

// ── Stage 4E Phase B ─────────────────────────────────────────────────────────
test.describe('4E Phase B', () => {
  const A = 'a'.repeat(32), B = 'b'.repeat(32);
  const site = 'school.instructure.com', other = 'second.instructure.com', friend = 'friend.instructure.com';
  const snapOf = (host: string, syncedAt: string, owner?: string) => ({
    v: 1, kind: 'canvas', host, syncedAt, ...(owner ? { owner } : {}),
    courses: [{ id: 61, name: 'CS 61A', weighted: false }], groups: [], announcements: [],
    assignments: [{ id: 7, courseId: 61, name: 'Homework 7', dueAt: '2026-12-10T07:59:00Z', lockAt: '2026-12-12T07:59:00Z', submissionTypes: ['online_upload'], features: { v: 1, rev: 'r1', problems: 6 } }],
  });
  const upload = (page: Page, hosts: string[]) => page.evaluate(h => (self as unknown as { somaApi: { uploadSnapshots: (h: string[]) => Promise<Row> } }).somaApi.uploadSnapshots(h), hosts);
  const row = (db: Db, host: string) => db.canvas_snapshots!.find(r => r.host === host)!;

  test('upload: a connected site reaches the account with no Soma tab; unconnected, another student, older or unreadable send nothing', async ({ page }) => {
    const db = emptyDb();
    db.canvas_snapshots = [
      { user_id: 'u1', host: site, synced_at: '2026-12-06T08:00:00Z', payload: { host: site, owner: A, v: 1 } },
      { user_id: 'u1', host: other, synced_at: '2026-12-06T08:00:00Z', payload: { host: other, v: 1 } },
    ];
    await worker(page, db, { planner: true });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    await page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, {
      [site]: snapOf(site, '2026-12-06T10:00:00Z', A), [other]: snapOf(other, '2026-12-06T10:00:00Z', B), [friend]: snapOf(friend, '2026-12-06T10:00:00Z', B),
    });
    const r = await upload(page, [site, other, friend]);
    expect(r.results).toEqual([{ host: site, result: 'uploaded' }, { host: other, result: 'uploaded' }, { host: friend, result: 'not connected' }]);
    // Both sources kept, with what the forecast and estimates need.
    const a = (row(db, site).payload as Row).assignments as Row[];
    expect(a[0]).toMatchObject({ lockAt: '2026-12-12T07:59:00.000Z', submissionTypes: ['online_upload'], features: { v: 1, rev: 'r1', problems: 6 } });
    expect(row(db, site).synced_at).toBe('2026-12-06T10:00:00.000Z');
    expect((row(db, other).payload as Row).owner).toBe(B);
    // Never connects a site: no insert, no row for the friend's school.
    expect(db.calls.filter(c => c.startsWith('POST /rest/v1/canvas_snapshots'))).toEqual([]);
    expect(db.canvas_snapshots!.map(x => x.host).sort()).toEqual([site, other]);

    // Another Canvas student on the connected site: refused before writing.
    await page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, { [site]: snapOf(site, '2026-12-06T11:00:00Z', B) });
    expect((await upload(page, [site])).results).toEqual([{ host: site, result: 'other student' }]);
    // The account knows its student, this snapshot doesn't say: fail closed.
    await page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, { [site]: snapOf(site, '2026-12-06T11:00:00Z') });
    expect((await upload(page, [site])).results).toEqual([{ host: site, result: 'other student' }]);
    // Older than the account's copy: not sent.
    await page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, { [site]: snapOf(site, '2026-12-06T09:00:00Z', A) });
    expect((await upload(page, [site])).results).toEqual([{ host: site, result: 'not newer' }]);
    // Another device saved a newer one between the read and the write: the statement refuses it.
    await page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, { [site]: snapOf(site, '2026-12-06T12:00:00Z', A) });
    db.beforeWrite = (method, table) => { if (table === 'canvas_snapshots') row(db, site).synced_at = '2026-12-06T13:00:00Z'; };
    expect((await upload(page, [site])).results).toEqual([{ host: site, result: 'refused' }]);
    expect(row(db, site).synced_at).toBe('2026-12-06T13:00:00Z');
    db.beforeWrite = undefined;
    // Can't read which sites are connected: nothing is sent.
    db.failTables = ['canvas_snapshots'];
    const before = db.calls.length;
    expect(await upload(page, [site])).toEqual({ skipped: 'unreadable' });
    expect(db.calls.slice(before).filter(c => !c.startsWith('GET'))).toEqual([]);
  });

  test('upload: before canvas_snapshots exists, or signed out, nothing is sent', async ({ page }) => {
    const db = emptyDb();
    delete db.canvas_snapshots;
    await worker(page, db, { planner: true });
    expect(await upload(page, [site])).toEqual({ skipped: 'signed out' });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    await page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, { [site]: snapOf(site, '2026-12-06T10:00:00Z', A) });
    expect(await upload(page, [site])).toEqual({ skipped: 'unreadable' });
    expect(db.calls.filter(c => /^(PATCH|POST) \/rest\/v1\/canvas_snapshots/.test(c))).toEqual([]);
  });

  test('D4: a deleted Canvas task shows as not added; Add brings that task back (no copy) and plans it; the planner skips it while deleted', async ({ page }) => {
    const db = emptyDb();
    db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
    db.todos = [{ id: 'gone', user_id: 'u1', text: 'Homework 7', status: 'nothing', subject_id: 'cs', assignment_id: 7, canvas_host: site, due_date: new Date(Date.now() + 3 * 86400000).toISOString(), auto_schedule: true, kind: 'homework', dismissed_at: '2026-12-06T09:00:00Z', original_estimate_planning_minutes: 50 }];
    await worker(page, db, { planner: true });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    const planned = await page.evaluate(() => (self as unknown as { somaPlanner: { refresh: (id: string, s: unknown, o: unknown) => Promise<unknown> } }).somaPlanner.refresh('gone', null, { force: true }));
    expect(planned).toBeNull();
    expect(db.todo_sessions).toEqual([]);
    const sender = { tab: { id: 1, url: `https://${site}/courses/61/assignments/7` } };
    const info = await api(page, { type: 'soma_info', assignmentId: 7, courseId: 61, courseName: 'CS 61A', title: 'Homework 7' }, sender);
    expect(info.ok).toBe(true);
    expect((info as Row).task ?? null).toBeNull();
    const added = await api(page, { type: 'soma_add', assignmentId: 7, courseId: 61, title: 'Homework 7', dueAt: db.todos[0].due_date, subjectId: 'cs' }, sender);
    expect(added).toMatchObject({ ok: true });
    expect(db.todos).toHaveLength(1);
    expect(db.todos[0]).toMatchObject({ id: 'gone', dismissed_at: null, original_estimate_planning_minutes: 50 });
    expect(db.calls.filter(c => c.startsWith('POST /rest/v1/todos'))).toEqual([]);
  });
});

// ── Stage 4E: smaller-approach improvements to the single-task planner ───────
test('4E live Focus: a sitting being focused on past its end is not read as missed and moved (the account’s active_timer, as the app’s mirror)', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  const a = new Date(Date.now() - 90 * 60_000), z = new Date(Date.now() - 30 * 60_000);
  const was = { start_time: a.toISOString(), end_time: z.toISOString() };
  db.todos = [hw3()];
  db.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(a), ...was, done_at: null, pinned: false }];
  const begun = new Date(+a + 5 * 60_000).toISOString();
  db.active_timer = [{ user_id: 'u1', subject_id: 'cs', subject_name: 'CS 61A', task_text: 'Homework 3', todo_id: 't1', session_start_time: begun, start_time: begun, accumulated_seconds: 0, is_paused: false }];
  await plan3(page);
  expect(db.todo_sessions.find(x => x.id === 's1')).toMatchObject(was);
  // Control: with no Focus running, the same sitting is missed and doesn't stay where it was.
  const db2 = emptyDb();
  const page2 = await page.context().newPage();
  await plannerWorld(page2, db2);
  db2.todos = [hw3()];
  db2.todo_sessions = [{ id: 's1', user_id: 'u1', todo_id: 't1', date: ymd(a), ...was, done_at: null, pinned: false }];
  await plan3(page2);
  const s1 = db2.todo_sessions.find(x => x.id === 's1');
  expect(s1 && s1.start_time === was.start_time && s1.end_time === was.end_time).toBe(false);
});

test('4E Focus end: on Pro the task is replanned right away by the single-task planner; on Free nothing new is written', async ({ browser }) => {
  for (const plan of ['active', 'free'] as const) {
    const page = await (await browser.newContext()).newPage();
    const db = emptyDb();
    db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', canvas_course_id: 61, archived: false }];
    db.settings = [{ user_id: 'u1', data: { studyWindow: { start: '00:00', end: '23:59' }, schedule: { finishEarly: 0 } } }];
    await worker(page, db, { planner: true, plan });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    db.todos = [hw3({ estimated_minutes: 120 })];
    const start = new Date(Date.now() - 20 * 60_000).toISOString();
    db.active_timer = [{ user_id: 'u1', subject_id: 'cs', subject_name: 'CS 61A', task_text: 'Homework 3', todo_id: 't1', session_start_time: start, start_time: start, accumulated_seconds: 0, is_paused: false }];
    expect(await api(page, { type: 'soma_timer', action: 'stop' })).toEqual({ ok: true, timer: null });
    expect(db.timer_sessions).toHaveLength(1);
    if (plan === 'active') expect(db.todo_sessions.filter(s => s.todo_id === 't1').length).toBeGreaterThan(0);
    else expect(db.todo_sessions).toEqual([]);
  }
});

// ── Stage 4E: Canvas adoption and handed-in work with the website closed ────
test.describe('4E reconcile', () => {
  const site = 'school.instructure.com';
  const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
  const snap = (assignments: Row[], owner?: string) => ({ v: 1, kind: 'canvas', host: site, syncedAt: new Date().toISOString(), ...(owner ? { owner } : {}), courses: [{ id: 61, name: 'COMPSCI 61A' }, { id: 70, name: 'Club' }], groups: [], announcements: [], assignments });
  const hw = (id: number, more: Row = {}) => ({ id, courseId: 61, name: `Homework ${id}`, dueAt: inDays(5), workflowState: 'unsubmitted', ...more });
  const reconcile = (page: Page) => page.evaluate(() => (self as unknown as { somaApi: { reconcileCanvas: () => Promise<Row> } }).somaApi.reconcileCanvas());
  async function world(page: Page, db: Db, schedule: Row | null = {}) {
    db.subjects = [{ id: 'cs', user_id: 'u1', name: 'COMPSCI 61A', color: '#000', canvas_course_id: 61, archived: false }];
    db.settings = schedule ? [{ user_id: 'u1', data: { studyWindow: { start: '08:00', end: '23:00' }, schedule } }] : [];
    await worker(page, db, { planner: true });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  }
  const setStore = (page: Page, snapshots: Row) => page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, snapshots);

  test('new work becomes a task by the website’s rules; handed-in work is closed; linked (old ids), deleted, other-course and far-off work are left alone', async ({ page }) => {
    const db = emptyDb();
    await world(page, db);
    db.canvas_snapshots = [{ user_id: 'u1', host: site, synced_at: new Date().toISOString(), payload: { host: site } }];
    db.todos = [
      // An older task with a random id and no site, for 9: never a second copy.
      { id: 'legacy-random-uuid', user_id: 'u1', text: 'Homework 9', status: 'nothing', subject_id: 'cs', assignment_id: 9 },
      // Deleted by the student (Stage 4E D4): stays deleted.
      { id: 'gone', user_id: 'u1', text: 'Homework 10', status: 'nothing', subject_id: 'cs', assignment_id: 10, canvas_host: site, dismissed_at: inDays(-1) },
      // Handed in on Canvas: checked off, its sitting ahead removed, the one checked off kept.
      { id: 'hw8', user_id: 'u1', text: 'Homework 8', status: 'nothing', subject_id: 'cs', assignment_id: 8, canvas_host: site },
    ];
    db.todo_sessions = [
      { id: 'ahead', user_id: 'u1', todo_id: 'hw8', date: ymd(new Date(inDays(1))), start_time: inDays(1), end_time: inDays(1.04), done_at: null },
      { id: 'ticked', user_id: 'u1', todo_id: 'hw8', date: ymd(new Date(inDays(-1))), start_time: inDays(-1), end_time: inDays(-0.96), done_at: inDays(-0.96) },
    ];
    await setStore(page, { [site]: snap([hw(7), hw(8, { submittedAt: inDays(-0.5), workflowState: 'submitted' }), hw(9), hw(10), hw(11, { courseId: 70 }), hw(12, { dueAt: inDays(40) })]) });
    expect(await reconcile(page)).toEqual({ closed: 1, adopted: 1 });
    const id7 = await adoptionIdFor('u1', { id: 7, host: site });
    expect(db.todos.find(t => t.assignment_id === 7)).toMatchObject({ id: id7, subject_id: 'cs', canvas_host: site, canvas_course_id: 61, status: 'nothing', kind: 'homework' });
    expect(db.todos.filter(t => t.assignment_id === 9).map(t => t.id)).toEqual(['legacy-random-uuid']);
    expect(db.todos.filter(t => t.assignment_id === 10).map(t => t.id)).toEqual(['gone']);
    expect(db.todos.some(t => t.assignment_id === 11 || t.assignment_id === 12)).toBe(false);
    expect(db.todos.find(t => t.id === 'hw8')!.status).toBe('done');
    expect(db.todo_sessions.filter(s => s.todo_id === 'hw8').map(s => s.id)).toEqual(['ticked']);
    // The new task is planned now, by the single-task planner.
    expect(db.todo_sessions.some(s => s.todo_id === id7)).toBe(true);
    // Again (or the website adopting it meanwhile under the same id): nothing new.
    const before = db.todos.length;
    expect(await reconcile(page)).toEqual({ closed: 0, adopted: 0 });
    expect(db.todos).toHaveLength(before);
  });

  test('two clients adopting at once make one task: the website’s id and the extension’s are the same', async ({ page }) => {
    const db = emptyDb();
    await world(page, db);
    db.canvas_snapshots = [{ user_id: 'u1', host: site, synced_at: new Date().toISOString(), payload: { host: site } }];
    await setStore(page, { [site]: snap([hw(7)]) });
    // The website adopted it between the extension's read and its write.
    const id = await adoptionIdFor('u1', { id: 7, host: site });
    db.beforeWrite = (method, table) => { if (table === 'todos' && method === 'POST' && !db.todos.length) db.todos.push({ id, user_id: 'u1', text: 'Homework 7', status: 'nothing', subject_id: 'cs', assignment_id: 7, canvas_host: site }); };
    await reconcile(page);
    expect(db.todos.filter(t => t.assignment_id === 7)).toHaveLength(1);
  });

  test('nothing is adopted without the account’s permission: setting off, no study hours on the account, or a site the account didn’t connect', async ({ page }) => {
    for (const [schedule, connected] of [[{ autoImported: false }, true], [null, true], [{}, false]] as const) {
      const db = emptyDb();
      const p = await page.context().newPage();
      await world(p, db, schedule as Row | null);
      db.canvas_snapshots = connected ? [{ user_id: 'u1', host: site, synced_at: new Date().toISOString(), payload: { host: site } }] : [];
      await setStore(p, { [site]: snap([hw(7)]) });
      const r = await reconcile(p);
      expect(r.adopted ?? 0).toBe(0);
      expect(db.todos).toEqual([]);
    }
  });
});

test('4E overlap: two tasks planned at the same moment in this browser never take the same time (planner runs one at a time)', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  db.todos = [hw3({ id: 'ta', text: 'Homework A', assignment_id: 901 }), hw3({ id: 'tb', text: 'Homework B', assignment_id: 902 })];
  await page.evaluate(() => {
    const p = (self as unknown as { somaPlanner: { refresh: (id: string, s: null, o: unknown) => Promise<unknown> } }).somaPlanner;
    return Promise.all([p.refresh('ta', null, { force: true }), p.refresh('tb', null, { force: true })]);
  });
  const a = db.todo_sessions.filter(s => s.todo_id === 'ta'), b = db.todo_sessions.filter(s => s.todo_id === 'tb');
  expect(a.length).toBeGreaterThan(0);
  expect(b.length).toBeGreaterThan(0);
  const span = (s: Row) => [Date.parse(String(s.start_time)), Date.parse(String(s.end_time))];
  for (const x of a) for (const y of b) { const [a0, a1] = span(x), [b0, b1] = span(y); expect(a0 < b1 && b0 < a1, `${x.start_time} overlaps ${y.start_time}`).toBe(false); }
});

test('4E overlap: one left by another device is moved off by the next plan of that task; a pinned sitting is never moved', async ({ page }) => {
  const db = emptyDb();
  await plannerWorld(page, db);
  const at = { start_time: day(1, 15).toISOString(), end_time: day(1, 16).toISOString(), date: ymd(day(1, 0)) };
  db.todos = [hw3(), hw3({ id: 'other', text: 'Lab 2', assignment_id: 950 })];
  db.todo_sessions = [
    { id: 'theirs', user_id: 'u1', todo_id: 'other', ...at, done_at: null, pinned: true },
    { id: 'mine', user_id: 'u1', todo_id: 't1', ...at, done_at: null, pinned: false },
  ];
  await plan3(page);
  expect(db.todo_sessions.find(s => s.id === 'theirs')).toMatchObject({ start_time: at.start_time, end_time: at.end_time });
  const mine = db.todo_sessions.filter(s => s.todo_id === 't1');
  for (const s of mine) expect(Date.parse(String(s.start_time)) < Date.parse(at.end_time) && Date.parse(at.start_time) < Date.parse(String(s.end_time))).toBe(false);
});

// ── Stage 5B, phase A ─────────────────────────────────────────────────────
test.describe('5B Focus links its assignment', () => {
  const site = 'friend.instructure.com';
  const tab = { tab: { url: `https://${site}/courses/61/assignments/900` } };
  const start = (page: Page, more: Row = {}) => api(page, { type: 'soma_timer', action: 'start', subjectId: 'cs', subjectName: 'CS 61A', task: 'Homework 3', assignmentId: 900, courseId: 61, dueAt: '2026-12-10T07:59:00Z', ...more }, tab);
  async function world(page: Page, db: Db, schedule: Row | null = {}) {
    db.subjects = [{ id: 'cs', user_id: 'u1', name: 'CS 61A', color: '#000', archived: false }];
    db.settings = schedule ? [{ user_id: 'u1', data: { studyWindow: { start: '08:00', end: '23:00' }, schedule } }] : [];
    await worker(page, db, { planner: true });
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
  }
  const adoptionId = async (host: string, id: number) => {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`u1|canvas-task|${host}|${id}`)));
    const h = Array.from(d.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };

  test('Focus on an assignment that isn’t a task adds it (adoption’s id, its site and course), links the session, and places nothing now', async ({ page }) => {
    const db = emptyDb();
    await world(page, db);
    const r = await start(page) as { timer: { todoId: string; subjectId: string } };
    expect(db.todos).toHaveLength(1);
    expect(db.todos[0]).toMatchObject({ id: await adoptionId(site, 900), assignment_id: 900, canvas_host: site, canvas_course_id: 61, subject_id: 'cs', auto_schedule: true, status: 'nothing' });
    expect(db.active_timer[0].todo_id).toBe(db.todos[0].id);
    expect(r.timer).toMatchObject({ todoId: db.todos[0].id, subjectId: 'cs' });
    // Not placed while the student is working on it; the site isn't connected and nothing else is imported.
    expect(db.todo_sessions).toHaveLength(0);
    expect(db.canvas_snapshots).toHaveLength(0);
    // The session is saved under the task, with its assignment.
    Object.assign(db.active_timer[0], { session_start_time: new Date(Date.now() - 600_000).toISOString(), start_time: new Date(Date.now() - 600_000).toISOString() });
    await api(page, { type: 'soma_timer', action: 'stop' }, tab);
    expect(db.timer_sessions[0]).toMatchObject({ todo_id: db.todos[0].id, canvas_host: site, canvas_assignment_id: 900, subject_id: 'cs' });
    // Next time: the same task, never a copy.
    await start(page);
    expect(db.todos).toHaveLength(1);
    expect(db.active_timer[0].todo_id).toBe(db.todos[0].id);
  });

  test('an existing task (old random id) is reused; a deleted one is brought back, not copied; a running session adds nothing', async ({ page }) => {
    const db = emptyDb();
    await world(page, db);
    db.todos.push({ id: '11111111-1111-4111-8111-111111111111', user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900, canvas_host: site, dismissed_at: '2026-12-01T00:00:00Z' });
    await start(page);
    expect(db.todos).toHaveLength(1);
    expect(db.todos[0].dismissed_at).toBeNull();
    expect(db.active_timer[0].todo_id).toBe('11111111-1111-4111-8111-111111111111');
    // Another session already running: Focus here starts nothing and adds nothing.
    db.todos = []; db.active_timer[0].todo_id = null;
    await start(page, { assignmentId: 901, task: 'Homework 4' });
    expect(db.todos).toHaveLength(0);
  });

  test('two clients starting Focus at once make one task', async ({ page }) => {
    const db = emptyDb();
    await world(page, db);
    const id = await adoptionId(site, 900);
    db.beforeWrite = (method, table) => { if (table === 'todos' && method === 'POST' && !db.todos.length) db.todos.push({ id, user_id: 'u1', text: 'Homework 3', status: 'nothing', subject_id: 'cs', assignment_id: 900, canvas_host: site }); };
    await start(page);
    expect(db.todos).toHaveLength(1);
    expect(db.active_timer[0].todo_id).toBe(id);
  });

  test('the account doesn’t schedule imported work: the task is recorded but not set to be planned', async ({ page }) => {
    const db = emptyDb();
    await world(page, db, { autoImported: false });
    await start(page);
    expect(db.todos[0].auto_schedule).toBe(false);
    const none = emptyDb();
    await world(page, none, null);
    await start(page);
    expect(none.todos[0].auto_schedule).toBe(false);
  });
});

test.describe('5B snapshots the account already has', () => {
  const mine = 'bcourses.berkeley.edu', theirs = 'friend.instructure.com';
  const snap = (host: string, syncedAt: string, owner?: string) => ({ v: 1, kind: 'canvas', host, syncedAt, ...(owner ? { owner } : {}), courses: [], groups: [], announcements: [], assignments: [] });
  const read = (page: Page) => page.evaluate(() => (self as unknown as { somaApi: { internals: { accountSnapshots: (u: string) => Promise<{ host: string; syncedAt: string }[]> } } }).somaApi.internals.accountSnapshots('u1'));
  const setStore = (page: Page, snapshots: Row) => page.evaluate(s => { (window as unknown as { __store: Record<string, unknown> }).__store.snapshots = s; }, snapshots);

  test('a connected site synced elsewhere counts here; the newer copy wins; an unconnected site in this browser never does', async ({ page }) => {
    const db = emptyDb();
    await worker(page, db);
    await connect(page, { tokenHash: 'good_code_123456', supabaseUrl: SUPA, anonKey: 'anon-key-123' });
    // Only the friend's site is in this browser; the account has bCourses (synced on the website).
    await setStore(page, { [theirs]: snap(theirs, '2026-12-06T10:00:00Z') });
    db.canvas_snapshots = [{ user_id: 'u1', host: mine, synced_at: '2026-12-06T08:00:00Z', payload: snap(mine, '2026-12-06T08:00:00Z') }];
    expect((await read(page)).map(s => s.host)).toEqual([mine]);
    // This browser's copy is newer: it wins; older: the account's.
    await setStore(page, { [mine]: snap(mine, '2026-12-06T09:00:00Z'), [theirs]: snap(theirs, '2026-12-06T10:00:00Z') });
    expect(await read(page)).toEqual([expect.objectContaining({ host: mine, syncedAt: '2026-12-06T09:00:00Z' })]);
    await setStore(page, { [mine]: snap(mine, '2026-12-06T07:00:00Z') });
    expect(await read(page)).toEqual([expect.objectContaining({ host: mine, syncedAt: '2026-12-06T08:00:00Z' })]);
    // Another Canvas student's copy in this browser: only the account's own.
    const A = 'a'.repeat(32), B = 'b'.repeat(32);
    db.canvas_snapshots = [{ user_id: 'u1', host: mine, synced_at: '2026-12-06T08:00:00Z', payload: snap(mine, '2026-12-06T08:00:00Z', A) }];
    await setStore(page, { [mine]: snap(mine, '2026-12-06T09:00:00Z', B) });
    expect(await read(page)).toEqual([expect.objectContaining({ host: mine, syncedAt: '2026-12-06T08:00:00Z' })]);
    // A server row whose payload names another site is ignored.
    db.canvas_snapshots = [{ user_id: 'u1', host: mine, synced_at: '2026-12-06T08:00:00Z', payload: snap(theirs, '2026-12-06T08:00:00Z') }];
    await setStore(page, {});
    expect(await read(page)).toEqual([]);
  });
});

test('5B duration formatting: weekly totals to the half hour, never a nonzero zero; one formatter for the website and the extension', () => {
  const ctx: Record<string, unknown> = { crypto };
  vm.runInNewContext(read('extension/estimator.js'), ctx);
  const E = ctx.somaEstimator as { summaryDuration: (m: number) => string; summaryRange: (a: number, b: number) => string; formatRange: (e: Row) => string };
  expect(E.summaryRange(115, 331)).toBe('2–5.5h');
  expect(E.summaryDuration(3695)).toBe('61.5h');
  expect(E.summaryDuration(3790)).toBe('63h');
  expect(E.summaryDuration(3)).toBe('5m');
  expect(E.summaryDuration(0)).toBe('0h');
  expect(E.summaryRange(20, 95)).toBe('20m–1.5h');
  expect(E.summaryRange(95, 100)).toBe('1.5h');
  // Assignment estimates keep their minutes.
  expect(E.formatRange({ lowerMinutes: 45, upperMinutes: 75 })).toBe('45m–1h 15m');
});
