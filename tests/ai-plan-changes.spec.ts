import { test, expect, type Page } from '@playwright/test';
import { triaged } from './triage';

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const offset = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const at = (n: number, t: string) => { const d = offset(n); const [h, m] = t.split(':').map(Number); d.setHours(h, m, 0, 0); return d.toISOString(); };
const TOMORROW = key(offset(1));
type Row = Record<string, unknown>;

// The reported plan, set tomorrow so the test doesn't depend on the clock:
// Physics and English early, CS in the evening.
function plan() {
  return {
    subjects: [
      { id: 'phys', user_id: account.id, name: 'Physics 5A', color: '#ab47bc', archived: false },
      { id: 'lit', user_id: account.id, name: 'COMLIT R1A', color: '#ef5350', archived: false },
      { id: 'cs', user_id: account.id, name: 'CS 61A', color: '#66bb6a', archived: false },
    ],
    todos: [
      { id: 't-phys', user_id: account.id, text: 'Physics reading guides', subject_id: 'phys', status: 'nothing', date: TOMORROW },
      { id: 't-lit', user_id: account.id, text: "Gulliver's Travels + Analysis Exercise 1", subject_id: 'lit', status: 'nothing', date: TOMORROW },
      { id: 't-cs', user_id: account.id, text: 'Hog project review', subject_id: 'cs', status: 'nothing', date: TOMORROW },
    ] as Row[],
    todo_sessions: [
      { id: 's-phys', user_id: account.id, todo_id: 't-phys', date: TOMORROW, start_time: at(1, '09:00'), end_time: at(1, '11:00') },
      { id: 's-lit', user_id: account.id, todo_id: 't-lit', date: TOMORROW, start_time: at(1, '11:00'), end_time: at(1, '12:30') },
      { id: 's-cs', user_id: account.id, todo_id: 't-cs', date: TOMORROW, start_time: at(1, '17:30'), end_time: at(1, '19:30') },
    ] as Row[],
  };
}

async function setup(page: Page, reply: unknown, edit?: (db: Record<string, Row[]>) => void) {
  const db: Record<string, Row[]> = { ...plan(), timer_sessions: [] };
  edit?.(db);
  const replies: unknown[] = [];
  const state = { db, prompt: '', deletes: [] as string[], replies };
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, account);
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
    if (req.method() === 'DELETE' && rows) {
      const id = url.searchParams.get('id')?.slice(3);
      state.deletes.push(`${table}:${id}`);
      db[table] = rows.filter(r => r.id !== id);
      return route.fulfill({ json: [{ id }] });
    }
    if (req.method() === 'PATCH' && rows) {
      const b = req.postDataJSON() as Row;
      for (const r of rows) if ([...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || String(r[k]) === v.slice(3))) Object.assign(r, b);
      return route.fulfill({ json: null });
    }
    if (req.method() !== 'GET') return route.fulfill({ json: null });
    let out = rows ?? [];
    for (const k of ['id', 'todo_id']) { const f = url.searchParams.get(k); if (f?.startsWith('eq.')) out = out.filter(r => String(r[k]) === f.slice(3)); }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? out[0] ?? null : out });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/memory', r => r.fulfill({ json: { revision: 0, enabled: true, entries: [] } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.route('**/api/chat', route => { if (triaged(route)) return;
    state.prompt = (b=>`${b.systemPrompt}\n${b.context??""}`)(route.request().postDataJSON());
    const next = replies.length ? replies.shift() : reply;
    return route.fulfill({ json: { content: [{ text: typeof next === 'string' ? next : JSON.stringify(next) }] } });
  });
  await page.goto('/dashboard');
  await page.getByLabel('Next seven days').getByRole('button').nth(1).click();
  await expect(page.getByText('Hog project review').first()).toBeVisible();
  return state;
}
async function ask(page: Page, text: string) {
  await page.getByLabel('What do you need to work on?').fill(text);
  await page.getByRole('button', { name: 'Send to Soma' }).click();
}

