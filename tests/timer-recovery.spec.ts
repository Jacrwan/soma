import { test, expect, type Page } from '@playwright/test';

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const day = new Date();
const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const iso = (t: string) => new Date(`${date}T${t}:00`).toISOString();

async function setup(page: Page) {
  const state = { tables: {
    subjects: [{ id: 'biology', user_id: account.id, name: 'Biology', color: '#66bb6a', archived: false }],
    todos: [{ id: 'review', user_id: account.id, text: 'Cell review', subject_id: 'biology', status: 'nothing', date, estimated_minutes: 45 }],
    todo_sessions: [{ id: 's1', user_id: account.id, todo_id: 'review', date, start_time: iso('09:00'), end_time: iso('09:45') }],
    timer_sessions: [], active_timer: [],
  } as Record<string, Record<string, unknown>[]> };
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    if (req.method() === 'GET') {
      let rows = state.tables[table] ?? [];
      for (const k of ['id', 'todo_id', 'date']) { const f = url.searchParams.get(k); if (f?.startsWith('eq.')) rows = rows.filter(r => String(r[k]) === f.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    if (req.method() === 'POST') { const b = req.postDataJSON(); for (const it of (Array.isArray(b) ? b : [b]) as Record<string, unknown>[]) { const cur = state.tables[table] ?? []; state.tables[table] = [...cur.filter(r => table === 'active_timer' ? r.user_id !== it.user_id : r.id !== it.id), it]; } }
    else if (req.method() === 'DELETE') { const id = url.searchParams.get('id')?.slice(3); state.tables[table] = id ? (state.tables[table] ?? []).filter(r => r.id !== id) : []; }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}

const seconds = (clock: string) => clock.split(':').reduce((a, p) => a * 60 + Number(p), 0);

async function startFocus(page: Page, state: Awaited<ReturnType<typeof setup>>) {
  await page.goto('/dashboard');
  // The Up next widget repeats the button; either starts the same session.
  await page.getByRole('button', { name: 'Start focus: Cell review', exact: true }).first().click();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
  await expect.poll(() => state.tables.active_timer.length).toBe(1);
}

/** The focus timer's own clock — not the wall clock in the page header. */
async function clock(page: Page): Promise<string> {
  const text = await page.getByLabel('Focus timer').innerText();
  return text.match(/\d{1,2}:\d{2}(:\d{2})?/)?.[0] ?? '';
}

test('a running timer survives a reload and keeps counting', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(2500);

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
  const first = seconds(await clock(page));
  expect(first).toBeGreaterThanOrEqual(2);

  await page.waitForTimeout(2000);
  expect(seconds(await clock(page))).toBeGreaterThan(first);
});

test('a paused timer survives a reload without gaining time', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = seconds(await clock(page));

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
  await page.waitForTimeout(2000);
  // Still paused, so the clock must not have advanced across the reload.
  expect(seconds(await clock(page))).toBe(paused);
});

// Both of these reset the timer to 00:00 when recovery depended solely on the
// server record, because every failure was swallowed.
test('the timer survives a reload when the auth call fails', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(2200);
  await page.route('**/auth/v1/user*', r => r.fulfill({ status: 500, json: { message: 'down' } }));

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
  expect(seconds(await clock(page))).toBeGreaterThanOrEqual(2);
});

test('the timer survives a reload when the active_timer read fails', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(2200);
  await page.route('**/rest/v1/active_timer*', r => r.request().method() === 'GET'
    ? r.fulfill({ status: 500, json: { message: 'down' } }) : r.fallback());

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
  expect(seconds(await clock(page))).toBeGreaterThanOrEqual(2);
});

test('a stopped timer does not come back after a reload', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Stop & save', exact: true }).click();
  await expect(page.getByLabel('Focus timer')).toContainText('Ready when you are');
  expect(state.tables.active_timer).toHaveLength(0);

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Ready when you are');
  expect(await page.evaluate(() => localStorage.getItem('soma_active_timer'))).toBeNull();
});

test('a second account on the same device does not inherit the timer', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => localStorage.getItem('soma_active_timer'))).not.toBeNull();

  // Same browser, different signed-in user, and no active_timer row for them.
  const other = { ...account, id: '22222222-2222-4222-8222-222222222222' };
  state.tables.active_timer = [];
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, other);
  await page.unroute('https://soma-regression.supabase.co/**');
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: other });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    if (req.method() !== 'GET') return route.fulfill({ json: null });
    const rows = table === 'subjects' ? state.tables.subjects : [];
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
  });

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Ready when you are');
});

