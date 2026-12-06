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
        local: { get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter(x => x in store).map(x => [x, store[x]])), set: async () => {} },
        onChanged: { addListener: (f: (c: Record<string, unknown>, area: string) => void) => listeners.push(f) },
      },
    };
  }, [opts.signedIn !== false, opts.settings ?? null] as const);
  await page.goto('https://school.instructure.com/');
  for (const f of ['estimator.js', 'canvas-meta.js', 'forecast-card.js', 'chips.js']) await page.addScriptTag({ content: read(`extension/${f}`) });
  return { sent, state };
}

const card = (page: Page) => page.locator('[data-soma-forecast]');
const inCard = (page: Page) => card(page).locator('section');
const set = (page: Page, changes: Row) => page.evaluate(c => (window as unknown as { __set: (c: unknown) => void }).__set(c), changes);
const asks = (sent: Row[]) => sent.filter(m => m.type === 'soma_forecast');

test('card: one card above the course cards, with the week, work, open time, what doesn’t fit, and a Details button', async ({ page }) => {
  const { sent } = await dashboard(page);
  await expect(card(page)).toHaveCount(1);
  expect(await card(page).evaluate(h => h.nextElementSibling?.id)).toBe('DashboardCard_Container');
  await expect(inCard(page)).toContainText('This week');
  await expect(inCard(page)).toContainText('Dec 7–13');
  await expect(inCard(page)).toContainText('1 assignment may not fit before it’s due');
  await expect(inCard(page)).toContainText('Work about 7h–11h');
  await expect(inCard(page)).toContainText('Open study time 12h');
  await expect(inCard(page)).toContainText('Can’t be planned before due about 4h');
  // The message asks for nothing but the forecast: no ids or data from the page.
  expect(asks(sent)[0]).toEqual({ type: 'soma_forecast' });
  // Progressive disclosure: details hidden until asked, and the button says so.
  const more = inCard(page).getByRole('button', { name: 'Details' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(inCard(page).getByText('May not fit', { exact: true })).toBeHidden();
  await more.click();
  await expect(inCard(page).getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
  await expect(inCard(page).getByText('May not fit', { exact: true })).toBeVisible();
  await expect(inCard(page)).toContainText('Study until 9 PM on Mondays (now 8 PM)');
  await expect(inCard(page).getByRole('link', { name: 'Review and make a change in Soma' })).toHaveAttribute('href', 'https://somastudy.app/insights#workload');
  // A title is text, never HTML.
  await expect(inCard(page)).toContainText('Project <img src=x');
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
});

test('card: Canvas redrawing the page doesn’t duplicate it; the same answer isn’t redrawn (details stay open)', async ({ page }) => {
  const { sent } = await dashboard(page);
  await expect(card(page)).toHaveCount(1);
  await inCard(page).getByRole('button', { name: 'Details' }).click();
  // Canvas re-renders the dashboard (client-side navigation, card view reload).
  await page.evaluate(() => { const c = document.querySelector('#DashboardCard_Container')!; c.replaceWith(c.cloneNode(true)); document.body.append(document.createElement('div')); });
  await expect.poll(() => asks(sent).length).toBeGreaterThan(1);
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(1);
  await expect(inCard(page).getByRole('button', { name: 'Hide details' })).toBeVisible();
  // A second card inserted by mistake (an old script) is cleaned up on the next pass.
  await page.evaluate(() => { const d = document.createElement('div'); d.setAttribute('data-soma-forecast', ''); document.querySelector('#dashboard')!.prepend(d); });
  await expect(card(page)).toHaveCount(1);
});

test('card: no answer is "couldn’t load", never "nothing due"; empty and partial weeks say what they are', async ({ page }) => {
  const { state } = await dashboard(page, { reply: null });
  await expect(inCard(page)).toContainText('Couldn’t load your workload');
  await expect(inCard(page)).not.toContainText('Nothing due');
  state.reply = { ok: true, forecast: { ...VIEW, status: 'empty', planningMinutes: 0, scheduledMinutes: 0, unallocatedMinutes: 0, workloadRange: { lowerMinutes: 0, upperMinutes: 0 }, risks: [], laterRisks: 0, courses: [], recommendations: [] } };
  await set(page, { snapshots: {} });
  await expect(inCard(page)).toContainText('Nothing due this week');
  await expect(inCard(page)).toContainText('Work none');
  state.reply = { ok: true, forecast: { ...VIEW, status: 'incomplete', unallocatedMinutes: 0, risks: [], data: { ...VIEW.data, complete: false, canvas: 'partial' } } };
  await set(page, { snapshots: { x: 1 } });
  await expect(inCard(page)).toContainText('Based on partial information');
  await expect(inCard(page)).toContainText('Some Canvas courses couldn’t be read in full.');
  state.reply = { ok: true, forecast: { ...VIEW, data: { ...VIEW.data, complete: false, calendar: 'failed' } } };
  await set(page, { snapshots: { x: 2 } });
  await expect(inCard(page)).toContainText('Open study time up to 12h');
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
  await expect(inCard(p2)).toContainText('Couldn’t load your workload');
  await expect(p2.locator('#DashboardCard_Container')).toBeVisible();
  expect(errors).toEqual([]);
});
