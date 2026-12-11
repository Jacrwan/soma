import { test, expect, type Page } from '@playwright/test';
import { carryId, partOf, workedBefore, type CarrySession, type CarryTodo } from '../src/lib/carryOver';
import { writeSlots } from '../src/lib/slotWrites';

/**
 * Steps are a task's subtasks (2026-12-10): they reorder by dragging, Soma's
 * own split shows in the editor as parts, Focus asks about the step it ran
 * on (not the whole task), every step checked off finishes the task, and
 * "How much more?" takes a typed length.
 */

// ── Which part a block is ────────────────────────────────────────────────
const t0 = new Date(2026, 9, 29, 0, 0).getTime();
const iso = (h: number) => new Date(t0 + h * 3_600_000).toISOString();
const T = (x: Partial<CarryTodo> = {}): CarryTodo => ({ id: 't', text: 'Final Exam', subjectId: 'phys', status: 'nothing', ...x });
const S = (id: string, a: number, z: number, x: Partial<CarrySession> = {}): CarrySession => ({ id, todoId: 't', startTime: iso(a), endTime: iso(z), ...x });

test('a block is named by its step, else its place among several sittings; a carry-on counts with its first', () => {
  const steps = [{ id: 's1', title: 'Review weeks 1–4' }, { id: 's2', title: 'Midterm 1' }];
  expect(partOf(S('a', 10, 11, { stepId: 's2' }), T({ steps }), [])).toEqual({ step: 'Midterm 1' });
  const three = [S('b', 14, 15), S('a', 10, 11), S(carryId('a'), 12, 13), S('c', 16, 17)];
  expect(partOf(three[0], T(), three)).toEqual({ part: { n: 2, of: 3 } });
  expect(partOf(three[2], T(), three)).toEqual({ part: { n: 1, of: 3 } });
  expect(partOf(S('a', 10, 11), T(), [S('a', 10, 11)])).toEqual({});
  const logs = [{ subject_id: 'phys', task_text: 'Final Exam', duration_seconds: 2400, start_time: iso(10), end_time: iso(10.67) }];
  expect(workedBefore({ sessions: [S('a', 10, 11, { stepId: 's1' })], todos: [T({ steps })], logs, live: { subjectId: 'phys', task: 'Other' }, since: t0 })).toMatchObject({ step: 'Review weeks 1–4' });
});

