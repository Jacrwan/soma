import { test, expect, type Page } from '@playwright/test';
import { triaged } from './triage';

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const offset = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const at = (n: number, t: string) => { const d = offset(n); const [h, m] = t.split(':').map(Number); d.setHours(h, m, 0, 0); return d.toISOString(); };
const TOMORROW = key(offset(1));
type Row = Record<string, unknown>;

// Tomorrow: a lecture 10:00–10:59 and a discussion 16:00–17:59, like the report.
const events = [
  { id: 'lec', summary: 'Comparative Literature Lecture', start: { dateTime: at(1, '10:00') }, end: { dateTime: at(1, '10:59') }, source: { connectionId: 'c', calendarId: 'k' } },
  { id: 'disc', summary: 'Physics 5A Discussion', start: { dateTime: at(1, '16:00') }, end: { dateTime: at(1, '17:59') }, source: { connectionId: 'c', calendarId: 'k' } },
];

async function setup(page: Page, reply: unknown, more: typeof events = [], clock?: Date, prefs: Record<string, unknown> = {}) {
  const db: Record<string, Row[]> = {
    subjects: [{ id: 'phys', user_id: account.id, name: 'Physics 5A', color: '#ab47bc', archived: false }],
    todos: [{ id: 't-hw', user_id: account.id, text: 'Physics HW 4', subject_id: 'phys', status: 'nothing', date: TOMORROW }],
    todo_sessions: [{ id: 's-hw', user_id: account.id, todo_id: 't-hw', date: TOMORROW, start_time: at(1, '20:00'), end_time: at(1, '21:00') }],
    timer_sessions: [],
  };
  const state = { db, prompt: '' };
  // Nine in the morning today, so all of tomorrow is ahead whatever the real clock says.
  const morning = new Date(); morning.setHours(9, 0, 0, 0);
  await page.clock.install({ time: clock ?? morning });
  await page.addInitScript(([a, extra]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    localStorage.setItem('soma_settings', JSON.stringify({ onboardingCompleted: true, theme: 'light', studyWindow: { start: '08:00', end: '23:00' }, ...extra }));
  }, [account, prefs] as const);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    const rows = db[table];
    if (req.method() === 'POST' && rows) {
      const b = req.postDataJSON();
      for (const r of (Array.isArray(b) ? b : [b]) as Row[]) { const i = rows.findIndex(x => x.id === r.id); if (i < 0) rows.push(r); else rows[i] = { ...rows[i], ...r }; }
      return route.fulfill({ json: null });
    }
    if (req.method() !== 'GET') return route.fulfill({ json: null });
    let out = rows ?? [];
    for (const k of ['id', 'todo_id']) { const f = url.searchParams.get(k); if (f?.startsWith('eq.')) out = out.filter(r => String(r[k]) === f.slice(3)); }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? out[0] ?? null : out });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/memory', r => r.fulfill({ json: { revision: 0, enabled: true, entries: [] } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [...events, ...more], incomplete: false } }));
  await page.route('**/api/chat', route => { if (triaged(route)) return;
    const body = route.request().postDataJSON();
    state.prompt = `${body.systemPrompt}\n${body.context ?? ''}`;
    return route.fulfill({ json: { content: [{ text: JSON.stringify(reply) }] } });
  });
  await page.goto('/dashboard');
  await page.getByLabel('Next seven days').getByRole('button').nth(1).click();
  await expect(page.getByText('Physics HW 4')).toBeVisible();
  return state;
}
async function ask(page: Page, text: string) {
  await page.getByLabel('What do you need to work on?').fill(text);
  await page.getByRole('button', { name: 'Send to Soma' }).click();
}
const saved = (db: Record<string, Row[]>, title: string) => {
  const todo = db.todos.find(t => t.text === title)!;
  const s = db.todo_sessions.find(x => x.todo_id === todo.id)!;
  return [s.start_time, s.end_time];
};