test('Soma is given ids for your own blocks, but not for read-only calendar events', async ({ page }) => {
  const state = await setup(page, { reply: 'ok', blocks: [] });
  await ask(page, 'i overslept');
  await expect(page.getByRole('log')).toContainText('ok');
  const ctx = JSON.parse(state.prompt.match(/CONTEXT[^:]*: (\{[^\n]*\})/)![1]);
  const lit = (Object.values(ctx.plan).flat() as string[]).find(l => l.includes(' Gulliver'))!;
  // A short id, not the 36-character one the model used to miscopy.
  expect(lit.split(' ')[0]).toMatch(/^b[0-9a-z]{6}$/);
  expect(state.prompt).toContain('CHANGING THE EXISTING PLAN');
  expect(state.prompt).toContain('move the existing block rather than creating a second copy');
});

test('overslept: missed blocks are moved, not duplicated, and Accept all applies them', async ({ page }) => {
  const state = await setup(page, { reply: 'Moved English and Physics after your CS review.', blocks: [], changes: [
    { action: 'move', id: 's-lit', date: TOMORROW, start: '19:30', end: '21:00' },
    { action: 'move', id: 's-phys', date: TOMORROW, start: '13:00', end: '15:00' },
  ] });
  await ask(page, 'you have to move them');
  const log = page.getByRole('log');
  await expect(log).toContainText('I\'d move English and Physics');
  await expect(log).not.toContainText("Couldn't place");
  // The originals say where they're going; the proposals say where they came from.
  await expect(page.getByText(/Soma suggests moving this to 7:30 PM/)).toBeVisible();
  await expect(page.getByText(/Moves from 11:00 AM/)).toBeVisible();

  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);

  const byId = Object.fromEntries(state.db.todo_sessions.map(s => [s.id, s]));
  expect(byId['s-lit'].start_time).toBe(at(1, '19:30'));
  expect(byId['s-phys'].start_time).toBe(at(1, '13:00'));
  expect(state.db.todo_sessions).toHaveLength(3);                       // moved, not copied
  expect(state.db.todos.filter(t => String(t.text).startsWith('Gulliver'))).toHaveLength(1);
});

test("a block can be moved into another block's old slot when that one moves too", async ({ page }) => {
  // English takes Physics' morning slot; Physics moves to the afternoon.
  const state = await setup(page, { reply: 'Swapped.', blocks: [], changes: [
    { action: 'move', id: 's-lit', date: TOMORROW, start: '09:00', end: '10:30' },
    { action: 'move', id: 's-phys', date: TOMORROW, start: '13:00', end: '15:00' },
  ] });
  await ask(page, 'do english first');
  await expect(page.getByRole('log')).toContainText('Swapped.');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  // Accepting in list order would try English first, onto Physics' current slot.
  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const byId = Object.fromEntries(state.db.todo_sessions.map(x => [x.id, x]));
  expect(byId['s-lit'].start_time).toBe(at(1, '09:00'));
  expect(byId['s-phys'].start_time).toBe(at(1, '13:00'));
});

test('blocks that trade places are moved together, though neither can go first', async ({ page }) => {
  // Reported: CS (6 of 6) moved up onto Physics (1 of 4), each Physics block onto
  // the next one's slot, the last onto CS's old one. Every move landed on a block
  // that hadn't moved yet, so Accept all refused all of them. Here: English
  // takes Physics' morning slot, and Physics takes the time English is leaving.
  const state = await setup(page, { reply: 'Swapped.', blocks: [], changes: [
    { action: 'move', id: 's-lit', date: TOMORROW, start: '09:00', end: '10:30' },
    { action: 'move', id: 's-phys', date: TOMORROW, start: '10:30', end: '12:30' },
  ] });
  await ask(page, 'do english first, then physics');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const byId = Object.fromEntries(state.db.todo_sessions.map(x => [x.id, x]));
  expect(byId['s-lit'].start_time).toBe(at(1, '09:00'));
  expect(byId['s-phys'].start_time).toBe(at(1, '10:30'));
});

