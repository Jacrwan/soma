import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { remainingEffort, resolvePrefs, schedule, unresolved, type SchedTask, type ScheduleInput } from '../src/lib/taskScheduler';
import { schedTaskFor } from '../src/lib/planPrep';
import { claimQuestion, questionKey, remainingQuestion, replanNow, REPLAN_EVENTS, REPLAN_POLICY, type QuestionTask } from '../src/lib/replanning';
import { normalizeSnapshot, sameCanvasStudent, SNAPSHOT_VERSION } from '../src/lib/canvasDeepSync';

/**
 * Stage 4C: continuous replanning and remaining-effort reconciliation.
 * Synthetic (node) tests of the pure rules, plus mocked-browser tests of the
 * Focus card question. Nothing here is real-user verification.
 */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const D = 1440;
const at = (day: number, h: number, m = 0) => day * D + h * 60 + m;
const prefs = resolvePrefs({ studyWindow: { start: '08:00', end: '23:00' }, chunks: { min: 30 } });
const run = (p: Partial<ScheduleInput>) => schedule({ tasks: [], busy: [], prefs, now: at(0, 9), days: 14, weekday0: 3, ...p });
const task = (id: string, o: Partial<SchedTask> = {}): SchedTask => ({ id, rank: 0, total: 120, logged: 0, due: at(5, 23, 59), sittings: [], ...o });
const mins = (r: ReturnType<typeof run>, id: string, before: SchedTask['sittings'] = []) => {
  const removed = new Set(r.remove.map(x => x.id));
  const moved = new Map(r.place.filter(p => p.id).map(p => [p.id!, p]));
  const kept = before.filter(s => !s.done && !removed.has(s.id)).map(s => moved.get(s.id) ?? s);
  return [...kept, ...r.place.filter(p => p.taskId === id && !p.id)].reduce((n, s) => n + s.end - s.start, 0);
};
const noOverlap = (spans: { start: number; end: number }[]) => [...spans].sort((a, b) => a.start - b.start).every((s, i, a) => !i || a[i - 1].end <= s.start);

// ── A. Remaining effort ────────────────────────────────────────────────────

test('A: an unfinished exhausted task is unresolved, never completed or confirmed zero (fixture 2)', () => {
  const r = remainingEffort({ total: 120, logged: 135, doneMinutes: 0 });
  expect(r).toMatchObject({ state: 'exhausted', minutes: 0, progress: 135 });
  expect(unresolved(r)).toBe(true);
  expect(r.state).not.toBe('completed');
  // Only the task's own status completes it.
  expect(remainingEffort({ total: 120, logged: 70, doneMinutes: 0, done: true })).toMatchObject({ state: 'completed', minutes: 0 });
});

test('A: what the student said is left is not reduced by earlier work a second time (fixture 3)', () => {
  // Original 120, 135 done, "45 left": 45, whatever came before.
  const r = remainingEffort({ total: 120, logged: 135, doneMinutes: 0, explicit: { minutes: 45, basis: 135, at: '2026-12-06T08:00:00Z' } });
  expect(r).toMatchObject({ state: 'explicit', minutes: 45, total: 180 });
  // Only work after the answer counts: 20 more → 25 left.
  expect(remainingEffort({ total: 120, logged: 155, doneMinutes: 0, explicit: { minutes: 45, basis: 135 } }).minutes).toBe(25);
  // Used up again: unresolved again, a new revision (so it may be asked once more).
  const again = remainingEffort({ total: 120, logged: 185, doneMinutes: 0, explicit: { minutes: 45, basis: 135, at: 'x' } });
  expect(again.state).toBe('exhausted');
  expect(again.revision).not.toBe(remainingEffort({ total: 120, logged: 135, doneMinutes: 0 }).revision);
  // The total the scheduler gets is never the original prediction.
  expect(read('src/lib/taskScheduler.ts')).toMatch(/never the original prediction/);
});

