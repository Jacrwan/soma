import { test, expect, type Page } from '@playwright/test';
import { looseEnd } from './looseEnds';

/**
 * What slipped and yesterday's leftovers on the live dashboard: each is its own
 * loose end (2026-12-03; it was a Catch up button with a whole plan behind it),
 * and a press moves the block that didn't happen instead of copying it.
 */

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 9, 0);                       // Thu, Oct 29, 9 AM
const dateOf = (offset: number) => { const d = new Date(now); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (offset: number, time: string) => new Date(`${dateOf(offset)}T${time}:00`).toISOString();

async function setup(page: Page, tables: Record<string, Record<string, unknown>[]>) {
  const state = { writes: 0, tables: { subjects: [{ id: 'math', user_id: account.id, name: 'MATH 221', color: '#42a5f5', archived: false }], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], ...tables } as Record<string, Record<string, unknown>[]> };
  await page.clock.setFixedTime(now);
  await page.addInitScript(account => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: account })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    if (req.method() === 'GET') {
      let rows = state.tables[table] ?? [];
      for (const key of ['id', 'todo_id', 'date']) { const filter = url.searchParams.get(key); if (filter?.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === filter.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    if (table !== 'chat_sessions' && table !== 'block_moves') state.writes++;
    if (req.method() === 'PATCH') { const id = url.searchParams.get('id')?.slice(3); state.tables[table] = (state.tables[table] ?? []).map(r => String(r.id) === id ? { ...r, ...req.postDataJSON() } : r); return route.fulfill({ json: null }); }
    if (req.method() === 'DELETE') { const id = url.searchParams.get('id')?.slice(3); state.tables[table] = (state.tables[table] ?? []).filter(r => String(r.id) !== id); return route.fulfill({ json: [{ id }] }); }
    if (req.method() === 'POST') {
      const row = req.postDataJSON(); const items = Array.isArray(row) ? row : [row];
      for (const item of items) { const current = state.tables[table] ?? []; state.tables[table] = [...current.filter(r => r.id !== item.id), item]; }
    }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}

/** Past its due date, so it waits for the student: the rest goes back by itself. */
const slipped = (id: string, text: string, offset: number, due: string | null = dateOf(offset)) => ({
  todo: { id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(offset), due_date: due, auto_schedule: false, estimated_minutes: 60 },
  session: { id: `${id}-slot`, user_id: account.id, todo_id: id, date: dateOf(offset), start_time: at(offset, '15:00'), end_time: at(offset, '16:00') },
});

test('each thing that slipped is its own loose end: one press moves that one, and nothing else is saved', async ({ page }) => {
  const work = [slipped('ps5', 'Problem set 5', -3), slipped('lab', 'Lab 7 report', -2), slipped('read', 'Reading 4.4', -1)];
  const state = await setup(page, { todos: work.map(w => w.todo), todo_sessions: work.map(w => w.session) });
  await page.goto('/dashboard');
  await expect(page.getByRole('button', { name: /^3 loose ends/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Catch up/ })).toHaveCount(0);
  const move = await looseEnd(page, page.getByRole('button', { name: /^Move Lab 7 report: today/ }));
  await expect(page.getByRole('group', { name: 'Loose end' })).toContainText('Lab 7 report. Planned for Tuesday and didn’t happen.');
  const before = state.writes;
  await page.waitForTimeout(300);
  expect(state.writes).toBe(before);
  await move.click();
  await expect(page.getByRole('status').filter({ hasText: '“Lab 7 report” is today at' })).toBeVisible();
  // Moved, not copied; the rest stay where they were, and two are left to answer.
  const sessions = state.tables.todo_sessions;
  expect(state.tables.todos).toHaveLength(3);
  expect(sessions).toHaveLength(3);
  expect(sessions.find(s => s.id === 'lab-slot')?.date).toBe(dateOf(0));
  expect(sessions.find(s => s.id === 'read-slot')?.date).toBe(dateOf(-1));
  expect(sessions.find(s => s.id === 'ps5-slot')?.date).toBe(dateOf(-3));
  await expect(page.getByRole('button', { name: /^2 loose ends/ })).toBeVisible();
});

test('a missed block can be checked off, or left for the day, from its loose end', async ({ page }) => {
  const work = [slipped('lab', 'Lab 7 report', -2), slipped('read', 'Reading 4.4', -1)];
  await setup(page, { todos: work.map(w => w.todo), todo_sessions: work.map(w => w.session) });
  await page.goto('/dashboard');
  await (await looseEnd(page, page.getByRole('button', { name: 'It’s done: Lab 7 report' }))).click();
  await expect(page.getByRole('status').filter({ hasText: 'Checked off “Lab 7 report”.' })).toBeVisible();
  await looseEnd(page, page.getByRole('button', { name: /^Move Reading 4.4/ }));
  await page.getByRole('button', { name: 'Leave it' }).click();
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
});

test('what was started yesterday and not checked off is planned again today, with nothing to answer', async ({ page }) => {
  const T = (id: string, text: string, m: number) => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(-1), estimated_minutes: m });
  const L = (id: string, text: string, min: number, from: string, to: string) => ({ id, user_id: account.id, subject_id: 'math', task_text: text, duration_seconds: min * 60, date: dateOf(-1), start_time: at(-1, from), end_time: at(-1, to) });
  const state = await setup(page, {
    todos: [T('hw4', 'HW 4', 60), T('quiz', 'Quiz prep', 30)],
    todo_sessions: [
      { id: 'hw4-slot', user_id: account.id, todo_id: 'hw4', date: dateOf(-1), start_time: at(-1, '15:00'), end_time: at(-1, '16:00') },
      { id: 'quiz-slot', user_id: account.id, todo_id: 'quiz', date: dateOf(-1), start_time: at(-1, '17:00'), end_time: at(-1, '17:30') },
    ],
    timer_sessions: [L('log1', 'HW 4', 40, '15:00', '15:40'), L('log2', 'Quiz prep', 25, '17:00', '17:25')],
  });
  await page.goto('/dashboard');
  // What's left is planned today, by itself; nothing asks (carryOver.ts).
  await expect.poll(() => state.tables.todo_sessions.filter(x => x.date === dateOf(0)).map(x => [x.todo_id, +new Date(String(x.end_time)) - +new Date(String(x.start_time))]).sort()).toEqual([['hw4', 20 * 60_000], ['quiz', 15 * 60_000]]);
  await expect(page.getByText(/The rest of \w{3} 3:00 PM/).first()).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
  expect(state.tables.todos.every(t => t.status === 'nothing')).toBe(true);
});

