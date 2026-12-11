import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The week's workload card on the Canvas Dashboard (Stage 3,
 * extension/forecast-card.js, run by chips.js). The card only shows what the
 * background answers (forecast-service.js; its tests are in
 * extension-soma.spec.ts). Page: tests/fixtures/canvas/dashboard.html
 * (synthetic, not saved from a live Canvas).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
type Row = Record<string, unknown>;

const VIEW = {
  status: 'deadline-risk', startDate: '2026-12-07', endDate: '2026-12-13', timezone: 'America/Los_Angeles',
  workloadRange: { lowerMinutes: 420, upperMinutes: 660 }, planningMinutes: 540, availableMinutes: 720, scheduledMinutes: 300, unallocatedMinutes: 240, laterRisks: 1,
  risks: [{ title: 'Project <img src=x onerror="window.__xss=1">', course: 'COMPSCI 61A', dueAt: '2026-12-09T07:59:00Z', dueDate: '2026-12-08', level: 'at-risk', overdue: false, unallocatedMinutes: 240, unallocatedIfQuickerMinutes: 120, remainingRange: { lowerMinutes: 360, upperMinutes: 600 }, url: 'https://school.instructure.com/courses/61/assignments/901' }],
  moreRisks: 0,
  courses: [{ name: 'COMPSCI 61A', lowerMinutes: 420, upperMinutes: 660, windowMinutes: 540 }],
  recommendations: [{ kind: 'more-hours', taskTitle: null, weekday: 1, hours: { start: '18:00', end: '21:00' }, previousHours: { start: '18:00', end: '20:00' }, slot: null, date: '2026-12-07', reducedMinutes: 60 }],
  data: { complete: true, canvas: 'ok', calendar: 'ok', availability: 'set', undated: 0, needsReview: 0, oldOverdue: 0, history: 'ok', tasks: 'ok' },
};

type Opts = { signedIn?: boolean; settings?: Row; fixture?: string; reply?: Row | null; delay?: number };

