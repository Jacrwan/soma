import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_LAYOUT, hideWidget, placeAt, readLayout, withBrief, type DashboardLayout } from '../src/lib/dashboardLayout';

/**
 * The dashboard as widgets (2026-10-30): Today's plan, Next 7 days, Focus, Ask
 * Soma, Brain dump, Up next, Due soon and Last 7 days, each at a preset
 * size. Customize adds, hides, resizes and moves them, to any spot on the
 * grid; Done saves the layout in the student's settings, so it follows them
 * to every device.
 */

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 9, 29, 9, 0);                       // Thu, Oct 29, 9 AM
const dateOf = (offset: number) => { const d = new Date(now); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (offset: number, time: string) => new Date(`${dateOf(offset)}T${time}:00`).toISOString();
const todo = (id: string, text: string, off: number) => ({ id, user_id: account.id, text, subject_id: 'math', status: 'nothing', date: dateOf(off), estimated_minutes: 60 });
const session = (id: string, todoId: string, off: number, a: string, b: string) => ({ id, user_id: account.id, todo_id: todoId, date: dateOf(off), start_time: at(off, a), end_time: at(off, b) });

// The default until 2026-12-02: these are about placing, whatever the default is.
const BEFORE_BRIEF: DashboardLayout = [
  { id: 'plan', size: 'xl', x: 0, y: 0 }, { id: 'ask', size: 'tall', x: 2, y: 0 }, { id: 'focus', size: 'small', x: 2, y: 2 },
  { id: 'dump', size: 'small', x: 0, y: 3 }, { id: 'next', size: 'small', x: 1, y: 3 }, { id: 'due', size: 'small', x: 2, y: 3 },
];

async function setup(page: Page, opts: { layout?: unknown; /** Saved before the Daily brief existed. */ old?: boolean; failSettingsSave?: boolean } = {}) {
  const state = {
    settings: { onboardingCompleted: true, theme: 'light', ...(opts.layout !== undefined ? { dashboardLayout: opts.layout, ...(opts.old ? {} : { dashboardBrief: true }) } : {}) } as Record<string, unknown>,
    saves: [] as Record<string, unknown>[],
    tables: {
      subjects: [{ id: 'math', user_id: account.id, name: 'MATH 221', color: '#42a5f5', archived: false }],
      todos: [todo('ps', 'Problem set 5', 0), todo('rd', 'Reading 4.4', 1)],
      todo_sessions: [session('s1', 'ps', 0, '10:00', '11:00'), session('s2', 'rd', 1, '09:00', '10:00')],
      timer_sessions: [{ id: 'l1', user_id: account.id, subject_id: 'math', task_text: 'Problem set 4', duration_seconds: 45 * 60, date: dateOf(-1), start_time: at(-1, '15:00'), end_time: at(-1, '15:45') }],
      active_timer: [], brain_dump_items: [],
    } as Record<string, Record<string, unknown>[]>,
  };
  await page.clock.setFixedTime(now);
  await page.addInitScript(account => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: account })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') {
      if (req.method() === 'GET') return route.fulfill({ json: { data: state.settings } });
      if (opts.failSettingsSave) return route.fulfill({ status: 500, json: { message: 'boom' } });
      const body = req.postDataJSON() as { data: Record<string, unknown> };
      state.saves.push(body.data); state.settings = body.data;
      return route.fulfill({ json: null });
    }
    if (req.method() === 'GET') {
      let rows = state.tables[table] ?? [];
      for (const key of ['id', 'todo_id', 'date']) { const filter = url.searchParams.get(key); if (filter?.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === filter.slice(3)); }
      return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
    }
    return route.fulfill({ json: null });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}

const widgetIds = (page: Page) => page.locator('[data-widget]').evaluateAll(els => els.map(e => e.getAttribute('data-widget')));

test('a new student sees the default widgets: the plan, the Daily brief, Ask Soma, Focus, Brain dump, Up next and Due soon', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Today’s plan' })).toBeVisible();
  expect(await widgetIds(page)).toEqual(DEFAULT_LAYOUT.map(w => w.id));
  const next = page.locator('[data-widget=next]');
  await expect(next).toContainText('10:00 AM');
  await expect(next).toContainText('Problem set 5');
  await expect(next.getByRole('button', { name: 'Start focus: Problem set 5' })).toBeVisible();
  // Today's plan sits beside the Daily brief, with Ask Soma under it.
  const box = async (id: string) => (await page.locator(`[data-widget=${id}]`).boundingBox())!;
  const [plan, brief, ask] = [await box('plan'), await box('brief'), await box('ask')];
  expect(brief.x).toBeGreaterThan(plan.x + plan.width - 1);
  expect(Math.abs(brief.y - plan.y)).toBeLessThan(2);
  expect(ask.y).toBeGreaterThan(brief.y + brief.height - 1);
});

