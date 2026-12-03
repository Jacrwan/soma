import { test, expect, type Page } from '@playwright/test';
import { firstFree, goesNext, type Held } from '../src/lib/goesNext';
import { lanesOf, overlapMinutes } from '../src/lib/overlapLanes';
import { mentionsBlock } from '../src/lib/placementRules';
import { looseEnd } from './looseEnds';

/** Missed work goes next by priority (2026-12-03): right after, over less urgent study, not only into gaps. */
const H = (id: string, start: number, end: number, rank: number, x: Partial<Held> = {}): Held => ({ id, start, end, rank, movable: true, study: true, ...x });

test('it takes the first time not held by something as urgent; what’s less urgent there moves', () => {
  const day = [H('low', 780, 840, 9), H('high', 850, 910, 1), H('class', 920, 980, 0, { movable: false, study: false })];
  // 12:30 PM, 60 min: 1 PM's low-priority block is in the way.
  expect(goesNext(day, { len: 60, rank: 5 }, 750, 1440, 10)).toEqual({ start: 750, move: ['low'] });
  // Nothing less urgent in the way: an open gap is as soon.
  expect(goesNext(day, { len: 60, rank: 20 }, 750, 1440, 10)).toBeNull();
  expect(goesNext([H('low', 900, 960, 9)], { len: 60, rank: 5 }, 750, 1440, 10)).toBeNull();
  // As urgent isn't less urgent, and one that can't move stays.
  expect(goesNext([H('same', 780, 840, 5)], { len: 60, rank: 5 }, 750, 1440, 10)).toBeNull();
  expect(goesNext(day, { len: 60, rank: 5 }, 750, 1440, 10, new Set(['low']))).toBeNull();
});
test('a break is kept around study, and nothing goes past the end of the day', () => {
  expect(firstFree([H('a', 780, 840, 1)], 60, 785, 1440, 10)).toBe(850);
  expect(firstFree([H('a', 780, 840, 1, { study: false })], 60, 785, 1440, 10)).toBe(840);
  expect(firstFree([H('a', 780, 840, 1)], 60, 785, 900, 10)).toBeNull();
});
test('a message is about a block when it names it, its number or its time', () => {
  expect(mentionsBlock('move the orgo flashcards later', 'Orgo flashcards', '13:00–14:00')).toBe(true);
  expect(mentionsBlock('rearrange my afternoon', 'Orgo flashcards', '13:00–14:00')).toBe(false);
  expect(mentionsBlock('push my 1pm back', 'Orgo flashcards', '13:00–14:00')).toBe(true);
  expect(mentionsBlock('plan 1 hour of work', 'Orgo flashcards', '13:00–14:00')).toBe(false);
  expect(mentionsBlock('rearrange my reading', 'Physics reading 4.6', '13:00–14:00')).toBe(false);
});

test('lanes: earliest first, the longer first on a tie, and back to back share one', () => {
  const x = (id: string, start: number, end: number) => ({ id, start, end });
  const ids = (l: { id: string }[][]) => l.map(a => a.map(b => b.id));
  expect(ids(lanesOf([x('b', 75, 135), x('a', 60, 135)]))).toEqual([['a'], ['b']]);
  expect(ids(lanesOf([x('short', 60, 110), x('long', 60, 150)]))).toEqual([['long'], ['short']]);
  expect(ids(lanesOf([x('class', 60, 150), x('one', 70, 100), x('two', 100, 140)]))).toEqual([['class'], ['one', 'two']]);
  expect(overlapMinutes([x('a', 60, 135), x('b', 75, 135)])).toBe(60);
  expect(overlapMinutes([x('a', 60, 150), x('b', 70, 100), x('c', 100, 140)])).toBe(70);
  expect(overlapMinutes([x('a', 0, 60), x('b', 0, 60), x('c', 30, 60)])).toBe(60);
});