// ── In the app ───────────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 12, 40);
const dateOf = (n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (n: number, time: string) => new Date(`${dateOf(n)}T${time}:00`).toISOString();
type Row = Record<string, unknown>;
const todo = (id: string, text: string, x: Row = {}): Row => ({ id, user_id: account.id, text, subject_id: 'phys', status: 'nothing', date: dateOf(0), estimated_minutes: 60, assignment_id: null, ...x });
const ses = (id: string, t: string, n: number, a: string, z: string, x: Row = {}): Row => ({ id, user_id: account.id, todo_id: t, date: dateOf(n), start_time: at(n, a), end_time: at(n, z), ...x });
const focus = (id: string, text: string, a: string, z: string, min: number): Row => ({ id, user_id: account.id, subject_id: 'phys', subject_name: 'PHYS 5A', task_text: text, duration_seconds: min * 60, date: dateOf(0), start_time: at(0, a), end_time: at(0, z) });

async function setup(page: Page, over: Record<string, Row[]>, path = '/dashboard', opts: { unique?: boolean } = {}) {
  const tables: Record<string, Row[]> = { subjects: [{ id: 'phys', user_id: account.id, name: 'PHYS 5A', color: '#42a5f5', archived: false }], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], block_moves: [], ...over };
  await page.clock.install({ time: now });
  await page.addInitScript(a => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 36000, expires_in: 36000, user: a })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    // todo_sessions_todo_date_start_unique, as the database has it.
    if (opts.unique && table === 'todo_sessions' && (req.method() === 'PATCH' || req.method() === 'POST')) {
      const b = req.postDataJSON(), rowId = id ?? b.id, was = tables.todo_sessions.find(r => r.id === rowId) ?? {}, next = { ...was, ...b };
      if (next.start_time && tables.todo_sessions.some(r => r.id !== rowId && r.todo_id === next.todo_id && r.date === next.date && +new Date(String(r.start_time)) === +new Date(String(next.start_time))))
        return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "todo_sessions_todo_date_start_unique"', details: null, hint: null } });
    }
    if (req.method() === 'GET') { let rows = tables[table] ?? []; if (id) rows = rows.filter(r => r.id === id); return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows }); }
    if (req.method() === 'POST') { const b = req.postDataJSON(); for (const item of Array.isArray(b) ? b : [b]) { const was = (tables[table] ?? []).find(r => r.id === item.id); tables[table] = [...(tables[table] ?? []).filter(r => r.id !== item.id), { ...was, ...item }]; } }
    if (req.method() === 'PATCH' && id) tables[table] = (tables[table] ?? []).map(r => r.id === id ? { ...r, ...req.postDataJSON() } : r);
    if (req.method() === 'DELETE' && id) tables[table] = (tables[table] ?? []).filter(r => r.id !== id);
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.goto(path);
  return tables;
}
const A = '22222222-2222-4222-8222-222222222222', B = '33333333-3333-4333-8333-333333333333';
const SA = '44444444-4444-4444-8444-444444444444', SB = '55555555-5555-4555-8555-555555555555', SC = '66666666-6666-4666-8666-666666666666';
const steps = [{ id: 's1', title: 'Review weeks 1–4', minutes: 60 }, { id: 's2', title: 'Midterm 1', minutes: 60 }];

test('Focus asks about the step it ran on; "It’s done" checks off only that step', async ({ page }) => {
  const db = await setup(page, {
    todos: [todo(A, 'Final Exam', { due_date: dateOf(5), kind: 'homework', auto_schedule: true, steps, estimated_minutes: 120 }), todo(B, 'Calc set')],
    todo_sessions: [ses(SA, A, 0, '10:00', '11:00', { step_id: 's1' }), ses(SC, A, 1, '10:00', '11:00', { step_id: 's2' }), ses(SB, B, 0, '11:00', '12:00')],
    timer_sessions: [focus('l', 'Final Exam', '10:00', '10:40', 40), focus('m', 'Calc set', '11:00', '11:50', 50)],
  });
  const ask = page.getByRole('group', { name: 'Before this: Review weeks 1–4' });
  await expect(ask).toContainText('Did you finish Review weeks 1–4 of Final Exam? 40 of 60 min', { timeout: 10_000 });
  await ask.getByRole('button', { name: 'It’s done' }).click();
  await expect.poll(() => db.todo_sessions.find(s => s.id === SA)?.done_at).toBeTruthy();
  await expect(ask).toHaveCount(0);
  expect(db.todos.find(t => t.id === A)!.status).not.toBe('done');
  expect(db.todo_sessions.find(s => s.id === SC)?.done_at ?? null).toBeNull();
});

