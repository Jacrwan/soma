import { test, expect, type Page } from '@playwright/test';
import { resolvePrefs, schedule, type SchedTask, type ScheduleInput } from '../src/lib/taskScheduler';
import { acceptedReason, calendarReason, landedWords, leftWords, reasonOf, reasonParts, reclaimReason } from '../src/lib/moveReasons';

/**
 * Real reasons (2026-12-02): every scheduler move said "It was missed or no
 * longer fit where it was". Each now says what actually happened to it and
 * why it landed where it did.
 */

const D = 1440;
const t = (day: number, h: number, m = 0) => day * D + h * 60 + m;
const prefs = resolvePrefs({ studyWindow: { start: '08:00', end: '23:00' }, chunks: { min: 30 } });
const run = (p: Partial<ScheduleInput>) => schedule({ tasks: [], busy: [], prefs, now: t(0, 9), days: 14, weekday0: 3, ...p });
const task = (id: string, o: Partial<SchedTask> = {}): SchedTask => ({ id, label: id, rank: 0, total: 60, logged: 0, due: t(5, 23, 59), sittings: [], ...o });
const placed = (r: ReturnType<typeof schedule>, id: string) => r.place.find(p => p.id === id)!;

test('a missed sitting says so, and took the first open time', () => {
  const r = run({ tasks: [task('hw', { due: t(1, 23, 59), sittings: [{ id: 'm', start: t(0, 7), end: t(0, 8) }] })] });
  expect(placed(r, 'm')).toMatchObject({ left: { code: 'missed' }, landed: { code: 'first' } });
});

test('one something landed on names it', () => {
  const r = run({ tasks: [task('hw', { due: t(1, 23, 59), sittings: [{ id: 's', start: t(0, 15), end: t(0, 16) }] })], busy: [{ start: t(0, 15), end: t(0, 17), label: 'Office hours' }] });
  expect(placed(r, 's').left).toEqual({ code: 'blocked', on: ['Office hours'] });
  expect(leftWords(placed(r, 's').left!)).toBe('“Office hours” is on that time now');
});

test('outside study hours, past the deadline, too early, or a chosen start day are told apart', () => {
  const one = (o: Partial<SchedTask>, start: number) => placed(run({ tasks: [task('hw', { ...o, sittings: [{ id: 's', start, end: start + 60 }] })] }), 's')?.left;
  expect(one({ due: t(2, 23, 59) }, t(1, 6))).toEqual({ code: 'hours' });
  expect(one({ due: t(1, 12) }, t(1, 14))).toEqual({ code: 'due' });
  expect(one({ due: t(12, 23, 59) }, t(1, 10))).toEqual({ code: 'early' });
  expect(one({ from: t(3, 0) }, t(1, 10))).toEqual({ code: 'early', chosen: true });
});

test('a swap says who needed the time and whose time it took', () => {
  const busy = [{ start: t(0, 9), end: t(0, 13) }, { start: t(0, 14), end: t(0, 23) }];
  const high = task('Essay', { rank: 1, due: t(1, 23, 59), sittings: [{ id: 'h', start: t(0, 8), end: t(0, 9) }] });
  const low = task('Reading', { rank: 2, due: t(2, 23, 59), sittings: [{ id: 'l', start: t(0, 13), end: t(0, 14) }] });
  const r = run({ now: t(0, 9, 5), busy, tasks: [low, high] });
  expect(placed(r, 'h')).toMatchObject({ left: { code: 'missed' }, landed: { code: 'took', from: 'Reading' } });
  expect(placed(r, 'l').left).toEqual({ code: 'bumped', for: 'Essay' });
});

test('a sitting kept by a more important task is named too', () => {
  const high = task('Essay', { rank: 1, sittings: [{ id: 'h', start: t(3, 15), end: t(3, 16) }] });
  const low = task('Reading', { rank: 2, sittings: [{ id: 'l', start: t(3, 15), end: t(3, 16) }] });
  expect(placed(run({ tasks: [low, high] }), 'l').left).toEqual({ code: 'blocked', on: ['Essay'] });
});

test('sittings added, dropped and shortened carry why', () => {
  expect(run({ tasks: [task('hw', { due: t(1, 23, 59) })] }).place[0].left).toEqual({ code: 'new' });
  const two = run({ tasks: [task('hw', { total: 60, logged: 30, sittings: [{ id: 'a', start: t(3, 10), end: t(3, 11) }, { id: 'b', start: t(4, 10), end: t(4, 11) }] })] });
  expect(two.remove).toEqual([{ taskId: 'hw', id: 'b', left: { code: 'done' } }]);
  expect(placed(two, 'a')).toMatchObject({ start: t(3, 10), left: { code: 'less' }, landed: { code: 'shorter' } });
});

test('words: two facts, one string, and old one-line reasons still read', () => {
  expect(reasonParts(reasonOf('You hadn’t started it', landedWords({ code: 'first' }, 'Wed 11:59 PM')))).toEqual({ left: 'You hadn’t started it', landed: 'First open time, before it’s due Wed 11:59 PM' });
  expect(reasonParts('You changed your study hours')).toEqual({ left: 'You changed your study hours' });
  expect(calendarReason(['gym', 'Office hours'], 'Open time on Thu')).toBe('“gym” and “Office hours” landed on it\nOpen time on Thu');
  const long = 'x'.repeat(200);
  expect(reasonOf(leftWords({ code: 'blocked', on: [long, `${long}y`] }), landedWords({ code: 'took', from: long }, 'Wed 11:59 PM')).length).toBeLessThanOrEqual(300);
});