test('the running-timer pill shows on other pages and survives a reload there', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.waitForTimeout(2200);

  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  await expect(pill).toBeVisible();
  await expect(pill).toContainText('Cell review');

  await page.reload();
  await expect(pill).toBeVisible();
  await expect(pill).toContainText('Cell review');
  expect(seconds((await pill.innerText()).match(/\d{2}:\d{2}:\d{2}/)?.[0] ?? '')).toBeGreaterThanOrEqual(2);

  // Pausing from the pill holds the clock.
  await pill.getByRole('button', { name: 'Pause focus' }).click();
  await expect(pill.getByRole('button', { name: 'Resume focus' })).toBeVisible();

  // Its body is a way back to the dashboard.
  await pill.getByRole('button', { name: /Open the dashboard/ }).click();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
});

test('the pill is not shown on the dashboard, which has its own Focus panel', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await expect(page.getByRole('complementary', { name: 'Focus timer' })).toHaveCount(0);
});

test('the sidebar collapses to icons and the choice is remembered', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('button', { name: 'Insights', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  // The words go; each icon keeps its name.
  await expect(page.getByRole('button', { name: 'Insights', exact: true }).getByText('Insights')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('soma_nav_collapsed'))).toBe('1');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Insights', exact: true }).getByText('Insights')).toBeHidden();

  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Insights', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('soma_nav_collapsed'))).toBe('0');
  expect(state.tables.subjects).toHaveLength(1);
});

test('the timer pill can be dragged, and the position sticks', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  await expect(pill).toBeVisible();

  const before = (await pill.boundingBox())!;
  const handle = pill.getByRole('button', { name: /Open the dashboard/ });
  const grip = (await handle.boundingBox())!;

  await page.mouse.move(grip.x + 20, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 20 - 300, grip.y + grip.height / 2 - 260, { steps: 12 });
  await page.mouse.up();

  const after = (await pill.boundingBox())!;
  expect(after.x).toBeLessThan(before.x - 100);
  expect(after.y).toBeLessThan(before.y - 100);

  const stored = await page.evaluate(() => localStorage.getItem('soma_timer_pos'));
  expect(stored).not.toBeNull();

  await page.reload();
  await expect(pill).toBeVisible();
  const restored = (await pill.boundingBox())!;
  expect(Math.abs(restored.x - after.x)).toBeLessThan(4);
  expect(Math.abs(restored.y - after.y)).toBeLessThan(4);
});

test('dragging the pill does not trigger its click', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  const grip = (await pill.getByRole('button', { name: /Open the dashboard/ }).boundingBox())!;

  await page.mouse.move(grip.x + 20, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 20 - 200, grip.y + grip.height / 2 - 150, { steps: 10 });
  await page.mouse.up();

  // The drag must not navigate to the dashboard.
  await expect(page).toHaveURL(/\/insights$/);
  await expect(pill).toBeVisible();
});

test('a plain click on the pill still opens the dashboard', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  await pill.getByRole('button', { name: /Open the dashboard/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('a stored off-screen position is pulled back into view', async ({ page }) => {
  const state = await setup(page);
  // As if saved on a much larger display.
  await page.addInitScript(() => localStorage.setItem('soma_timer_pos', JSON.stringify({ x: 4000, y: 3000 })));
  await startFocus(page, state);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  await expect(pill).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await pill.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));

  const box = (await pill.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
});

test('arrow keys nudge the pill and Escape resets it', async ({ page }) => {
  const state = await setup(page);
  await startFocus(page, state);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  const handle = pill.getByRole('button', { name: /Open the dashboard/ });

  await page.evaluate(() => document.fonts.ready);
  await pill.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const start = (await pill.boundingBox())!;
  await handle.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  const nudged = (await pill.boundingBox())!;
  expect(nudged.y).toBeLessThan(start.y);

  // Escape rather than double-click: a double-click also fires a click, which
  // would navigate to the dashboard and unmount the pill.
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => localStorage.getItem('soma_timer_pos'))).toBeNull();
  await expect(page).toHaveURL(/\/insights$/);

  // Back to the default corner: bottom-right, clear of the footer. Asserted by
  // position rather than against `start`, whose height can still be settling.
  const vp = page.viewportSize()!;
  await expect.poll(async () => {
    const b = (await pill.boundingBox())!;
    return Math.round(vp.width - (b.x + b.width));
  }).toBe(20);
  const reset = (await pill.boundingBox())!;
  expect(Math.round(vp.height - (reset.y + reset.height))).toBe(68);
});