test('Customize: hide, add, resize and move widgets; nothing is saved until Done, then it stays after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await setup(page, { layout: BEFORE_BRIEF });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Customize' }).click();
  // The widgets can't be used while arranging them.
  await expect(page.locator('[data-widget=plan] > [inert]')).toHaveCount(1);
  expect(await page.locator('[data-widget] > [inert]').count()).toBe(BEFORE_BRIEF.length);
  await expect(page.getByRole('button', { name: 'Move Today’s plan left' })).toBeDisabled();

  // Without Ask Soma, the widgets under it rise into its space.
  await page.getByRole('button', { name: 'Hide Ask Soma' }).click();
  await page.getByRole('button', { name: 'Add Last 7 days' }).click();
  // Brain dump made wide pushes Up next down; moved right, Up next rises into the free spot.
  await page.getByRole('combobox', { name: 'Size of Brain dump' }).selectOption({ label: 'Wide' });
  await page.getByRole('button', { name: 'Move Up next right' }).click();
  expect(state.saves).toHaveLength(0);

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Customize' })).toBeVisible();
  const saved = [
    { id: 'plan', size: 'xl', x: 0, y: 0 }, { id: 'focus', size: 'small', x: 2, y: 0 }, { id: 'due', size: 'small', x: 2, y: 1 },
    { id: 'stats', size: 'small', x: 2, y: 2 }, { id: 'dump', size: 'wide', x: 0, y: 3 }, { id: 'next', size: 'small', x: 2, y: 3 },
  ];
  expect(state.saves.at(-1)?.dashboardLayout).toEqual(saved);
  // Saving the layout keeps every other setting.
  expect(state.saves.at(-1)?.onboardingCompleted).toBe(true);
  expect(await widgetIds(page)).toEqual(saved.map(w => w.id));
  await expect(page.getByRole('heading', { name: 'Ask Soma' })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Last 7 days' })).toBeVisible();
  expect(await widgetIds(page)).toEqual(saved.map(w => w.id));
  const next = (await page.locator('[data-widget=next]').boundingBox())!, stats = (await page.locator('[data-widget=stats]').boundingBox())!;
  expect(Math.abs(next.x - stats.x)).toBeLessThan(2);
  expect(next.y).toBeGreaterThan(stats.y + stats.height - 1);
});

test('a widget can be dragged to any spot: Focus goes right under Ask Soma', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Saved before widgets had a spot: Focus took the first free one, under the plan.
  const state = await setup(page, { layout: [{ id: 'plan', size: 'large' }, { id: 'ask', size: 'tall' }, { id: 'focus', size: 'small' }] });
  await page.goto('/dashboard');
  const box = (id: string) => page.locator(`[data-widget=${id}]`).boundingBox().then(b => b!);
  expect(Math.abs((await box('focus')).x - (await box('plan')).x)).toBeLessThan(2);

  await page.getByRole('button', { name: 'Customize' }).click();
  const grid = page.locator('[data-widget=plan]').locator('..');
  const gridBox = (await grid.boundingBox())!, ask = await box('ask');
  await page.locator('[data-widget=focus]').dragTo(grid, { sourcePosition: { x: 40, y: 120 }, targetPosition: { x: ask.x - gridBox.x + ask.width / 2, y: ask.y - gridBox.y + ask.height + 60 } });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => state.saves.at(-1)?.dashboardLayout).toEqual([
    { id: 'plan', size: 'large', x: 0, y: 0 }, { id: 'ask', size: 'tall', x: 2, y: 0 }, { id: 'focus', size: 'small', x: 2, y: 2 },
  ]);
  const focus = await box('focus'), after = await box('ask');
  expect(Math.abs(focus.x - after.x)).toBeLessThan(2);
  expect(focus.y).toBeGreaterThan(after.y + after.height - 1);
});