// ── On the dashboard ──────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 12, 30);
const dateOf = (n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (n: number, time: string) => new Date(`${dateOf(n)}T${time}:00`).toISOString();
type Row = Record<string, unknown>;
const todo = (id: string, text: string, x: Row = {}): Row => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(0), estimated_minutes: 60, ...x });
const ses = (id: string, t: string, a: string, z: string, x: Row = {}): Row => ({ id, user_id: account.id, todo_id: t, date: dateOf(0), start_time: at(0, a), end_time: at(0, z), ...x });

async function setup(page: Page, over: Record<string, Row[]>, events: unknown[] = []) {
  const tables: Record<string, Row[]> = { subjects: [{ id: 'math', user_id: account.id, name: 'MATH 221', color: '#42a5f5', archived: false }], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], block_moves: [], ...over };
  await page.clock.setFixedTime(now);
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
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events, incomplete: false } }));
  await page.goto('/dashboard');
  return tables;
}
const A = '22222222-2222-4222-8222-222222222222', B = '33333333-3333-4333-8333-333333333333';
const SA = '44444444-4444-4444-8444-444444444444', SB = '55555555-5555-4555-8555-555555555555';
const start = (db: Record<string, Row[]>, id: string) => db.todo_sessions.find(s => s.id === id)!.start_time;

for (const [name, missed, next] of [
  ['due work over undated work', { due_date: dateOf(1), kind: 'homework', auto_schedule: true }, {}],
  ['due sooner over due later', { due_date: dateOf(1), kind: 'homework', auto_schedule: true }, { due_date: dateOf(5), kind: 'homework', auto_schedule: true }],
  ['not scheduled by Soma, over scheduled', { due_date: dateOf(1), kind: 'homework', auto_schedule: false }, { due_date: dateOf(5), kind: 'homework', auto_schedule: true }],
] as const) {
  test(`missed, ${name}: it goes right next and the other moves after it`, async ({ page }) => {
    const db = await setup(page, { todos: [todo(A, 'Homework 9', missed), todo(B, 'Notes cleanup', next)], todo_sessions: [ses(SA, A, '10:00', '11:00'), ses(SB, B, '13:00', '14:00')] });
    await expect.poll(() => start(db, SA)).toBe(at(0, '12:30'));
    await expect.poll(() => +new Date(String(start(db, SB)))).toBeGreaterThanOrEqual(+new Date(at(0, '13:30')));
    await expect(page.locator('article[data-next]')).toContainText('Homework 9');
    await expect(page.locator('article[data-next]')).toContainText('you hadn’t started it');
    expect(db.block_moves.some(m => m.session_id === SB && String(m.reason).includes('“Homework 9” needed that time first'))).toBe(true);
  });
}

test('missed but less urgent than what’s next: it waits for open time', async ({ page }) => {
  const db = await setup(page, { todos: [todo(A, 'Notes cleanup'), todo(B, 'Homework 9', { due_date: dateOf(1), kind: 'homework', auto_schedule: true })], todo_sessions: [ses(SA, A, '10:00', '11:00'), ses(SB, B, '13:00', '14:00')] });
  await expect.poll(() => start(db, SA)).not.toBe(at(0, '10:00'));
  expect(start(db, SB)).toBe(at(0, '13:00'));
});

