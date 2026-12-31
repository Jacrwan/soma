import { test, expect, type Page } from '@playwright/test';
import { carriedFrom, carryId, carryPlan, chainOf, loggedPerBlock, restOf, startedBlocks, workedBefore, type CarryLog, type CarrySession, type CarryTodo } from '../src/lib/carryOver';

/** Started and not checked off isn't done (2026-12-02): what's left is planned again, and checking off either part finishes both. */
const t0 = new Date(2026, 9, 29, 0, 0).getTime();
const iso = (h: number, m = 0) => new Date(t0 + (h * 60 + m) * 60000).toISOString();
const T = (x: Partial<CarryTodo> = {}): CarryTodo => ({ id: 't', text: 'Reading 5', subjectId: 'math', status: 'nothing', ...x });
const S = (id: string, a: number, z: number, x: Partial<CarrySession> = {}): CarrySession => ({ id, todoId: 't', startTime: iso(a), endTime: iso(z), ...x });
const L = (h: number, minutes: number, text = 'Reading 5', m = 0): CarryLog => ({ subject_id: 'math', task_text: text, duration_seconds: minutes * 60, start_time: iso(h, m), end_time: iso(h, m + minutes) });
const run = (o: Partial<Parameters<typeof carryPlan>[0]> = {}) => carryPlan({ sessions: [S('a', 10, 11)], todos: [T()], logs: [L(10, 40)], now: t0 + 12 * 3_600_000, since: t0 - 86_400_000, ...o });

test('what’s left of the time is planned again, at least 15 min; 30 when it ran over', () => {
  expect([restOf(60, 40), restOf(60, 55), restOf(60, 80), restOf(60, 60), restOf(60, 38)]).toEqual([20, 15, 30, 30, 25]);
  expect(run().add).toMatchObject([{ id: carryId('a'), minutes: 20, planned: 60, did: 40 }]);
});

test('not before its time is over, while its timer runs, once it’s checked off, never started, or long ago', () => {
  expect(run({ now: t0 + 10.75 * 3_600_000 }).add).toEqual([]);
  expect(run({ live: { subjectId: 'math', task: 'Reading 5' } }).add).toEqual([]);
  expect(run({ live: { subjectId: 'math', task: 'Other' } }).add).toHaveLength(1);
  expect(run({ todos: [T({ status: 'done' })] }).add).toEqual([]);
  expect(run({ sessions: [S('a', 10, 11, { doneAt: iso(11) })] }).add).toEqual([]);
  expect(run({ logs: [] }).add).toEqual([]);
  expect(run({ since: t0 + 11 * 3_600_000 }).add).toEqual([]);
});

test('made once; a scheduled task with more sittings ahead is left to the scheduler', () => {
  const next = { ...S(carryId('a'), 14, 15), id: carryId('a') };
  expect(run({ sessions: [S('a', 10, 11), next] })).toEqual({ add: [], remove: [], finish: [] });
  expect(run({ sessions: [S('a', 10, 11), S('b', 15, 16)], scheduled: new Set(['t']) }).add).toEqual([]);
  // Another step ahead doesn't count: this step still needs its time.
  expect(run({ sessions: [S('a', 10, 11, { stepId: '1' }), S('b', 15, 16, { stepId: '2' })], scheduled: new Set(['t']) }).add).toHaveLength(1);
});

test('work that went straight on into another block of the task gets no extra piece (2026-12-30)', () => {
  // "More of this right now" ends the block at 10:30 and puts the new one there.
  const cut = S('a', 10, 10.5);
  expect(run({ sessions: [cut, S('b', 10.5, 13)] }).add).toEqual([]);
  expect(run({ sessions: [{ ...cut, stepId: '1' }, S('b', 10.5, 13)] }).add).toEqual([]);
  // A later sitting, another step or another task isn't the rest of it.
  expect(run({ sessions: [cut, S('b', 13, 14)] }).add).toHaveLength(1);
  expect(run({ sessions: [{ ...cut, stepId: '1' }, S('b', 10.5, 13, { stepId: '2' })] }).add).toHaveLength(1);
  expect(run({ sessions: [cut, S('b', 10.5, 13, { todoId: 'u' })], todos: [T(), T({ id: 'u', text: 'Other' })] }).add).toHaveLength(1);
});