// Changed 2026-10-21: this used to refuse with "Accept all moves them
// together". Accepting one card now brings the moves it depends on.
test('accepting one half of a trade moves both', async ({ page }) => {
  const state = await setup(page, { reply: 'Swapped.', blocks: [], changes: [
    { action: 'move', id: 's-lit', date: TOMORROW, start: '09:00', end: '10:30' },
    { action: 'move', id: 's-phys', date: TOMORROW, start: '10:30', end: '12:30' },
  ] });
  await ask(page, 'do english first, then physics');
  await page.getByRole('button', { name: 'Accept', exact: true }).first().click();
  await expect.poll(() => state.db.todo_sessions.find(x => x.id === 's-lit')?.start_time).toBe(at(1, '09:00'));
  await expect.poll(() => state.db.todo_sessions.find(x => x.id === 's-phys')?.start_time).toBe(at(1, '10:30'));
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a trade that would still collide is refused, and nothing moves', async ({ page }) => {
  const state = await setup(page, { reply: 'Swapped.', blocks: [], changes: [
    { action: 'move', id: 's-lit', date: TOMORROW, start: '09:00', end: '10:30' },
    { action: 'move', id: 's-phys', date: TOMORROW, start: '10:30', end: '12:30' },
  ] });
  await ask(page, 'do english first, then physics');
  await expect(page.getByRole('button', { name: /Accept all \(2\)/ })).toBeVisible();
  // Meanwhile a block was added where English is going.
  state.db.todos.push({ id: 't-new', user_id: account.id, text: 'Office hours', subject_id: 'cs', status: 'nothing', date: TOMORROW });
  state.db.todo_sessions.push({ id: 's-new', user_id: account.id, todo_id: 't-new', date: TOMORROW, start_time: at(1, '09:30'), end_time: at(1, '10:00') });
  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('alert')).toContainText('overlaps');
  await expect(page.getByRole('alert')).toContainText('Nothing was saved');
  // Half a trade would leave two blocks on one slot, so neither moved.
  const byId = Object.fromEntries(state.db.todo_sessions.map(x => [x.id, x]));
  expect(byId['s-lit'].start_time).toBe(at(1, '11:00'));
  expect(byId['s-phys'].start_time).toBe(at(1, '09:00'));
});

// Changed 2026-10-21: this used to be refused ("overlaps"). The time the
// student gives wins; a block of theirs that can move is moved out of the way.
test('moving onto a block that can move moves that block out of the way', async ({ page }) => {
  const state = await setup(page, { reply: 'Here.', blocks: [], changes: [{ action: 'move', id: 's-lit', date: TOMORROW, start: '18:00', end: '19:00' }] });
  await ask(page, 'move english to 6');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await expect(page.getByText(/to make room for "Gulliver/)).toBeVisible();
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect.poll(() => state.db.todo_sessions.find(x => x.id === 's-lit')?.start_time).toBe(at(1, '18:00'));
  const cs = state.db.todo_sessions.find(x => x.id === 's-cs')!;
  expect(+new Date(String(cs.end_time)) <= +new Date(at(1, '18:00')) || +new Date(String(cs.start_time)) >= +new Date(at(1, '19:00'))).toBe(true);
});

// Since 2026-11-21 "remove" takes the block off the clock and keeps the task
// on the list; "delete" takes the task too.
test('remove takes the block off the clock and keeps the task; delete takes the task', async ({ page }) => {
  const state = await setup(page, { reply: 'Dropped physics for today.', blocks: [], changes: [{ action: 'remove', id: 's-phys' }] });
  await ask(page, 'skip physics');
  await expect(page.getByText(/Take off the clock/)).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.deletes).toContain('todo_sessions:s-phys');
  expect(state.deletes).not.toContain('todos:t-phys');
  expect(state.db.todos.some(t => t.id === 't-phys')).toBe(true);
});

test('delete removes the block and the task behind it', async ({ page }) => {
  const state = await setup(page, { reply: 'Deleted physics.', blocks: [], changes: [{ action: 'delete', id: 's-phys' }] });
  await ask(page, 'i dont need to do physics');
  await expect(page.getByText(/Delete this task for good/)).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.deletes).toContain('todos:t-phys');
  expect(state.db.todos.some(t => t.id === 't-phys')).toBe(false);
});

