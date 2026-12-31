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
type Opts = { more?: Record<string, Row[]>; failSaves?: boolean; holdSaves?: boolean; hold?: string; done?: boolean };

/** `holdSaves` and `hold` (a table being read) wait until `release()`. */
async function setup(page: Page, opts: Opts = {}) {
  const tables: Record<string, Row[]> = {
    subjects: [{ id: 'hist', user_id: account.id, name: 'HIST 10', color: '#ab47bc', archived: false }],
    todos: [{ id: 't1', user_id: account.id, text: 'Read chapter 4', subject_id: 'hist', status: opts.done ? 'done' : 'nothing', date: TODAY, estimated_minutes: 60, assignment_id: null, ...(opts.done ? { completed_at: at('08:30') } : {}) }],
    todo_sessions: [{ id: 's1', user_id: account.id, todo_id: 't1', subject_id: 'hist', date: TODAY, start_time: at('10:00'), end_time: at('11:00'), scheduled_minutes: 60, actual_seconds: 0, title_snapshot: 'Read chapter 4' }],
    ...opts.more,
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
  return { tables, opts, release: () => { open = true; waiting.splice(0).forEach(r => r()); } };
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

// ── Part 2: buttons, wrong fields, Undo, loose ends ──

const plain = (id: string, text: string, extra: Row = {}): Row => ({ id, user_id: account.id, text, subject_id: 'hist', status: 'nothing', date: TODAY, estimated_minutes: 60, assignment_id: null, ...extra });
const statusOf = (s: Awaited<ReturnType<typeof setup>>, id: string) => s.tables.todos.find(t => t.id === id)?.status;
/** Counts the shakes: the only movement that goes left. */
const countShakes = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { shakes: string[] }; w.shakes = [];
  const real = Element.prototype.animate;
  Element.prototype.animate = function (frames, options) { if (JSON.stringify(frames).includes('translateX(-5px)')) w.shakes.push(this.id); return real.call(this, frames, options); };
});
const shakes = (page: Page) => page.evaluate(() => (window as unknown as { shakes: string[] }).shakes);