test('checked off late: untouched time comes off, time worked stays and is checked off with it, a running one is left', () => {
  const next = { ...S(carryId('a'), 14, 15), id: carryId('a') }, a = S('a', 10, 11, { doneAt: iso(13) });
  expect(run({ sessions: [a, next] }).remove.map(s => s.id)).toEqual([next.id]);
  expect(run({ sessions: [a, next], now: t0 + 16 * 3_600_000 }).remove.map(s => s.id)).toEqual([next.id]);
  expect(run({ sessions: [a, next], logs: [L(10, 40), L(14, 10)], now: t0 + 16 * 3_600_000 })).toMatchObject({ add: [], remove: [], finish: [next.id] });
  expect(run({ sessions: [a, next], live: { subjectId: 'math', task: 'Reading 5' } }).remove).toEqual([]);
  // Renamed on its own, it belongs to another task now.
  expect(run({ sessions: [a, { ...next, todoId: 'other' }] }).remove).toEqual([]);
});

test('a second block that also runs out carries on again, and all of it is one piece of work', () => {
  const b = { ...S('x', 14, 15), id: carryId('a') };
  const p = run({ sessions: [S('a', 10, 11), b], logs: [L(10, 40), L(14, 20)], now: t0 + 16 * 3_600_000 });
  expect(p.add).toMatchObject([{ id: carryId(carryId('a')), minutes: 40 }]);
  expect(chainOf(b, [S('a', 10, 11), b]).map(s => s.id)).toEqual(['a', b.id]);
  expect(carriedFrom(b, [S('a', 10, 11), b])?.id).toBe('a');
  expect(new Set(Array.from({ length: 500 }, (_, i) => carryId(`s${i}`))).size).toBe(500);
  expect(carryId('a')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('logged time goes to the block it ran in, else the one before it', () => {
  const m = loggedPerBlock(T(), [S('a', 10, 11), S('b', 14, 15)], [L(10, 30), L(12, 10), L(14, 20), L(9, 5), L(14, 50, 'Other')]);
  expect([...m.entries()]).toEqual([['a', 45], ['b', 20]]);
});

test('two blocks with one name don’t both claim the same time, and go on once', () => {
  const two = { sessions: [S('a', 10, 11), S('b', 12, 13, { todoId: 'u' })], todos: [T(), T({ id: 'u' })], logs: [L(10, 150)] };
  expect([...loggedPerBlock(T(), two.sessions, two.logs, two.todos).entries()]).toEqual([['a', 120], ['b', 30]]);
  expect(run({ ...two, now: t0 + 14 * 3_600_000 }).add.map(c => c.from.id)).toEqual(['b']);
});

test('a block focused on early, late or right now counts as started, so the scheduler keeps it where it was (2026-12-10)', () => {
  const blocks = [S('a', 10, 11), S('b', 15, 16)];
  const ids = (logs: CarryLog[], live?: Parameters<typeof startedBlocks>[4], now?: number) => [...startedBlocks(T(), blocks, logs, [T()], live, now)].sort();
  // Inside its time, as before.
  expect(ids([L(10, 40)])).toEqual(['a']);
  // Focused 8–9 AM, before its 10 AM block: that block was started; it must not read as missed and move.
  expect(ids([L(8, 50)])).toEqual(['a']);
  // Focused 12–1 PM, between the two: the one before it.
  expect(ids([L(12, 50)])).toEqual(['a']);
  // Another task's time doesn't count; no time, nothing started.
  expect(ids([L(10, 40, 'Other')])).toEqual([]);
  expect(ids([])).toEqual([]);
  // The timer running now (not saved yet), started 2 PM for the 3 PM block.
  expect(ids([], { subjectId: 'math', task: 'Reading 5', start: t0 + 14 * 3_600_000 }, t0 + 14.5 * 3_600_000)).toEqual(['a']);
  expect(ids([], { subjectId: 'math', task: 'Reading 5', start: t0 + 15 * 3_600_000 + 60_000 }, t0 + 15.5 * 3_600_000)).toEqual(['b']);
  expect(ids([], { subjectId: 'math', task: 'Other', start: t0 + 15 * 3_600_000 }, t0 + 15.5 * 3_600_000)).toEqual([]);
});

test('the question is about the one thing before this one, and only when it isn’t checked off', () => {
  const base = { sessions: [S('a', 10, 11)], todos: [T(), T({ id: 'u', text: 'Calc' })], logs: [L(10, 40)], since: t0 };
  expect(workedBefore(base)).toBeNull();                                                          // nothing after it yet
  expect(workedBefore({ ...base, live: { subjectId: 'math', task: 'Reading 5' } })).toBeNull();   // back on the same one
  expect(workedBefore({ ...base, live: { subjectId: 'math', task: 'Calc' } })).toMatchObject({ did: 40, planned: 60, session: { id: 'a' } });
  expect(workedBefore({ ...base, logs: [L(10, 40), L(11, 30, 'Calc')] })).toMatchObject({ session: { id: 'a' } });   // the backstop, once it ended
  expect(workedBefore({ ...base, logs: [L(10, 40), L(11, 30, 'Calc'), L(12, 30, 'Third')] })).toBeNull();   // Calc is the one before; it has no block
  expect(workedBefore({ ...base, todos: [T({ status: 'done' })], live: { subjectId: 'math', task: 'Calc' } })).toBeNull();
  expect(workedBefore({ ...base, logs: [L(10, 3)], live: { subjectId: 'math', task: 'Calc' } })).toBeNull();
});

// ── On the dashboard ──────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 12, 40);
const dateOf = (n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (n: number, time: string) => new Date(`${dateOf(n)}T${time}:00`).toISOString();
type Row = Record<string, unknown>;
const todo = (id: string, text: string, x: Row = {}): Row => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(0), estimated_minutes: 60, ...x });
const ses = (id: string, t: string, a: string, z: string, x: Row = {}): Row => ({ id, user_id: account.id, todo_id: t, date: dateOf(0), start_time: at(0, a), end_time: at(0, z), ...x });
const focus = (id: string, text: string, a: string, z: string, min: number): Row => ({ id, user_id: account.id, subject_id: 'math', subject_name: 'MATH 221', task_text: text, duration_seconds: min * 60, date: dateOf(0), start_time: at(0, a), end_time: at(0, z) });

async function setup(page: Page, over: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = { subjects: [{ id: 'math', user_id: account.id, name: 'MATH 221', color: '#42a5f5', archived: false }], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], block_moves: [], ...over };
  await page.clock.install({ time: now });
  await page.addInitScript(a => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 36000, expires_in: 36000, user: a })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    if (req.method() === 'GET') { let rows = tables[table] ?? []; if (id) rows = rows.filter(r => r.id === id); return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows }); }
    if (req.method() === 'POST') { const b = req.postDataJSON(); for (const item of Array.isArray(b) ? b : [b]) { const was = (tables[table] ?? []).find(r => r.id === item.id); tables[table] = [...(tables[table] ?? []).filter(r => r.id !== item.id), { ...was, ...item }]; } }
    if (req.method() === 'PATCH' && id) tables[table] = (tables[table] ?? []).map(r => r.id === id ? { ...r, ...req.postDataJSON() } : r);
    if (req.method() === 'DELETE' && id) tables[table] = (tables[table] ?? []).filter(r => r.id !== id);
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.goto('/dashboard');
  return tables;
}
const sessionsOf = (db: Record<string, Row[]>, t: string) => db.todo_sessions.filter(s => s.todo_id === t);
const A = '22222222-2222-4222-8222-222222222222', B = '33333333-3333-4333-8333-333333333333';
const SA = '44444444-4444-4444-8444-444444444444', SB = '55555555-5555-4555-8555-555555555555';