// 2026-12-03: what was missed goes back by itself, by priority, and what is
// less urgent slides down; loose ends are for decisions.
test('a missed block goes back today by itself, and lower-priority work slides for it', async ({ page }) => {
  const missed = slipped('read', 'Reading 4.4', -1, null);
  // Today is full from 9 AM to 11 PM with one-hour reviews; tomorrow is open.
  const old = Array.from({ length: 14 }, (_, i) => {
    const h = 9 + i, id = `old${h}`;
    return {
      todo: { id, user_id: account.id, text: `Review: lecture from Tue 09-${String(h).padStart(2, '0')}`, subject_id: 'math', status: 'nothing', date: dateOf(0) },
      session: { id: `${id}-slot`, user_id: account.id, todo_id: id, date: dateOf(0), start_time: at(0, `${String(h).padStart(2, '0')}:00`), end_time: at(0, `${String(h + 1).padStart(2, '0')}:00`) },
    };
  });
  const state = await setup(page, { todos: [missed.todo, ...old.map(o => o.todo)], todo_sessions: [missed.session, ...old.map(o => o.session)] });
  await page.goto('/dashboard');
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === 'read-slot')).toMatchObject({ date: dateOf(0), start_time: at(0, '09:00') });
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === 'old9-slot')?.date).toBe(dateOf(1));
  await expect(page.getByText(/Moved from .*you hadn’t started it/).first()).toBeVisible();
});

test('a week off: the missed work comes back spread out, three a day, with one line and nothing to answer', async ({ page }) => {
  const work = [1, 2, 3, 4, 5, 6, 7].map(n => slipped(`w${n}`, `Work ${n}`, -n, null));
  const state = await setup(page, { todos: work.map(w => w.todo), todo_sessions: work.map(w => w.session) });
  await page.goto('/dashboard');
  await expect.poll(() => state.tables.todo_sessions.every(s => String(s.date) >= dateOf(0))).toBe(true);
  const days = new Map<string, number>();
  for (const s of state.tables.todo_sessions) days.set(String(s.date), (days.get(String(s.date)) ?? 0) + 1);
  expect(Math.max(...days.values())).toBe(3);
  await expect(page.getByText('7 things from the 7 days you missed have new times, by priority.')).toBeVisible();
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
});