test('every step checked off in the editor finishes the task; drag reorders the steps', async ({ page }) => {
  const three = [...steps, { id: 's3', title: 'Midterm 2', minutes: 30 }];
  const db = await setup(page, { todos: [todo(A, 'Final Exam', { due_date: dateOf(5), kind: 'homework', auto_schedule: true, steps: three, estimated_minutes: 150 })] }, '/tasks');
  await page.getByRole('button', { name: 'Details: Final Exam' }).click();
  const dialog = page.getByRole('dialog', { name: 'Task details' });
  // Drag Midterm 2 to the top by its handle; an arrow key on a handle moves that step one place.
  await dialog.getByRole('button', { name: 'Move step 3: Midterm 2' }).dragTo(dialog.getByRole('textbox', { name: 'Step 1', exact: true }));
  await expect(dialog.getByRole('textbox', { name: 'Step 1', exact: true })).toHaveValue('Midterm 2');
  await dialog.getByRole('button', { name: 'Move step 3: Midterm 1' }).press('ArrowUp');
  await expect(dialog.getByRole('textbox', { name: 'Step 2', exact: true })).toHaveValue('Midterm 1');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => (db.todos.find(t => t.id === A)!.steps as { title: string }[]).map(s => s.title)).toEqual(['Midterm 2', 'Midterm 1', 'Review weeks 1–4']);

  await page.getByRole('button', { name: 'Details: Final Exam' }).click();
  for (const n of [1, 2, 3]) await dialog.getByRole('checkbox', { name: `Step ${n} done` }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => db.todos.find(t => t.id === A)!.status).toBe('done');
});

