import { test, expect, type Page } from '@playwright/test';

/**
 * This week's workload in the app (Stage 3): the dashboard widget and the
 * Insights section (src/components/Forecast/WorkloadForecast.tsx), both
 * from the shared forecast (src/lib/forecast.ts via src/lib/forecastData.ts).
 * Viewing writes nothing; a change is written only on Apply, after the plan
 * is read again (a changed plan refuses it).
 *
 * Fixed: Monday 2026-12-07, 9 AM Pacific. Study hours 6–8 PM, no breaks.
 */

test.use({ timezoneId: 'America/Los_Angeles' });

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date('2026-12-07T09:00:00-08:00');
type Row = Record<string, unknown>;

async function setup(page: Page, opts: { layout?: unknown; todos?: Row[] } = {}) {
  const state = {
    settings: {
      onboardingCompleted: true, theme: 'light', dashboardBrief: true,
      studyWindow: { start: '18:00', end: '20:00' }, schedule: { usual: 120, longest: 120, breakMinutes: 0 },
      ...(opts.layout ? { dashboardLayout: opts.layout } : {}),
    } as Row,
    writes: [] as string[],
    tables: {
      subjects: [{ id: 'cs', user_id: account.id, name: 'CS 61A', color: '#42a5f5', archived: false }],
      todos: opts.todos ?? [{ id: 'p1', user_id: account.id, text: 'Project', subject_id: 'cs', status: 'nothing', date: '2026-12-01', due_date: '2026-12-08', estimated_minutes: 480, auto_schedule: true }],
      todo_sessions: [], timer_sessions: [], active_timer: [], brain_dump_items: [],
    } as Record<string, Row[]>,
  };
  await page.clock.setFixedTime(now);
  // Other Soma routes (Settings needs connections); the specific ones below win.
  await page.route('**/api/**', route => route.fulfill({ json: { connections: [] } }));
  await page.addInitScript(account => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: account })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (req.method() !== 'GET' && req.method() !== 'HEAD' && !url.pathname.includes('/rpc/')) state.writes.push(`${req.method()} ${table}`);
    if (table === 'settings') {
      if (req.method() === 'GET') return route.fulfill({ json: { data: state.settings } });
      state.settings = (req.postDataJSON() as { data: Row }).data;
      return route.fulfill({ json: null });
    }
    if (req.method() === 'GET') {
      let rows = state.tables[table] ?? [];
      for (const key of ['id', 'todo_id']) { const f = url.searchParams.get(key); if (f?.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === f.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    if (req.method() === 'POST' && state.tables[table]) {
      const body = req.postDataJSON(); for (const r of Array.isArray(body) ? body : [body]) state.tables[table].push(r);
    }
    if (req.method() === 'PATCH' && state.tables[table]) {
      const id = url.searchParams.get('id'); const patch = req.postDataJSON() as Row;
      for (const r of state.tables[table]) if (!id || `eq.${r.id}` === id) Object.assign(r, patch);
    }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}

const section = (page: Page) => page.locator('[data-forecast=full]');

const settingsWrites = (state: { writes: string[] }) => state.writes.filter(w => w.endsWith(' settings')).length;

test('Insights: this week’s workload from the shared forecast: range, open time, what can’t fit, by day and course; viewing writes nothing', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/insights');
  const s = section(page);
  await expect(s).toContainText('Some work may not fit before it’s due.');
  await expect(s).toContainText('Mon, Dec 7 – Sun, Dec 13');
  await expect(s.locator('dl')).toContainText('about 8h');
  await expect(s.locator('dl')).toContainText('14h');
  await expect(s.locator('dl')).toContainText('4h');
  await expect(s).toContainText('Can’t fit, even if quick: 4h short');
  // Stage 5B (approved E4, intended change): charts replace the by-day and by-course tables; exact
  // minutes stay in each chart's accessible name and tooltips.
  const days = s.getByRole('img', { name: /^Open study time and planned work by day/ });
  await expect(days).toHaveAttribute('aria-label', /Tue: \d+h( \d+m)? open, \d+h( \d+m)? planned, 1 due/);
  await expect(s.locator('[title^="Tue:"]')).toContainText('1 due');
  await expect(s.getByRole('listitem', { name: /^CS 61A: likely .*can’t be planned before due$/ })).toContainText('CS 61A');
  await expect(s.getByRole('row')).toHaveCount(0);
  // The summary bar is the dashboard widget's; Insights draws the week by day instead.
  await expect(s.getByRole('img', { name: '4h planned of 14h open, 4h can’t be planned before it’s due' })).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(state.writes).toEqual([]);
});

test('5B E4: overdue work Soma doesn’t plan is one line pointing to Tasks, not part of the charts; nothing is written', async ({ page }) => {
  const state = await setup(page, { todos: [
    { id: 'p1', user_id: account.id, text: 'Project', subject_id: 'cs', status: 'nothing', date: '2026-12-01', due_date: '2026-12-08', estimated_minutes: 480, auto_schedule: true },
    { id: 'o1', user_id: account.id, text: 'Old reading', subject_id: 'cs', status: 'nothing', date: '2026-11-20', due_date: '2026-12-03', estimated_minutes: 60, auto_schedule: false },
  ] });
  await page.goto('/insights');
  const s = section(page);
  await expect(s.getByText('1 overdue item isn’t in this week’s total.')).toBeVisible();
  await expect(s.getByRole('link', { name: 'Review in Tasks' })).toHaveAttribute('href', '/tasks');
  await page.waitForTimeout(500);
  expect(state.writes).toEqual([]);
});

test('Insights: a change is previewed first, written only on Apply, once (a double click doesn’t repeat it), then the forecast updates', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/insights');
  const s = section(page);
  const rec = s.getByRole('listitem').filter({ hasText: 'Study Tuesdays 6 PM–9 PM (now 6 PM–8 PM)' });
  await rec.getByRole('button', { name: 'Preview' }).click();
  await expect(rec).toContainText('Work that can’t be planned before it’s due: 4h → 3h');
  expect(state.writes).toEqual([]);
  await rec.getByRole('button', { name: 'Apply' }).dblclick();
  await expect(s.getByRole('status')).toContainText('Done. Your plan and this forecast are updated.');
  expect(settingsWrites(state)).toBe(1);
  expect((state.settings.schedule as { days: Record<string, unknown>; usual: number }).days['2']).toEqual({ start: '18:00', end: '21:00' });
  expect((state.settings.schedule as { usual: number }).usual).toBe(120);       // the rest of the synced schedule kept
  await expect(s.locator('dl')).toContainText('3h');
  await expect(s).toContainText('Can’t fit, even if quick: 3h short');
});