// ── 2026-11-30, Workflow A part 4: the model sends intent only (which task,
// how long, "after"/"by" anchors the student named); the app resolves the
// anchors, picks the day and the slot, decides splitting, orders by deadline
// and writes the reason on each card. ──

test('"by" a class is a hard deadline, read from its id', async ({ page }) => {
  const state = await setup(page, { reply: 'Before discussion.', blocks: [
    { title: 'Physics reading 5.1–5.4', subject: 'Physics 5A', date: TOMORROW, minutes: 60, after: '14:30', by: 'disc' },
  ] });
  await ask(page, 'reading tomorrow afternoon before the discussion');
  await expect(page.getByText(/Done before Physics 5A Discussion \(4:00 PM\)/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics reading 5.1–5.4')).toEqual([at(1, '14:30'), at(1, '15:30')]);
});

test('"after" and "by" with no minutes is the window the student named, exactly', async ({ page }) => {
  const state = await setup(page, { reply: 'Between lecture and discussion.', blocks: [
    { title: 'Physics problem set', subject: 'Physics 5A', date: TOMORROW, after: 'lec', by: 'disc' },
  ] });
  await ask(page, 'problem set tomorrow between the lecture and the discussion');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics problem set')).toEqual([at(1, '10:59'), at(1, '16:00')]);
});

test('work the student said must be done by a class is placed before work with no deadline', async ({ page }) => {
  // Listed second, but due before the discussion: it gets 11:00–3:00, and the
  // essay (no deadline) goes after. Before, the essay took that slot first and
  // the homework came back as a question.
  const state = await setup(page, { reply: 'Both tomorrow.', blocks: [
    { title: 'Long essay', subject: 'Physics 5A', date: TOMORROW, minutes: 240 },
    { title: 'Physics problem set', subject: 'Physics 5A', date: TOMORROW, minutes: 240, by: 'disc' },
  ] });
  await ask(page, 'essay for 4 hours and the problem set for 4 hours before the discussion tomorrow');
  const log = page.getByRole('log');
  await expect(log).not.toContainText('I couldn\'t fit');
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect.poll(() => state.db.todos.some(t => t.text === 'Long essay')).toBe(true);
  expect(saved(state.db, 'Physics problem set')).toEqual([at(1, '11:00'), at(1, '15:00')]);
  // The essay fits around it (its pieces never sit in 11:00–3:00).
  const essay = state.db.todos.find(t => t.text === 'Long essay')!;
  for (const x of state.db.todo_sessions.filter(r => r.todo_id === essay.id)) expect(+new Date(String(x.end_time)) <= +new Date(at(1, '11:00')) || +new Date(String(x.start_time)) >= +new Date(at(1, '15:00'))).toBe(true);
});

test('"by" a day places it in the first open time before then, and the card says why', async ({ page }) => {
  await setup(page, { reply: 'Reading before tomorrow ends.', blocks: [
    { title: 'Physics reading 6.1', subject: 'Physics 5A', minutes: 60, by: TOMORROW },
  ] });
  await ask(page, 'physics reading, done by tomorrow');
  await expect(page.getByText(/First open time/).first()).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
});

test('"after":"later" pushes a block later, like "later":true', async ({ page }) => {
  const state = await setup(page, { reply: 'Later.', changes: [{ action: 'move', id: 's-hw', after: 'later' }] });
  await ask(page, 'push the homework for later');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time).not.toBe(at(1, '20:00'));
  expect(+new Date(String(state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time))).toBeGreaterThan(+new Date(at(1, '20:00')));
});

test('the model can\'t split work the student didn\'t ask to split', async ({ page }) => {
  // A 60-minute block that fits whole stays whole even when the model sends split.
  const state = await setup(page, { reply: 'Afternoon.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, minutes: 60, after: '12:00', split: true }] });
  await ask(page, 'do the homework tomorrow afternoon');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time).toBe(at(1, '12:00'));
  expect(state.db.todo_sessions.filter(s => s.todo_id === 't-hw')).toHaveLength(1);
});

test('a time counts as the student\'s only when they typed it', async ({ page }) => {
  // "Due at 9:00 am" is a clock time in the message, but not the 6 AM the
  // model sent: that time is Soma's pick, so it keeps to study hours (8–11).
  // Before, any clock time in the message let it through.
  await setup(page, { reply: 'Early.', blocks: [{ title: 'Dawn review', subject: 'Physics 5A', date: TOMORROW, start: '06:00', end: '07:00' }] });
  await ask(page, 'an early review tomorrow, the quiz is at 9:00 am');
  await expect(page.getByText(/outside your study hours/).first()).toBeVisible();
});

test('a time the student typed still goes past study hours', async ({ page }) => {
  await setup(page, { reply: 'Early.', blocks: [{ title: 'Dawn review', subject: 'Physics 5A', date: TOMORROW, start: '06:00', end: '07:00' }] });
  await ask(page, 'review tomorrow from 6 to 7 am');
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
  await expect(page.getByText(/outside your study hours/)).toHaveCount(0);
});

test('the prompt asks for intent only', async ({ page }) => {
  const state = await setup(page, { reply: 'ok', blocks: [] });
  await ask(page, 'hi');
  await expect(page.getByRole('log')).toContainText('ok');
  expect(state.prompt).toContain('"after":"anchor","by":"anchor"');
  expect(state.prompt).not.toContain('"start":"time"');
  expect(state.prompt).not.toContain('"before":"time"');
  expect(state.prompt).not.toContain('"later":true');
});

// 2026-11-30: renaming the 10 PM block came back as "no clean time" because
// finished work's time ran 14 minutes into it.
test('a rename goes through though its block already overlaps finished work', async ({ page }) => {
  const reply = { reply: 'Suggested: rename it to 16.5 and 16.6.', changes: [{ action: 'update', id: 's-hw', title: 'Math: 16.5, 16.6', date: TOMORROW, minutes: 60 }] };
  const state = await setup(page, reply);
  state.db.todos.push({ id: 't-done', user_id: account.id, text: 'HW10', subject_id: 'phys', status: 'done', date: TOMORROW });
  state.db.todo_sessions.push({ id: 's-done', user_id: account.id, todo_id: 't-done', date: TOMORROW, start_time: at(1, '19:00'), end_time: at(1, '20:14') });
  await ask(page, 'im gonna do 16.5 and 16.6');
  const log = page.getByRole('log');
  await expect(log).toContainText("I'd rename it to 16.5 and 16.6.");
  await expect(log).not.toContainText("I couldn't fit");
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todos.find(t => t.id === 't-hw')!.text).toBe('Math: 16.5, 16.6');
  expect(state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time).toBe(at(1, '20:00'));
});

// 2026-11-30, 8 PM: "before Wednesday's 2 PM discussion" was read as "Monday
// before 2 PM", and the only option offered was after the discussion.
test("a class on a later day doesn't bound today", async ({ page }) => {
  const now = new Date(); now.setHours(18, 0, 0, 0);
  const state = await setup(page, { reply: 'Tonight.', blocks: [{ title: 'Problem set', subject: 'Physics 5A', minutes: 120, by: 'disc' }] }, [], now);
  await ask(page, 'i have to start on the homework today as well');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Problem set')).toEqual([at(0, '18:15'), at(0, '20:15')]);
});

test('with today full it goes before the class, not after it', async ({ page }) => {
  const now = new Date(); now.setHours(18, 0, 0, 0);
  const busy = [{ id: 'busy', summary: 'Concert', start: { dateTime: at(0, '18:00') }, end: { dateTime: at(0, '23:00') }, source: { connectionId: 'c', calendarId: 'k' } }];
  const state = await setup(page, { reply: 'Before discussion.', blocks: [{ title: 'Problem set', subject: 'Physics 5A', minutes: 120, by: 'disc' }] }, busy, now);
  await ask(page, 'i have to start on the homework as well');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(String(saved(state.db, 'Problem set')[1]) <= at(1, '16:00')).toBe(true);
});