test('Undo brings back the task just checked off, not the one before it', async ({ page }) => {
  const s = await setup(page, { more: { todos: [plain('a', 'Essay draft', { due_date: '2026-11-19', auto_schedule: true }), plain('b', 'Buy a notebook')], todo_sessions: [] } });
  await page.goto('/tasks');
  await page.getByRole('checkbox', { name: 'Done: Essay draft' }).click();
  await expect(page.getByText('Done: “Essay draft”')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Done: Buy a notebook' }).click();
  await expect(page.getByText('Done: “Buy a notebook”')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => statusOf(s, 'b')).toBe('nothing');
  expect(statusOf(s, 'a')).toBe('done');
  await expect(page.getByRole('checkbox', { name: 'Done: Buy a notebook' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('the Undo message moves nothing on the page, stays until it is closed, and closes from the keyboard', async ({ page }) => {
  await setup(page, { more: { todos: [plain('a', 'Essay draft'), plain('b', 'Buy a notebook')], todo_sessions: [] } });
  await page.goto('/tasks');
  const heading = page.getByRole('heading', { name: 'No due date' });
  await expect(heading).toBeVisible();
  await heading.evaluate(h => {
    const w = window as unknown as { tops: Set<number> }; w.tops = new Set();
    const look = () => { w.tops.add(h.getBoundingClientRect().top); requestAnimationFrame(look); }; look();
  });
  await page.getByRole('checkbox', { name: 'Done: Essay draft' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  expect(await page.evaluate(() => [...(window as unknown as { tops: Set<number> }).tops])).toHaveLength(1);   // Not even while it saves.
  await page.waitForTimeout(1200);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

for (const [what, reply, shaken] of [
  ['a wrong address shakes its field', { status: 400, json: { error: 'Use your school email.' } }, true],
  ['too many tries do not', { status: 429, json: { error: 'Too many codes. Try again later.' } }, false],
] as const) test(`joining a team: ${what}, and the words are there either way`, async ({ page }) => {
  await countShakes(page);
  let asked = 0, answer = () => {};
  await page.route('**/api/stripe', async r => {
    if (r.request().postDataJSON()?.action !== 'team-code') return r.fulfill({ json: { schools: [] } });
    asked++; await new Promise<void>(go => { answer = go; }); return r.fulfill(reply);
  });
  await page.goto('/team');
  await page.getByLabel('School email').fill('oski@berkeley.edu');
  const button = page.locator('form button').first(), size = await button.boundingBox();
  await expect(button).toHaveAccessibleName('Email me a code');
  await button.click();
  await expect(button).toHaveAccessibleName('Sending…');
  await expect(button).toBeDisabled();
  await page.getByLabel('School email').press('Enter');   // A second try while it works is not a second email.
  expect((await button.boundingBox())!.width).toBe(size!.width);
  answer();
  await expect(page.getByRole('alert')).toHaveText(reply.json.error);
  await expect(button).toHaveAccessibleName('Email me a code');
  expect(asked).toBe(1);
  expect(await shakes(page)).toEqual(shaken ? ['team-email'] : []);
});

test('with less motion a wrong address does not shake, and still says why', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await countShakes(page);
  await page.route('**/api/stripe', r => r.request().postDataJSON()?.action === 'team-code' ? r.fulfill({ status: 400, json: { error: 'Use your school email.' } }) : r.fulfill({ json: { schools: [] } }));
  await page.goto('/team');
  await page.getByLabel('School email').fill('oski@gmail.com');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('alert')).toHaveText('Use your school email.');
  expect(await shakes(page)).toEqual([]);
});

test('the next loose end comes in from the side it was on, and the keyboard keeps its place', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { slides: string[] }; w.slides = [];
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) { const m = /translateX\((-?22)px\)/.exec(JSON.stringify(frames)); if (m) w.slides.push(m[1]); return real.call(this, frames, options); };
  });
  // Due today, their one block checked off, and nothing more planned: each is asked about.
  const due = { due_date: TODAY, kind: 'quiz', auto_schedule: true };
  const sat = (id: string, from: string, to: string): Row => ({ id: `s-${id}`, user_id: account.id, todo_id: id, date: TODAY, start_time: at(from), end_time: at(to), done_at: at(to) });
  await setup(page, { more: { todos: [plain('a', 'Quiz 1', due), plain('b', 'Quiz 2', due), plain('c', 'Quiz 3', due)], todo_sessions: [sat('a', '05:00', '06:00'), sat('b', '06:00', '07:00'), sat('c', '07:00', '08:00')] } });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /\d+ loose ends/ }).click();
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  expect(await slides()).toEqual([]);
  const next = page.getByRole('button', { name: 'Next loose end' });
  await next.click();
  await expect(next).toBeFocused();
  await page.getByRole('button', { name: 'Previous loose end' }).click();
  await page.getByRole('button', { name: 'Leave it' }).click();
  expect(await slides()).toEqual(['22', '-22', '22']);
});

test('a deleted file waits while they are on its Undo, then goes', async ({ page }) => {
  await setup(page, { more: { documents: [{ id: 'd1', user_id: account.id, subject_id: 'hist', assignment_id: null, file_name: 'Notes.pdf', file_path: `${account.id}/d1.pdf`, file_size: 1200, mime_type: 'application/pdf', kind: 'other', created_at: at('08:00') }] } });
  // The eight seconds, made short.
  await page.addInitScript(() => { const real = window.setTimeout; window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => real(f, ms === 8000 ? 700 : ms, ...a)) as typeof setTimeout; });
  const deletes: string[] = [];
  page.on('request', r => { if (r.method() === 'DELETE') deletes.push(r.url()); });
  await page.goto('/documents');
  await page.getByRole('button', { name: 'Delete Notes.pdf' }).click();
  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.focus();
  await page.waitForTimeout(1500);   // Twice as long as it would have had.
  await expect(undo).toBeVisible();
  expect(deletes).toEqual([]);
  await undo.blur();
  await expect(undo).toHaveCount(0);
  await expect.poll(() => deletes.length).toBeGreaterThan(0);
});

test('on a phone the chat bubble leaves the Undo message its corner', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { more: { todos: [plain('a', 'Essay draft'), plain('b', 'Buy a notebook')], todo_sessions: [] } });
  await page.goto('/tasks');
  const bubble = page.getByRole('button', { name: /Report a problem|Message the developer|feedback/i }).last();
  await expect(bubble).toBeVisible();
  await page.getByRole('checkbox', { name: 'Done: Essay draft' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  await expect(bubble).toBeHidden();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(bubble).toBeVisible();
});