test('a block the student placed moves too, and stays marked as theirs', async ({ page }) => {
  const db = await setup(page, { todos: [todo(A, 'Homework 9', { due_date: dateOf(1), kind: 'homework', auto_schedule: true }), todo(B, 'Notes cleanup')], todo_sessions: [ses(SA, A, '10:00', '11:00'), ses(SB, B, '13:00', '14:00', { pinned: true })] });
  await expect.poll(() => start(db, SA)).toBe(at(0, '12:30'));
  await expect.poll(() => start(db, SB)).not.toBe(at(0, '13:00'));
  const row = (t: string) => page.locator('article[data-kind="study"]').filter({ has: page.getByRole('button', { name: `Edit: ${t}` }) });
  await expect(row('Notes cleanup').getByRole('button', { name: 'Unpin: Notes cleanup' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row('Homework 9').getByRole('button', { name: 'Pin: Homework 9' })).toHaveAttribute('aria-pressed', 'false');
  // Pin it or take the pin off.
  await row('Homework 9').getByRole('button', { name: 'Pin: Homework 9' }).click();
  await expect(row('Homework 9').getByRole('button', { name: 'Unpin: Homework 9' })).toBeVisible();
  await row('Notes cleanup').getByRole('button', { name: 'Unpin: Notes cleanup' }).click();
  await expect(row('Notes cleanup').getByRole('button', { name: 'Pin: Notes cleanup' })).toHaveAttribute('aria-pressed', 'false');
  // Hovering shows Focus beside the pin, not over it.
  await row('Notes cleanup').hover();
  const [pin, acts] = [await row('Notes cleanup').getByRole('button', { name: 'Pin: Notes cleanup' }).boundingBox(), await row('Notes cleanup').getByRole('button', { name: 'Complete: Notes cleanup' }).boundingBox()];
  expect(acts!.x + acts!.width).toBeLessThanOrEqual(pin!.x + 1);
});

test('loose ends come most urgent first, and Compare is gone', async ({ page }) => {
  const stuck = (id: string, t: string, title: string, a: string): Row => ({ id, user_id: account.id, title, session_id: id.replace('9', '8'), todo_id: t, from_start: at(0, a), from_end: at(0, a.replace(':00', ':45')), to_start: null, to_end: null, trigger: 'calendar', reason: 'An event is on it.', status: 'needs-you', created_at: at(0, '12:00') });
  await setup(page, {
    todos: [todo(A, 'Notes cleanup'), todo(B, 'Homework 9', { due_date: dateOf(1), kind: 'homework', auto_schedule: false })],
    todo_sessions: [ses(SA, A, '14:00', '15:00'), ses(SB, B, '18:00', '19:00')],
    block_moves: [stuck('99999999-9999-4999-8999-999999999991', A, 'Notes cleanup', '14:00'), stuck('99999999-9999-4999-8999-999999999992', B, 'Homework 9', '18:00')],
  });
  await looseEnd(page, page.getByRole('group', { name: 'Loose end' }));
  await expect(page.getByRole('group', { name: 'Loose end' })).toContainText('Homework 9');
  await page.getByRole('button', { name: 'Next loose end' }).click();
  await expect(page.getByRole('group', { name: 'Loose end' })).toContainText('Notes cleanup');
  await page.getByRole('button', { name: 'Plan options' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Edit plan']);
});

test('a study block over a calendar event sits beside it, with how long they overlap', async ({ page }) => {
  const event = { id: 'oh', summary: 'Office hours', start: { dateTime: at(0, '17:45') }, end: { dateTime: at(0, '19:00') }, source: { connectionId: 'c', calendarId: 'k' } };
  await setup(page, { todos: [todo(A, 'Reading 5')], todo_sessions: [ses(SA, A, '17:00', '18:00')] }, [event]);
  const box = page.getByLabel('Overlapping commitments');
  await expect(box.locator('article')).toHaveCount(2);
  await expect(box).toContainText('15 min overlap');
  await expect(box).toContainText('5:45 PM–7:00 PM');
  const [left, right] = await Promise.all([0, 1].map(i => box.locator('article').nth(i).boundingBox()));
  expect(Math.round(left!.y)).toBe(Math.round(right!.y));
  expect(right!.x).toBeGreaterThan(left!.x + left!.width - 2);
  expect(Math.abs(left!.width - right!.width)).toBeLessThan(2);
  // Where there's no room for two, they stack.
  await page.setViewportSize({ width: 375, height: 812 });
  await expect.poll(async () => { const [a, b] = await Promise.all([0, 1].map(i => box.locator('article').nth(i).boundingBox())); return b!.y > a!.y + 10; }).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(box).toContainText('Office hours');
});