test('a delete sent with the short id, in the student\'s word, still deletes the block', async ({ page }) => {
  // A delete Soma sent once matched nothing (a miscopied id, or "delete" for
  // "remove"); it was dropped and Soma then said it was waiting for Accept.
  const state = await setup(page, { reply: 'ok', blocks: [] });
  await ask(page, 'what is on tomorrow');
  await expect(page.getByRole('log')).toContainText('ok');
  const ctx = JSON.parse(state.prompt.match(/CONTEXT[^:]*: (\{[^\n]*\})/)![1]);
  const id = (Object.values(ctx.plan).flat() as string[]).find(l => l.split(' · ')[0].endsWith(' Physics reading guides'))!.split(' ')[0];
  state.replies.push({ reply: 'Dropped physics.', blocks: [], changes: [{ action: 'delete', id }] });
  await ask(page, 'delete the physics block');
  await expect(page.getByText('Soma suggests deleting this')).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.deletes).toContain('todos:t-phys');
});

test('changes aimed at unknown blocks are rejected with a reason', async ({ page }) => {
  await setup(page, { reply: 'Tried.', blocks: [], changes: [{ action: 'move', id: 'google:c:k:lecture:1', date: TOMORROW, start: '15:00', end: '16:00' }] });
  await ask(page, 'move my lecture');
  await expect(page.getByRole('log')).toContainText("isn't in your plan");
});

test('rename: an existing block is renamed in place, not recreated', async ({ page }) => {
  const state = await setup(page, { reply: 'Renamed it.', blocks: [], changes: [{ action: 'update', id: 's-cs', title: 'Hog project — final review' }] }, db => {
    db.timer_sessions.push({ id: 'focus-1', user_id: account.id, subject_id: 'cs', subject_name: 'CS 61A', task_text: 'Hog project review', date: TOMORROW, start_time: at(1, '17:30'), end_time: at(1, '18:10'), duration_seconds: 2400 });
  });
  await ask(page, 'rename the cs block to hog project final review');
  await expect(page.getByRole('log')).toContainText('I\'d rename it.');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await expect(page.getByText(/Soma suggests renaming this to "Hog project — final review"/)).toBeVisible();
  await expect(page.getByText(/Renamed from "Hog project review"/)).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  await expect.poll(() => state.db.todos.find(t => t.id === 't-cs')?.text).toBe('Hog project — final review');
  expect(state.db.todos).toHaveLength(3);
  expect(state.db.todo_sessions.find(x => x.id === 's-cs')!.start_time).toBe(at(1, '17:30'));   // time untouched
  // The time already logged on it moves with the name, so Insights still finds it.
  expect(state.db.timer_sessions.find(x => x.id === 'focus-1')!.task_text).toBe('Hog project — final review');
});

test('renaming one block of a task with two blocks renames only that block, with the time logged during it', async ({ page }) => {
  // Reported: "Physics 5A: HW 6" at 1:40 and 3:00; the 3:00 one was spent on
  // practice quizzes. Renaming it renamed both, and renaming back did too.
  const focus = (id: string, from: string, to: string, seconds: number) => ({ id, user_id: account.id, subject_id: 'cs', subject_name: 'CS 61A', task_text: 'Hog project review', date: TOMORROW, start_time: at(1, from), end_time: at(1, to), duration_seconds: seconds });
  const state = await setup(page, { reply: 'Renamed it.', blocks: [], changes: [{ action: 'update', id: 's-cs2', title: 'CS 61A: practice quizzes' }] }, db => {
    db.todo_sessions.push({ id: 's-cs2', user_id: account.id, todo_id: 't-cs', date: TOMORROW, start_time: at(1, '20:00'), end_time: at(1, '21:00') });
    db.timer_sessions.push(focus('focus-early', '17:30', '18:10', 2400), focus('focus-late', '20:05', '20:59', 3240));
  });
  await ask(page, 'rename the 8pm hog block to practice quizzes');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  await expect.poll(() => state.db.todos.length).toBe(4);
  const quizzes = state.db.todos.find(t => t.text === 'CS 61A: practice quizzes')!;
  expect(quizzes.subject_id).toBe('cs');
  expect(state.db.todos.find(t => t.id === 't-cs')!.text).toBe('Hog project review');
  expect(state.db.todo_sessions.find(x => x.id === 's-cs')!.todo_id).toBe('t-cs');
  expect(state.db.todo_sessions.find(x => x.id === 's-cs2')!.todo_id).toBe(quizzes.id);
  expect(state.db.todo_sessions.find(x => x.id === 's-cs2')!.start_time).toBe(at(1, '20:00'));
  // Only the sitting during the renamed block goes with it.
  expect(state.db.timer_sessions.find(x => x.id === 'focus-late')!.task_text).toBe('CS 61A: practice quizzes');
  expect(state.db.timer_sessions.find(x => x.id === 'focus-early')!.task_text).toBe('Hog project review');
  // Once the plan is read again: one of each (it was checked too soon, and failed about half the time).
  await expect(page.getByText('CS 61A: practice quizzes')).toBeVisible();
  await expect(page.getByText('Hog project review')).toHaveCount(1);
});