test('skipped three times, it stops moving and asks: keep it or drop it', async ({ page }) => {
  const w = slipped('read', 'Reading 4.4', -1, null);
  const todoId = '22222222-2222-4222-8222-222222222222', sessionId = '33333333-3333-4333-8333-333333333333';
  const moves = [-4, -3, -2].map((d, i) => ({ id: `4444444${i}-4444-4444-8444-444444444444`, user_id: account.id, title: 'Reading 4.4', session_id: sessionId, todo_id: todoId, from_start: at(d, '15:00'), from_end: at(d, '16:00'), to_start: at(d + 1, '15:00'), to_end: at(d + 1, '16:00'), trigger: 'reclaim', reason: 'You hadn’t started it. Earliest time by priority.', status: 'moved', created_at: at(d + 1, '09:00') }));
  const state = await setup(page, { todos: [{ ...w.todo, id: todoId }], todo_sessions: [{ ...w.session, id: sessionId, todo_id: todoId }], block_moves: moves });
  await page.goto('/dashboard');
  await looseEnd(page, page.getByRole('button', { name: 'Drop it' }));
  await expect(page.getByRole('group', { name: 'Loose end' })).toContainText('You’ve skipped this 3 times. Keep it, or drop it?');
  expect(state.tables.todo_sessions[0].date).toBe(dateOf(-1));
  await page.getByRole('button', { name: 'Drop it' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is off your plan. It’s still on Tasks.' })).toBeVisible();
  expect(state.tables.todo_sessions).toHaveLength(0);
  expect(state.tables.todos).toHaveLength(1);
});

// 2026-12-02: one homework in three blocks was three rows.
test('one homework in two blocks yesterday, unfinished, goes on as one block', async ({ page }) => {
  const parts = ['a', 'b'].map(id => ({ id, user_id: account.id, text: 'HW 4', subject_id: 'math', status: 'nothing', date: dateOf(-1) }));
  const state = await setup(page, {
    todos: parts,
    todo_sessions: [
      { id: 'sa', user_id: account.id, todo_id: 'a', date: dateOf(-1), start_time: at(-1, '13:00'), end_time: at(-1, '13:40') },
      { id: 'sb', user_id: account.id, todo_id: 'b', date: dateOf(-1), start_time: at(-1, '14:00'), end_time: at(-1, '15:00') },
    ],
    timer_sessions: [{ id: 'log1', user_id: account.id, subject_id: 'math', task_text: 'HW 4', duration_seconds: 150 * 60, date: dateOf(-1), start_time: at(-1, '13:00'), end_time: at(-1, '15:30') }],
  });
  await page.goto('/dashboard');
  // One name in one course is one piece of work: it goes on once, not once per block.
  await expect.poll(() => state.tables.todo_sessions.filter(x => x.date === dateOf(0)).length).toBe(1);
  await page.waitForTimeout(800);
  expect(state.tables.todo_sessions.filter(x => x.date === dateOf(0))).toHaveLength(1);
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
});

test('a pinned block keeps its spot when something more urgent was missed', async ({ page }) => {
  const missed = slipped('read', 'Reading 4.4', -1, null);
  const state = await setup(page, {
    todos: [missed.todo, { id: 'p', user_id: account.id, text: 'Pinned review', subject_id: 'math', status: 'nothing', date: dateOf(0) }],
    todo_sessions: [missed.session, { id: 'p-slot', user_id: account.id, todo_id: 'p', date: dateOf(0), start_time: at(0, '09:05'), end_time: at(0, '10:05'), pinned: true }],
  });
  await page.goto('/dashboard');
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === 'read-slot')?.date).toBe(dateOf(0));
  expect(state.tables.todo_sessions.find(s => s.id === 'p-slot')!.start_time).toBe(at(0, '09:05'));
  expect(String(state.tables.todo_sessions.find(s => s.id === 'read-slot')!.start_time) >= at(0, '10:05')).toBe(true);
});
