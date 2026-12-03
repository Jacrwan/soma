import { test, expect, type Page } from '@playwright/test';
import { looseEnd } from './looseEnds';
import { carries, dueWords, progressWords } from '../src/lib/dueOnBlock';

/**
 * Due on the block (2026-12-02): the same assignment showed as a Due card and
 * as a block. A block working toward it carries the deadline, and finishing
 * the assignment is in the block's editor.
 */

const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
test('the words: the clock on its own day, the weekday within a week, the date beyond', () => {
  const now = new Date(2026, 11, 2, 9), d = (day: number, h = 23, m = 59) => new Date(2026, 11, day, h, m).toISOString(), on = (day: number) => new Date(2026, 11, day);
  expect(dueWords(d(2), on(2), now, clock)).toBe('Due 11:59 PM');
  expect(dueWords(d(3), on(2), now, clock)).toBe('Due Thu 11:59 PM');
  expect(dueWords(d(14), on(2), now, clock)).toBe('Due Dec 14');
  expect(dueWords(d(2, 8, 0), on(2), now, clock)).toBe('Was due 8:00 AM');
  expect(progressWords({ total: 3, done: 1, minutes: 75 })).toBe('1 of 3 sittings done · 1h 15m logged');
  expect(progressWords({ total: 0, done: 0, minutes: 0 })).toBe('');
});

test('only a block with work left in it carries the deadline', () => {
  const b = { state: 'Planned', time: '10:00–11:00', day: 0 };
  expect(carries(b, 600)).toBe(true);
  expect(carries(b, 660)).toBe(false);                                   // over, unstarted: the deadline needs its own row
  expect(carries({ ...b, time: '23:30–00:30' }, 1430)).toBe(true);
  expect(carries({ ...b, time: '' }, 900)).toBe(true);
  expect(carries({ ...b, state: 'Completed' }, 0)).toBe(false);
  expect(carries({ ...b, state: 'Proposal' }, 0)).toBe(false);
  expect(carries({ ...b, external: true }, 0)).toBe(false);
});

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
const row = (page: Page, text: string) => page.locator('article[data-kind="due"]').filter({ hasText: text });

