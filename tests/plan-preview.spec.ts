import { test, expect, type Page } from '@playwright/test';
import { canUndo, changeSentences, changesToday, dueSentence, noteOf, oldSpots, shortenTo, summaryLine } from '../src/lib/planPreview';
import type { MoveEntry } from '../src/lib/moveLog';

/**
 * The preview in today's plan (2026-12-02; owner approved the mockup): the
 * plan's header says what's due and what moved and why. No morning brief, no
 * From yesterday card, one place for changes, at most one decision.
 */

// ── The sentences ─────────────────────────────────────────────────────────
const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const N = new Date(2026, 11, 2, 9, 0);
const iso = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).toISOString();
const move = (id: string, o: Partial<MoveEntry> = {}): MoveEntry => ({ id, at: iso(2, 8), title: id, sessionId: `s-${id}`, from: { start: iso(2, 13), end: iso(2, 14) }, to: { start: iso(2, 17, 35), end: iso(2, 18, 35) }, trigger: 'scheduler', reason: 'You hadn’t started it\nFirst open time', status: 'moved', ...o });

test('what is due, in one sentence', () => {
  const due = (title: string, h: number) => ({ title, dueAt: iso(2, h) });
  expect(dueSentence([due('Essay 2', 22), due('Lab 11', 23)], [], N, clock)).toBe('Essay 2 is due at 10:00 PM and Lab 11 at 11:00 PM.');
  expect(dueSentence([due('Quiz 8', 8), due('Lab 11', 23)], [], N, clock)).toBe('Quiz 8 was due at 8:00 AM. Lab 11 is due at 11:00 PM.');
  expect(dueSentence([10, 11, 12, 13].map(h => due(`W${h}`, h)), [], N, clock)).toBe('4 things are due today, starting with W10 at 10:00 AM.');
  expect(dueSentence([], [due('Lab 12', 23)], N, clock)).toBe('Nothing due today. Lab 12 is due tomorrow.');
  expect(dueSentence([], [], N, clock)).toBe('Nothing due today.');
  expect(dueSentence([], [], N, clock, 3)).toBe('Everything due today is done.');
  expect(summaryLine(0, 0, 3)).toBe('All due work done');
  expect(summaryLine(2, 1)).toBe('2 due · 1 change');
});

test('changes are grouped by cause and still name the blocks', () => {
  const office = { reason: '“Office hours” is on that time now\nOpen time on Wed' };
  expect(changeSentences([move('Lab 11')], N, clock)).toEqual(['Lab 11 moved to 5:35 PM: you hadn’t started it.']);
  expect(changeSentences([move('Essay 2', office), move('Physics reading', office), move('Lab 11')], N, clock)).toEqual(['Essay 2 and Physics reading moved: “Office hours” is on that time now.', 'Lab 11 moved to 5:35 PM: you hadn’t started it.']);
  expect(changeSentences([move('Lab 11', { to: { start: iso(4, 10), end: iso(4, 11) } })], N, clock)).toEqual(['Lab 11 moved to Fri 10:00 AM: you hadn’t started it.']);
  expect(changeSentences([move('New', { from: null }), move('Gone', { to: null, reason: 'You handed it in, so this time is free' }), move('Lab 11')], N, clock)).toEqual(['Lab 11 moved to 5:35 PM: you hadn’t started it.', 'Added time for New.', '1 more change.']);
});

test('only what Soma did by itself today counts, each block once, as it stands now', () => {
  const list = [move('a', { at: iso(2, 7) }), { ...move('a2', { at: iso(2, 8) }), sessionId: 's-a' }, move('chat', { trigger: 'chat' }), move('old', { at: iso(1, 20) }), move('undone', { status: 'undone' }), move('stuck', { status: 'needs-you', to: null })];
  expect(changesToday(list, N).map(e => e.id)).toEqual(['a2']);
  expect(noteOf(move('a'), N, clock)).toBe('Moved from 1:00 PM · you hadn’t started it');
  expect(oldSpots([move('a'), move('b', { from: { start: iso(3, 9), end: iso(3, 10) } })], N)).toEqual([{ id: 'a', title: 'a', start: 780 }]);
});