for (const [kind, extra] of [['with no due date', {}], ['with a due date', { due_date: dateOf(3), kind: 'homework', auto_schedule: true }]] as const) {
  test(`work ${kind}: the rest is planned in the first open time, says so, and goes when the first block is checked off late`, async ({ page }) => {
    const db = await setup(page, { todos: [todo(A, 'Reading 5', extra)], todo_sessions: [ses(SA, A, '10:00', '11:00')], timer_sessions: [focus('l', 'Reading 5', '10:00', '10:40', 40)] });
    await expect.poll(() => sessionsOf(db, A).find(s => s.id === carryId(SA))).toMatchObject({ date: dateOf(0), start_time: at(0, '12:45'), end_time: at(0, '13:05') });
    const second = page.locator('article[data-kind="study"]').filter({ hasText: '12:45 PM–1:05 PM' });
    await expect(second).toContainText('The rest of 10:00 AM');
    const first = page.locator('article[data-kind="study"]').filter({ hasText: '10:00 AM–11:00 AM' });
    await expect(first).toContainText('The rest is at 12:45 PM');
    // Nothing asks about it, and a reload makes no second one.
    await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
    await page.reload();
    await expect(second).toBeVisible();
    await page.clock.runFor(4000);
    expect(sessionsOf(db, A)).toHaveLength(2);
    await first.getByRole('button', { name: 'Complete: Reading 5' }).click();
    await page.clock.runFor(4000);
    await expect.poll(() => db.todos.find(t => t.id === A)!.status).toBe('done');
    await expect.poll(() => sessionsOf(db, A).map(s => s.id)).toEqual([SA]);
  });
  test(`work ${kind}: checking off the second block finishes the first`, async ({ page }) => {
    const db = await setup(page, { todos: [todo(A, 'Reading 5', extra)], todo_sessions: [ses(SA, A, '10:00', '11:00')], timer_sessions: [focus('l', 'Reading 5', '10:00', '10:40', 40)] });
    const second = page.locator('article[data-kind="study"]').filter({ hasText: '12:45 PM–1:05 PM' });
    await second.getByRole('button', { name: 'Complete: Reading 5' }).click();
    await page.clock.runFor(4000);
    await expect.poll(() => db.todos.find(t => t.id === A)!.status).toBe('done');
    await expect(page.locator('article[data-kind="study"]').filter({ hasText: '10:00 AM–11:00 AM' })).toHaveAttribute('data-done', 'true');
    // The block that was checked off stays on the day, done, however often the plan is gone over (2026-12-30: it was taken off as no longer needed).
    await page.waitForTimeout(500); await page.clock.runFor(8000); await page.waitForTimeout(500);
    expect(sessionsOf(db, A).map(s => s.id)).toEqual([SA, carryId(SA)]);
    await page.reload(); await page.clock.runFor(8000); await page.waitForTimeout(500);
    expect(sessionsOf(db, A).map(s => s.id)).toEqual([SA, carryId(SA)]);
    await expect(second).toHaveAttribute('data-done', 'true');
    // Taking the check back opens both parts again, and neither goes.
    await page.getByRole('button', { name: 'Plan options' }).click(); await page.getByRole('menuitem', { name: 'Edit plan' }).click();
    await second.getByRole('button', { name: 'Edit: Reading 5' }).click();
    await page.getByLabel('Status', { exact: true }).selectOption('Planned'); await page.getByRole('button', { name: 'Save block', exact: true }).click();
    await page.clock.runFor(8000); await page.waitForTimeout(500);
    await expect.poll(() => db.todos.find(t => t.id === A)!.status).not.toBe('done');
    expect(sessionsOf(db, A).map(s => [s.id, !!s.done_at])).toEqual([[SA, false], [carryId(SA), false]]);
  });
}