test('a widget can be made taller or shorter with the handle on its bottom edge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The plan two rows tall beside Ask Soma, with Focus under Ask: the plan stops short of Focus's bottom.
  const state = await setup(page, { layout: [{ id: 'plan', size: 'large', x: 0, y: 0 }, { id: 'ask', size: 'tall', x: 2, y: 0 }, { id: 'focus', size: 'small', x: 2, y: 2 }] });
  await page.goto('/dashboard');
  const box = (id: string) => page.locator(`[data-widget=${id}]`).boundingBox().then(b => b!);
  expect((await box('plan')).y + (await box('plan')).height).toBeLessThan((await box('focus')).y);

  await page.getByRole('button', { name: 'Customize' }).click();
  const handle = page.getByRole('button', { name: /^Height of Today’s plan: 2 rows/ });
  const h = (await handle.boundingBox())!, rowStep = (await box('focus')).y - (await box('ask')).y - (await box('ask')).height + (await box('focus')).height;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + rowStep * 0.6, { steps: 5 });
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + rowStep, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Height of Today’s plan: 3 rows/ })).toBeVisible();
  // The keyboard works too: Focus a row taller, then back.
  const focusHandle = page.getByRole('button', { name: /^Height of Focus timer: 1 row/ });
  await focusHandle.press('ArrowDown');
  await expect(page.getByRole('button', { name: /^Height of Focus timer: 2 rows/ })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => state.saves.at(-1)?.dashboardLayout).toEqual([
    { id: 'plan', size: 'large', x: 0, y: 0, rows: 3 }, { id: 'ask', size: 'tall', x: 2, y: 0 }, { id: 'focus', size: 'small', x: 2, y: 2 },
  ]);
  // The plan now reaches the bottom of Focus.
  const plan = await box('plan'), focus = await box('focus');
  expect(Math.abs(plan.y + plan.height - (focus.y + focus.height))).toBeLessThan(2);
});

test('Cancel puts the dashboard back; Reset brings the default layout', async ({ page }) => {
  const state = await setup(page, { layout: [{ id: 'plan', size: 'full' }, { id: 'stats', size: 'wide' }] });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Last 7 days' })).toBeVisible();
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: 'Hide Last 7 days' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await widgetIds(page)).toEqual(['plan', 'stats']);
  expect(state.saves).toHaveLength(0);

  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => state.saves.at(-1)?.dashboardLayout).toEqual(DEFAULT_LAYOUT);
  expect(await widgetIds(page)).toEqual(DEFAULT_LAYOUT.map(w => w.id));
});

test('a layout that couldn’t be saved says so and stays open to try again', async ({ page }) => {
  await setup(page, { failSettingsSave: true });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: 'Hide Due soon' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t save your dashboard' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
});

test('the block editor opens beside Today’s plan', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Edit: Problem set 5' }).click();
  await expect(page.locator('[data-widget=panel]').getByRole('region', { name: 'Block editor' })).toBeVisible();
  const plan = (await page.locator('[data-widget=plan]').boundingBox())!, panel = (await page.locator('[data-widget=panel]').boundingBox())!;
  expect(panel.x).toBeGreaterThan(plan.x + plan.width - 1);
});

test('a stored layout is checked: unknown widgets, bad sizes, bad spots, overlaps and repeats are fixed', () => {
  expect(readLayout([{ id: 'plan', size: 'tiny' }, { id: 'evil', size: 'small' }, { id: 'focus', size: 'tall' }, { id: 'focus', size: 'small' }, 'x', null]))
    .toEqual([{ id: 'plan', size: 'xl', x: 0, y: 0 }, { id: 'focus', size: 'tall', x: 2, y: 0 }]);
  expect(readLayout('nope')).toEqual(DEFAULT_LAYOUT);
  expect(readLayout(undefined)).toEqual(DEFAULT_LAYOUT);
  expect(readLayout([])).toEqual([]);
  // Overlapping widgets are pushed apart; a spot off the grid is replaced by the first free one.
  expect(readLayout([{ id: 'plan', size: 'xl', x: 0, y: 0 }, { id: 'focus', size: 'small', x: 1, y: 1 }, { id: 'calendar', size: 'large', x: 2, y: 0 }]))
    .toEqual([{ id: 'plan', size: 'xl', x: 0, y: 0 }, { id: 'focus', size: 'small', x: 1, y: 3 }, { id: 'calendar', size: 'large', x: 0, y: 4 }]);
  // Widgets left with a gap above them rise into it.
  expect(readLayout([{ id: 'focus', size: 'small', x: 1, y: 5 }])).toEqual([{ id: 'focus', size: 'small', x: 1, y: 0 }]);
});

