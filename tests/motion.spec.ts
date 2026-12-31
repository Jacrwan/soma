import { test, expect, type Page } from '@playwright/test';

/**
 * The few movements Soma uses (2026-12-30). A check draws when work is checked
 * off, and only while that's true: it goes away if the save fails. Placeholders
 * come into focus as the page they stood for. With less motion, things just change.
 */

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 10, 16, 9, 0);   // Mon, Nov 16, 9 AM
const TODAY = '2026-11-16';
const at = (time: string) => new Date(`${TODAY}T${time}:00`).toISOString();
type Row = Record<string, unknown>;
type Opts = { failSaves?: boolean; holdSaves?: boolean; hold?: string; done?: boolean };

/** `holdSaves` and `hold` (a table being read) wait until `release()`. */
async function setup(page: Page, opts: Opts = {}) {
  const tables: Record<string, Row[]> = {
    subjects: [{ id: 'hist', user_id: account.id, name: 'HIST 10', color: '#ab47bc', archived: false }],
    todos: [{ id: 't1', user_id: account.id, text: 'Read chapter 4', subject_id: 'hist', status: opts.done ? 'done' : 'nothing', date: TODAY, estimated_minutes: 60, assignment_id: null, ...(opts.done ? { completed_at: at('08:30') } : {}) }],
    todo_sessions: [{ id: 's1', user_id: account.id, todo_id: 't1', subject_id: 'hist', date: TODAY, start_time: at('10:00'), end_time: at('11:00'), scheduled_minutes: 60, actual_seconds: 0, title_snapshot: 'Read chapter 4' }],
  };
  let open = false; const waiting: (() => void)[] = [];
  const gate = () => open ? Promise.resolve() : new Promise<void>(r => waiting.push(r));
  await page.clock.setFixedTime(now);
  await page.addInitScript(a => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!, method = req.method();
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (method === 'GET') {
      if (opts.hold === table) await gate();
      const rows = tables[table] ?? [];
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    if (table === 'todos' || table === 'todo_sessions') {
      if (opts.holdSaves) await gate();
      if (opts.failSaves) return route.fulfill({ status: 500, json: { message: 'no' } });
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      if (method === 'PATCH') tables[table] = tables[table].map(r => r.id === id ? { ...r, ...(req.postDataJSON() as Row) } : r);
      if (method === 'POST') for (const item of [req.postDataJSON()].flat() as Row[]) tables[table] = [...tables[table].filter(r => r.id !== item.id), { ...tables[table].find(r => r.id === item.id), ...item }];
    }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return { release: () => { open = true; waiting.splice(0).forEach(r => r()); } };
}
const row = (page: Page) => page.locator('article[data-kind=study]', { hasText: 'Read chapter 4' });
const drawn = (page: Page) => row(page).locator('svg[data-on] path').evaluate(el => parseFloat(getComputedStyle(el).strokeDashoffset));
const complete = (page: Page) => page.getByRole('button', { name: 'Complete: Read chapter 4' }).click();

test('checking a block off draws its check at once, before the save comes back', async ({ page }) => {
  const saves = await setup(page, { holdSaves: true });
  await page.goto('/dashboard');
  await complete(page);
  await expect(row(page).getByRole('img', { name: 'Completed' })).toBeVisible();
  await expect.poll(() => drawn(page)).toBe(0);
  // One click is one save: there's nothing left to press.
  await expect(page.getByRole('button', { name: 'Complete: Read chapter 4' })).toHaveCount(0);
  saves.release();
  await expect(page.getByText('Plan saved.')).toBeVisible();
  await expect(row(page).getByRole('img', { name: 'Completed' })).toBeVisible();
});

test('a check that could not be saved goes away again, and says so', async ({ page }) => {
  await setup(page, { failSaves: true });
  await page.goto('/dashboard');
  await complete(page);
  await expect(page.getByRole('button', { name: 'Complete: Read chapter 4' })).toBeVisible();
  await expect(row(page).getByRole('img', { name: 'Completed' })).toHaveCount(0);
  await expect(page.getByLabel('Ask Soma chat').getByRole('status')).not.toBeEmpty();
});

test('a task box that could not be saved is empty again, and says so', async ({ page }) => {
  await setup(page, { failSaves: true });
  await page.goto('/tasks');
  const box = page.getByRole('checkbox', { name: 'Done: Read chapter 4' });
  await box.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(box).not.toBeChecked();
});

test('a task box works from the keyboard and keeps its focus ring', async ({ page }) => {
  await setup(page, { holdSaves: true });
  await page.goto('/tasks');
  const box = page.getByRole('checkbox', { name: 'Done: Read chapter 4' });
  await expect(box).toBeVisible();
  await box.focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  expect(await box.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();
});

for (const less of [false, true]) test(`a page comes into focus from its placeholder${less ? ', plainly with less motion' : ''}, and nothing is left behind`, async ({ page }) => {
  if (less) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const seen: string[] = []; (window as unknown as { seen: string[] }).seen = seen;
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) { seen.push(JSON.stringify(frames)); return real.call(this, frames, options); };
  });
  const reads = await setup(page, { hold: 'todos' });
  await page.goto('/deadlines');
  await expect(page.getByTestId('skeleton')).toBeVisible();
  await page.waitForTimeout(300);   // A placeholder that only blinked isn't revealed from.
  reads.release();
  await expect(page.getByTestId('skeleton')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen.filter(f => f.includes('opacity')).length)).toBeGreaterThan(0);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.join());
  if (less) expect(seen).not.toContain('blur');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main *')].filter(e => e.style.filter || e.style.opacity === '0').length)).toBe(0);
});

test('with less motion, the check is just there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page, { holdSaves: true });
  await page.goto('/dashboard');
  await complete(page);
  await expect(row(page).getByRole('img', { name: 'Completed' })).toBeVisible();
  expect(await row(page).locator('svg[data-on] path').evaluate(el => getComputedStyle(el).transitionDuration)).toMatch(/^0s$|^0\.0+1s$|^1e-05s$/);
  expect(await drawn(page)).toBe(0);
});