test('Soma’s own split shows as parts; changing one makes them steps that keep their sittings', async ({ page }) => {
  const db = await setup(page, {
    todos: [todo(A, 'Homework 10', { due_date: dateOf(5), kind: 'homework', auto_schedule: true, estimated_minutes: 90 })],
    todo_sessions: [ses(SA, A, 1, '11:10', '11:55'), ses(SB, A, 2, '18:05', '18:50')],
  }, '/tasks');
  await page.getByRole('button', { name: 'Details: Homework 10' }).click();
  const dialog = page.getByRole('dialog', { name: 'Task details' });
  await dialog.getByRole('button', { name: 'Advanced' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Step 1', exact: true })).toHaveValue('Part 1');
  await expect(dialog.getByRole('textbox', { name: 'Step 2', exact: true })).toHaveValue('Part 2');
  await expect(dialog.getByText('Soma split this into 2 sittings.', { exact: false })).toBeVisible();
  // The part's own time, beside it (the Sessions list shows it too).
  await expect(dialog.getByRole('listitem').filter({ has: page.getByRole('textbox', { name: 'Step 1', exact: true }) }).getByText(/11:10\s*AM/)).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Step 2', exact: true }).fill('Problems 4–6');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  const saved = db.todos.find(t => t.id === A)!.steps as { id: string; title: string; minutes: number }[];
  expect(saved.map(s => [s.title, s.minutes])).toEqual([['Part 1', 45], ['Problems 4–6', 45]]);
  expect(db.todo_sessions.find(s => s.id === SA)!.step_id).toBe(saved[0].id);
  expect(db.todo_sessions.find(s => s.id === SB)!.step_id).toBe(saved[1].id);
});

test('left as Soma split it, saving keeps it a plain task', async ({ page }) => {
  const db = await setup(page, {
    todos: [todo(A, 'Homework 10', { due_date: dateOf(5), kind: 'homework', auto_schedule: true, estimated_minutes: 90 })],
    todo_sessions: [ses(SA, A, 1, '11:10', '11:55'), ses(SB, A, 2, '18:05', '18:50')],
  }, '/tasks');
  await page.getByRole('button', { name: 'Details: Homework 10' }).click();
  const dialog = page.getByRole('dialog', { name: 'Task details' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(db.todos.find(t => t.id === A)!.steps ?? null).toBeNull();
  expect(db.todo_sessions.find(s => s.id === SA)!.step_id).toBeUndefined();
});

test('"How much more?" takes a typed length', async ({ page }) => {
  const db = await setup(page, {
    todos: [todo(A, 'Final Exam'), todo(B, 'Calc set')], todo_sessions: [ses(SA, A, 0, '09:00', '10:00'), ses(SB, B, 0, '11:00', '12:00', { done_at: at(0, '12:00') })],
    timer_sessions: [focus('l', 'Final Exam', '09:00', '10:20', 80), focus('m', 'Calc set', '11:00', '12:00', 60)],
  });
  await expect.poll(() => db.todo_sessions.filter(s => s.todo_id === A).length).toBe(2);
  const ask = page.getByRole('group', { name: 'Before this: Final Exam' });
  await ask.getByRole('button', { name: 'More to do' }).click();
  await ask.getByRole('textbox', { name: 'Other length' }).fill('1h 30m');
  await ask.getByRole('button', { name: 'Set' }).click();
  await expect.poll(() => { const s = db.todo_sessions.find(x => x.id === carryId(SA))!; return +new Date(String(s.end_time)) - +new Date(String(s.start_time)); }).toBe(90 * 60_000);
  await expect(ask).toHaveCount(0);
});

test('reordering steps whose sittings trade times saves, with no database error', async ({ page }) => {
  const four = [{ id: 'a', title: 'HW 10 Review', minutes: 60 }, { id: 'b', title: 'HW 11', minutes: 60 }, { id: 'c', title: 'Practice Final 1', minutes: 60 }, { id: 'd', title: 'Midterm Review', minutes: 60 }];
  const db = await setup(page, {
    todos: [todo(A, 'Final Exam', { due_date: dateOf(6), kind: 'homework', auto_schedule: true, steps: four, estimated_minutes: 240, work_from: dateOf(1), work_until: dateOf(1) })],
    todo_sessions: [ses(SA, A, 1, '10:00', '11:00', { step_id: 'a' }), ses(SB, A, 1, '11:10', '12:10', { step_id: 'b' }), ses(SC, A, 1, '12:20', '13:20', { step_id: 'c' }), ses('77777777-7777-4777-8777-777777777777', A, 1, '13:30', '14:30', { step_id: 'd' })],
  }, '/tasks', { unique: true });
  await page.getByRole('button', { name: 'Details: Final Exam' }).click();
  const dialog = page.getByRole('dialog', { name: 'Task details' });
  await dialog.getByRole('button', { name: 'Move step 3: Practice Final 1' }).press('ArrowUp');
  await dialog.getByRole('button', { name: 'Move step 2: Practice Final 1' }).press('ArrowUp');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/duplicate key|constraint/)).toHaveCount(0);
  const start = (step: string) => +new Date(String(db.todo_sessions.find(s => s.step_id === step)!.start_time));
  await expect.poll(() => start('c') < start('a') && start('a') < start('b') && start('b') < start('d')).toBe(true);
  expect(db.todo_sessions.filter(s => s.todo_id === A)).toHaveLength(4);
  // Every sitting on a whole minute: none left set aside.
  expect(db.todo_sessions.every(s => new Date(String(s.start_time)).getSeconds() === 0)).toBe(true);
});

test('sittings that trade times are written in an order that never puts two on one time', async () => {
  // A fake table with the unique start: a at 10, b at 11, c at 12. a → 11 (b's), b → 12 (c's), c → 13; and a swap x ⇄ y.
  const at = new Map<string, number>([['a', 10], ['b', 11], ['c', 12], ['x', 14], ['y', 15]]);
  const order: string[] = [];
  const move = (id: string, to: number) => ({ id, write: async () => [...at].some(([k, v]) => k !== id && v === to) ? { error: { message: 'duplicate key value', code: '23505' } } : (at.set(id, to), { error: null }), done: () => order.push(id) });
  await writeSlots([move('a', 11), move('b', 12), move('c', 13), move('x', 15), move('y', 14)], async id => (at.set(id, at.get(id)! + 0.01), { error: null }), e => { if (e) throw new Error(e.message); }, 'stuck');
  expect(Object.fromEntries(at)).toEqual({ a: 11, b: 12, c: 13, x: 15, y: 14 });
  expect(order.sort()).toEqual(['a', 'b', 'c', 'x', 'y']);
  // Onto a time held by something that isn't moving: a plain message, not the database's.
  at.set('fixed', 20);
  await expect(writeSlots([move('a', 20)], async () => ({ error: null }), () => {}, 'stuck')).rejects.toThrow('stuck');
});
