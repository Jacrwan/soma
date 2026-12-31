import { test, expect, type Page } from '@playwright/test';

/**
 * The room fills the window (2026-12-29): the picture, your tasks and the chat
 * beside it, and everything else behind a button in the bar. Also how the map
 * and Friends keep their extra text out of the way until it's asked for.
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const now = new Date(2026, 10, 16, 9, 0); // Mon, Nov 16, 9 AM
const day = (n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mina = { username: 'mina', name: 'Mina', school: 'berkeley.edu', character: 'cat.ink.amber.wizard.none.stripes.violet.night', away: false, studying: null };
type Row = Record<string, unknown>;
const task = (id: string, text: string, due: string | null, extra: Row = {}): Row => ({ id, user_id: account.id, text, subject_id: 'hist', status: 'nothing', date: day(0), due_date: due, estimated_minutes: 60, auto_schedule: !!due, assignment_id: null, ...extra });

async function enter(page: Page, opts: { settings?: Row; todos?: Row[]; subject?: string; sessions?: Row[]; more?: Row[] } = {}) {
  const state = { saved: [] as Row[], settings: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', roomExplained: true, ...opts.settings } as Row, tables: { subjects: [{ id: 'hist', user_id: account.id, name: opts.subject ?? 'HIST 10', color: '#ab47bc', archived: false }, ...(opts.more ?? [])], todos: opts.todos ?? [], todo_sessions: opts.sessions ?? [] } as Record<string, Row[]> };
  await page.clock.setFixedTime(now);
  await page.addInitScript(([user, s]) => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Number(s), expires_in: 36000, user })), [account, Math.floor(now.getTime() / 1000) + 36_000] as const);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), fn = url.pathname.split('/').pop()!, room = { id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, people: [mina], invited: [] };
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (fn === 'settings') { if (req.method() !== 'GET') { const d = req.postDataJSON().data; state.saved.push(d); state.settings = { ...state.settings, ...d }; } return route.fulfill({ json: { data: state.settings } }); }
    if (fn === 'rooms_home') return route.fulfill({ json: { school: 'berkeley.edu', named: true, room, invites: [], rooms: [] } });
    if (fn === 'room_beat') return route.fulfill({ json: { result: 'done', room, voice: false } });
    if (fn === 'room_chat') return route.fulfill({ json: { result: 'done', mark: 'm', messages: [] } });
    if (fn === 'friends_home') return route.fulfill({ json: { me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [], asks: [], sent: [], unnamed: 0, blocked: [] } });
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    if (req.method() === 'PATCH') { state.tables[fn] = (state.tables[fn] ?? []).map(r => r.id === id ? { ...r, ...req.postDataJSON() } : r); return route.fulfill({ json: null }); }
    if (req.method() === 'POST') { for (const item of [req.postDataJSON()].flat()) if (item && typeof item === 'object') state.tables[fn] = [...(state.tables[fn] ?? []).filter(r => r.id !== item.id), item]; return route.fulfill({ json: null }); }
    if (req.method() === 'DELETE') { state.tables[fn] = (state.tables[fn] ?? []).filter(r => r.id !== id); return route.fulfill({ json: [] }); }
    let rows = state.tables[fn] ?? []; if (id) rows = rows.filter(r => r.id === id);
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.goto('/rooms');
  await expect(page.getByRole('heading', { name: 'CS 61A midterm' })).toBeVisible();
  return state;
}
const bar = (page: Page) => page.getByRole('group', { name: 'Room controls' });
const tool = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const box = async (l: ReturnType<typeof region>) => (await l.boundingBox())!;

test('the room fills the window beside the sidebar, with the bar at the bottom', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await expect(region(page, 'Your tasks')).toBeVisible();
  const picture = await box(page.locator('[data-room] > div').first()), side = await box(page.getByRole('complementary', { name: 'Beside the room' })), low = await box(bar(page));
  expect([picture.y, side.x + side.width, low.y + low.height, side.y, side.y + side.height].map(Math.round)).toEqual([0, 1440, 900, 0, 900]);
  expect(Math.round(picture.x + picture.width)).toBe(Math.round(side.x));
  expect(Math.abs(picture.y + picture.height - low.y)).toBeLessThan(1);
  // Tasks or the chat, never both.
  await expect(region(page, 'Chat')).toHaveCount(0);
  await tool(page, 'Chat').click();
  await expect(region(page, 'Chat')).toBeVisible();
  await expect(region(page, 'Your tasks')).toHaveCount(0);
  // With it closed the picture takes its place.
  await tool(page, 'Chat').click();
  await expect(page.getByRole('complementary', { name: 'Beside the room' })).toHaveCount(0);
  expect((await box(page.locator('[data-room] > div').first())).width).toBeGreaterThan(picture.width + 200);
});

test('what others see opens by itself once, and after that only when asked', async ({ page }) => {
  const state = await enter(page, { settings: { roomExplained: undefined } });
  const says = region(page, 'What others see');
  await expect(says).toContainText('They can see your name, username, school and character');
  await expect.poll(() => state.saved.some(s => s.roomExplained === true)).toBe(true);
  await says.getByRole('button', { name: 'Got it' }).click();
  await expect(says).toHaveCount(0);
  await page.reload();
  await expect(region(page, 'Your tasks')).toBeVisible();
  await expect(says).toHaveCount(0);
  await page.getByRole('button', { name: 'What others see' }).click();
  await expect(says).toBeVisible();
});

test('one thing at a time floats above the bar, and Escape, a click outside or its own button closes it', async ({ page }) => {
  await enter(page);
  await tool(page, 'People').click();
  await expect(region(page, 'People')).toBeFocused();
  await tool(page, 'Background').click();
  await expect(region(page, 'People')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cafe' }).click();
  await expect(page.getByRole('button', { name: 'Cafe' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('canvas[role="img"]')).toHaveAttribute('data-of', 'cafe');
  await page.keyboard.press('Escape');
  await expect(region(page, 'Background')).toHaveCount(0);
  await expect(tool(page, 'Background')).toBeFocused();
  await tool(page, 'You').click();
  await expect(page.getByRole('heading', { name: 'Only you see this' })).toBeVisible();
  await page.mouse.click(500, 300);
  await expect(page.getByRole('heading', { name: 'Only you see this' })).toHaveCount(0);
  await tool(page, 'People').click(); await tool(page, 'People').click();
  await expect(region(page, 'People')).toHaveCount(0);
});

test('your tasks beside the room: the next one to focus on or check off, then the rest, and undone', async ({ page }) => {
  const state = await enter(page, { todos: [task('b', 'Read chapter 6', `${day(4)}T23:59`), task('a', 'Essay draft', `${day(1)}T17:00`), task('c', 'Email the TA', null), task('d', 'Old thing', `${day(2)}T12:00`, { status: 'done' })] });
  const work = region(page, 'Your tasks'), next = work.getByRole('region', { name: 'Up next' }), then = work.getByRole('region', { name: 'After that' }).getByRole('listitem');
  await expect(next).toContainText(/Essay draftHIST 10.*Tomorrow, 5/);
  await expect(then).toHaveText([/Read chapter 6HIST 10.*Friday/, /Email the TA/]);
  await work.getByRole('button', { name: 'Done: Essay draft' }).click();
  await expect(work.getByText('Done: Essay draft')).toBeVisible();
  await expect(next).toContainText('Read chapter 6'); await expect(then).toHaveCount(1);
  await expect.poll(() => state.tables.todos.find(t => t.id === 'a')!.status).toBe('done');
  await work.getByRole('button', { name: 'Undo' }).click();
  await expect(next).toContainText('Essay draft');
  await expect.poll(() => state.tables.todos.find(t => t.id === 'a')!.status).toBe('nothing');
  // Focus on one further down: it moves to the top, and the timer is on it.
  await work.getByRole('button', { name: 'Focus: Read chapter 6' }).click();
  await expect(work.getByRole('region', { name: 'Focusing on' })).toContainText('Read chapter 6');
  await expect(work.getByRole('button', { name: /^Focus/ })).toHaveCount(0);
  await expect(bar(page).getByRole('group', { name: 'Focus timer' })).toContainText('Read chapter 6');
});

test('what today’s plan has comes first, with its time', async ({ page }) => {
  await enter(page, { todos: [task('a', 'Essay draft', `${day(1)}T17:00`), task('c', 'Email the TA', null)], sessions: [{ id: 'x', user_id: account.id, todo_id: 'c', date: day(0), start_time: new Date(2026, 10, 16, 15, 0).toISOString(), end_time: new Date(2026, 10, 16, 15, 30).toISOString(), done_at: null }] });
  await expect(region(page, 'Your tasks').getByRole('region', { name: 'Up next' })).toContainText(/Email the TA.*3:00 PM to 3:30 PM/);
});

test('Focus asks for a subject, then one of its tasks; a subject with none starts right away', async ({ page }) => {
  const state = await enter(page, { todos: [task('a', 'Essay draft', `${day(1)}T17:00`), task('n', 'Call the bank', null, { subject_id: null })], more: [{ id: 'gym', user_id: account.id, name: 'Reading group', color: '#66bb6a', archived: false }] });
  // `finish` leaves the page first: while it’s open, the timer saves itself again.
  const pop = region(page, 'Focus'), timer = bar(page).getByRole('group', { name: 'Focus timer' }), finish = async () => { await page.goto('about:blank'); state.tables.active_timer = []; await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (/timer/i.test(k)) localStorage.removeItem(k); }); await page.goBack(); };
  await tool(page, 'Focus').click();
  await expect(pop.getByRole('button')).toHaveText([/HIST 10.*1 task/, 'Reading group']);
  await pop.getByRole('button', { name: /HIST 10/ }).click();
  await expect(pop.getByRole('listitem')).toHaveText([/Essay draft/, /Just HIST 10/]);
  await pop.getByRole('button', { name: 'Back to subjects' }).click();
  await expect(pop.getByRole('button', { name: /HIST 10/ })).toBeFocused();
  await pop.getByRole('button', { name: /HIST 10/ }).click(); await pop.getByRole('button', { name: 'Essay draft' }).click();
  await expect(pop).toHaveCount(0); await expect(timer).toContainText('Essay draft');
  await finish();
  // Nothing to do for this one: the time counts for the subject alone.
  await tool(page, 'Focus').click(); await pop.getByRole('button', { name: 'Reading group' }).click();
  await expect(pop).toHaveCount(0); await expect(timer).toContainText('Reading group');
  await finish();
  // A task of its own without a subject asks which one it's for, and keeps its name.
  await region(page, 'Your tasks').getByRole('button', { name: 'Focus: Call the bank' }).click();
  await expect(pop.getByRole('heading', { name: 'Which subject is it for?' })).toBeVisible();
  await pop.getByRole('button', { name: 'Reading group' }).click();
  await expect(timer).toContainText('Call the bank');
});

test('the line beside the room drags and moves with the arrow keys, and stays where you left it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  const side = page.getByRole('complementary', { name: 'Beside the room' }), line = page.getByRole('separator', { name: 'Width of the side' }), wide = async () => Math.round((await box(side)).width), was = await wide(), at = await box(line);
  await page.mouse.move(at.x + 5, 400); await page.mouse.down(); await page.mouse.move(at.x - 95, 400, { steps: 4 }); await page.mouse.up();
  const dragged = await wide();
  expect(Math.abs(dragged - was - 100)).toBeLessThan(8);
  await line.focus(); await page.keyboard.press('ArrowRight');
  expect(await wide()).toBe(dragged - 24);
  await page.reload();
  await expect(side).toBeVisible();
  expect(await wide()).toBe(dragged - 24);
  // Never wider than half the window, never too narrow to read.
  const now = await box(line);
  await page.mouse.move(now.x + 5, 400); await page.mouse.down(); await page.mouse.move(100, 400, { steps: 4 });
  expect(await wide()).toBeLessThanOrEqual(620);
  await page.mouse.move(1439, 400, { steps: 4 }); await page.mouse.up();
  expect(await wide()).toBe(280);
});

for (const width of [1440, 1280, 1024, 800]) test(`at ${width} wide Focus is right under your desk, with as much on its left as on its right`, async ({ page }) => {
  await page.setViewportSize({ width, height: 720 });
  await enter(page, { subject: 'Introduction to Organic Chemistry Laboratory' });
  for (const shut of [false, true]) {
    if (shut) await tool(page, 'Tasks').click();
    const middle = async (l: ReturnType<typeof region>) => { const b = await box(l); return b.x + b.width / 2; };
    const all = await box(bar(page)), picture = await box(page.locator('[data-room] > div').first());
    expect(Math.abs(await middle(tool(page, 'Focus')) - picture.x - picture.width / 2)).toBeLessThan(1.5);
    const left = await box(tool(page, 'Mic off')), right = await box(tool(page, 'Chat'));
    expect(left.x - all.x).toBeLessThan(26); expect(Math.abs((left.x - all.x) - (all.x + all.width - right.x - right.width))).toBeLessThan(2);
    // The leader has the background too, which makes four on each side.
  }
  const all = await box(bar(page)), start = tool(page, 'Focus');
  const rows = await Promise.all((await bar(page).locator('button').all()).map(async l => (await l.boundingBox())!));
  for (const [i, x] of rows.entries()) for (const y of rows.slice(i + 1)) expect(x.x + x.width <= y.x + .5 || y.x + y.width <= x.x + .5 || x.y + x.height <= y.y + .5 || y.y + y.height <= x.y + .5).toBe(true);
  await start.click(); await region(page, 'Focus').getByRole('button').first().click();
  await expect(bar(page).getByRole('group', { name: 'Focus timer' })).toBeVisible();
  const on = await box(bar(page).getByRole('group', { name: 'Focus timer' })); expect(Math.abs(on.x + on.width / 2 - (all.x + all.width / 2))).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('a double click on a subject only starts', async ({ page }) => {
  await enter(page);
  await tool(page, 'Focus').click(); await region(page, 'Focus').getByRole('button').first().dblclick();
  await expect(bar(page).getByRole('group', { name: 'Focus timer' })).toBeVisible();
  await expect(tool(page, 'Finish')).toBeDisabled(); // The clock stands still in this test.
  await expect(tool(page, 'Pause timer')).toBeVisible();
});

test('on a phone: the room first, then one thing over it at a time', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, { settings: { roomExplained: undefined } });
  await expect(region(page, 'What others see')).toBeVisible();
  await expect(region(page, 'Your tasks')).toHaveCount(0);
  await tool(page, 'Chat').click();
  await expect(region(page, 'What others see')).toHaveCount(0);
  await expect(region(page, 'Chat')).toBeVisible();
  await tool(page, 'Tasks').click();
  await expect(region(page, 'Chat')).toHaveCount(0);
  await expect(region(page, 'Your tasks')).toBeVisible();
  await page.getByRole('button', { name: 'Close tasks' }).click();
  for (const name of ['Mic off', 'Camera off', 'You', 'Focus', 'People', 'Background', 'Tasks', 'Chat']) await expect(tool(page, name)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Leave' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
});