test('undo is offered while the old time is ahead, and all day for today’s reclaim', () => {
  const past = { from: { start: iso(2, 7), end: iso(2, 8) } };
  expect(canUndo(move('a'), N)).toBe(true);
  expect(canUndo(move('a', past), N)).toBe(false);
  expect(canUndo(move('a', { ...past, trigger: 'reclaim' }), N)).toBe(true);
  expect(canUndo(move('a', { from: null }), N)).toBe(false);
  expect(canUndo(move('a', { to: null }), N)).toBe(false);
});

test('shortening keeps the part no event covers, if it is worth keeping', () => {
  expect(shortenTo(1140, 1230, [[1185, 1260]], 30)).toEqual([1140, 1185]);
  expect(shortenTo(1140, 1230, [[1100, 1170]], 30)).toEqual([1170, 1230]);
  expect(shortenTo(1140, 1230, [[1150, 1230]], 30)).toBeNull();
  expect(shortenTo(1140, 1230, [], 30)).toBeNull();
});

// ── On the dashboard ──────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 9, 0);                       // Thu, Oct 29, 9 AM
const dateOf = (offset: number) => { const d = new Date(now); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (offset: number, time: string) => new Date(`${dateOf(offset)}T${time}:00`).toISOString();

async function setup(page: Page, tables: Record<string, Record<string, unknown>[]>, events: unknown[] = []) {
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
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events, incomplete: false } }));
  return state;
}



const A = '22222222-2222-4222-8222-222222222222', S = '44444444-4444-4444-8444-444444444444';
const T = (id: string, text: string, extra: Record<string, unknown> = {}) => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(0), estimated_minutes: 60, ...extra });
const SES = (id: string, todo: string, offset: number, a: string, z: string) => ({ id, user_id: account.id, todo_id: todo, date: dateOf(offset), start_time: at(offset, a), end_time: at(offset, z) });
const logged = (id: string, o: Record<string, unknown>) => ({ id, user_id: account.id, title: 'Reading 5', session_id: S, todo_id: A, from_start: at(0, '13:00'), from_end: at(0, '14:00'), to_start: at(0, '17:00'), to_end: at(0, '18:00'), trigger: 'reclaim', reason: 'You hadn’t started it\nNext open time today', status: 'moved', created_at: at(0, '08:00'), ...o });
const preview = (page: Page) => page.getByRole('region', { name: 'Today at a glance' });

test('the plan’s header is the preview: full on the first look, one line after, no cards above the plan', async ({ page }) => {
  await setup(page, { todos: [T(A, 'Reading 5'), T('hw', 'Homework 6', { due_date: dateOf(0), kind: 'homework' })], todo_sessions: [SES(S, A, 0, '17:00', '18:00')], block_moves: [logged('m1', {})] });
  await page.goto('/dashboard');
  await expect(preview(page)).toContainText('Homework 6 is due at 11:59 PM.');
  await expect(preview(page)).toContainText('Reading 5 moved to 5:00 PM: you hadn’t started it.');
  await expect(page.getByRole('region', { name: /Here’s your day/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'From yesterday' })).toHaveCount(0);
  await expect(page.getByText(/blocks? needs? you/)).toHaveCount(0);
  await page.reload();
  await expect(preview(page)).toContainText(/1 due · \d changes?/);
  await expect(preview(page)).not.toContainText('is due at');
});

test('See why opens the reasons in place, with the old spot on the timeline; the block carries a note', async ({ page }) => {
  const state = await setup(page, { todos: [T(A, 'Reading 5')], todo_sessions: [SES(S, A, 0, '17:00', '18:00')], block_moves: [logged('m1', {})] });
  await page.goto('/dashboard');
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).toContainText('Moved from 1:00 PM · you hadn’t started it');
  await expect(page.getByText('Reading 5 was here')).toHaveCount(0);
  await preview(page).getByRole('button', { name: 'See why' }).click();
  const list = page.getByRole('region', { name: 'What changed' });
  await expect(list).toContainText('You hadn’t started it. Next open time today.');
  await expect(page.getByText('Reading 5 was here')).toBeVisible();
  await list.getByRole('button', { name: 'Undo: Reading 5' }).click();
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === S)!.start_time).toBe(at(0, '13:00'));
  await expect(list).toContainText('Undone');
});

