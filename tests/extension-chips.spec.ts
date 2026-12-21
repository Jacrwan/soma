import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workloadTotal, formatRange, isOutstanding } from '../src/lib/estimator';

/**
 * Soma time estimates across Canvas (Stage 2, extension/chips.js): chips on
 * the To Do sidebar, the List View (Planner, with day totals), a course's
 * Assignments page (with the next 7 days' total) and the Calendar.
 *
 * Pages: tests/fixtures/canvas/*.html (synthetic, see its README). Canvas's
 * API and the background worker are stubbed here; the background's batch
 * service has its own tests in extension-soma.spec.ts.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const fixture = (name: string) => read(`tests/fixtures/canvas/${name}.html`);
type Row = Record<string, unknown>;

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const a = (id: number, name: string, more: Row = {}) => ({ id, name, due_at: at(1), published: true, submission_types: ['online_upload'], submission: { workflow_state: 'unsubmitted', submitted_at: null }, ...more });
function canvasData() {
  return {
    61: [
      { id: 10, name: 'Problem Sets', assignments: [
        a(901, 'Homework 4', { assignment_group_id: 10, due_at: at(0.5) }),
        a(902, 'Homework 5', { assignment_group_id: 10, due_at: at(2) }),
        a(905, 'Old homework', { assignment_group_id: 10, due_at: at(-3), submission: { workflow_state: 'graded', submitted_at: at(-4) } }),
        a(907, 'Excused worksheet', { assignment_group_id: 10, submission: { workflow_state: 'unsubmitted', excused: true } }),
        a(908, 'Closed project', { assignment_group_id: 10, due_at: at(-10), lock_at: at(-9) }),
      ] },
      { id: 11, name: 'Quizzes', assignments: [
        a(903, 'Quiz 2', { assignment_group_id: 11, quiz_id: 55, due_at: at(3) }),
        a(906, 'Reading log', { assignment_group_id: 11, due_at: null }),
        a(909, 'Final paper', { assignment_group_id: 11, due_at: at(20) }),
      ] },
    ],
    62: [{ id: 20, name: 'Homework', assignments: [a(950, 'Homework 4', { assignment_group_id: 20, due_at: at(1) })] }],
  } as Record<number, Row[]>;
}
/** What the background would answer, per assignment (minutes). */
const RANGES: Record<string, [number, number]> = { '61:901': [60, 120], '61:902': [90, 120], '61:903': [30, 60], '62:950': [45, 75], '61:906': [30, 45], '61:909': [120, 240] };

type Opts = { signedIn?: boolean; settings?: Row; path?: string; delay?: number; answer?: (key: string) => Row | undefined };

