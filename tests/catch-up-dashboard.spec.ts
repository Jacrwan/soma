import { test, expect, type Page } from '@playwright/test';
import { looseEnd } from './looseEnds';

/**
 * Catch-Up and yesterday's leftovers on the live dashboard (2026-10-29): the
 * plan is shown, nothing is saved until the student accepts it, and accepting
 * moves the blocks that didn't happen instead of copying them. Since
 * 2026-12-02 Catch-Up is a button with the plan's buttons and yesterday is the
 * last row of today's plan; neither is a card above it.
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
    if (table !== 'chat_sessions') state.writes++;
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

const slipped = (id: string, text: string, offset: number) => ({
  todo: { id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(offset), estimated_minutes: 60 },
  session: { id: `${id}-slot`, user_id: account.id, todo_id: id, date: dateOf(offset), start_time: at(offset, '15:00'), end_time: at(offset, '16:00') },
});

test('Catch-Up opens a ready plan from its button, saves nothing until "Add to my plan", then moves the missed blocks forward', async ({ page }) => {
  const work = [slipped('ps5', 'Problem set 5', -3), slipped('lab', 'Lab 7 report', -2), slipped('read', 'Reading 4.4', -1)];
  const state = await setup(page, { todos: work.map(w => w.todo), todo_sessions: work.map(w => w.session) });
  await page.goto('/dashboard');

  const card = page.getByRole('region', { name: 'A few things slipped.' });
  // Three slipped, but Problem set 5 isn't worth catching up on: the count is what the plan adds.
  await looseEnd(page, page.getByRole('button', { name: 'Catch up on 2 things' }));
  await expect(card).toHaveCount(0);
  await (await looseEnd(page, page.getByRole('button', { name: 'Catch up on 2 things' }))).click();
  await expect(card).toContainText('Soma made a plan to get you caught up today.');
  await expect(page.getByRole('button', { name: 'Catch up on 2 things' })).toHaveCount(0);
  await expect(card.getByText('Planned for Tuesday and didn’t happen.')).toBeVisible();
  // Their own undated task from three days ago is left out, and can come back.
  await expect(card.getByText('Your own task from Monday, with no due date.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Do Problem set 5 anyway' })).toBeVisible();
  const before = state.writes;
  await card.getByRole('button', { name: 'Skip Reading 4.4' }).click();
  await expect(card.getByText('You chose to skip this.')).toBeVisible();
  expect(state.writes).toBe(before);

  await card.getByRole('button', { name: 'Add to my plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'You’re on track to be caught up today.' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Catch up on/ })).toHaveCount(0);
  const sessions = state.tables.todo_sessions;
  // Moved, not copied: the same row, now today; skipped ones stay where they were.
  expect(state.tables.todos).toHaveLength(3);
  expect(sessions).toHaveLength(3);
  expect(sessions.find(s => s.id === 'lab-slot')?.date).toBe(dateOf(0));
  expect(sessions.find(s => s.id === 'read-slot')?.date).toBe(dateOf(-1));
  expect(sessions.find(s => s.id === 'ps5-slot')?.date).toBe(dateOf(-3));
});

test('Catch-Up never opens by itself: one missed block is only a loose end, and "Not now" closes the plan', async ({ page }) => {
  const one = slipped('ps5', 'Problem set 5', -1);
  await setup(page, { todos: [one.todo], todo_sessions: [one.session] });
  await page.goto('/dashboard');
  await expect(page.getByLabel('Day progress')).toBeVisible();
  const button = page.getByRole('button', { name: 'Catch up on 1 thing' });
  await expect(button).toHaveCount(0);
  await looseEnd(page, button);
  await expect(page.getByRole('region', { name: /Welcome back|A few things slipped/ })).toHaveCount(0);
  await button.click();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('region', { name: /Welcome back|A few things slipped/ })).toHaveCount(0);
  await expect(button).toBeVisible();
});

test('Catch up is a loose end, with no "Plan my day" (2026-12-03), and opens inside the plan', async ({ page }) => {
  const missed = slipped('lab', 'Lab 7 report', -1);
  await setup(page, { todos: [missed.todo], todo_sessions: [missed.session] });
  await page.goto('/dashboard');
  await (await looseEnd(page, page.getByRole('button', { name: 'Catch up on 1 thing' }))).click();
  await expect(page.getByRole('button', { name: 'Plan my day' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'A few things slipped.' })).toContainText('Lab 7 report');
  await expect(page.getByRole('heading', { name: 'Today’s plan' })).toBeVisible();
});

test('yesterday’s leftovers are loose ends: "It’s done" checks off, "Add" adds the rest', async ({ page }) => {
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
  const rows = page.getByRole('group', { name: 'Loose end' });
  await looseEnd(page, page.getByRole('button', { name: 'Add 20 min for HW 4' }));
  await expect(rows).toContainText('ou put in 40 min on HW 4; about 20 min is left.');
  await looseEnd(page, page.getByRole('button', { name: 'It’s done: Quiz prep' }));
  await expect(rows).toContainText('ou put in 25 min on Quiz prep, nearly all of the 30 min planned. It’s still open.');
  expect(state.tables.todos.every(t => t.status === 'nothing')).toBe(true);
  await rows.getByRole('button', { name: 'It’s done: Quiz prep' }).click();
  await expect.poll(() => state.tables.todos.find(t => t.id === 'quiz')?.status).toBe('done');
  await (await looseEnd(page, page.getByRole('button', { name: 'Add 20 min for HW 4' }))).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added 20 min for “HW 4”.' })).toBeVisible();
  expect(state.tables.todos.find(t => t.id === 'hw4')?.status).toBe('nothing');
  const rest = state.tables.todos.find(t => t.text === 'HW 4' && t.id !== 'hw4');
  expect(state.tables.todo_sessions.find(s => s.todo_id === rest!.id)).toMatchObject({ date: dateOf(0), start_time: at(0, '09:00'), end_time: at(0, '09:20') });
});

// 2026-11-20: a missed block went to Sunday because today was full of old
// reviews. Now it goes back today and the review in its way moves aside; the
// card lists the move, and "Add to my plan" saves both.
test('Catch-Up moves lower-priority work aside for what was missed, and saves both', async ({ page }) => {
  const missed = slipped('read', 'Reading 4.4', -1);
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
  await (await looseEnd(page, page.getByRole('button', { name: 'Catch up on 1 thing' }))).click();
  const card = page.getByRole('region', { name: 'A few things slipped.' });
  await expect(card).toContainText('caught up today');
  await expect(card.getByText('Moved to make room')).toBeVisible();
  await expect(card.getByText(/Moves to make room for “Reading 4.4”, which goes first/)).toBeVisible();
  await card.getByRole('button', { name: 'Add to my plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'You’re on track to be caught up today.' })).toBeVisible();
  const sessions = state.tables.todo_sessions;
  expect(sessions.find(s => s.id === 'read-slot')).toMatchObject({ date: dateOf(0), start_time: at(0, '09:00') });
  expect(sessions.find(s => s.id === 'old9-slot')?.date).toBe(dateOf(1));
});

// 2026-12-02: one homework in three blocks was three rows.
test('work logged yesterday is one row, isn’t sent as "didn’t happen", and "It’s done" checks every block off', async ({ page }) => {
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
  const rows = page.getByRole('group', { name: 'Loose end' });
  await looseEnd(page, page.getByRole('button', { name: 'It’s done: HW 4' }));
  await expect(rows).toContainText('ou put in 2h 30m on HW 4, of 1h 40m planned. It’s still open.');
  await expect(rows.getByRole('button', { name: /^It’s done/ })).toHaveCount(1);
  await expect(rows.getByRole('button', { name: 'Add 30 min for HW 4' })).toBeVisible();
  await page.waitForTimeout(1600);
  await expect(page.getByRole('button', { name: 'Plan my day' })).toHaveCount(0);
  await rows.getByRole('button', { name: 'It’s done: HW 4' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Checked off “HW 4”.' })).toBeVisible();
  expect(state.tables.todos.map(t => t.status)).toEqual(['done', 'done']);
});