// The calendar draws a pause faint, so the timer has to remember when each
// one was: one session, Start to Stop, with the pauses inside it.
test('pausing records when the pause was, and it survives a reload', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('10:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward('20:00');
  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Cell review');
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.clock.fastForward('05:00');
  await page.getByRole('button', { name: 'Stop & save', exact: true }).click();
  await expect.poll(() => state.tables.timer_sessions.length).toBe(1);
  const row = state.tables.timer_sessions[0] as { duration_seconds: number; pauses: [number, number][]; start_time: string; end_time: string };
  expect(row.pauses).toHaveLength(1);
  const [[from, to]] = row.pauses;
  expect(Math.abs(from - 600)).toBeLessThan(10);
  expect(Math.abs(to - 1800)).toBeLessThan(10);
  expect(Math.abs(row.duration_seconds - 900)).toBeLessThan(10);
});

test('a pause shows how long it has lasted, through a reload, and starts over on the next pause', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('10:00');
  const timer = page.getByLabel('Focus timer');
  await expect(timer).not.toContainText('Paused');

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const frozen = await clock(page);
  await page.clock.fastForward('02:05');
  await expect(timer).toContainText(/Paused 2:0\d/);
  expect(await clock(page)).toBe(frozen);

  await page.clock.fastForward('20:00');
  await page.reload();
  await expect(timer).toContainText(/Paused 22:0\d/);

  // 30 minutes ends the session (see the auto-stop tests), so stay under it.
  await page.clock.fastForward('06:00');
  await expect(timer).toContainText(/Paused 28:0\d/);

  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(timer).not.toContainText('Paused');
  await page.clock.fastForward('01:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(timer).toContainText(/Paused 0:0\d/);
});

test('the floating timer shows the pause count too', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('05:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(true);
  await page.goto('/calendar');
  const pill = page.getByRole('complementary', { name: 'Focus timer' });
  await expect(pill).toContainText(/Paused 0:\d\d/);
  await page.clock.fastForward('03:00');
  await expect(pill).toContainText(/Paused 3:\d\d/);
  await pill.getByRole('button', { name: 'Resume focus' }).click();
  await expect(pill).not.toContainText('Paused');
});

// A pause left for 30 minutes ends the session where the pause began: the
// break is neither focus time nor drawn on the calendar.
type Saved = { duration_seconds: number; pauses?: [number, number][]; start_time: string; end_time: string };
const minutesBetween = (r: Saved) => (new Date(r.end_time).getTime() - new Date(r.start_time).getTime()) / 60_000;

test('a pause of 30 minutes stops and saves the session, without the paused time', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('10:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward('29:00');
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  expect(state.tables.timer_sessions).toHaveLength(0);

  await page.clock.fastForward('01:10');
  await expect.poll(() => state.tables.timer_sessions.length).toBe(1);
  await expect.poll(() => state.tables.active_timer.length).toBe(0);
  await expect(page.getByLabel('Focus timer')).toContainText('Ready when you are');
  const row = state.tables.timer_sessions[0] as Saved;
  expect(Math.abs(row.duration_seconds - 600)).toBeLessThan(10);
  expect(Math.abs(minutesBetween(row) - 10)).toBeLessThan(0.2);
  expect(row.pauses).toBeUndefined();
});

