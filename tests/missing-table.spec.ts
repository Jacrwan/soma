import { test, expect } from '@playwright/test';

/**
 * Before block_moves_migration.sql runs, block_moves and user_marks answer 404
 * (PGRST205). Soma asked again on every refresh of What changed, dozens of
 * times a minute on somastudy.app (2026-12-04). Now the first "not found"
 * stops it asking until the page reloads, and the plan still works.
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 9, 0);
const today = '2026-10-29';
const MISSING = ['block_moves', 'user_marks'];

test('a table that isn’t there is asked for once, not on every refresh', async ({ page }) => {
  const asked: Record<string, number> = {};
  const tables: Record<string, unknown[]> = {
    subjects: [{ id: 'math', user_id: account.id, name: 'MATH 221', color: '#42a5f5', archived: false }],
    todos: [{ id: 't1', user_id: account.id, text: 'Reading 5', subject_id: 'math', status: 'nothing', date: today, due_date: today, estimated_minutes: 60 }],
    todo_sessions: [], timer_sessions: [], active_timer: [],
  };
  await page.clock.setFixedTime(now);
  await page.addInitScript(account => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: account })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (MISSING.includes(table)) {
      asked[table] = (asked[table] ?? 0) + 1;
      return route.fulfill({ status: 404, json: { code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${table}' in the schema cache` } });
    }
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    if (req.method() === 'GET') return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? (tables[table] ?? [])[0] ?? null : tables[table] ?? [] });
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));

  await page.goto('/dashboard');
  await expect(page.getByText('Reading 5').first()).toBeVisible();
  await expect.poll(() => asked.block_moves ?? 0).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  const settled = { ...asked };

  // What changed and the plan refresh on these; none of them may ask again.
  for (let i = 0; i < 5; i++) await page.evaluate(() => { window.dispatchEvent(new Event('soma_todos_changed')); window.dispatchEvent(new Event('soma_moves_changed')); });
  await page.waitForTimeout(1500);
  expect(asked).toEqual(settled);
  expect(asked.user_marks ?? 0).toBeLessThanOrEqual(1);
});
