import { test, expect, type Page } from '@playwright/test';

/**
 * Catch-Up and the yesterday card on the live dashboard (2026-10-29): the plan
 * is shown, nothing is saved until the student accepts it, and accepting moves
 * the blocks that didn't happen instead of copying them. Since 2026-10-30
 * Catch-Up is a button in the morning brief, next to "Plan my day", and never
 * opens by itself.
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
  await expect(page.getByRole('button', { name: 'Catch up on 2 things' })).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Catch up on 2 things' }).click();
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

test('Catch-Up never opens by itself: one missed block shows only the button, and "Not now" closes the plan', async ({ page }) => {
  const one = slipped('ps5', 'Problem set 5', -1);
  await setup(page, { todos: [one.todo], todo_sessions: [one.session] });
  await page.goto('/dashboard');
  await expect(page.getByLabel('Day progress')).toBeVisible();
  const button = page.getByRole('button', { name: 'Catch up on 1 thing' });
  await expect(button).toBeVisible();
  await expect(page.getByRole('region', { name: /Welcome back|A few things slipped/ })).toHaveCount(0);
  await button.click();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('region', { name: /Welcome back|A few things slipped/ })).toHaveCount(0);
  await expect(button).toBeVisible();
});

test('the Catch-Up button sits in the morning brief beside "Plan my day", not in the yesterday card', async ({ page }) => {
  const missed = slipped('lab', 'Lab 7 report', -1);
  const hw = { id: 'hw4', user_id: account.id, text: 'HW 4', subject_id: 'math', status: 'nothing', date: dateOf(-1), estimated_minutes: 60 };
  await setup(page, {
    todos: [missed.todo, hw],
    todo_sessions: [missed.session, { id: 'hw4-slot', user_id: account.id, todo_id: 'hw4', date: dateOf(-1), start_time: at(-1, '15:00'), end_time: at(-1, '16:00') }],
    timer_sessions: [{ id: 'log1', user_id: account.id, subject_id: 'math', task_text: 'HW 4', duration_seconds: 40 * 60, date: dateOf(-1), start_time: at(-1, '15:00'), end_time: at(-1, '15:40') }],
  });
  await page.goto('/dashboard');
  const card = page.getByRole('region', { name: 'From yesterday' });
  const brief = page.getByRole('region', { name: 'Good morning. Here’s your day.' });
  await expect(card.getByRole('button', { name: 'Looks right' })).toBeVisible();
  await expect(brief.getByRole('button', { name: 'Plan my day' })).toBeVisible();
  await expect(card.getByRole('button', { name: /Catch up/ })).toHaveCount(0);
  await brief.getByRole('button', { name: 'Catch up on 1 thing' }).click();
  await expect(page.getByRole('region', { name: 'A few things slipped.' })).toContainText('Lab 7 report');
  await expect(card).toBeVisible();
  await expect(brief).toBeVisible();
});

test('the yesterday card suggests the rest for today, checks nothing off, and "I finished it" is the student’s tap', async ({ page }) => {
  const hw = { id: 'hw4', user_id: account.id, text: 'HW 4', subject_id: 'math', status: 'nothing', date: dateOf(-1), estimated_minutes: 60 };
  const quiz = { id: 'quiz', user_id: account.id, text: 'Quiz prep', subject_id: 'math', status: 'nothing', date: dateOf(-1), estimated_minutes: 30 };
  const state = await setup(page, {
    todos: [hw, quiz],
    todo_sessions: [
      { id: 'hw4-slot', user_id: account.id, todo_id: 'hw4', date: dateOf(-1), start_time: at(-1, '15:00'), end_time: at(-1, '16:00') },
      { id: 'quiz-slot', user_id: account.id, todo_id: 'quiz', date: dateOf(-1), start_time: at(-1, '17:00'), end_time: at(-1, '17:30') },
    ],
    timer_sessions: [
      { id: 'log1', user_id: account.id, subject_id: 'math', task_text: 'HW 4', duration_seconds: 40 * 60, date: dateOf(-1), start_time: at(-1, '15:00'), end_time: at(-1, '15:40') },
      { id: 'log2', user_id: account.id, subject_id: 'math', task_text: 'Quiz prep', duration_seconds: 25 * 60, date: dateOf(-1), start_time: at(-1, '17:00'), end_time: at(-1, '17:25') },
    ],
  });
  await page.goto('/dashboard');
  const card = page.getByRole('region', { name: 'From yesterday' });
  await expect(card).toContainText('You put in 40 min. The last 20 min go on today at 9:00 AM–9:20 AM.');
  await card.getByRole('button', { name: 'Change what happens with Quiz prep' }).click();
  await card.getByRole('button', { name: 'I finished it' }).click();
  await expect(card).toContainText('Checked off, with your time on it.');
  expect(state.tables.todos.every(t => t.status === 'nothing')).toBe(true);

  await card.getByRole('button', { name: 'Looks right' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Yesterday’s work is sorted.' })).toBeVisible();
  expect(state.tables.todos.find(t => t.id === 'hw4')?.status).toBe('nothing');
  expect(state.tables.todos.find(t => t.id === 'quiz')?.status).toBe('done');
  const rest = state.tables.todos.find(t => t.text === 'HW 4' && t.id !== 'hw4');
  expect(rest).toBeTruthy();
  expect(state.tables.todo_sessions.find(s => s.todo_id === rest!.id)?.date).toBe(dateOf(0));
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
  await page.getByRole('button', { name: 'Catch up on 1 thing' }).click();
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

// 2026-12-02: the two cards contradicted each other: "you worked on this" and
// "didn't happen yesterday".
test('work logged yesterday is one row, isn’t called "didn’t happen", and "I finished it" checks every block off', async ({ page }) => {
  const parts = ['a', 'b'].map(id => ({ id, user_id: account.id, text: 'HW 4', subject_id: 'math', status: 'nothing', date: dateOf(-1) }));
  const state = await setup(page, {
    todos: [...parts, { id: 'lab', user_id: account.id, text: 'Lab 9', subject_id: 'math', status: 'nothing', date: dateOf(-1) }],
    todo_sessions: [
      { id: 'sa', user_id: account.id, todo_id: 'a', date: dateOf(-1), start_time: at(-1, '13:00'), end_time: at(-1, '13:40') },
      { id: 'sb', user_id: account.id, todo_id: 'b', date: dateOf(-1), start_time: at(-1, '14:00'), end_time: at(-1, '15:00') },
    ],
    timer_sessions: [{ id: 'log1', user_id: account.id, subject_id: 'math', task_text: 'HW 4', duration_seconds: 150 * 60, date: dateOf(-1), start_time: at(-1, '13:00'), end_time: at(-1, '15:30') }],
  });
  await page.goto('/dashboard');
  const card = page.getByRole('region', { name: 'From yesterday' });
  await expect(card.getByRole('listitem')).toHaveCount(1);
  await expect(card).toContainText('You put in 2h 30m of the 1h 40m planned. It stays open unless you finished it.');
  const brief = page.getByRole('region', { name: /Here’s your day/ });
  await expect(brief).toContainText('Lab 9');
  await expect(brief).not.toContainText('HW 4');
  await card.getByRole('button', { name: 'Change what happens with HW 4' }).click();
  await card.getByRole('button', { name: 'I finished it' }).click();
  await card.getByRole('button', { name: 'Looks right' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Yesterday’s work is sorted.' })).toBeVisible();
  expect(state.tables.todos.filter(t => t.text === 'HW 4').map(t => t.status)).toEqual(['done', 'done']);
  expect(state.tables.todos).toHaveLength(3);
});