async function dashboard(page: Page, opts: Opts = {}) {
  const sent: Row[] = [];
  const state = { reply: opts.reply === undefined ? { ok: true, forecast: VIEW } as Row | null : opts.reply, delay: opts.delay ?? 0 };
  await page.route('https://school.instructure.com/**', route => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/api/v1/')) return route.fulfill({ json: [] });
    return route.fulfill({ contentType: 'text/html', body: `<html><head><meta charset="utf-8"></head><body>${read(`tests/fixtures/canvas/${opts.fixture ?? 'dashboard'}.html`)}</body></html>` });
  });
  await page.exposeFunction('__reply', async (msg: Row) => {
    sent.push(msg);
    if (msg.type !== 'soma_forecast') return { ok: true, results: {} };
    if (state.delay) await new Promise(r => setTimeout(r, state.delay));
    return state.reply;
  });
  await page.addInitScript(([signedIn, settings]) => {
    const w = window as unknown as Record<string, unknown>;
    const store: Record<string, unknown> = { ...(signedIn ? { somaSignedIn: { gen: 'g1' } } : {}), ...(settings ? { settings } : {}) };
    const listeners: ((c: Record<string, unknown>, area: string) => void)[] = [];
    w.__set = (changes: Record<string, unknown>) => {
      const c: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(changes)) { c[k] = { newValue: v }; if (v === undefined) delete store[k]; else store[k] = v; }
      for (const f of listeners) f(c, 'local');
    };
    w.chrome = {
      runtime: { sendMessage: (m: unknown) => (window as unknown as { __reply: (m: unknown) => Promise<unknown> }).__reply(m), getURL: (p: string) => `chrome-extension://x/${p}` },
      storage: {
        local: { get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter(x => x in store).map(x => [x, store[x]])), set: async (o: Record<string, unknown>) => { Object.assign(store, o); } },
        onChanged: { addListener: (f: (c: Record<string, unknown>, area: string) => void) => listeners.push(f) },
      },
    };
  }, [opts.signedIn !== false, opts.settings ?? null] as const);
  await page.goto('https://school.instructure.com/');
  for (const f of ['estimator.js', 'canvas-meta.js', 'forecast-card.js', 'chips.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
  return { sent, state };
}

const card = (page: Page) => page.locator('[data-soma-forecast]');
const inCard = (page: Page) => card(page).locator('.alert');
const set = (page: Page, changes: Row) => page.evaluate(c => (window as unknown as { __set: (c: unknown) => void }).__set(c), changes);
const asks = (sent: Row[]) => sent.filter(m => m.type === 'soma_forecast');

// Stage 5B (approved E3, intended change): the card is contextual only. The weekly summary, figures,
// bar and Details list moved to Soma (Insights); the Canvas dashboard shows one real issue at a time.
const FITS = { ...VIEW, status: 'on-track', unallocatedMinutes: 0, risks: [], laterRisks: 0, recommendations: [] };
const TWO = { ...VIEW, risks: [...VIEW.risks, { ...VIEW.risks[0], title: 'Essay 2', dueAt: '2026-12-11T07:59:00Z', level: 'fits-if-quicker', url: null, unallocatedMinutes: 60 }] };

test('E3: one alert above the course cards naming the assignment, Soma’s suggestion, a way to review it in Soma, and Not now', async ({ page }) => {
  const { sent } = await dashboard(page, { reply: { ok: true, forecast: { ...VIEW, recommendations: [{ ...VIEW.recommendations[0], taskTitle: VIEW.risks[0].title, kind: 'start-today', slot: { start: '2026-12-08T00:00:00Z', end: '2026-12-08T01:30:00Z' } }] } } });
  await expect(card(page)).toHaveCount(1);
  expect(await card(page).evaluate(h => h.nextElementSibling?.id)).toBe('DashboardCard_Container');
  const alert = inCard(page);
  await expect(alert).toHaveAttribute('role', 'status');
  await expect(alert.getByRole('link', { name: 'Project <img src=x onerror="window.__xss=1">' })).toHaveAttribute('href', VIEW.risks[0].url);
  await expect(alert).toContainText(/may not fit before (Tue|Wed)/);
  await expect(alert).toContainText('Starting today at 4 PM would help');
  // Changes are previewed and made in Soma, never from Canvas.
  await expect(alert.getByRole('link', { name: 'Review in Soma' })).toHaveAttribute('href', 'https://somastudy.app/insights#workload');
  await expect(alert.getByRole('button', { name: 'Not now' })).toBeVisible();
  // Nothing of the week's summary: no figures, no bar, no details list.
  await expect(alert).not.toContainText('Open study time');
  await expect(card(page).getByRole('button', { name: 'Details' })).toHaveCount(0);
  // The message asks for nothing but the forecast: no ids or data from the page.
  expect(asks(sent)[0]).toEqual({ type: 'soma_forecast' });
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
});

test('E3: nothing when the week fits and the data is complete, when it is empty, or when Soma didn’t answer; overdue backlog is never an alert', async ({ page }) => {
  const { state, sent } = await dashboard(page, { reply: { ok: true, forecast: FITS } });
  await expect.poll(() => asks(sent).length).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(0);
  state.reply = { ok: true, forecast: { ...FITS, status: 'empty', planningMinutes: 0 } };
  await set(page, { snapshots: { a: 1 } });
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(0);
  state.reply = null;
  await set(page, { snapshots: { a: 2 } });
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(0);
  state.reply = { ok: true, forecast: { ...VIEW, risks: [{ ...VIEW.risks[0], level: 'overdue', overdue: true }] } };
  await set(page, { snapshots: { a: 3 } });
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(0);
});

test('E3: Not now hides that risk until it changes, and moves to the next real one; a changed risk comes back', async ({ page }) => {
  const { state } = await dashboard(page, { reply: { ok: true, forecast: TWO } });
  await expect(inCard(page)).toContainText('Project <img');
  await expect(inCard(page)).toContainText('+1 more in Soma');
  await inCard(page).getByRole('button', { name: 'Not now' }).click();
  await expect(inCard(page)).toContainText('Essay 2');
  await expect(inCard(page)).toContainText('only if it goes quicker');
  await expect(inCard(page)).not.toContainText('more in Soma');
  await inCard(page).getByRole('button', { name: 'Not now' }).click();
  await expect(card(page)).toHaveCount(0);
  // The same risks on the next pass: still put off.
  await set(page, { snapshots: { b: 1 } });
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(0);
  // The project's shortfall grows by an hour: a new risk, shown again.
  state.reply = { ok: true, forecast: { ...TWO, risks: [{ ...TWO.risks[0], unallocatedMinutes: 300 }, TWO.risks[1]] } };
  await set(page, { snapshots: { b: 2 } });
  await expect(inCard(page)).toContainText('Project <img');
});

test('E3: missing data gets one quiet line only when it could hide a risk; small staleness stays silent', async ({ page }) => {
  const { state } = await dashboard(page, { reply: { ok: true, forecast: { ...FITS, status: 'incomplete', data: { ...VIEW.data, complete: false, canvas: 'stale' } } } });
  await page.waitForTimeout(400);
  await expect(card(page)).toHaveCount(0);
  state.reply = { ok: true, forecast: { ...FITS, status: 'incomplete', data: { ...VIEW.data, complete: false, canvas: 'none' } } };
  await set(page, { snapshots: { c: 1 } });
  await expect(inCard(page)).toContainText('No Canvas data has synced yet');
  await expect(inCard(page)).toHaveClass(/muted/);
  await expect(inCard(page).getByRole('link', { name: 'Open Soma' })).toBeVisible();
  // A real risk outranks the data line.
  state.reply = { ok: true, forecast: { ...VIEW, data: { ...VIEW.data, complete: false, calendar: 'failed' } } };
  await set(page, { snapshots: { c: 2 } });
  await expect(inCard(page)).toContainText('may not fit');
});

test('E3: over capacity with no single assignment at risk says so once, with Soma’s suggestion', async ({ page }) => {
  await dashboard(page, { reply: { ok: true, forecast: { ...VIEW, status: 'over-capacity', risks: [], unallocatedMinutes: 150 } } });
  await expect(inCard(page)).toContainText('More work than open study time this week (about 2.5h short)');
  await expect(inCard(page)).toContainText('Studying until 9 PM on Mondays would help');
});

test('card: Canvas redrawing the page doesn’t duplicate it; the same answer isn’t redrawn (focus stays)', async ({ page }) => {
  const { sent } = await dashboard(page);
  await expect(card(page)).toHaveCount(1);
  await inCard(page).getByRole('button', { name: 'Not now' }).focus();
  // Canvas re-renders the dashboard (client-side navigation, card view reload).
  await page.evaluate(() => { const c = document.querySelector('#DashboardCard_Container')!; c.replaceWith(c.cloneNode(true)); document.body.append(document.createElement('div')); });
  await expect.poll(() => asks(sent).length).toBeGreaterThan(1);
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(1);
  await expect(inCard(page).getByRole('button', { name: 'Not now' })).toBeFocused();
  // A second card inserted by mistake (an old script) is cleaned up on the next pass.
  await page.evaluate(() => { const d = document.createElement('div'); d.setAttribute('data-soma-forecast', ''); document.querySelector('#dashboard')!.prepend(d); });
  await expect(card(page)).toHaveCount(1);
});

test('card: signed out, nothing is asked or shown; signing out removes it; the switch in the popup hides it', async ({ page }) => {
  const { sent } = await dashboard(page, { signedIn: false });
  await page.waitForTimeout(400);
  expect(asks(sent)).toEqual([]);
  await expect(card(page)).toHaveCount(0);
  await set(page, { somaSignedIn: { gen: 'g2' } });
  await expect(card(page)).toHaveCount(1);
  await set(page, { somaSignedIn: undefined });
  await expect(card(page)).toHaveCount(0);
  await set(page, { somaSignedIn: { gen: 'g3' } });
  await expect(card(page)).toHaveCount(1);
  await set(page, { settings: { forecast: false } });
  await expect(card(page)).toHaveCount(0);
});

test('card: a background that says signed out (no forecast) leaves nothing; an answer that arrives after sign-out is dropped', async ({ page }) => {
  await dashboard(page, { reply: { ok: true, forecast: null } });
  await page.waitForTimeout(400);
  await expect(card(page)).toHaveCount(0);
  const p2 = await page.context().newPage();
  await dashboard(p2, { delay: 600 });
  await set(p2, { somaSignedIn: undefined });
  await p2.waitForTimeout(1000);
  await expect(card(p2)).toHaveCount(0);
});

test('card: only on the Dashboard (not a course’s Assignments page); a failing background doesn’t break Canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const { sent } = await dashboard(page, { fixture: 'assignments' });
  await page.waitForTimeout(400);
  await expect(card(page)).toHaveCount(0);
  expect(asks(sent)).toEqual([]);
  const p2 = await page.context().newPage();
  p2.on('pageerror', e => errors.push(e.message));
  await dashboard(p2, { reply: { ok: false, error: 'boom' } });
  await p2.waitForTimeout(400);
  await expect(card(p2)).toHaveCount(0);
  await expect(p2.locator('#DashboardCard_Container')).toBeVisible();
  expect(errors).toEqual([]);
});