test('A: future sittings are plans, not progress; carried work counts once; unknown is not zero', () => {
  // A sitting still ahead adds nothing to progress (only done ones, and Focus).
  expect(remainingEffort({ total: 120, logged: 0, doneMinutes: 0 }).minutes).toBe(120);
  // Carry-over: the floor (logged + what carries on) raises the total once; remaining is the carried block's length.
  const t = schedTaskFor({ id: 'a', text: 'HW', status: 'in_progress' }, {
    sittings: [{ id: 's1', start: at(0, 8), end: at(0, 9), done: false, pinned: false, started: true }, { id: 's1~c', start: at(1, 15), end: at(1, 15, 40), done: false, pinned: false, started: false }],
    sessions: [{ id: 's1', todoId: 'a', startTime: 'x', endTime: 'y' }, { id: 's1~c', todoId: 'a', startTime: 'x', endTime: 'y' }] as never,
    logged: 60, total: 60, due: at(5, 23), rank: 0,
  });
  expect(remainingEffort({ total: t.total, logged: t.logged, doneMinutes: 0 }).minutes).toBe(t.total - 60);
  // No length and no estimate: unknown, distinct from zero work.
  expect(remainingEffort({ total: 0, logged: 0, doneMinutes: 0 })).toMatchObject({ state: 'unknown' });
  expect(unresolved(remainingEffort({ total: 0, logged: 0, doneMinutes: 0 }))).toBe(true);
});

test('A: a length the student set stays authoritative: replanning never writes estimated_minutes; equal inputs, equal output', () => {
  const sched = read('src/lib/taskSchedule.ts');
  expect(sched).not.toMatch(/estimated_minutes\s*:/);
  expect(read('src/lib/replanning.ts')).not.toMatch(/estimated_minutes\s*:|saveTodo|supabase/);
  const inp = { total: 90, logged: 30, doneMinutes: 45, explicit: { minutes: 20, basis: 45 } };
  expect(remainingEffort(inp)).toEqual(remainingEffort({ ...inp }));
  // An amount said is kept apart from the length (setRemaining writes only remaining_* columns).
  const st = read('src/lib/storage.ts');
  expect(st).toMatch(/update\(\{ remaining_minutes: Math\.round\(minutes\), remaining_basis_minutes: Math\.round\(basis\), remaining_set_at: iso, remaining_deferred: null \}\)/);
});

// ── B. Session feedback ────────────────────────────────────────────────────

const qt = (id: string, effort = remainingEffort({ total: 120, logged: 135, doneMinutes: 0 }), more: Partial<QuestionTask> = {}): QuestionTask => ({ id, text: id, status: 'in_progress', due: 100, effort, ...more });

test('B: the question appears only under its documented conditions', () => {
  // Exhausted, open, worked on, not live, not answered: asked.
  expect(remainingQuestion([qt('a')], {})?.id).toBe('a');
  // Not exhausted, done, or untouched: not asked.
  expect(remainingQuestion([qt('a', remainingEffort({ total: 120, logged: 60, doneMinutes: 0 }))], {})).toBeNull();
  expect(remainingQuestion([qt('a', undefined, { status: 'done' })], {})).toBeNull();
  expect(remainingQuestion([qt('a', remainingEffort({ total: 0, logged: 0, doneMinutes: 0 }))], {})).toBeNull();
  // Never while Focus runs on it, and not when "Before this" is already asking.
  expect(remainingQuestion([qt('a')], { liveTaskId: 'a' })).toBeNull();
  expect(remainingQuestion([qt('a')], { liveText: 'a' })).toBeNull();
  expect(remainingQuestion([qt('a')], { beforeTaskId: 'a' })).toBeNull();
  // One at a time: the soonest due.
  expect(remainingQuestion([qt('late', undefined, { due: 900 }), qt('soon', undefined, { due: 50 })], {})?.id).toBe('soon');
  // The dashboard asks only with no Focus running (never interrupts a session).
  expect(read('src/components/DashboardV2/LiveDashboard.tsx')).toMatch(/const ask0=timer\.activeSession \? null : remainingQuestion/);
});

test('B: Later is remembered per task and revision; repeated events do not ask again; one tab at a time (fixture 7)', () => {
  const a = qt('a');
  const deferred = qt('a', a.effort, { deferred: questionKey(a) });
  expect(remainingQuestion([deferred], {})).toBeNull();
  // Same unresolved state seen again (another Focus end, another tab): still not asked.
  expect(remainingQuestion([deferred, deferred], {})).toBeNull();
  // Something changed (an amount given, then used up): a new revision, asked once more.
  const changed = qt('a', remainingEffort({ total: 120, logged: 200, doneMinutes: 0, explicit: { minutes: 30, basis: 160, at: 't' } }), { deferred: questionKey(a) });
  expect(remainingQuestion([changed], {})?.id).toBe('a');
  // One tab claims it; another tab stays quiet until it expires.
  const store = new Map<string, string>();
  const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  expect(claimQuestion(s, 'u1', 'k', 'tab1', 0)).toBe(true);
  expect(claimQuestion(s, 'u1', 'k', 'tab2', 1000)).toBe(false);
  expect(claimQuestion(s, 'u1', 'k', 'tab1', 2000)).toBe(true);
  expect(claimQuestion(s, 'u1', 'k', 'tab2', 200_000)).toBe(true);
  // Another account in the same browser has its own claim.
  expect(claimQuestion(s, 'u2', 'k', 'tab3', 200_001)).toBe(true);
});

