import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * Triggers that go through the reschedule queue in the real app
 * (src/lib/reschedule.ts, 2026-11-30).
 */

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const offset = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return key(d); };
const at = (n: number, time: string) => new Date(`${offset(n)}T${time}:00`).toISOString();
type Row = Record<string, unknown>;
const cs = { id: 'cs', user_id: account.id, name: 'CS 61A', color: '#26c6da', archived: false };

/** A small Supabase stand-in, shared by every page of the context (so two tabs see one database). */
async function mock(context: BrowserContext, tables: Record<string, Row[]>, opts: { settings?: Row; slowSessions?: number; api?: (body: Row) => Row } = {}) {
  const state = { tables: { subjects: [cs], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [], brain_dump_items: [], ...tables } as Record<string, Row[]>, settings: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', ...(opts.settings ?? {}) } as Row, sessionInserts: 0 };
  await context.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, account);
  await context.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') {
      if (req.method() === 'POST') state.settings = (req.postDataJSON() as { data: Row }).data;
      return route.fulfill({ json: { data: state.settings } });
    }
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    if (req.method() === 'DELETE') { state.tables[table] = (state.tables[table] ?? []).filter(r => String(r.id) !== id); return route.fulfill({ json: [{ id }] }); }
    if (req.method() === 'PATCH') {
      const patch = req.postDataJSON() as Row;
      state.tables[table] = (state.tables[table] ?? []).map(r => String(r.id) === id ? { ...r, ...patch } : r);
      return route.fulfill({ json: null });
    }
    if (req.method() === 'GET') {
      let rows = state.tables[table] ?? [];
      for (const k of ['id', 'todo_id', 'date']) { const f = url.searchParams.get(k); if (f?.startsWith('eq.')) rows = rows.filter(r => String(r[k]) === f.slice(3)); }
      // Reading sittings takes a while, and answers with what was there when
      // it started: two tabs that don't wait for each other both read "none".
      if (table === 'todo_sessions' && opts.slowSessions) await new Promise(r => setTimeout(r, opts.slowSessions));
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON(); const items = (Array.isArray(body) ? body : [body]) as Row[];
      if (table === 'todo_sessions') state.sessionInserts += items.length;
      for (const item of items) state.tables[table] = [...(state.tables[table] ?? []).filter(r => r.id !== item.id), item];
    }
    return route.fulfill({ json: null });
  });
  await context.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await context.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  if (opts.api) await context.route('**/api/import-schedule', r => r.fulfill({ json: opts.api!(r.request().postDataJSON() as Row) }));
  return state;
}

test('a course site moving a due date earlier reschedules even with the dashboard closed', async ({ page, context }) => {
  // Homework 3 was due in 6 days with a sitting in 4. The site now says it's
  // due in 2. Before 2026-11-30 only an open dashboard rescheduled, so on
  // Settings the sitting stayed after the new due date.
  const seen = [{ title: 'Homework 3', due: offset(6) }];
  const state = await mock(context, {
    todos: [{ id: 'hw3', user_id: account.id, text: 'Homework 3', status: 'nothing', subject_id: 'cs', date: offset(0), due_date: offset(6), kind: 'homework', estimated_minutes: 60, auto_schedule: true, assignment_id: null }],
    todo_sessions: [{ id: 's1', user_id: account.id, todo_id: 'hw3', date: offset(4), start_time: at(4, '15:00'), end_time: at(4, '16:00') }],
  }, {
    settings: { courseSites: [{ url: 'https://cs61a.org', courseId: 'cs', checkedAt: new Date(Date.now() - 3 * 3600_000).toISOString(), pageHash: 'a'.repeat(64), seen }] },
    api: () => ({ course: 'CS 61A', source: 'https://cs61a.org', truncated: false, pageHash: 'b'.repeat(64), items: [{ title: 'Homework 3', type: 'homework', due: offset(2), time: null, evidence: 'Due in two days' }] }),
  });
  await page.goto('/settings');
  // Signed in and loaded, so the recheck is listening.
  await page.getByRole('button', { name: 'Courses', exact: true }).click();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => state.tables.todos.find(t => t.id === 'hw3')?.due_date).toBe(offset(2));
  // The sitting moved before the new due date, on the Settings page.
  await expect.poll(() => String(state.tables.todo_sessions.find(s => s.id === 's1')?.date)).not.toBe(offset(4));
  const sitting = state.tables.todo_sessions.find(s => s.id === 's1')!;
  expect(String(sitting.date) <= offset(2)).toBe(true);
  expect(+new Date(String(sitting.end_time))).toBeLessThanOrEqual(+new Date(`${offset(2)}T23:59:00`));
  expect(state.tables.todo_sessions.filter(s => s.todo_id === 'hw3')).toHaveLength(1);
  expect(page.url()).toContain('/settings');
});

test('two tabs opening Tasks at once place a new task once, not twice', async ({ context }) => {
  // Each Tasks page schedules on load. Two tabs used to run side by side,
  // both read "no sittings yet", and both saved one.
  const state = await mock(context, {
    todos: [{ id: 'essay', user_id: account.id, text: 'Essay draft', status: 'nothing', subject_id: 'cs', date: offset(0), due_date: offset(5), estimated_minutes: 60, auto_schedule: true, assignment_id: null }],
  }, { slowSessions: 1500 });
  const a: Page = await context.newPage(), b: Page = await context.newPage();
  await Promise.all([a.goto('/tasks'), b.goto('/tasks')]);
  for (const p of [a, b]) await expect(p.getByRole('listitem').filter({ hasText: 'Essay draft' }).getByText(/^(Today|Tomorrow|[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+),? \d+:\d\d/)).toBeVisible({ timeout: 15_000 });
  // Both tabs have run (each schedules on load); give a late write time to land.
  await a.waitForTimeout(1000);
  expect(state.tables.todo_sessions.filter(s => s.todo_id === 'essay')).toHaveLength(1);
  expect(state.sessionInserts).toBe(1);
});