test('a scheduled block focused on before its time stays where it was; only the rest is planned (2026-12-10)', async ({ page }) => {
  // Two sittings of 2 hours of work (what's left is planned as before: task-scheduler.spec). Focus ran 9:00–9:40 on the 10–11 AM one (started early), not checked off.
  // With the other sitting ahead the scheduler plans what's left, and it used to read this one as missed and move it.
  const tomorrow = { ...ses(SB, A, '10:00', '10:30'), date: dateOf(1), start_time: at(1, '10:00'), end_time: at(1, '10:30') };
  const db = await setup(page, { todos: [todo(A, 'Reading 5', { due_date: dateOf(3), kind: 'homework', auto_schedule: true, estimated_minutes: 120 })], todo_sessions: [ses(SA, A, '10:00', '11:00'), tomorrow], timer_sessions: [focus('l', 'Reading 5', '09:00', '09:40', 40)] });
  await expect(page.locator('article[data-kind="study"]').filter({ hasText: '10:00 AM–11:00 AM' })).toBeVisible();
  await page.clock.runFor(8000);
  expect(sessionsOf(db, A).find(s => s.id === SA)).toMatchObject({ start_time: at(0, '10:00'), end_time: at(0, '11:00') });
  expect(db.block_moves.filter(m => m.session_id === SA)).toEqual([]);
});