test('Insights: a plan that changed since the preview refuses the change and shows the new forecast', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/insights');
  const s = section(page);
  const rec = s.getByRole('listitem').filter({ hasText: 'Study Tuesdays 6 PM–9 PM' });
  await rec.getByRole('button', { name: 'Preview' }).click();
  // Meanwhile, on another device: the project got shorter.
  state.tables.todos[0].estimated_minutes = 300;
  await rec.getByRole('button', { name: 'Apply' }).click();
  await expect(s.getByRole('status')).toContainText('Your plan changed since this was worked out.');
  expect(settingsWrites(state)).toBe(0);
  await expect(s).toContainText('Can’t fit, even if quick: 1h 40m short');
});

test('dashboard: the workload widget shows the week and links to the details in Insights', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, { layout: [{ id: 'forecast', size: 'tall', x: 0, y: 0 }, { id: 'focus', size: 'small', x: 1, y: 0 }] });
  await page.goto('/dashboard');
  const w = page.locator('[data-widget=forecast]');
  await expect(w.getByRole('heading', { name: 'This week’s workload' })).toBeVisible();
  await expect(w).toContainText('Some work may not fit before it’s due.');
  await expect(w).toContainText('Project');
  await expect(w.getByRole('link', { name: 'See changes that could help' })).toHaveAttribute('href', '/insights#workload');
});

test('5B: a forecast left open is worked out again when its tab comes back after the 2-minute cache, not before; weekly totals use the shared rounding', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/insights');
  const s = section(page);
  await expect(s.locator('dl')).toContainText('about 8h');
  // Meanwhile, elsewhere: the project got shorter.
  state.tables.todos[0].estimated_minutes = 300;
  // Back within the cache: the cached answer stands (not worked out again).
  await page.clock.setFixedTime(new Date(+now + 60_000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(400);
  await expect(s.locator('dl')).toContainText('about 8h');
  // Back after it: worked out again, from the plan as it is now.
  await page.clock.setFixedTime(new Date(+now + 3 * 60_000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(s.locator('dl')).toContainText('about 5h');
  expect(state.writes).toEqual([]);
});