test('placing a widget: same-size widgets swap, moving down goes under, anything else moves out of the way', () => {
  expect(placeAt(BEFORE_BRIEF, 'dump', 1, 3).filter(w => ['dump', 'next'].includes(w.id)))
    .toEqual([{ id: 'next', size: 'small', x: 0, y: 3 }, { id: 'dump', size: 'small', x: 1, y: 3 }]);
  const column = readLayout([{ id: 'focus', size: 'small', x: 2, y: 0 }, { id: 'ask', size: 'tall', x: 2, y: 1 }]);
  expect(placeAt(column, 'focus', 2, 1)).toEqual([{ id: 'ask', size: 'tall', x: 2, y: 0 }, { id: 'focus', size: 'small', x: 2, y: 2 }]);
  expect(placeAt(placeAt(column, 'focus', 2, 1), 'focus', 2, 1)).toEqual([{ id: 'focus', size: 'small', x: 2, y: 0 }, { id: 'ask', size: 'tall', x: 2, y: 1 }]);
  // A widget can't hang off the grid, and with nothing under it, moving down changes nothing.
  expect(placeAt(BEFORE_BRIEF, 'plan', 2, 0)).toEqual(placeAt(BEFORE_BRIEF, 'plan', 1, 0));
  expect(placeAt(BEFORE_BRIEF, 'due', 2, 4)).toEqual(BEFORE_BRIEF);
});

test('a widget’s height stays in its range, a new size starts at that size’s height, and bad stored heights are dropped', () => {
  const taller = placeAt(BEFORE_BRIEF, 'ask', 2, 0, { rows: 4 });
  expect(taller.find(w => w.id === 'ask')).toEqual({ id: 'ask', size: 'tall', x: 2, y: 0, rows: 4 });
  expect(taller.find(w => w.id === 'focus')).toMatchObject({ x: 2, y: 4 });            // pushed down under it
  expect(placeAt(BEFORE_BRIEF, 'ask', 2, 0, { rows: 99 }).find(w => w.id === 'ask')?.rows).toBe(6);
  expect(placeAt(BEFORE_BRIEF, 'ask', 2, 0, { rows: 2 }).find(w => w.id === 'ask')).toEqual({ id: 'ask', size: 'tall', x: 2, y: 0 });
  expect(placeAt(taller, 'ask', 1, 0, { size: 'large' }).find(w => w.id === 'ask')).toEqual({ id: 'ask', size: 'large', x: 1, y: 0 });
  expect(readLayout([{ id: 'plan', size: 'xl', x: 0, y: 0, rows: 'tall' }, { id: 'next', size: 'small', x: 2, y: 0, rows: 9 }]))
    .toEqual([{ id: 'plan', size: 'xl', x: 0, y: 0 }, { id: 'next', size: 'small', x: 2, y: 0, rows: 2 }]);
});

// ── Daily brief (2026-12-02) ────────────────────────────────────────────────
test('the Daily brief joins a saved layout once, at the top right, without moving the plan', () => {
  const next = withBrief(BEFORE_BRIEF, undefined);
  expect(next.find(w => w.id === 'plan')).toEqual(BEFORE_BRIEF[0]);
  expect(next.find(w => w.id === 'brief')).toEqual({ id: 'brief', size: 'tall', x: 2, y: 0 });
  expect(next.find(w => w.id === 'ask')).toMatchObject({ x: 2, y: 2 });
  expect(withBrief(next, undefined)).toEqual(next);
  // Saved since: hidden stays hidden. An emptied dashboard stays empty.
  expect(withBrief(hideWidget(next, 'brief'), true).some(w => w.id === 'brief')).toBe(false);
  expect(withBrief([], undefined)).toEqual([]);
  // A full-width plan stays on top: the brief takes the first free spot.
  expect(withBrief([{ id: 'plan', size: 'full', x: 0, y: 0 }], undefined)).toEqual([{ id: 'plan', size: 'full', x: 0, y: 0 }, { id: 'brief', size: 'tall', x: 0, y: 2 }]);
});