async function canvasList(page: Page, name: string, opts: Opts = {}) {
  const sent: Row[] = [], reads: string[] = [];
  const data = canvasData();
  const state = { delay: opts.delay ?? 0, answer: opts.answer };
  await page.route('https://school.instructure.com/**', route => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/api/v1/')) reads.push(u.pathname);
    if (u.pathname === '/api/v1/courses') return route.fulfill({ json: [{ id: 61, name: 'COMPSCI 61A' }, { id: 62, name: 'BIO 1A' }] });
    const m = /^\/api\/v1\/courses\/(\d+)\/assignment_groups$/.exec(u.pathname);
    if (m) return route.fulfill({ contentType: 'application/json', body: 'while(1);' + JSON.stringify(data[Number(m[1])] ?? []) });
    return route.fulfill({ contentType: 'text/html', body: `<html><head><meta charset="utf-8"></head><body>${fixture(name)}</body></html>` });
  });
  await page.exposeFunction('__reply', async (msg: Row) => {
    sent.push(msg);
    if (msg.type !== 'soma_estimates') return { ok: false };
    if (state.delay) await new Promise(r => setTimeout(r, state.delay));
    const results: Record<string, Row> = {};
    for (const it of msg.items as Row[]) {
      const key = `${it.courseId}:${it.assignmentId}`;
      const custom = state.answer?.(key);
      const [lo, hi] = RANGES[key] ?? [60, 90];
      results[key] = custom ?? { kind: 'estimate', lower: lo, upper: hi, range: formatRange({ lowerMinutes: lo, upperMinutes: hi }), explanation: 'Typical for homework; Soma learns your pace', source: 'typical', sampleSize: 0 };
    }
    return { ok: true, results };
  });
  await page.addInitScript(([signedIn, settings]) => {
    const w = window as unknown as Record<string, unknown>;
    const store: Record<string, unknown> = { ...(signedIn ? { somaSignedIn: { gen: 'g1' } } : {}), ...(settings ? { settings } : {}) };
    const listeners: ((c: Record<string, unknown>, area: string) => void)[] = [];
    w.__store = store;
    w.__set = (changes: Record<string, unknown>) => {
      const c: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(changes)) { c[k] = { newValue: v }; if (v === undefined) delete store[k]; else store[k] = v; }
      for (const f of listeners) f(c, 'local');
    };
    w.chrome = {
      runtime: { sendMessage: (m: unknown) => (window as unknown as { __reply: (m: unknown) => Promise<unknown> }).__reply(m) },
      storage: {
        local: { get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter(x => x in store).map(x => [x, store[x]])), set: async () => {} },
        onChanged: { addListener: (f: (c: Record<string, unknown>, area: string) => void) => listeners.push(f) },
      },
    };
  }, [opts.signedIn !== false, opts.settings ?? null] as const);
  await page.goto(`https://school.instructure.com${opts.path ?? '/'}`);
  for (const f of ['estimator.js', 'canvas-meta.js', 'chips.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
  return { sent, reads, state, data };
}

const chips = (page: Page) => page.locator('[data-soma-chip]');
const chipFor = (page: Page, href: string) => page.locator(`a[href="${href}"] + [data-soma-chip]`);
const textOf = (page: Page, href: string) => chipFor(page, href).evaluate(h => (h as HTMLElement).dataset.text);
const set = (page: Page, changes: Row) => page.evaluate(c => (window as unknown as { __set: (c: unknown) => void }).__set(c), changes);
const estimateRequests = (sent: Row[]) => sent.filter(m => m.type === 'soma_estimates');

// ── Aggregates (the shared rule, src/lib/estimator.ts workloadTotal) ─────────

test('aggregate: 60–120 + 90–120 + 30–60 is 3–5h; a repeat, a finished one and an undated one add nothing', () => {
  const item = (key: string, lo: number, hi: number, more: Row = {}) => ({ key, lowerMinutes: lo, upperMinutes: hi, dueAt: at(1), outstanding: true, ...more });
  const t = workloadTotal([item('A', 60, 120), item('B', 90, 120), item('C', 30, 60), item('A', 60, 120), item('D', 60, 90, { outstanding: false }), item('E', 60, 90, { dueAt: null })]);
  expect(t).toEqual({ lowerMinutes: 180, upperMinutes: 300, count: 3 });
  expect(formatRange(t)).toBe('3–5h');
});

test('eligibility: handed in, graded, excused, closed, unpublished or done in Soma don’t count; overdue but open, a redo, or unknown do', () => {
  const now = Date.now();
  const m = (more: Row) => ({ host: 'x', courseId: 1, assignmentId: 1, title: 't', dueAt: at(1), ...more });
  expect(isOutstanding(m({}), now)).toBe(true);                                                         // no submission info: not "done"
  expect(isOutstanding(m({ submission: { state: 'unsubmitted' } }), now)).toBe(true);
  expect(isOutstanding(m({ submission: { state: 'submitted', submittedAt: at(-1) } }), now)).toBe(false);
  expect(isOutstanding(m({ submission: { state: 'graded' } }), now)).toBe(false);
  expect(isOutstanding(m({ submission: { state: 'graded', redo: true } }), now)).toBe(true);            // Canvas asked for it again
  expect(isOutstanding(m({ submission: { excused: true } }), now)).toBe(false);
  expect(isOutstanding(m({ dueAt: at(-2), submission: { state: 'unsubmitted', missing: true } }), now)).toBe(true); // late, still open
  expect(isOutstanding(m({ dueAt: at(-2), lockAt: at(-1) }), now)).toBe(false);                          // closed
  expect(isOutstanding(m({ published: false }), now)).toBe(false);
  expect(isOutstanding(m({ todoDone: true }), now)).toBe(false);
  expect(isOutstanding(m({ dueAt: at(-1), submissionTypes: ['on_paper'] }), now)).toBe(false);            // on paper, past due
  expect(isOutstanding(m({ dueAt: at(1), submissionTypes: ['on_paper'] }), now)).toBe(true);
});

// ── The four surfaces ───────────────────────────────────────────────────────

test('To Do sidebar (newer): a chip beside each assignment and graded quiz; none for announcements, events or finished work', async ({ page }) => {
  const { sent } = await canvasList(page, 'todo-newer');
  await expect(chipFor(page, '/courses/61/assignments/901')).toBeVisible();
  expect(await textOf(page, '/courses/61/assignments/901')).toBe('1–2h');
  expect(await textOf(page, '/courses/61/quizzes/55')).toBe('30m–1h');
  // Same title, another course: its own estimate.
  expect(await textOf(page, '/courses/62/assignments/950')).toBe('45m–1h 15m');
  await expect(chipFor(page, '/courses/61/discussion_topics/77')).toHaveCount(0);
  await expect(chipFor(page, '/calendar?event_id=4')).toHaveCount(0);
  await expect(chipFor(page, '/courses/61/assignments/905')).toHaveCount(0);   // graded
  await expect(chips(page)).toHaveCount(3);
  // One request for the page, each assignment once, only what's needed to estimate.
  expect(estimateRequests(sent)).toHaveLength(1);
  const items = estimateRequests(sent)[0].items as Row[];
  expect(items.map(i => `${i.courseId}:${i.assignmentId}`).sort()).toEqual(['61:901', '61:903', '61:905', '62:950']);
  expect(Object.keys(items[0]).sort()).toEqual(['assignmentId', 'courseId', 'courseName', 'dueAt', 'groupId', 'groupName', 'title']);
  // Canvas's own controls are untouched: the link and Dismiss still work as before.
  const link = page.locator('a[href="/courses/61/assignments/901"]');
  await expect(link).toHaveText('Homework 4');
  expect(await page.locator('a[href="/courses/61/assignments/901"] [data-soma-chip]').count()).toBe(0);
  await expect(page.getByRole('button', { name: 'Dismiss Homework 4' })).toBeVisible();
});

test('the chip says it’s an estimate and why, by mouse or keyboard, without leaving the page', async ({ page }) => {
  await canvasList(page, 'todo-newer');
  const btn = chipFor(page, '/courses/61/assignments/901').getByRole('button', { name: 'Estimated time 1–2h. Show why' });
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await expect(chipFor(page, '/courses/61/assignments/901').getByRole('note')).toHaveText('Estimate, not a deadline. Typical for homework; Soma learns your pace.');
  expect(new URL(page.url()).pathname).toBe('/');
  await btn.press('Escape');
  await expect(chipFor(page, '/courses/61/assignments/901').getByRole('note')).toBeHidden();
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
});

test('To Do sidebar (classic): chips beside each item, outside the link', async ({ page }) => {
  await canvasList(page, 'todo-classic', { path: '/courses/61' });
  await expect(chipFor(page, 'https://school.instructure.com/courses/61/assignments/901/submissions/1')).toBeVisible();
  await expect(chipFor(page, '/courses/61/assignments/902')).toBeVisible();
  await expect(chips(page)).toHaveCount(2);
});

test('List View: chips on each assignment, and each day’s total from unique, unfinished, dated work', async ({ page }) => {
  await canvasList(page, 'planner');
  const today = page.locator('[data-day="today"]'), later = page.locator('[data-day="later"]');
  await expect(today.locator('h2 [data-soma-chip]')).toBeVisible();
  // Homework 4 (listed twice) 1–2h + Homework 5 1h 30m–2h + Quiz 2 30m–1h = 3–5h; the graded one adds nothing.
  expect(await today.locator('h2 [data-soma-chip]').evaluate(h => (h as HTMLElement).dataset.text)).toBe('3–5h due');
  await expect(today.locator('h2 [data-soma-chip]').getByRole('button')).toHaveAttribute('aria-label', /3–5h of estimated work for 3 assignments due this day/);
  // The undated reading log gets a chip but isn't part of the day's total.
  expect(await textOf(page, '/courses/61/assignments/906')).toBe('30m–45m');
  expect(await later.locator('h2 [data-soma-chip]').evaluate(h => (h as HTMLElement).dataset.text)).toBe('45m–1h 15m due');
  await expect(chipFor(page, '/courses/61/announcements')).toHaveCount(0);
  await expect(chipFor(page, '/courses/61/assignments/905')).toHaveCount(0);
});

test('course Assignments: chips per row, and the next 7 days’ total counts each assignment once', async ({ page }) => {
  await canvasList(page, 'assignments', { path: '/courses/61/assignments' });
  await expect(chipFor(page, '/courses/61/assignments/902')).toBeVisible();
  // Listed under two groups: a chip on each row, counted once.
  await expect(chipFor(page, 'https://school.instructure.com/courses/61/assignments/901')).toBeVisible();
  await expect(chipFor(page, '/courses/61/assignments/901')).toBeVisible();
  for (const done of ['905', '907', '908']) await expect(chipFor(page, `/courses/61/assignments/${done}`)).toHaveCount(0);
  const total = page.locator('#ag-list').locator('xpath=preceding-sibling::*[@data-soma-chip][1]');
  // 901 + 902 + Quiz 2 = 3–5h; the undated log and the paper due in 20 days aren't in it.
  expect(await total.evaluate(h => (h as HTMLElement).dataset.text)).toBe('Due in the next 7 days: 3–5h of work');
  await expect(total.getByRole('button')).toHaveAttribute('aria-label', /across 3 assignments/);
});

test('Calendar: chips in the agenda and an event’s details; none squeezed into the month grid or on non-assignment events', async ({ page }) => {
  await canvasList(page, 'calendar', { path: '/calendar' });
  await expect(chipFor(page, '/courses/61/assignments/902')).toBeVisible();
  await expect(chipFor(page, '/courses/62/assignments/950')).toBeVisible();
  await expect(chipFor(page, '/courses/61/assignments/901')).toBeVisible();   // the open event's details
  await expect(page.locator('.fc-event [data-soma-chip], .fc-event + [data-soma-chip]')).toHaveCount(0);
  await expect(chipFor(page, '/calendar?event_id=4')).toHaveCount(0);
});

// ── Lifecycle ─────────────────────────────────────────────────────────────

test('repeated renders and rapid page changes never duplicate chips or flood requests; new rows get one', async ({ page }) => {
  const { sent } = await canvasList(page, 'todo-newer');
  await expect(chips(page)).toHaveCount(3);
  await page.evaluate(async () => { const api = (window as unknown as { __somaChipsApi: { run: () => Promise<void> } }).__somaChipsApi; await api.run(); await api.run(); await api.run(); });
  for (let i = 0; i < 20; i++) await page.evaluate(n => { const p = document.createElement('p'); p.textContent = String(n); document.getElementById('content')!.appendChild(p); }, i);
  await page.waitForTimeout(600);
  await expect(chips(page)).toHaveCount(3);
  expect(estimateRequests(sent).length).toBeLessThanOrEqual(6);
  // Canvas adds a row: it gets its chip.
  await page.evaluate(() => {
    const li = document.createElement('li');
    li.innerHTML = '<div class="ToDoSidebarItem__Info"><a href="/courses/61/assignments/902">Homework 5</a></div>';
    document.querySelector('.Sidebar__TodoListContainer ul')!.appendChild(li);
  });
  await expect(chipFor(page, '/courses/61/assignments/902')).toBeVisible();
  await expect(chips(page)).toHaveCount(4);
});

test('finished in Soma meanwhile: its chip goes from the page already showing it', async ({ page }) => {
  const { state } = await canvasList(page, 'todo-newer');
  await expect(chipFor(page, '/courses/61/assignments/901')).toBeVisible();
  state.answer = key => key === '61:901' ? { kind: 'done' } : key === '62:950' ? { kind: 'set', minutes: 80, lower: 80, upper: 80, range: '1h 20m', explanation: 'The length you set in Soma' } : undefined;
  await set(page, { somaEstimatesRev: 2 });
  await expect(chipFor(page, '/courses/61/assignments/901')).toHaveCount(0);
  // A length the student set shows as theirs, not as an estimate.
  await expect.poll(() => textOf(page, '/courses/62/assignments/950')).toBe('Set 1h 20m');
  await expect(chipFor(page, '/courses/62/assignments/950').getByRole('button')).toHaveAttribute('aria-label', 'Your length in Soma: 1h 20m. Show details');
});

test('a day with no heading to hold a total still gets its row chips', async ({ page }) => {
  const { sent } = await canvasList(page, 'planner');
  await expect(chips(page).first()).toBeVisible();
  await page.evaluate(() => { for (const h of document.querySelectorAll('[data-day] h2')) h.remove(); });
  await page.evaluate(() => (window as unknown as { __somaChipsApi: { run: () => Promise<void> } }).__somaChipsApi.run());
  await expect(page.locator('[data-day] [data-soma-chip]').first()).toBeVisible();
  expect(estimateRequests(sent).length).toBeGreaterThan(0);
});

test('Dashboard to a course’s Assignments without a reload, while an answer is still coming: only the new page gets chips', async ({ page }) => {
  const { state } = await canvasList(page, 'todo-newer', { delay: 400 });
  await page.waitForTimeout(100);
  state.delay = 0;
  await page.evaluate(html => {
    document.body.innerHTML = html;
    history.pushState({}, '', '/courses/61/assignments');
  }, fixture('assignments'));
  await expect(chipFor(page, '/courses/61/assignments/902')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.ToDoSidebarItem [data-soma-chip]')).toHaveCount(0);
  await page.goBack();
});

test('Calendar view change: the new agenda rows get chips, the old ones are gone', async ({ page }) => {
  await canvasList(page, 'calendar', { path: '/calendar' });
  await expect(chipFor(page, '/courses/61/assignments/902')).toBeVisible();
  await page.evaluate(() => {
    document.querySelector('.agenda-event__list')!.innerHTML = '<li class="agenda-event__item"><a class="agenda-event__item-container" href="/courses/61/quizzes/55"><span>Quiz 2</span></a></li>';
  });
  await expect(chipFor(page, '/courses/61/quizzes/55')).toBeVisible();
  await expect(chipFor(page, '/courses/61/assignments/902')).toHaveCount(0);
});

test('signed out: no Canvas reads, no requests to Soma, no chips, no prompts', async ({ page }) => {
  const { sent, reads } = await canvasList(page, 'planner', { signedIn: false });
  await page.waitForTimeout(500);
  await expect(chips(page)).toHaveCount(0);
  expect(reads).toEqual([]);
  expect(sent).toEqual([]);
  await expect(page.getByText(/Connect Soma|Sign in/)).toHaveCount(0);
});

test('signing out while an answer is on its way: nothing shows; signing in as someone else reads Canvas afresh', async ({ page }) => {
  const { reads, state } = await canvasList(page, 'todo-newer', { delay: 500 });
  await page.waitForTimeout(150);
  await set(page, { somaSignedIn: undefined });
  await page.waitForTimeout(700);
  await expect(chips(page)).toHaveCount(0);
  state.delay = 0;
  const before = reads.length;
  await set(page, { somaSignedIn: { gen: 'someone-else' } });
  await expect(chips(page)).toHaveCount(3);
  expect(reads.length).toBeGreaterThan(before);   // nothing kept from the last account
});

test('the Canvas lists switch: off removes every chip and total at once, on brings them back; the card has its own switch', async ({ page }) => {
  await canvasList(page, 'planner');
  await expect(page.locator('[data-day="today"] h2 [data-soma-chip]')).toBeVisible();
  await set(page, { settings: { chips: false } });
  await expect(chips(page)).toHaveCount(0);
  await set(page, { settings: { chips: true, card: false } });
  await expect(page.locator('[data-day="today"] h2 [data-soma-chip]')).toBeVisible();
});

test('off from the start: nothing read or sent', async ({ page }) => {
  const { sent, reads } = await canvasList(page, 'planner', { settings: { chips: false } });
  await page.waitForTimeout(400);
  await expect(chips(page)).toHaveCount(0);
  expect(reads).toEqual([]);
  expect(sent).toEqual([]);
});

test('Soma unreachable or Canvas refusing a course: no made-up lengths, the page is left as it was', async ({ page }) => {
  await canvasList(page, 'todo-newer', { answer: () => ({ kind: 'error' }) });
  await page.waitForTimeout(500);
  await expect(chips(page)).toHaveCount(0);
});