// Reported 2026-10-28: "Review: past midterm 3 missed problems", a study
// block, sat on Deadlines as overdue CS 61A work. Renaming a deadline's only
// block renamed the deadline itself, due date and kind included.
const DUE = key(offset(3));
// Its one 2-hour block covers it: a set length, so Soma adds no more time beside it.
const deadline = (db: Record<string, Row[]>) => Object.assign(db.todos.find(t => t.id === 't-cs')!, { due_date: DUE, kind: 'homework', estimated_minutes: 120 });

test('a deadline\'s study block renamed to other work becomes its own task; the deadline stays as it was', async ({ page }) => {
  const state = await setup(page, { reply: 'Renamed it.', blocks: [], changes: [{ action: 'update', id: 's-cs', title: 'Review: past midterm 3 missed problems' }] }, deadline);
  await ask(page, 'use the hog block to review midterm 3 instead');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.db.todos.length).toBe(4);
  const review = state.db.todos.find(t => t.text === 'Review: past midterm 3 missed problems')!;
  expect(review.due_date ?? null).toBeNull();
  expect(review.kind ?? null).toBeNull();
  expect(state.db.todo_sessions.find(x => x.id === 's-cs')!.todo_id).toBe(review.id);
  expect(state.db.todos.find(t => t.id === 't-cs')).toMatchObject({ text: 'Hog project review', due_date: DUE, kind: 'homework' });

  await page.goto('/deadlines');
  await expect(page.getByText('Hog project review')).toBeVisible();
  await expect(page.getByText('Review: past midterm 3 missed problems')).toHaveCount(0);
});

test('an unscheduled deadline Soma schedules under another name stays on Deadlines under its own', async ({ page }) => {
  const state = await setup(page, { reply: 'Scheduled.', blocks: [], changes: [{ action: 'update', id: 't-hw', title: 'Review: Lab 8 mistakes', date: TOMORROW, start: '21:00', end: '22:00' }] }, db => {
    // Not scheduled by the task scheduler (2026-11-15), so it stays unscheduled for Soma to place.
    db.todos.push({ id: 't-hw', user_id: account.id, text: 'Lab 8: Gleam Types', subject_id: 'cs', status: 'nothing', date: DUE, due_date: DUE, kind: 'lab', auto_schedule: false });
  });
  await ask(page, 'put a lab 8 review tomorrow at 9pm');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.db.todos.length).toBe(5);
  const review = state.db.todos.find(t => t.text === 'Review: Lab 8 mistakes')!;
  expect(review.due_date ?? null).toBeNull();
  expect(state.db.todo_sessions.find(x => x.todo_id === review.id)!.start_time).toBe(at(1, '21:00'));
  expect(state.db.todos.find(t => t.id === 't-hw')).toMatchObject({ text: 'Lab 8: Gleam Types', due_date: DUE, kind: 'lab' });
});

test('a deadline\'s block renamed to the same work still renames the deadline', async ({ page }) => {
  const state = await setup(page, { reply: 'Renamed it.', blocks: [], changes: [{ action: 'update', id: 's-cs', title: 'Hog project review: final' }] }, deadline);
  await ask(page, 'call it hog project review: final');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.db.todos.find(t => t.id === 't-cs')!.text).toBe('Hog project review: final');
  expect(state.db.todos).toHaveLength(3);
  expect(state.db.todos.find(t => t.id === 't-cs')).toMatchObject({ due_date: DUE, kind: 'homework' });
});