test('a step of a task: its rest comes before the next step', async ({ page }) => {
  const steps = [{ id: 's1', title: 'Outline', minutes: 60 }, { id: 's2', title: 'Write', minutes: 60 }];
  const db = await setup(page, {
    todos: [todo(A, 'Essay', { due_date: dateOf(3), kind: 'homework', auto_schedule: true, steps })],
    todo_sessions: [ses(SA, A, '10:00', '11:00', { step_id: 's1' }), ses(SB, A, '12:45', '13:45', { step_id: 's2' })],
    timer_sessions: [focus('l', 'Essay', '10:00', '10:40', 40)],
  });
  await expect.poll(() => sessionsOf(db, A).some(s => s.id === carryId(SA))).toBe(true);
  await page.clock.runFor(6000);
  const rest = sessionsOf(db, A).find(s => s.id === carryId(SA))!, next = sessionsOf(db, A).find(s => s.step_id === 's2')!;
  expect(rest.step_id).toBe('s1');
  expect(+new Date(String(rest.end_time)) - +new Date(String(rest.start_time))).toBe(20 * 60_000);
  expect(+new Date(String(next.start_time))).toBeGreaterThanOrEqual(+new Date(String(rest.end_time)));
  expect(sessionsOf(db, A)).toHaveLength(3);
});

test('taken off the plan by the student, it isn’t put back', async ({ page }) => {
  const db = await setup(page, { todos: [todo(A, 'Reading 5')], todo_sessions: [ses(SA, A, '10:00', '11:00')], timer_sessions: [focus('l', 'Reading 5', '10:00', '10:40', 40)] });
  await expect.poll(() => sessionsOf(db, A).length).toBe(2);
  db.todo_sessions = db.todo_sessions.filter(s => s.id === SA);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).toBeVisible();
  await page.clock.runFor(5000);
  await page.waitForTimeout(500);
  expect(sessionsOf(db, A)).toHaveLength(1);
});

test('the Focus card asks about the thing before this one, by name; "It’s done" checks it off and is asked once', async ({ page }) => {
  const db = await setup(page, {
    todos: [todo(A, 'Reading 5'), todo(B, 'Calc set')], todo_sessions: [ses(SA, A, '10:00', '11:00'), ses(SB, B, '11:00', '12:00')],
    timer_sessions: [focus('l', 'Reading 5', '10:00', '10:40', 40), focus('m', 'Calc set', '11:00', '11:50', 50)],
  });
  const ask = page.getByRole('group', { name: 'Before this: Reading 5' });
  await expect(ask).toContainText('Did you finish Reading 5? 40 of 60 min');
  await ask.getByRole('button', { name: 'It’s done' }).click();
  await expect.poll(() => db.todos.find(t => t.id === A)!.status).toBe('done');
  await expect(ask).toHaveCount(0);
  await page.clock.runFor(4000);
  await expect.poll(() => sessionsOf(db, A).map(s => s.id)).toEqual([SA]);
  expect(db.todos.find(t => t.id === B)!.status).toBe('nothing');
});

test('"More to do" on work that ran over asks how much, and the second block takes it', async ({ page }) => {
  const db = await setup(page, {
    todos: [todo(A, 'Reading 5'), todo(B, 'Calc set')], todo_sessions: [ses(SA, A, '09:00', '10:00'), ses(SB, B, '11:00', '12:00', { done_at: at(0, '12:00') })],
    timer_sessions: [focus('l', 'Reading 5', '09:00', '10:20', 80), focus('m', 'Calc set', '11:00', '12:00', 60)],
  });
  await expect.poll(() => sessionsOf(db, A).length).toBe(2);
  const ask = page.getByRole('group', { name: 'Before this: Reading 5' });
  await ask.getByRole('button', { name: 'More to do' }).click();
  await ask.getByRole('button', { name: '60 min' }).click();
  await expect.poll(() => { const s = sessionsOf(db, A).find(x => x.id === carryId(SA))!; return +new Date(String(s.end_time)) - +new Date(String(s.start_time)); }).toBe(3_600_000);
  await expect(ask).toHaveCount(0);
  expect(db.todos.find(t => t.id === A)!.status).toBe('nothing');
});