test('earlier pauses stay; only the abandoned one is cut off', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('05:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward('10:00');
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.clock.fastForward('05:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(true);
  await page.clock.fastForward('30:00');
  await page.clock.fastForward('00:10');
  await expect.poll(() => state.tables.timer_sessions.length).toBe(1);
  const row = state.tables.timer_sessions[0] as Saved;
  expect(Math.abs(row.duration_seconds - 600)).toBeLessThan(10);
  expect(Math.abs(minutesBetween(row) - 20)).toBeLessThan(0.2);
  expect(row.pauses).toHaveLength(1);
});

test('coming back to a pause left over 30 minutes saves it on load', async ({ page }) => {
  const state = await setup(page);
  // This pause runs past an hour; setup's sign-in only lasts one.
  await page.addInitScript(() => { const k = 'sb-soma-regression-auth-token', t = JSON.parse(localStorage.getItem(k)!); localStorage.setItem(k, JSON.stringify({ ...t, expires_at: t.expires_at + 86400 })); });
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('12:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(true);
  await page.goto('about:blank');
  await page.clock.fastForward('02:00:00');
  await page.goto('/dashboard');
  await expect.poll(() => state.tables.timer_sessions.length).toBe(1);
  await expect(page.getByLabel('Focus timer')).toContainText('Ready when you are');
  const row = state.tables.timer_sessions[0] as Saved;
  expect(Math.abs(row.duration_seconds - 720)).toBeLessThan(10);
  expect(Math.abs(minutesBetween(row) - 12)).toBeLessThan(0.2);
  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Ready when you are');
  expect(state.tables.timer_sessions).toHaveLength(1);
});

/** Makes writes to the shared timer row fail until the returned function is called. */
async function dropTimerWrites(page: Page) {
  let dropping = true;
  await page.route('**/rest/v1/active_timer*', r => dropping && r.request().method() === 'POST' ? r.abort() : r.fallback());
  return () => { dropping = false; };
}

test('a pause that never reached the account stays a pause, and is sent again', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('05:00');
  const allow = await dropTimerWrites(page);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByText(/Pause could not sync/)).toBeVisible();
  expect(state.tables.active_timer[0].is_paused).toBe(false);
  const frozen = seconds(await clock(page));
  allow();

  await page.reload();
  await expect(page.getByLabel('Focus timer')).toContainText('Paused');
  await page.clock.fastForward('03:00');
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(true);
  await page.clock.fastForward('00:10');
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  expect(seconds(await clock(page))).toBe(frozen);
  expect(state.tables.active_timer[0].accumulated_seconds).toBe(frozen);
  await expect(page.getByText(/Pause could not sync/)).toHaveCount(0);
});

test('a pause that failed while the page stayed open is sent again and clears its warning', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('05:00');
  const allow = await dropTimerWrites(page);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByText(/Pause could not sync/)).toBeVisible();
  const frozen = seconds(await clock(page));
  allow();
  await page.clock.fastForward('03:00');
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(true);
  await expect(page.getByText(/Pause could not sync/)).toHaveCount(0);
  expect(seconds(await clock(page))).toBe(frozen);
});

test('a resume that never reached the account keeps running, and is sent again', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('05:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(true);
  await page.clock.fastForward('02:00');
  const allow = await dropTimerWrites(page);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.getByText(/Resume could not sync/)).toBeVisible();
  allow();
  await page.clock.fastForward('01:00');
  await expect.poll(() => state.tables.active_timer[0].is_paused).toBe(false);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  expect(Math.abs(seconds(await clock(page)) - 360)).toBeLessThan(15);
});

test('a resume made elsewhere after the unsent pause still wins', async ({ page }) => {
  const state = await setup(page);
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('05:00');
  const allow = await dropTimerWrites(page);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByText(/Pause could not sync/)).toBeVisible();
  // Another device resumed one minute after this pause, and the row says so.
  const later = await page.evaluate(() => new Date(Date.now() + 60_000).toISOString());
  // The sync tries the pause again first; it must fail before the row changes,
  // or it can land afterwards and overwrite the resume.
  const resent = page.waitForEvent('requestfailed', r => r.url().includes('active_timer') && r.method() === 'POST');
  await page.clock.fastForward('02:00');
  await resent;
  state.tables.active_timer[0] = { ...state.tables.active_timer[0], start_time: later, accumulated_seconds: 300, is_paused: false };
  allow();
  await page.clock.fastForward('00:06');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 10_000 });
  expect(state.tables.active_timer[0].start_time).toBe(later);
});

test('before the pauses column exists, the session still saves without them', async ({ page }) => {
  const state = await setup(page);
  await page.route('**/rest/v1/timer_sessions*', r => r.request().method() === 'POST' && 'pauses' in (r.request().postDataJSON() ?? {})
    ? r.fulfill({ status: 400, json: { code: 'PGRST204', message: "Could not find the 'pauses' column of 'timer_sessions' in the schema cache" } }) : r.fallback());
  await page.clock.install();
  await startFocus(page, state);
  await page.clock.fastForward('02:00');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward('02:00');
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.clock.fastForward('02:00');
  await page.getByRole('button', { name: 'Stop & save', exact: true }).click();
  await expect.poll(() => state.tables.timer_sessions.length).toBe(1);
  expect(state.tables.timer_sessions[0].pauses).toBeUndefined();
  await expect(page.getByText(/Could not finish saving/)).toHaveCount(0);
});
