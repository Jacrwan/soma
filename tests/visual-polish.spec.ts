import { test, expect, type Page } from '@playwright/test';

/**
 * Small visual fixes (2026-12-04): nothing cut at a container's edge, and
 * dropdowns draw their own arrow instead of the browser's (flush right and,
 * on a Mac, slanted).
 */

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 10, 16, 9, 0);                      // Mon, Nov 16, 9 AM
const dateOf = (o: number) => { const d = new Date(now); d.setDate(d.getDate() + o); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (o: number, t: string) => new Date(`${dateOf(o)}T${t}:00`).toISOString();

async function setup(page: Page, settings: Record<string, unknown> = {}) {
  const tables: Record<string, Record<string, unknown>[]> = {
    subjects: [{ id: 'hist', user_id: account.id, name: 'HIST 10', color: '#ab47bc', archived: false }],
    todos: [{ id: 'a', user_id: account.id, text: 'Essay draft', subject_id: 'hist', status: 'nothing', date: dateOf(0), due_date: dateOf(5), estimated_minutes: 120, auto_schedule: true, assignment_id: null }],
    todo_sessions: [{ id: 's1', user_id: account.id, todo_id: 'a', date: dateOf(0), start_time: at(0, '15:00'), end_time: at(0, '16:00') }],
    timer_sessions: [], active_timer: [], brain_dump_items: [],
  };
  await page.clock.setFixedTime(now);
  await page.addInitScript(account => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: account })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', dashboardBrief: true, ...settings } } });
    if (req.method() === 'GET') {
      let rows = tables[table] ?? [];
      for (const key of ['id', 'todo_id', 'date']) { const f = url.searchParams.get(key); if (f?.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === f.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
}

test.describe('the week', () => {
test.use({ storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5179', localStorage: [{ name: 'soma_updates_off', value: '1' }] }] } });
test('Next 7 days as a list: today’s box isn’t cut at the list’s left edge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, { dashboardLayout: [{ id: 'plan', size: 'xl' }, { id: 'calendar', size: 'large' }] });
  await page.goto('/dashboard');
  const today = page.locator('[data-widget=calendar]').getByRole('button', { name: /^Today|^Monday/ }).first();
  await expect(today).toBeVisible();
  const { box, clip } = await today.evaluate(el => {
    const list = el.closest('[class*=weekDays]') as HTMLElement;
    return { box: el.getBoundingClientRect().left, clip: list.getBoundingClientRect().left + list.clientLeft };
  });
  expect(box).toBeGreaterThanOrEqual(clip);
});
});

test('Task details: every dropdown draws its own arrow, inset from the edge', async ({ page }) => {
  await setup(page);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Details: Essay draft' }).click();
  const dialog = page.getByRole('dialog', { name: 'Task details' });
  await dialog.getByRole('button', { name: 'Advanced' }).click();
  for (const select of await dialog.locator('select').all()) {
    const s = await select.evaluate(el => { const c = getComputedStyle(el); return { appearance: c.appearance, image: c.backgroundImage, pad: parseFloat(c.paddingRight) }; });
    expect(s.appearance).toBe('none');
    expect(s.image).toContain('svg');
    expect(s.pad).toBeGreaterThanOrEqual(24);
  }
  expect(await dialog.locator('select').count()).toBeGreaterThanOrEqual(2);
});

test.describe('the block panel', () => {
test.use({ storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5179', localStorage: [{ name: 'soma_updates_off', value: '1' }] }] } });
test('the chat button steps aside while the block panel is open, so it never sits over Save', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, { dashboardLayout: [{ id: 'plan', size: 'xl' }, { id: 'calendar', size: 'full' }] });
  await page.goto('/dashboard');
  const chat = page.getByRole('button', { name: /^Message/ });
  await expect(chat).toBeVisible();
  await page.locator('[data-widget=calendar]').getByRole('button', { name: /^Edit: Essay draft/ }).click();
  await expect(page.getByRole('region', { name: 'Block editor' })).toBeVisible();
  await expect(chat).toBeHidden();
  await page.getByRole('button', { name: 'Close block editor' }).click();
  await expect(chat).toBeVisible();
});
});