test('hidden in Customize, the Daily brief stays hidden after a reload; the week strip and bar stay in the plan', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await setup(page, { layout: BEFORE_BRIEF, old: true });
  await page.goto('/dashboard');
  const brief = page.locator('[data-widget=brief]');
  await expect(brief).toContainText('You’re clear.');
  await expect(page.locator('[data-widget=plan]').getByLabel('Next seven days')).toBeVisible();
  await expect(page.locator('[data-widget=plan]').getByLabel('Day progress')).toBeVisible();
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: 'Hide Daily brief' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => state.saves.at(-1)?.dashboardBrief).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today’s plan' })).toBeVisible();
  await expect(brief).toHaveCount(0);
});

// 2026-12-04: the week widget shows what's planned each day, not an hour grid.
test.describe('the week', () => {
test.use({ storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5179', localStorage: [{ name: 'soma_updates_off', value: '1' }] }] } });
test('Next 7 days: a block opens its panel, + adds to that day, and a drag moves it to another day', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, { layout: [{ id: 'plan', size: 'xl' }, { id: 'calendar', size: 'full' }] });
  await page.goto('/dashboard');
  const week = page.locator('[data-widget=calendar]');
  await week.getByRole('button', { name: /^Edit: Reading 4.4/ }).click();
  await expect(page.getByRole('region', { name: 'Block editor' })).toBeVisible();
  await page.getByRole('button', { name: 'Close block editor' }).click();
  await week.getByRole('button', { name: /^Add a block on Saturday/ }).click();
  await expect(page.getByRole('region', { name: 'Block editor' }).getByRole('heading', { name: 'Add a block' })).toBeVisible();
  await page.getByRole('button', { name: 'Close block editor' }).click();
  const saved = page.waitForRequest(r => /todo_sessions/.test(r.url()) && r.method() !== 'GET');
  await week.getByRole('button', { name: /^Edit: Reading 4.4/ }).dragTo(week.getByRole('button', { name: /^Saturday/ }));
  expect((await saved).postData()).toContain('2026-10-31');
});
// 2026-12-04: today's past blocks stay in place in Next 7 days, not folded under "Earlier".
test('Next 7 days shows today’s past blocks in place, not folded', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await setup(page, { layout: [{ id: 'plan', size: 'xl' }, { id: 'calendar', size: 'full' }] });
  state.tables.todos.push(todo('qz', 'Quiz review', 0));
  state.tables.todo_sessions.push(session('s0', 'qz', 0, '07:00', '08:00'));   // over by 9 AM
  await page.goto('/dashboard');
  const week = page.locator('[data-widget=calendar]');
  await expect(week.getByRole('button', { name: /^Edit: Quiz review/ })).toBeVisible();
  await expect(week.getByRole('button', { name: /^Earlier/ })).toHaveCount(0);
});
// 2026-12-04: a day's header box sits evenly between the column lines, its + centered in it.
test('Next 7 days: the day header box has equal gaps to both column lines and a centered +', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, { layout: [{ id: 'plan', size: 'xl' }, { id: 'calendar', size: 'full' }] });
  await page.goto('/dashboard');
  const day = page.locator('[data-widget=calendar] [class*=weekDay]').nth(2);
  await day.hover();
  const r = await day.evaluate(d => { const b=(e:Element|null)=>e?.getBoundingClientRect(); const D=b(d)!, N=b(d.querySelector('[class*=weekName]'))!, A=b(d.querySelector('[class*=weekAdd]'))!, nx=b(d.nextElementSibling)!;
    return { leftGap: N.left-D.left-1, rightGap: nx.left-N.right, nameMid:(N.top+N.bottom)/2, addMid:(A.top+A.bottom)/2, addRightInset:N.right-A.right }; });
  expect(Math.abs(r.leftGap - r.rightGap)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(r.nameMid - r.addMid)).toBeLessThanOrEqual(0.5);
});
test('Next 7 days opens a day in Today’s plan; Last 7 days totals the last seven days', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, { layout: [{ id: 'plan', size: 'xl' }, { id: 'calendar', size: 'large' }, { id: 'stats', size: 'small' }] });
  await page.goto('/dashboard');
  const week = page.locator('[data-widget=calendar]');
  await week.getByRole('button', { name: /^Friday, Oct 30: 1 block/ }).click();
  await expect(page.locator('[data-widget=plan]').getByText('Reading 4.4')).toBeVisible();
  await expect(page.locator('[data-widget=stats]')).toContainText('45 min');
});
});