// ── Mocked browser: the Focus card question ────────────────────────────────

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 11, 7, 15, 0);   // Mon Dec 7, 3 PM
const dateOf = (offset: number) => { const d = new Date(now); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const iso = (offset: number, time: string) => new Date(`${dateOf(offset)}T${time}:00`).toISOString();
type Row = Record<string, unknown>;

async function dashboard(page: Page, tables: Record<string, Row[]>) {
  const state = { tables: { subjects: [{ id: 'phys', user_id: account.id, name: 'PHYS 7A', color: '#ab47bc', archived: false }], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], brain_dump_items: [], ...tables } as Record<string, Row[]>, patches: [] as { table: string; id: string; body: Row }[], deletes: [] as string[] };
  await page.clock.setFixedTime(now);
  await page.addInitScript(a => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', studyWindow: { start: '08:00', end: '23:00' } } } });
    const id = url.searchParams.get('id')?.replace(/^eq\./, '') ?? '';
    if (req.method() === 'DELETE') { state.deletes.push(`${table}:${id}`); state.tables[table] = (state.tables[table] ?? []).filter(r => String(r.id) !== id); return route.fulfill({ json: null }); }
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON() as Row; state.patches.push({ table, id, body });
      state.tables[table] = (state.tables[table] ?? []).map(r => String(r.id) === id ? { ...r, ...body } : r);
      return route.fulfill({ json: null });
    }
    if (req.method() === 'GET') {
      let rows = state.tables[table] ?? [];
      for (const key of ['id', 'todo_id', 'date']) { const f = url.searchParams.get(key); if (f?.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === f.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    // Upserts merge into the row, as PostgREST does: columns not sent are kept.
    if (req.method() === 'POST') { const row = req.postDataJSON(); for (const item of Array.isArray(row) ? row : [row]) { const old = (state.tables[table] ?? []).find(r => r.id === item.id); state.tables[table] = [...(state.tables[table] ?? []).filter(r => r.id !== item.id), { ...old, ...item }]; } }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'free' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}
/** Fixture 2: 120 planned (two hour sittings, both checked? no: one done earlier), 135 min of Focus logged, still open, one sitting ahead. */
const exhausted = () => ({
  todos: [{ id: 'lab', user_id: account.id, text: 'Lab report', subject_id: 'phys', status: 'in_progress', date: dateOf(-3), due_date: `${dateOf(3)}T23:59:00`, estimated_minutes: 120, original_estimate_low_minutes: 90, original_estimate_high_minutes: 150, original_estimate_planning_minutes: 120, estimate_method: 'range-v4:type;pre=90/150/120', estimated_at: iso(-3, '09:00') }],
  todo_sessions: [{ id: 'ahead', user_id: account.id, todo_id: 'lab', date: dateOf(1), start_time: iso(1, '16:00'), end_time: iso(1, '17:00') }],
  timer_sessions: [{ id: 'f1', user_id: account.id, subject_id: 'phys', subject_name: 'PHYS 7A', task_text: 'Lab report', todo_id: 'lab', start_time: iso(0, '12:00'), end_time: iso(0, '14:15'), duration_seconds: 135 * 60, date: dateOf(0) }],
});

test('B: after Focus, the card asks once; Later saves only the deferral; the plan keeps its sitting (fixtures 2, 7)', async ({ page }) => {
  const state = await dashboard(page, exhausted());
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/dashboard');
  const q = page.getByRole('group', { name: 'How much is left: Lab report' });
  await expect(q).toBeVisible();
  await expect(q).toContainText('135 of 120 min done');
  // Screenshots for review only when asked (SOMA_SHOTS=dir).
  if (process.env.SOMA_SHOTS) {
    await page.screenshot({ path: path.join(process.env.SOMA_SHOTS, 'replanning-dashboard.png') });
    await page.getByRole('region', { name: 'Focus timer' }).screenshot({ path: path.join(process.env.SOMA_SHOTS, 'replanning-question.png') });
  }
  await q.getByRole('button', { name: 'Later' }).click();
  await expect(q).toHaveCount(0);
  const later = state.patches.filter(p => p.table === 'todos' && p.id === 'lab');
  expect(later.map(p => Object.keys(p.body))).toEqual([['remaining_deferred']]);
  const lab = state.tables.todos.find(t => t.id === 'lab')!;
  expect(lab.status).toBe('in_progress');
  expect(lab.estimated_minutes).toBe(120);
  expect(lab.original_estimate_planning_minutes).toBe(120);
  // Not deleted for running out of estimate.
  expect(state.tables.todo_sessions.map(s => s.id)).toContain('ahead');
  // Reload: the server copy says Later, so it isn't asked again.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Focus timer' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'How much is left: Lab report' })).toHaveCount(0);
});

test('B: "1 h" saves what is left from now, apart from the estimate and the length (fixture 3)', async ({ page }) => {
  const state = await dashboard(page, exhausted());
  await page.goto('/dashboard');
  await page.getByRole('group', { name: 'How much is left: Lab report' }).getByRole('button', { name: 'About 1 h left' }).click();
  await expect.poll(() => state.patches.find(p => p.table === 'todos' && p.id === 'lab' && 'remaining_minutes' in p.body)?.body).toMatchObject({ remaining_minutes: 60, remaining_basis_minutes: 135, remaining_deferred: null });
  const lab = state.tables.todos.find(t => t.id === 'lab')!;
  expect(lab.estimated_minutes).toBe(120);
  expect(lab.original_estimate_planning_minutes).toBe(120);
  expect(lab.status).toBe('in_progress');
  // Logged time is untouched.
  expect(state.tables.timer_sessions).toHaveLength(1);
});

test('B: "It’s done" finishes it the usual way: logged time and the original stay, the sitting ahead comes off (fixture 1)', async ({ page }) => {
  const state = await dashboard(page, exhausted());
  await page.goto('/dashboard');
  await page.getByRole('group', { name: 'How much is left: Lab report' }).getByRole('button', { name: 'It’s done' }).click();
  await expect.poll(() => state.tables.todos.find(t => t.id === 'lab')?.status).toBe('done');
  await expect.poll(() => state.tables.todo_sessions.some(s => s.id === 'ahead')).toBe(false);
  expect(state.tables.timer_sessions).toHaveLength(1);
  expect(state.tables.todos.find(t => t.id === 'lab')!.original_estimate_planning_minutes).toBe(120);
});

test('B: not asked while Focus runs, nor for work that is within its estimate', async ({ page }) => {
  const t = exhausted();
  t.timer_sessions[0].duration_seconds = 60 * 60;
  await dashboard(page, t);
  await page.goto('/dashboard');
  await expect(page.getByRole('region', { name: 'Focus timer' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('group', { name: /How much is left/ })).toHaveCount(0);
});

// ── C. Replanning ──────────────────────────────────────────────────────────

test('C: finished early: every way of finishing takes the sittings ahead off; a done one-off block stays as done (fixture 1)', () => {
  // The finish paths (Tasks, due card, sitting check-off, Soma chat, the new question) clear what's ahead.
  expect(read('src/components/Tasks/TasksTab.tsx')).toMatch(/await setTaskStatus\(userId, snapshot, t\.todo, 'done'\);\s*\n\s*await clearFutureSittings/);
  expect(read('src/components/DashboardV2/LiveDashboard.tsx')).toMatch(/if\(kind==='done'\)\{await setTaskStatus\(userId,fresh,todo,'done'\);await clearFutureSittings/);
  expect(read('src/lib/taskSchedule.ts')).toMatch(/if \(status === 'done'\) await clearFutureSittings/);
  // The runner itself never deletes a done task's block: a block checked off early is a record (calendar-clash:117, live-dashboard:52).
  expect(read('src/lib/taskSchedule.ts')).not.toMatch(/finishedAhead/);
});

test('C: more work reported is reconciled against the sittings already planned; less trims the latest', () => {
  const ahead = [{ id: 'x', start: at(1, 15), end: at(1, 16) }, { id: 'y', start: at(2, 15), end: at(2, 16) }];
  // 135 logged, "45 left": the plan holds 45 minutes ahead, not 120 and not 0.
  const less = run({ tasks: [task('a', { logged: 135, sittings: ahead, explicit: { minutes: 45, basis: 135 } })] });
  expect(mins(less, 'a', ahead)).toBe(45);
  expect(less.remove.map(r => r.id)).toEqual(['y']);
  // "3 h left": the two kept, more added in open time.
  const more = run({ tasks: [task('a', { logged: 135, sittings: ahead, explicit: { minutes: 180, basis: 135 } })] });
  expect(mins(more, 'a', ahead)).toBe(180);
  expect(more.remove).toEqual([]);
  expect(more.place.filter(p => p.id)).toEqual([]);   // valid sittings stay where they are
});

test('C: an exhausted task keeps its sittings and gets none added (fixture 2)', () => {
  const ahead = [{ id: 'x', start: at(1, 15), end: at(1, 16) }];
  const r = run({ tasks: [task('a', { logged: 135, sittings: ahead })] });
  expect(r.remove).toEqual([]);
  expect(r.place).toEqual([]);
  // Checked-off sittings that cover the whole estimate: the rest still goes (the 2026-11 rule).
  const covered = run({ tasks: [task('a', { total: 60, sittings: [{ id: 'd', start: at(0, 7), end: at(0, 8), done: true }, { id: 'z', start: at(2, 9), end: at(2, 10) }] })] });
  expect(covered.remove.map(x => x.id)).toEqual(['z']);
});

test('C: deadlines are respected, infeasible work is reported, nothing overlaps, unaffected sittings stay (fixture 4)', () => {
  // 60 left, only 30 open minutes before the deadline.
  const busy = [{ start: at(0, 9), end: at(0, 22, 30) }];
  const other = { id: 'o1', start: at(0, 22, 30), end: at(0, 23) };
  const r = run({ busy, tasks: [task('b', { rank: 0, total: 30, due: at(0, 23, 59), sittings: [other] }), task('a', { rank: 1, logged: 100, due: at(0, 23, 59), explicit: { minutes: 60, basis: 100 } })] });
  expect(r.place.every(p => p.end <= at(0, 23, 59))).toBe(true);
  expect(r.atRisk.find(x => x.taskId === 'a')?.short).toBe(60);
  // Hours aren't stretched: nothing outside 8 AM–11 PM.
  expect(r.place.every(p => p.start % D >= 8 * 60 && p.end % D <= 23 * 60)).toBe(true);
  expect(r.place.find(p => p.id === 'o1')).toBeUndefined();
  expect(noOverlap([...busy, other, ...r.place.filter(p => !p.id)])).toBe(true);
});

// ── D. Protected constraints ───────────────────────────────────────────────

test('D: a pinned sitting is never moved to fit more work; the shortfall is reported instead (fixture 6)', () => {
  const pinned = { id: 'p', start: at(0, 21), end: at(0, 22), pinned: true };
  const busy = [{ start: at(0, 9), end: at(0, 21) }];
  const r = run({ busy, tasks: [task('a', { logged: 60, due: at(0, 23, 59), sittings: [pinned], explicit: { minutes: 150, basis: 60 } })] });
  expect(r.place.find(p => p.id === 'p')).toBeUndefined();
  expect(r.remove.find(x => x.id === 'p')).toBeUndefined();
  expect(r.atRisk.find(x => x.taskId === 'a')?.short).toBeGreaterThan(0);
  // Steps keep their order (the only ordering the scheduler stores).
  const steps = run({ tasks: [task('s', { steps: [{ id: '1', minutes: 30 }, { id: '2', minutes: 30 }] })] });
  const [s1, s2] = ['1', '2'].map(id => steps.place.find(p => p.stepId === id)!);
  expect(s1.end <= s2.start).toBe(true);
  // Moving a pinned sitting, more hours and personal time are on the approval list.
  expect(REPLAN_POLICY.approval.join(' ')).toMatch(/pinned/);
  expect(REPLAN_POLICY.approval.join(' ')).toMatch(/study hours/);
});

// ── E. Concurrency ─────────────────────────────────────────────────────────

test('E: two clients planning the same task from the same rows insert the same id (fixture 5)', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const { sittingIdFor, basisOf } = await import('/src/lib/taskSchedule.ts');
    const rows = [{ id: 's1', todoId: 'a', date: '', startTime: '2026-12-08T16:00:00Z', endTime: '2026-12-08T17:00:00Z' }];
    const b = basisOf(rows, 'a');
    const app = await sittingIdFor('u1', 'a', b, '2026-12-09T16:00:00.000Z', '2026-12-09T17:00:00.000Z');
    const ext = await sittingIdFor('u1', 'a', b, '2026-12-09T16:00:00.000Z', '2026-12-09T17:00:00.000Z');
    const after = await sittingIdFor('u1', 'a', basisOf([...rows, { id: app, todoId: 'a', date: '', startTime: '2026-12-09T16:00:00Z', endTime: '2026-12-09T17:00:00Z' }], 'a'), '2026-12-09T16:00:00.000Z', '2026-12-09T17:00:00.000Z');
    const other = await sittingIdFor('u2', 'a', b, '2026-12-09T16:00:00.000Z', '2026-12-09T17:00:00.000Z');
    return { app, ext, after, other };
  });
  expect(r.app).toBe(r.ext);
  expect(r.app).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(r.after).not.toBe(r.app);
  expect(r.other).not.toBe(r.app);
});

test('E: writes are conditional on the rows as read; stale or other-account runs save nothing; answers resolve by time', () => {
  const src = read('src/lib/taskSchedule.ts');
  // Inserts: the primary key keeps one row.
  expect(src).toMatch(/upsert\(\{ id: newId, user_id: userId, todo_id: p\.taskId, \.\.\.row \}, \{ onConflict: 'id', ignoreDuplicates: true \}\)/);
  // Moves and deletes: only if still where they were, and not checked off.
  // Since the merge with slot-safe writes (slotWrites.ts, 2026-12-10): conditional on the start as read, or as set aside.
  expect(src).toMatch(/upd = upd\.eq\('start_time', startOf\.get\(id\)!\)/);
  expect(src).toMatch(/startOf\.set\(id, \(was\?\.start \?\? start\)\.toISOString\(\)\)/);
  expect(src).toMatch(/del = del\.eq\('start_time', s0\.start\.toISOString\(\)\)/);
  // Account switched mid-run: nothing saved.
  expect(src).toMatch(/if \(await storage\.getUserId\(\)\.catch\(\(\) => null\) !== userId\) return \{ \.\.\.empty, skipped: 'account' \}/);
  // Remaining: a later answer wins, an older one is refused, done stays done.
  const st = read('src/lib/storage.ts');
  expect(st).toMatch(/\.neq\('status', 'done'\)\s*\n\s*\.or\(`remaining_set_at\.is\.null,remaining_set_at\.lt\.\$\{iso\}`\)/);
  // The extension never runs the scheduler on a Focus end: one executor, the app's queue.
  for (const f of ['extension/soma-api.js', 'extension/forecast-service.js', 'extension/background.js']) expect(read(f), f).not.toMatch(/runScheduler|S\.schedule\(/);
  // One run at a time per account across tabs (Web Lock), unchanged.
  expect(read('src/lib/reschedule.ts')).toMatch(/lock: browserLock\(\)/);
});

// ── F. Forecast and scheduler parity ───────────────────────────────────────

test('F: the forecast plans an explicit amount exactly as the scheduler; exhausted work is never on track', async () => {
  const ahead = [{ id: 'x', start: at(1, 15), end: at(1, 16) }, { id: 'y', start: at(2, 15), end: at(2, 16) }];
  const t = task('a', { logged: 135, sittings: ahead, explicit: { minutes: 45, basis: 135 } });
  const direct = run({ tasks: [t] });
  const fsrc = read('src/lib/forecast.ts');
  // schedulerInput passes the same explicit amount; simulate uses the same rule.
  expect(fsrc).toMatch(/\.\.\.\(t\.explicit && !t\.steps \? \{ explicit: t\.explicit \} : \{\}\)/);
  expect(fsrc).toMatch(/remainingEffort\(\{ total: len, logged: t\.logged, doneMinutes: doneMin, explicit: t\.explicit \}\)/);
  expect(mins(direct, 'a', ahead)).toBe(45);
  // Unresolved → needs review → dataStatus incomplete → never 'on-track'.
  expect(fsrc).toMatch(/overEstimate: !sched\.steps && unresolved\(r\)/);
  expect(fsrc).toMatch(/needsReview: tasks\.filter\(t => t\.overEstimate\)\.length/);
  expect(fsrc).toMatch(/&& !dataStatus\.needsReview/);
  // Reconciliation invalidates the app's forecast (runScheduler dispatches TASKS_CHANGED).
  expect(read('src/lib/forecastData.ts')).toMatch(/for \(const e of \[TASKS_CHANGED/);
});

// ── G. Entitlements ────────────────────────────────────────────────────────

test('G: Free keeps every run it had; Pro adds the immediate run after Focus; lookup failure is Free', () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/entitlements.js'), ctx);
  const { decide } = ctx.somaEntitlements as { decide: (f: string, w: { signedIn: boolean; status?: string }) => string };
  expect(decide('continuousReplanning', { signedIn: true, status: 'active' })).toBe('ok');
  expect(decide('continuousReplanning', { signedIn: true, status: 'free' })).toBe('pro');
  expect(decide('continuousReplanning', { signedIn: true })).toBe('pro');
  expect(decide('continuousReplanning', { signedIn: false })).toBe('signin');
  expect(replanNow('focus-end', true)).toBe(true);
  expect(replanNow('focus-end', false)).toBe(false);
  // Basic correctness isn't gated: completion, an amount said, missed sittings, deadlines run for Free.
  for (const e of ['task-done', 'remaining-set', 'sitting-missed', 'deadline-changed', 'task-reopened'] as const) expect(replanNow(e, false)).toBe(true);
  expect(replanNow('estimate-exhausted', true)).toBe(false);   // never a run of its own
  expect(Object.keys(REPLAN_EVENTS)).toHaveLength(10);
  // No plan check inside the scheduler or the remaining-effort rule.
  for (const f of ['src/lib/taskScheduler.ts', 'src/lib/planPrep.ts', 'src/lib/replanning.ts']) expect(read(f), f).not.toMatch(/subscription|somaEntitlements|entitlements'/);
});

// ── Canvas account isolation ───────────────────────────────────────────────

test('isolation: another Canvas student on a connected site is not this account’s; snapshots keep owner, lock dates and hand-in types', () => {
  const snap = (owner?: string) => normalizeSnapshot({ v: SNAPSHOT_VERSION, kind: 'canvas', host: 'school.instructure.com', syncedAt: '2026-12-06T08:00:00Z',
    courses: [{ id: 1, name: 'PHYS 7A' }], assignments: [{ id: 9, courseId: 1, name: 'Lab', lockAt: '2026-12-10T08:00:00Z', submissionTypes: ['online_upload'] }], ...(owner !== undefined ? { owner } : {}) })!;
  const mine = snap('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), theirs = snap('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  expect((mine as { owner?: string }).owner).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  expect(mine.kind === 'canvas' && mine.assignments[0]).toMatchObject({ lockAt: '2026-12-10T08:00:00.000Z', submissionTypes: ['online_upload'] });
  // Anything that isn't a hash is dropped.
  expect((snap('Student Name <x@y>') as { owner?: string }).owner).toBeUndefined();
  expect(sameCanvasStudent('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', mine)).toBe(true);
  expect(sameCanvasStudent('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', theirs)).toBe(false);
  // Known for the account, missing from the offer (an older extension): fail closed.
  expect(sameCanvasStudent('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', snap())).toBe(false);
  // Saved before owners existed: the site match alone, as before.
  expect(sameCanvasStudent(undefined, theirs)).toBe(true);
  // canvas.js hashes the id, never stores it; a different student on the site resets the change history.
  const cj = read('extension/canvas.js');
  expect(cj).toMatch(/digest\('SHA-256', new TextEncoder\(\)\.encode\(`\$\{host\}\|\$\{me\.id\}`\)\)/);
  expect(cj).not.toMatch(/snapshot\.(userId|canvasUserId)|owner = me\.id/);
  expect(read('extension/common.js')).toMatch(/prev\.owner !== next\.owner\) prev = null/);
  // The app holds such a snapshot as pending (never saved), and forgets owners on account switch.
  const ce = read('src/lib/canvasExtension.ts');
  expect(ce).toMatch(/connected\?\.has\(snapshot\.host\) && sameCanvasStudent\(ownerByHost\.get\(snapshot\.host\), snapshot\)/);
  expect(ce).toMatch(/pending\.clear\(\);\n\s*ownerByHost\.clear\(\);/);
});