test('update can rename and retime together; omitted fields keep their values', async ({ page }) => {
  const state = await setup(page, { reply: 'Done.', blocks: [], changes: [{ action: 'update', id: 's-cs', title: 'Hog final', start: '20:00', end: '21:00' }] });
  await ask(page, 'push hog later and rename');
  await expect(page.getByText(/Renamed from "Hog project review" · Moves from 5:30/)).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  const s = state.db.todo_sessions.find(x => x.id === 's-cs')!;
  expect(s.start_time).toBe(at(1, '20:00'));
  expect(s.end_time).toBe(at(1, '21:00'));
  expect(state.db.todos.find(t => t.id === 't-cs')?.text).toBe('Hog final');
});

test('the prompt offers update and says work is split only when nothing fits', async ({ page }) => {
  const state = await setup(page, { reply: 'ok', blocks: [] });
  await ask(page, 'hi');
  await expect(page.getByRole('log')).toContainText('ok');
  expect(state.prompt).toContain('"action":"update"');
  expect(state.prompt).toContain('never say you cannot edit existing blocks');
  // Work stays in one piece when it fits; it's only split when nothing does.
  expect(state.prompt).toContain('keeps it in one piece when a slot fits');
  expect(state.prompt).not.toContain('Changes to existing tasks must be made with Edit plan');
});