test('a block carries the deadline, so it shows once; Finish assignment is in its editor', async ({ page }) => {
  const state = await setup(page, { todos: [T(A, 'Essay 2', { due_date: dateOf(0), kind: 'homework', auto_schedule: true, date: dateOf(-2) })], todo_sessions: [SES(S, A, 0, '17:00', '18:00')] });
  await page.goto('/dashboard');
  const block = page.getByRole('button', { name: 'Edit: Essay 2' });
  await expect(block).toContainText('Due 11:59 PM');
  await expect(row(page, 'Essay 2')).toHaveCount(0);
  await block.click();
  const due = page.getByRole('group', { name: 'Assignment: Essay 2' });
  await expect(due).toContainText('Sitting planned');
  await expect(due.getByRole('button', { name: 'Details' })).toBeVisible();
  await due.getByRole('button', { name: 'Finish assignment' }).click();
  await expect.poll(() => state.tables.todos.find(t => t.id === A)!.status).toBe('done');
  // Under Earlier, with its undo.
  await expect(page.getByRole('button', { name: 'Earlier today: 1 done' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Daily brief' })).toContainText('Everything due today is done.');
  await page.getByRole('button', { name: 'Undo done: Essay 2' }).click();
  await expect.poll(() => state.tables.todos.find(t => t.id === A)!.status).toBe('nothing');
});

test('with its only block over or checked off, or on another day, the deadline is a loose end or keeps a row', async ({ page }) => {
  const B = `5${A.slice(1)}`, S2 = `6${S.slice(1)}`, C = `7${A.slice(1)}`, S3 = `8${S.slice(1)}`;
  await setup(page, {
    todos: [T(A, 'Essay 2', { due_date: dateOf(0), kind: 'homework', auto_schedule: true }), T(B, 'Lab 11', { due_date: dateOf(1), kind: 'lab', auto_schedule: true }), T(C, 'Reading 5')],
    todo_sessions: [{ ...SES(S, A, 0, '07:00', '08:00'), done_at: at(0, '08:00') }, SES(S2, B, 0, '19:00', '20:00'), SES(S3, C, 0, '21:00', '22:00')],
  });
  await page.goto('/dashboard');
  await looseEnd(page, page.getByRole('button', { name: 'Details: Essay 2' }));
  await expect(page.getByRole('group', { name: 'Loose end' })).toContainText('Essay 2 is due at 11:59 PM. Sitting done. No more time is set for it.');
  // A block today for work due tomorrow says so; one with no deadline says nothing.
  await expect(page.getByRole('button', { name: 'Edit: Lab 11' })).toContainText('Due Fri 11:59 PM');
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).not.toContainText('Due');
  await page.getByRole('button', { name: 'Edit: Reading 5' }).click();
  await expect(page.getByRole('button', { name: 'Finish assignment' })).toHaveCount(0);
  await page.getByLabel('Next seven days').getByRole('button').nth(1).click();
  await expect(row(page, 'Lab 11')).toBeVisible();
});

test('work due today with no time set counts as due in the header', async ({ page }) => {
  await setup(page, { todos: [T(A, 'Problem set', { due_date: dateOf(0) })] });
  await page.goto('/dashboard');
  await expect(page.getByRole('region', { name: 'Daily brief' }).getByRole('group', { name: 'Due today' })).toContainText('Problem set');
});

test('finishing work filed on its own due day still reads as done, not as nothing due', async ({ page }) => {
  await setup(page, { todos: [T(A, 'Essay 2', { due_date: dateOf(0), status: 'done', kind: 'homework' })] });
  await page.goto('/dashboard');
  await expect(page.getByRole('region', { name: 'Daily brief' })).toContainText('Everything due today is done.');
});

test('the Daily brief says what was missed, what’s due and what’s coming', async ({ page }) => {
  const B = `5${A.slice(1)}`, C = `6${A.slice(1)}`, E = `7${A.slice(1)}`, F = `9${A.slice(1)}`;
  await setup(page, { todos: [
    T(A, 'Lab 12', { due_date: dateOf(1), kind: 'lab', auto_schedule: true }), T(B, 'Essay 2', { due_date: dateOf(0), kind: 'homework', auto_schedule: true }),
    T(C, 'Problem set 4', { due_date: dateOf(-2), kind: 'homework', date: dateOf(-4) }), T(E, 'Read chapter 9', { date: dateOf(-1) }), T(F, 'Old reading', { due_date: dateOf(-20), date: dateOf(-30) }),
  ], todo_sessions: [SES(S, A, 0, '17:00', '18:00')] });
  await page.goto('/dashboard');
  const part = (name: string) => page.getByRole('region', { name: 'Daily brief' }).getByRole('group', { name });
  await expect(part('Missed')).toContainText('Problem set 4');
  await expect(part('Missed')).toContainText('was due Tue');
  await expect(part('Missed').getByRole('listitem').filter({ hasText: 'Read chapter 9' })).toContainText('planned yesterday');
  await expect(part('Missed')).not.toContainText('Old reading');
  await expect(part('Due today').getByRole('listitem').filter({ hasText: 'Essay 2' })).toContainText('11:59 PM');
  await expect(part('Coming up').getByRole('listitem').filter({ hasText: 'Lab 12' })).toContainText('Fri 11:59 PM');
  // A part with nothing in it isn't shown.
  await expect(part('New from your classes')).toHaveCount(0);
  // One left edge: labels and dots; titles all start on one line too.
  const brief = page.getByRole('region', { name: 'Daily brief' });
  const lefts = (sel: string) => brief.locator(sel).evaluateAll(els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().left)))]);
  expect(await lefts('h3, li i')).toHaveLength(1);
  expect(await lefts('li span, li small')).toHaveLength(1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}brief.png` });
});

// 2026-12-02: hovering highlighted only the text. The whole card pops up, like the Mac dock.
test('hovering a block lifts the whole row, without highlighting its text or scrolling the plan', async ({ page }) => {
  const B = `5${A.slice(1)}`, S2 = `6${S.slice(1)}`;
  await page.setViewportSize({ width: 1440, height: 1200 });
  await setup(page, {
    todos: [T(A, 'Reading 5'), T(B, 'Quiz 8', { due_date: dateOf(0), kind: 'quiz', auto_schedule: true })],
    todo_sessions: [SES(S, A, 0, '17:00', '18:00'), { ...SES(S2, B, 0, '07:00', '08:00'), done_at: at(0, '08:00') }],
  });
  await page.goto('/dashboard');
  const scale = (loc: ReturnType<typeof row>) => loc.evaluate(e => new DOMMatrix(getComputedStyle(e).transform).a);
  const plan = page.locator('[data-widget=plan] [class*=planCard]');
  const clear = /rgba\(0, 0, 0, 0\)|transparent/;
  for (const card of [page.locator('article[data-kind="study"]').filter({ hasText: 'Reading 5' })]) {
    expect(await scale(card)).toBe(1);
    await card.getByRole('button').first().hover();
    await expect.poll(() => scale(card)).toBeCloseTo(1.02, 3);
    expect(await card.locator('button[class*=rowBody]').evaluate(e => getComputedStyle(e).backgroundColor)).toMatch(clear);
    expect(await plan.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    if (process.env.SHOT) await plan.screenshot({ path: `${process.env.SHOT}${await card.getAttribute('data-kind')}.png` });
  }
  await page.mouse.move(0, 0);
  await expect.poll(() => scale(page.locator('article[data-kind="study"]').filter({ hasText: 'Reading 5' }))).toBe(1);
  // Reduced motion: no movement.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('article[data-kind="study"]').filter({ hasText: 'Reading 5' }).getByRole('button').first().hover();
  expect(await scale(page.locator('article[data-kind="study"]').filter({ hasText: 'Reading 5' }))).toBe(1);
  // Nor while the plan is being edited.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'Plan options' }).click(); await page.getByRole('menuitem', { name: 'Edit plan' }).click();
  await page.getByRole('button', { name: 'Edit: Reading 5' }).hover();
  await page.waitForTimeout(300);
  expect(await scale(page.locator('article[data-kind="study"]').filter({ hasText: 'Reading 5' }))).toBe(1);
});