test('today’s reclaim tells the missed block from the one that made room and the one that kept its order', () => {
  const ctx = { nowMin: 900, grace: 15, missedTitles: ['Lab 11'], traded: ['c'] };
  expect(reclaimReason({ id: 'a', endMin: 800, fromTime: true }, ctx)).toBe('You hadn’t started it\nNext open time today');
  expect(reclaimReason({ id: 'b', endMin: 1000, fromTime: true }, ctx)).toBe('Made room for “Lab 11”\nNext open time today');
  expect(reclaimReason({ id: 'c', endMin: 1000, fromTime: true }, ctx)).toContain('its series');
});

test('accepted moves say what they were for', () => {
  expect(acceptedReason({ id: 'change:1', note: 'Moves from 1 PM to make room for "Essay 2"' })).toEqual({ trigger: 'chat', reason: 'Made room for “Essay 2”\nYou accepted it' });
  expect(acceptedReason({ id: 'change:1', note: 'First open time, before it\'s due Wed · Moves from 1 PM' }).reason).toBe('You accepted this move from Soma\nFirst open time, before it\'s due Wed');
  expect(acceptedReason({ id: 'catchup:1', note: 'Catch-up', fromDay: 'Tuesday' })).toEqual({ trigger: 'catch-up', reason: 'It didn’t happen Tuesday\nYou accepted the Catch-Up plan' });
});

// ── On the dashboard ──────────────────────────────────────────────────────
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
    const id = url.searchParams.get('id')?.slice(3);
    if (req.method() === 'PATCH' && id) state.tables[table] = (state.tables[table] ?? []).map(r => r.id === id ? { ...r, ...req.postDataJSON() } : r);
    if (req.method() === 'DELETE' && id) state.tables[table] = (state.tables[table] ?? []).filter(r => r.id !== id);
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}


test('the scheduler saves the real cause and which block, so it shows in What changed', async ({ page }) => {
  const todo = (id: string, text: string, due: string) => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(0), due_date: due, estimated_minutes: 60, auto_schedule: true, rank: 1 });
  const A = '22222222-2222-4222-8222-222222222222', B = '33333333-3333-4333-8333-333333333333', S = '44444444-4444-4444-8444-444444444444';
  const state = await setup(page, {
    todos: [todo(A, 'Lab 11', dateOf(1)), todo(B, 'New homework', dateOf(1))],
    todo_sessions: [{ id: S, user_id: account.id, todo_id: A, date: dateOf(0), start_time: at(0, '07:00'), end_time: at(0, '08:00') }],
  });
  await page.goto('/dashboard');
  await expect.poll(() => (state.tables.block_moves ?? []).map(m => m.title).sort()).toEqual(['Lab 11', 'New homework']);
  const lab = state.tables.block_moves.find(m => m.title === 'Lab 11')!;
  expect(lab).toMatchObject({ session_id: S, todo_id: A, from_start: at(0, '07:00'), from_end: at(0, '08:00'), status: 'moved' });
  expect(String(lab.reason)).toMatch(/^You hadn’t started it\nFirst open time, before it’s due /);
  const added = state.tables.block_moves.find(m => m.title === 'New homework')!;
  expect(added).toMatchObject({ from_start: null });
  expect(String(added.reason)).toMatch(/^It needed time before it’s due\n/);
  const box = page.getByRole('region', { name: 'What changed' });
  await box.getByRole('button', { name: 'See what changed' }).click();
  await expect(box).toContainText('You hadn’t started it. First open time, before it’s due');
  await expect(box).toContainText('2 changes in the last 2 days');
  await expect(box).not.toContainText('no longer fit');
  await expect(box.getByRole('listitem').filter({ hasText: 'New homework' })).toContainText('Added');
});

test('Undo works on a sitting the scheduler moved', async ({ page }) => {
  const A = '22222222-2222-4222-8222-222222222222', S = '44444444-4444-4444-8444-444444444444';
  // Office hours sit on it, so it has to move.
  const state = await setup(page, {
    todos: [{ id: A, user_id: account.id, text: 'Lab 11', subject_id: 'math', status: 'nothing', date: dateOf(0), due_date: dateOf(1), estimated_minutes: 60, auto_schedule: true, rank: 1 }],
    todo_sessions: [{ id: S, user_id: account.id, todo_id: A, date: dateOf(0), start_time: at(0, '15:00'), end_time: at(0, '16:00') }],
  });
  const events = [{ id: 'oh', summary: 'Office hours', start: { dateTime: at(0, '15:00') }, end: { dateTime: at(0, '16:00') }, source: { connectionId: 'c', calendarId: 'k' } }];
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events, incomplete: false } }));
  await page.goto('/dashboard');
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === S)!.start_time).not.toBe(at(0, '15:00'));
  const box = page.getByRole('region', { name: 'What changed' });
  await box.getByRole('button', { name: 'See what changed' }).click();
  await expect(box).toContainText('“Office hours” is on that time now');
  await box.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === S)).toMatchObject({ start_time: at(0, '15:00'), pinned: true });
});