test('three or more changes: the notes come off the blocks, the header still names them', async ({ page }) => {
  const ids = ['1', '2', '3'].map(n => ({ t: `${n}${A.slice(1)}`, s: `${n}${S.slice(1)}`, h: 14 + Number(n) }));
  await setup(page, { todos: ids.map((x, i) => T(x.t, `Reading ${i + 5}`)), todo_sessions: ids.map(x => SES(x.s, x.t, 0, `${x.h}:00`, `${x.h}:45`)), block_moves: ids.map((x, i) => logged(`m${i}`, { title: `Reading ${i + 5}`, session_id: x.s, todo_id: x.t, from_start: at(0, `${x.h + 4}:00`), from_end: at(0, `${x.h + 4}:45`), to_start: at(0, `${x.h}:00`), to_end: at(0, `${x.h}:45`) })) });
  await page.goto('/dashboard');
  await expect(preview(page)).toContainText('Reading 5, Reading 6 and Reading 7 moved: you hadn’t started it.');
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).not.toContainText('Moved from');
});

test('a stuck block asks once, on the block, with a real choice', async ({ page }) => {
  const events = [{ id: 'oh', summary: 'Office hours', start: { dateTime: at(0, '17:45') }, end: { dateTime: at(0, '19:00') }, source: { connectionId: 'c', calendarId: 'k' } }];
  const B = `5${A.slice(1)}`, S2 = `6${S.slice(1)}`;
  const stuck = (id: string, s: string, t: string, title: string) => logged(id, { session_id: s, todo_id: t, title, to_start: null, to_end: null, from_start: at(0, '17:00'), from_end: at(0, '18:00'), status: 'needs-you', trigger: 'calendar', reason: 'A calendar event is on it now, and there’s no open time for all of it before it’s due. Move it yourself, shorten it, or skip the event.' });
  const state = await setup(page, { todos: [T(A, 'Reading 5'), T(B, 'Reading 6')], todo_sessions: [SES(S, A, 0, '17:00', '18:00'), SES(S2, B, 0, '20:00', '21:00')], block_moves: [stuck('n1', S, A, 'Reading 5'), { ...stuck('n2', S2, B, 'Reading 6'), from_start: at(0, '20:00'), from_end: at(0, '21:00') }] }, events);
  await page.goto('/dashboard');
  await expect(page.getByRole('button', { name: 'Keep', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Shorten to 45 min' }).click();
  await expect.poll(() => state.tables.todo_sessions.find(s => s.id === S)!.end_time).toBe(at(0, '17:45'));
  expect(state.tables.block_moves.find(m => m.id === 'n1')!.status).toBe('undone');
  // Then the next one, which nothing overlaps: no length to offer.
  await expect(page.getByRole('button', { name: 'Change time' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Keep', exact: true })).toHaveCount(0);
  expect(state.tables.todo_sessions.find(s => s.id === S2)!.start_time).toBe(at(0, '20:00'));
});

test('a quiet day is one sentence', async ({ page }) => {
  await setup(page, { todos: [T(A, 'Reading 5')], todo_sessions: [SES(S, A, 0, '17:00', '18:00')] });
  await page.goto('/dashboard');
  await expect(preview(page)).toHaveText('Nothing due today. Reading 5 is at 5:00 PM.');
});

test('"Add" never offers a time the scheduler just filled', async ({ page }) => {
  await setup(page, {
    todos: [T('e', 'Essay 2', { due_date: dateOf(0), kind: 'homework', auto_schedule: true }), T('y', 'HW 4', { date: dateOf(-1) })],
    todo_sessions: [SES('sy', 'y', -1, '13:00', '14:00')],
    timer_sessions: [{ id: 'l', user_id: account.id, subject_id: 'math', task_text: 'HW 4', duration_seconds: 2400, date: dateOf(-1), start_time: at(-1, '13:00'), end_time: at(-1, '13:40') }],
  });
  await page.goto('/dashboard');
  const add = page.getByRole('button', { name: 'Add 20 min for HW 4' });
  await expect(page.getByRole('button', { name: 'Edit: Essay 2' })).toContainText('Essay 2');
  await expect(add).not.toHaveText(/9:00 AM/);
  await expect(add).toHaveText(/at 10:/);
});

test('work that doesn’t fit before it’s due is said on the plan, every visit', async ({ page }) => {
  await setup(page, { todos: [T('e', 'Essay 2', { due_date: dateOf(0), estimated_minutes: 1200, auto_schedule: true })] });
  await page.goto('/dashboard');
  await expect(preview(page)).toContainText('Essay 2 doesn’t fit before it’s due.');
  await page.reload();
  await expect(preview(page)).toContainText('Essay 2 doesn’t fit before it’s due.');
});