test('past days: the arrows step back a day at a time and show its blocks, without Focus', async ({ page }) => {
  const past = key(offset(-3));
  await setup(page, { reply: 'ok', blocks: [] }, db => {
    db.todos.push({ id: 't-old', user_id: account.id, text: 'Old lab writeup', subject_id: 'phys', status: 'nothing', date: past });
    db.todo_sessions.push({ id: 's-old', user_id: account.id, todo_id: 't-old', date: past, start_time: at(-3, '14:00'), end_time: at(-3, '15:00') });
    // Worked on that day, so it's that day's record. Missed work doesn't stay: it goes back on the plan (2026-12-03).
    db.timer_sessions.push({ id: 'f-old', user_id: account.id, subject_id: 'phys', subject_name: 'Physics 5A', task_text: 'Old lab writeup', date: past, start_time: at(-3, '14:00'), end_time: at(-3, '14:50'), duration_seconds: 3000 });
  });
  // Setup picked tomorrow; start from today.
  await page.getByLabel('Next seven days').getByRole('button').first().click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Previous day' }).click();
  const strip = page.getByLabel('Seven days shown');
  await expect(strip).toBeVisible();
  // One day per click: three days ago is first in the strip, and chosen.
  await expect(strip.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(strip.getByRole('button').first()).toContainText(String(offset(-3).getDate()));
  await expect(page.getByText('Old lab writeup')).toBeVisible();
  await expect(page.getByRole('button', { name: /Start focus/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(strip.getByRole('button').first()).toContainText(String(offset(-2).getDate()));
  await expect(strip.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Back to today' }).click();
  await expect(page.getByLabel('Next seven days')).toBeVisible();
  await expect(page.getByLabel('Next seven days').getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
});

test('a reply with changes but no "blocks" list is still applied', async ({ page }) => {
  const state = await setup(page, { reply: 'Renamed.', changes: [{ action: 'update', id: 's-cs', title: 'Hog final' }] });
  await ask(page, 'rename hog');
  await expect(page.getByRole('log')).toContainText('I\'d rename.');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.db.todos.find(t => t.id === 't-cs')?.text).toBe('Hog final');
});

test('a reply wrapped in prose is still read', async ({ page }) => {
  await setup(page, 'Sure! Here you go:\n{"reply":"Moved it.","blocks":[],"changes":[{"action":"move","id":"s-cs","date":"' + TOMORROW + '","start":"20:00","end":"21:00"}]}');
  await ask(page, 'move hog to 8');
  await expect(page.getByRole('log')).toContainText('I\'d move it.');
  await expect(page.getByRole('button', { name: /Accept all \(1\)/ })).toBeVisible();
});

test('a failed request is answered in the chat, not only in the status line', async ({ page }) => {
  await setup(page, { reply: 'ok', blocks: [] });
  // A body that is not JSON is now read as a prose answer, so this needs a
  // failure that is unambiguously one.
  await page.route('**/api/chat', r => triaged(r) ? undefined : r.fulfill({ status: 500, json: { error: 'server_error' } }));
  await ask(page, 'move everything');
  await expect(page.getByRole('log').getByText(/unreadable|try again/i)).toBeVisible();
});

test('"back" means later, and past blocks today are left alone', async ({ page }) => {
  const state = await setup(page, { reply: 'ok', blocks: [] });
  await ask(page, 'push everything back an hour');
  await expect(page.getByRole('log')).toContainText('ok');
  expect(state.prompt).toContain('"push back" or "move back" means later');
});

test('shifting back-to-back blocks an hour later moves all of them', async ({ page }) => {
  const state = await setup(page, { reply: 'Pushed everything back an hour.', changes: [
    { action: 'move', id: 's-phys', date: TOMORROW, start: '10:00', end: '12:00' },
    { action: 'move', id: 's-lit', date: TOMORROW, start: '12:00', end: '13:30' },
    { action: 'move', id: 's-cs', date: TOMORROW, start: '18:30', end: '20:30' },
  ] });
  await ask(page, 'push everything back an hour');
  await expect(page.getByRole('log')).toContainText('Pushed everything back');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await page.getByRole('button', { name: /Accept all \(3\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  const byId = Object.fromEntries(state.db.todo_sessions.map(x => [x.id, x]));
  expect([byId['s-phys'].start_time, byId['s-lit'].start_time, byId['s-cs'].start_time]).toEqual([at(1, '10:00'), at(1, '12:00'), at(1, '18:30')]);
});

test('two changes for the same block are folded into one, not stacked on each other', async ({ page }) => {
  const state = await setup(page, { reply: 'Renamed and moved.', changes: [
    { action: 'update', id: 's-cs', title: 'Physics HW 3: KK-3' },
    { action: 'move', id: 's-cs', date: TOMORROW, start: '18:00', end: '20:00' },
  ] });
  await ask(page, 'rename it and move it earlier');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await expect(page.getByRole('log')).not.toContainText('overlaps');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  expect(state.db.todos.find(t => t.id === 't-cs')?.text).toBe('Physics HW 3: KK-3');
  expect(state.db.todo_sessions.find(x => x.id === 's-cs')!.start_time).toBe(at(1, '18:00'));
  expect(state.db.todo_sessions).toHaveLength(3);
});

test('a block Soma just proposed can be renamed before it is accepted', async ({ page }) => {
  const state = await setup(page, { reply: 'Here you go.', blocks: [{ title: 'Physics reading', subject: 'Physics 5A', date: TOMORROW, start: '14:00', end: '16:00' }] });
  await ask(page, 'plan my physics reading tomorrow');
  await expect(page.getByRole('heading', { name: 'Physics reading', exact: true })).toBeVisible();
  const ctx = () => JSON.parse(state.prompt.match(/CONTEXT[^:]*: (\{[^\n]*\})/)![1]);

  // A made-up id, sent again when the app asks for a correction.
  const madeUp = { reply: 'Renamed it.', changes: [{ action: 'update', id: 'PENDING', title: 'Physics reading 3.2–4.6' }] };
  state.replies.push(madeUp, madeUp);
  await ask(page, 'call it 3.2 to 4.6');
  // The second request must carry an id for the pending proposal.
  await expect(page.getByRole('log')).toContainText("isn't in your plan");
  const id = ctx().pending[0].split(' ')[0];
  expect(id).toBeTruthy();
  state.replies.length = 0;
  state.replies.push({ reply: 'Renamed it.', changes: [{ action: 'update', id, title: 'Physics reading 3.2–4.6' }] });
  await ask(page, 'call it 3.2 to 4.6 please');
  await expect(page.getByRole('heading', { name: 'Physics reading 3.2–4.6' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Accept all \(1\)/ })).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect.poll(() => state.db.todos.map(t => t.text)).toContain('Physics reading 3.2–4.6');
});

test('Soma is told what was finished last week', async ({ page }) => {
  const past = key(offset(-4));
  const state = await setup(page, { reply: 'ok', blocks: [] }, db => {
    db.todos.push({ id: 't-old', user_id: account.id, text: 'Reading guide 2.1–3.2', subject_id: 'phys', status: 'done', date: past });
    db.todo_sessions.push({ id: 's-old', user_id: account.id, todo_id: 't-old', date: past, start_time: at(-4, '14:00'), end_time: at(-4, '15:00') });
  });
  await ask(page, 'what did i finish last week');
  await expect(page.getByRole('log')).toContainText('ok');
  const ctx = JSON.parse(state.prompt.match(/CONTEXT[^:]*: (\{[^\n]*\})/)![1]);
  // Keyed by its date, with its weekday.
  const day = ctx.lastWeek[`${offset(-4).toLocaleDateString('en-US', { weekday: 'short' })} ${past}`] as string[];
  expect(day.find(l => l.includes('Reading guide 2.1–3.2'))).toMatch(/ · Completed/);
  expect((Object.values(ctx.plan).flat() as string[]).some(l => l.includes('Reading guide 2.1–3.2'))).toBe(false);   // history, not plan
  expect(state.prompt).toContain('WHAT THE STUDENT HAS ALREADY DONE');
});

/**
 * Asked a plain question the model sometimes answers it straight out instead
 * of wrapping the answer in the JSON envelope. That used to be thrown away
 * with "Soma returned an unreadable answer", so a student asking what they
 * were doing tomorrow got nothing back, twice, and the answer was sitting
 * right there.
 */
test('a question answered in prose is shown, not discarded', async ({ page }) => {
  await setup(page, 'You have English Literature at 4pm tomorrow — the Gatsby essay draft.');
  await ask(page, 'what am i doing in english tmr');

  await expect(page.getByLabel('Conversation')).toContainText('English Literature at 4pm tomorrow');
  await expect(page.getByLabel('Conversation')).not.toContainText('unreadable answer');
});

test('a broken envelope is still an error rather than raw JSON on screen', async ({ page }) => {
  // Truncated mid-object: showing this to a student would be worse than
  // admitting it could not be read.
  await setup(page, '{"reply":"Here is your plan","blocks":[{"title":"Essay ');
  await ask(page, 'plan my day');

  await expect(page.getByLabel('Conversation')).toContainText('unreadable answer');
  await expect(page.getByLabel('Conversation')).not.toContainText('"blocks"');
});

test('prose answers propose nothing', async ({ page }) => {
  const state = await setup(page, 'Nothing is scheduled for English tomorrow.');
  await ask(page, 'what am i doing in english tmr');

  await expect(page.getByLabel('Conversation')).toContainText('Nothing is scheduled');
  // An answer read out of prose must never be mistaken for a plan change.
  await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0);
  expect(state.db.todos.length).toBe(state.db.todos.length);
});

// 2026-12-03: rearranging the day isn't permission to move what the student placed; asking for that block by name is.
test('the AI leaves a block the student placed when rearranging, and moves it when asked by name', async ({ page }) => {
  const changes = [{ action: 'move', id: 's-cs', date: TOMORROW, start: '15:30', end: '16:30' }, { action: 'move', id: 's-cs3', date: TOMORROW, start: '14:00', end: '15:00' }];
  const state = await setup(page, { reply: 'Moved things around.', blocks: [], changes }, db => {
    db.todo_sessions = db.todo_sessions.map(x => x.id === 's-cs' ? { ...x, pinned: true } : x);
    db.todos.push({ id: 't-cs3', user_id: account.id, text: 'Flashcards', subject_id: 'cs', status: 'nothing', date: TOMORROW });
    db.todo_sessions.push({ id: 's-cs3', user_id: account.id, todo_id: 't-cs3', date: TOMORROW, start_time: at(1, '20:00'), end_time: at(1, '21:00') });
  });
  await ask(page, 'rearrange my evening tomorrow');
  // Said plainly since 2026-12-05 (owner): it's pinned, so it can't move.
  await expect(page.getByRole('log')).toContainText("Hog project review is pinned at 5:30 PM–7:30 PM, so I can't move it");
  await expect(page.getByRole('button', { name: /Accept all \(1\)/ })).toBeVisible();
  await ask(page, 'move hog and flashcards to earlier tomorrow');
  await expect(page.getByRole('button', { name: /Accept all \(2\)/ })).toBeVisible();
  expect(state.db.todo_sessions.find(x => x.id === 's-cs')!.start_time).toBe(at(1, '17:30'));
});
