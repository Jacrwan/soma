import { test, expect, type Page } from '@playwright/test';
import { looseEnd } from './looseEnds';

/** Today's plan is read first (2026-12-03: it had 34 buttons): rows, one next block, gaps, one line of loose ends. */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 12, 40);
const dateOf = (n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (time: string) => new Date(`${dateOf(0)}T${time}:00`).toISOString();
const T = (id: string, text: string, extra = {}) => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(0), estimated_minutes: 60, ...extra });
const SES = (id: string, todo: string, a: string, z: string, extra = {}) => ({ id, user_id: account.id, todo_id: todo, date: dateOf(0), start_time: at(a), end_time: at(z), ...extra });

async function setup(page: Page) {
  const tables: Record<string, Record<string, unknown>[]> = {
    subjects: [{ id: 'math', user_id: account.id, name: 'MATH 221', color: '#42a5f5', archived: false }],
    todos: [T('a', 'Reading 4', { status: 'done' }), T('b', 'Reading 5'), T('c', 'Reading 6'), T('d', 'Reading 7')],
    todo_sessions: [SES('sa', 'a', '08:00', '09:00', { done_at: at('09:00') }), SES('sb', 'b', '10:00', '11:00', { pinned: true }), SES('sc', 'c', '13:15', '14:15', { pinned: true }), SES('sd', 'd', '16:00', '16:45', { pinned: true })],
    timer_sessions: [{ id: 'l', user_id: account.id, subject_id: 'math', task_text: 'Reading 5', duration_seconds: 2400, date: dateOf(0), start_time: at('10:00'), end_time: at('10:40') }], active_timer: [], block_moves: [],
  };
  await page.clock.setFixedTime(now);
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    if (!sessionStorage.getItem('folded')) { sessionStorage.setItem('folded', '1'); localStorage.removeItem('soma_plan_earlier'); }
  }, account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    if (req.method() === 'GET') { const rows = tables[table] ?? []; return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows }); }
    if (req.method() === 'POST') { const b = req.postDataJSON(); for (const item of Array.isArray(b) ? b : [b]) { const was = (tables[table] ?? []).find(r => r.id === item.id); tables[table] = [...(tables[table] ?? []).filter(r => r.id !== item.id), { ...was, ...item }]; } }
    const id = url.searchParams.get('id')?.slice(3);
    if (req.method() === 'PATCH' && id) tables[table] = (tables[table] ?? []).map(r => r.id === id ? { ...r, ...req.postDataJSON() } : r);
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.goto('/dashboard');
  await expect(page.getByRole('button', { name: 'Edit: Reading 6' })).toBeVisible();
  return tables;
}

test('at rest the plan shows one Focus, what’s over is one line, and gaps say how long', async ({ page }) => {
  await setup(page);
  const shown = () => page.locator('[data-tour=plan] button').evaluateAll(bs => bs.filter(b => b.offsetParent && !b.matches('[class*=rowBody]') && getComputedStyle(b).opacity !== '0' && getComputedStyle(b.parentElement!).opacity !== '0').map(b => b.getAttribute('aria-label') ?? b.textContent));
  await page.mouse.move(0, 0);
  expect(await shown()).toEqual(['Plan options', 'Earlier today: 1 done, 1 incomplete', 'Start focus: Reading 6', '1 loose end, when you have a minute']);
  await expect(page.locator('article[data-next]')).toContainText('Next');
  await expect(page.locator('article[data-next]')).toContainText('Reading 6');
  await expect(page.getByText('35 min free')).toBeVisible();
  await expect(page.getByText('1h 45m free')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Earlier today/ }).click();
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit: Reading 5' })).toBeVisible();
});

test('an incomplete block is a loose end: "It’s done" checks it off', async ({ page }) => {
  const tables = await setup(page);
  const done = await looseEnd(page, page.getByRole('button', { name: 'It’s done: Reading 5' }));
  await expect(page.getByRole('group', { name: 'Loose end' })).toContainText('You put in 40 of 60 min on Reading 5. Is it done?');
  await done.click();
  await expect.poll(() => tables.todos.find(t => t.id === 'b')!.status === 'done' || !!tables.todo_sessions.find(s => s.id === 'sb')!.done_at).toBe(true);
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
});

test('"Leave it" puts a loose end away for the day and changes nothing; opening a block offers Focus and Mark done', async ({ page }) => {
  const tables = await setup(page);
  await looseEnd(page, page.getByRole('button', { name: 'It’s done: Reading 5' }));
  await page.getByRole('button', { name: 'Leave it' }).click();
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit: Reading 6' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: /loose end/ })).toHaveCount(0);
  expect(tables.todos.find(t => t.id === 'b')!.status).toBe('nothing');
  await page.getByRole('button', { name: 'Edit: Reading 7' }).click();
  await expect(page.getByRole('button', { name: 'Focus now' })).toBeVisible();
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect.poll(() => tables.todos.find(t => t.id === 'd')!.status === 'done' || !!tables.todo_sessions.find(s => s.id === 'sd')!.done_at).toBe(true);
});
