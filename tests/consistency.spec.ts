import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forecastFrom, normalize, simulate, type ForecastSource, type RawTodo, type CanvasSource } from '../src/lib/forecast';
import { carryId } from '../src/lib/carryOver';
import { adoptable, ADOPT_DAYS } from '../src/lib/planPrep';
import { capacityOf, resolvePrefs, availabilityFrom } from '../src/lib/taskScheduler';

/**
 * Stage 3.1 (2026-12-06): the forecast and the scheduler plan from the same
 * things. One study-hours source (availability.ts), one planning
 * preparation (planPrep.ts), the scheduler's own capacity (capacityOf),
 * overdue work and calendar states said as they are.
 *
 * Fixed: Monday 2026-12-07, 9:00 AM Pacific.
 */

test.use({ timezoneId: 'America/Los_Angeles' });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const TZ = 'America/Los_Angeles';
const MON_9AM = '2026-12-07T17:00:00.000Z';
const pst = (date: string, time: string) => new Date(`${date}T${time}:00-08:00`).toISOString();
const WHOLE = { usual: 120, longest: 120, breakMinutes: 0 };
const EVENINGS = { studyWindow: { start: '18:00', end: '20:00' }, schedule: WHOLE };
const HOST = 'school.instructure.com';

function source(more: Partial<ForecastSource> = {}): ForecastSource {
  return {
    now: MON_9AM, timezone: TZ, todos: [], sessions: [], history: [], subjects: [{ id: 'cs', name: 'CS 61A', canvasCourseId: 61 }],
    canvas: [], settings: EVENINGS, busy: [], calendar: 'ok', complete: { todos: true, sessions: true, history: true }, ...more,
  };
}
let n = 0;
const todo = (text: string, due: string | null, more: Partial<RawTodo> = {}): RawTodo => ({
  id: more.id ?? `t${++n}`, text, status: 'nothing', subjectId: 'cs', dueDate: due, rank: n, autoSchedule: true, ...more,
});
const site = (assignments: NonNullable<CanvasSource['assignments']>): CanvasSource => ({
  kind: 'canvas', host: HOST, syncedAt: '2026-12-07T16:30:00.000Z', courses: [{ id: 61, name: 'COMPSCI 61A' }, { id: 70, name: 'ART 10' }],
  groups: [{ id: 10, courseId: 61, name: 'Homework' }], assignments,
});
const asg = (id: number, name: string, dueAt: string | null, more: Record<string, unknown> = {}) =>
  ({ id, courseId: 61, name, groupId: 10, dueAt, workflowState: 'unsubmitted', submittedAt: null, submissionTypes: ['online_upload'], lockAt: null, ...more });
const log = (todoId: string, start: string, end: string) => ({ id: `h-${start}`, todo_id: todoId, subject_id: 'cs', task_text: 'Essay', duration_seconds: (Date.parse(end) - Date.parse(start)) / 1000, date: start.slice(0, 10), start_time: start, end_time: end });

// ── Shared planning preparation ───────────────────────────────────────────

test('prep: the runner builds its scheduler tasks with the shared preparation, not its own copy', () => {
  const runner = read('src/lib/taskSchedule.ts');
  expect(runner).toMatch(/from '\.\/planPrep'/);
  const run = runner.slice(runner.indexOf('export async function runScheduler'), runner.indexOf('// Everything else on the plan holds its time'));
  expect(run).toContain('schedTaskFor(');
  expect(run).not.toMatch(/carriedTo\(|chainOf\(/);      // carried blocks are planPrep's
  // Canvas adoption uses the same rule as the forecast (Stage 4E: through canvasLifecycle, shared with the extension).
  expect(runner).toMatch(/toAdopt\(/);
  expect(read('src/lib/canvasLifecycle.ts')).toMatch(/adoptable\(/);
  const fc = read('src/lib/forecast.ts');
  for (const f of ['schedTaskFor(', 'prepSittings(', 'pendingCarry(', 'adoptable(', 'isManaged(', 'capacityOf(']) expect(fc, f).toContain(f);
});

test('prep: a block that ran out and was already carried on counts once: the carried block stands for the work, nothing more is added', () => {
  const t = todo('Essay', pst('2026-12-09', '23:59'), { id: 'e', estimatedMinutes: 120 });
  const s1 = { id: 's1', todoId: 'e', start: pst('2026-12-06', '18:00'), end: pst('2026-12-06', '19:00') };
  const s2 = { id: carryId('s1'), todoId: 'e', start: pst('2026-12-07', '18:00'), end: pst('2026-12-07', '18:20') };
  const src = source({ todos: [t], sessions: [s1, s2], history: [log('e', pst('2026-12-06', '18:00'), pst('2026-12-06', '18:40'))] });
  const input = normalize(src);
  const task = input.tasks.find(x => x.id === 'e')!;
  expect(task.sittings.map(s => [s.id, !!s.soon])).toEqual([[carryId('s1'), true]]);
  expect(task.logged).toBe(40);
  expect(input.dataStatus.pendingChanges.carry).toBe(0);
  const f = forecastFrom(src);
  expect(f.tasks.find(x => x.id === 'e')!.remainingMinutes).toBe(80);
});

test('prep: a block worked on and not checked off, not yet carried: the forecast adds what the runner would plan again, and writes nothing', () => {
  const t = todo('Essay', pst('2026-12-09', '23:59'), { id: 'e', estimatedMinutes: 30 });
  const s1 = { id: 's1', todoId: 'e', start: pst('2026-12-06', '18:00'), end: pst('2026-12-06', '19:00') };
  const src = source({ todos: [t], sessions: [s1], history: [log('e', pst('2026-12-06', '18:00'), pst('2026-12-06', '18:40'))] });
  const before = JSON.stringify(src);
  const f = forecastFrom(src);
  expect(JSON.stringify(src)).toBe(before);                    // nothing it was given changed
  expect(f.dataStatus.pendingChanges.carry).toBe(1);
  const e = f.tasks.find(x => x.id === 'e')!;
  // 40 of 60 minutes done: 20 more (carryOver restOf), not "past its estimate".
  expect(e.level).not.toBe('needs-review');
  expect(e.remainingMinutes).toBe(20);
  expect(e.scheduledOnTimeMinutes).toBe(20);
  // Without the Focus time there's nothing to carry.
  const g = forecastFrom(source({ todos: [t], sessions: [s1] }));
  expect(g.dataStatus.pendingChanges.carry).toBe(0);
});

test('prep: which tasks Soma plans is the runner’s rule (isManaged), with the synced "Schedule imported assignments"', () => {
  const due = pst('2026-12-09', '23:59');
  const manual = todo('Club poster', due, { id: 'm', estimatedMinutes: 300, autoSchedule: null });
  const imported = todo('Homework 5', due, { id: 'h', estimatedMinutes: 60, autoSchedule: null, kind: 'homework' });
  const f = forecastFrom(source({ todos: [manual, imported] }));
  expect(f.tasks.find(t => t.id === 'm')).toMatchObject({ managed: false, level: 'self-planned', scheduledOnTimeMinutes: 0 });
  expect(f.tasks.find(t => t.id === 'h')).toMatchObject({ managed: true, level: 'fits' });
  const off = forecastFrom(source({ todos: [imported], settings: { ...EVENINGS, schedule: { ...WHOLE, autoImported: false } } }));
  expect(off.tasks.find(t => t.id === 'h')).toMatchObject({ managed: false, level: 'self-planned' });
});

test('prep: a Canvas assignment not yet in Soma is planned virtually only if the runner would adopt it; nothing is created', () => {
  const canvas = [site([
    asg(1, 'Lab 3', pst('2026-12-09', '23:59')),
    asg(2, 'Art journal', pst('2026-12-09', '23:59'), { courseId: 70 }),
    asg(3, 'Final project', pst('2027-01-10', '23:59')),
  ])];
  const src = source({ canvas });
  const before = JSON.stringify(src);
  const f = forecastFrom(src);
  expect(JSON.stringify(src)).toBe(before);
  const by = (id: number) => f.tasks.find(t => t.id === `canvas:${HOST}|${id === 2 ? 70 : 61}|${id}`)!;
  expect(by(1)).toMatchObject({ managed: true, level: 'fits' });
  expect(by(1).scheduledOnTimeMinutes).toBeGreaterThan(0);
  expect(by(2)).toMatchObject({ managed: false, level: 'not-planned', scheduledOnTimeMinutes: 0 });   // no Soma course for it
  expect(by(3).managed).toBe(true);                                                               // adopted once it's within 21 days
  const off = forecastFrom(source({ canvas, settings: { ...EVENINGS, schedule: { ...WHOLE, autoImported: false } } }));
  expect(off.tasks.every(t => t.level === 'not-planned')).toBe(true);
  // The rule itself.
  const now = Date.parse(MON_9AM);
  expect(adoptable({ dueAt: pst('2026-12-09', '23:59'), hasSubject: true }, true, now)).toBe('now');
  expect(adoptable({ dueAt: new Date(now + (ADOPT_DAYS + 1) * 86_400_000).toISOString(), hasSubject: true }, true, now)).toBe('later');
  expect(adoptable({ dueAt: pst('2026-12-01', '23:59'), hasSubject: true }, true, now)).toBeNull();
  expect(adoptable({ dueAt: pst('2026-12-09', '23:59'), hasSubject: false }, true, now)).toBeNull();
  expect(adoptable({ dueAt: pst('2026-12-09', '23:59'), hasSubject: true, submitted: true }, true, now)).toBeNull();
});

test('prep: a pinned sitting (on the row, or held by the app’s day/time holds) is never moved by the simulation', () => {
  const t = todo('Essay', pst('2026-12-09', '23:59'), { id: 'e', estimatedMinutes: 120 });
  // Pinned at 7 AM: outside study hours, so unpinned it would move.
  const s = { id: 'p', todoId: 'e', start: pst('2026-12-08', '07:00'), end: pst('2026-12-08', '08:00'), pinned: true };
  const sim = simulate(normalize(source({ todos: [t], sessions: [s] })));
  expect(sim.result.place.some(p => p.id === 'p')).toBe(false);
  expect(sim.result.remove.some(r => r.id === 'p')).toBe(false);
  const loose = simulate(normalize(source({ todos: [t], sessions: [{ ...s, pinned: false }] })));
  expect(loose.result.place.some(p => p.id === 'p') || loose.result.remove.some(r => r.id === 'p')).toBe(true);
});

test('prep: equal snapshots give equal forecasts', () => {
  const src = () => source({ todos: [todo('Essay', pst('2026-12-09', '23:59'), { id: 'e', estimatedMinutes: 200 })], canvas: [site([asg(1, 'Lab 3', pst('2026-12-10', '23:59'))])] });
  expect(JSON.stringify(forecastFrom(src()))).toBe(JSON.stringify(forecastFrom(src())));
});

// ── Capacity, with the scheduler's own breaks ─────────────────────────────

const BREAKS = { studyWindow: { start: '18:00', end: '20:00' }, chunks: { min: 30 }, schedule: { usual: 50, longest: 50, breakMinutes: 10 } };
const day0 = (busy: { start: number; end: number; study?: boolean }[], settings: Parameters<typeof resolvePrefs>[0] = BREAKS) =>
  capacityOf({ busy: busy.map(b => ({ study: false, ...b })), prefs: resolvePrefs(settings), now: 9 * 60, days: 7, weekday0: 1, from: 9 * 60, to: 1440 })[0];
const at = (h: number, m = 0) => h * 60 + m;

test('capacity: every minute of study hours counted once, as committed, break, productive or unusable', () => {
  // 6–8 PM, 50-minute sittings with 10-minute breaks: two sittings and their breaks.
  expect(day0([])).toMatchObject({ windowMinutes: 120, committedMinutes: 0, productiveMinutes: 100, breakMinutes: 20, unusableMinutes: 0 });
  // An event 6:30–7: 30 committed; 30 minutes before it is one short sitting, the last hour one sitting and its break.
  expect(day0([{ start: at(18, 30), end: at(19) }])).toMatchObject({ committedMinutes: 30, productiveMinutes: 80, breakMinutes: 10, unusableMinutes: 0 });
  // Overlapping events count once: 6:30–7:15 is 45 minutes, not 60.
  expect(day0([{ start: at(18, 30), end: at(19) }, { start: at(18, 45), end: at(19, 15) }])).toMatchObject({ committedMinutes: 45 });
  for (const c of [day0([]), day0([{ start: at(18, 30), end: at(19) }]), day0([{ start: at(18), end: at(18, 50), study: true }])])
    expect(c.committedMinutes + c.breakMinutes + c.productiveMinutes + c.unusableMinutes).toBe(c.windowMinutes);
});

test('capacity: another study block keeps its break after it, and counts toward the daily limit', () => {
  const block = [{ start: at(18), end: at(18, 50), study: true }];
  expect(day0(block)).toMatchObject({ committedMinutes: 50, breakMinutes: 20, productiveMinutes: 50 });
  const limited = day0(block, { ...BREAKS, schedule: { ...BREAKS.schedule, maxPerDay: 60 } });
  expect(limited.productiveMinutes).toBe(10);
  expect(limited.unusableMinutes).toBe(40);
});

test('capacity: the forecast’s open time is the scheduler’s productive time, day by day', () => {
  const f = forecastFrom(source({ settings: BREAKS, busy: [{ start: pst('2026-12-07', '18:30'), end: pst('2026-12-07', '19:00') }] }));
  const d = f.dailyBreakdown[0];
  expect(d).toMatchObject({ windowMinutes: 120, committedMinutes: 30, productiveMinutes: 80, availableMinutes: 80 });
  expect(f.availableMinutes).toBe(f.dailyBreakdown.reduce((s, x) => s + x.productiveMinutes, 0));
  // Breaks aren't open time: six more evenings of 100 minutes each.
  expect(f.availableMinutes).toBe(80 + 6 * 100);
});

// ── Overdue ───────────────────────────────────────────────────────────────

test('overdue: work Soma plans is placed as soon as possible from now, never in the past; work it doesn’t is shown apart', () => {
  const planned = todo('Lab report', pst('2026-12-05', '23:59'), { id: 'late', estimatedMinutes: 90 });
  const mine = todo('Reading notes', pst('2026-11-20', '23:59'), { id: 'old', estimatedMinutes: 60, autoSchedule: null });
  const src = source({ todos: [planned, mine] });
  const input = normalize(src);
  const sim = simulate(input);
  for (const p of sim.result.place) expect(p.start).toBeGreaterThanOrEqual(input.nowWall);
  const f = forecastFrom(src);
  expect(f.tasks.find(t => t.id === 'late')).toMatchObject({ overdue: true, level: 'overdue', managed: true, outside: false });
  expect(f.tasks.find(t => t.id === 'late')!.scheduledOnTimeMinutes).toBe(90);
  // Three weeks overdue and Soma doesn't plan it: kept (no cut-off), not in the week's totals.
  expect(f.tasks.find(t => t.id === 'old')).toMatchObject({ overdue: true, level: 'overdue', managed: false, outside: true });
  expect(f.planningMinutes).toBe(90);
  expect(f.dataStatus.overdue).toMatchObject({ actionable: 1, lowerMinutes: 60, upperMinutes: 60 });
  expect(f.taskRisks.map(t => t.id).sort()).toEqual(['late', 'old']);
});

// ── Calendar states ───────────────────────────────────────────────────────

test('calendar: connected with events, connected and empty, not connected, failed, stale', () => {
  const t = [todo('Essay', pst('2026-12-09', '23:59'), { id: 'e', estimatedMinutes: 60 })];
  const event = [{ start: pst('2026-12-07', '18:00'), end: pst('2026-12-07', '19:00') }];
  const ok = forecastFrom(source({ todos: t, busy: event, calendar: 'ok' }));
  const empty = forecastFrom(source({ todos: t, calendar: 'empty' }));
  const none = forecastFrom(source({ todos: t, calendar: 'none' }));
  const failed = forecastFrom(source({ todos: t, calendar: 'failed' }));
  const stale = forecastFrom(source({ todos: t, busy: event, calendar: 'stale', calendarReadAt: pst('2026-12-07', '07:00') }));
  expect([ok, empty, none].map(f => f.dataStatus.complete)).toEqual([true, true, true]);
  // Not connected doesn't block the forecast, and isn't a verified free week: the state says so.
  expect(none.status).toBe('on-track');
  expect(none.dataStatus.calendar).toBe('none');
  expect(ok.availableMinutes).toBe(empty.availableMinutes - 60);
  // Failed: no events to go on, so "fits" can't be confirmed.
  expect(failed.dataStatus.complete).toBe(false);
  expect(failed.tasks[0].level).toBe('unknown');
  // Stale: the last good read still holds its time; the data is partial, the answer isn't unknown.
  expect(stale.dataStatus.complete).toBe(false);
  expect(stale.tasks[0].level).toBe('fits');
  expect(stale.availableMinutes).toBe(ok.availableMinutes);
});

// ── One study-hours source ────────────────────────────────────────────────

test('availability: every planner reads the settings row the same way (taskScheduler availabilityFrom)', () => {
  expect(availabilityFrom(null)).toBeNull();
  expect(availabilityFrom({ theme: 'dark' })).toBeNull();
  expect(availabilityFrom({ studyWindow: { start: '18:00', end: '20:00' }, schedule: { maxPerDay: 120 }, chunks: { min: 25 }, invadePersonalTime: true, theme: 'dark' }))
    .toEqual({ studyWindow: { start: '18:00', end: '20:00' }, schedule: { maxPerDay: 120 }, chunks: { min: 25 }, invadePersonalTime: true });
  // The extension's scheduler and forecast read it through the same function.
  expect(read('extension/schedule.js')).toContain('S.availabilityFrom(');
  expect(read('extension/forecast-service.js')).toContain('F.availabilityFrom(');
  // The app's forecast uses the canonical source, never its own read of the row.
  const fd = read('src/lib/forecastData.ts');
  expect(fd).toContain('availabilityFor(userId, { write: false })');
  expect(fd).not.toMatch(/from\('settings'\)/);
});

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
type Row = Record<string, unknown>;
const BASE = { onboardingCompleted: true, theme: 'light' };
const W = (start: string, end: string) => ({ studyWindow: { start, end } });

/** The app, signed in, with the settings row in memory (and a switch to make it unreachable). */
async function app(page: Page, remote: Row, local: { settings?: Row; meta?: Row | null } = {}) {
  const state = { settings: { ...BASE, ...remote } as Row, offline: false, writes: [] as Row[] };
  await page.route('**/api/**', route => route.fulfill({ json: { connections: [] } }));
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  await page.addInitScript(([account, settings, meta]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: account }));
    localStorage.setItem('soma_local_owner', (account as { id: string }).id);
    if (settings) localStorage.setItem('soma_settings', JSON.stringify(settings));
    if (meta) localStorage.setItem('soma_availability_meta', JSON.stringify(meta));
  }, [account, local.settings ? { ...BASE, ...local.settings } : null, local.meta ?? null] as const);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') {
      if (state.offline) return route.abort('internetdisconnected');
      if (req.method() === 'GET') return route.fulfill({ json: { data: state.settings } });
      const data = (req.postDataJSON() as { data: Row }).data;
      state.writes.push(data); state.settings = data;
      return route.fulfill({ json: null });
    }
    return route.fulfill({ json: req.method() === 'GET' ? (req.headers().accept?.includes('vnd.pgrst.object') ? null : []) : null });
  });
  await page.goto('/');
  return state;
}
type Avail = typeof import('../src/lib/availability');
const sync = (page: Page, write = true) => page.evaluate(async ([id, w]) => { const m: Avail = await import('/src/lib/availability.ts'); return m.syncAvailability(id as string, { write: w as boolean }); }, [account.id, write] as const);
const deviceHours = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('soma_settings') ?? '{}').studyWindow);
const meta = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('soma_availability_meta') ?? 'null'));

test('availability: newer hours from another device replace this device’s older copy; nothing is written back', async ({ page }) => {
  const state = await app(page, { ...W('18:00', '20:00'), availabilityUpdatedAt: '2026-12-05T10:00:00.000Z' },
    { settings: W('09:00', '17:00'), meta: { userId: account.id, stamp: '2026-12-01T10:00:00.000Z' } });
  const r = await sync(page);
  expect(r).toMatchObject({ source: 'synced', pending: false, offline: false, conflict: false });
  expect(await deviceHours(page)).toEqual({ start: '18:00', end: '20:00' });
  expect((await meta(page)).stamp).toBe('2026-12-05T10:00:00.000Z');
  expect(state.writes).toEqual([]);
});

test('availability: a change here goes to the account with a stamp; offline it stays pending here, is used here, and goes up on the next sync', async ({ page }) => {
  test.setTimeout(60_000);   // supabase-js retries a failed read for several seconds before giving up
  const state = await app(page, { ...W('18:00', '20:00'), availabilityUpdatedAt: '2026-12-05T10:00:00.000Z' });
  await sync(page);
  state.offline = true;
  const saved = await page.evaluate(async id => { const m: Avail = await import('/src/lib/availability.ts'); return m.saveAvailability(id, { studyWindow: { start: '16:00', end: '21:00' } }); }, account.id);
  expect(saved).toEqual({ synced: false });
  expect(await deviceHours(page)).toEqual({ start: '16:00', end: '21:00' });
  expect(await meta(page)).toMatchObject({ pending: true, base: '2026-12-05T10:00:00.000Z' });
  expect(await sync(page)).toMatchObject({ source: 'device', pending: true, offline: true });
  expect(state.writes).toEqual([]);
  state.offline = false;
  expect(await sync(page)).toMatchObject({ source: 'synced', pending: false });
  expect(state.settings.studyWindow).toEqual({ start: '16:00', end: '21:00' });
  expect(typeof state.settings.availabilityUpdatedAt).toBe('string');
  expect(state.settings.theme).toBe('light');                     // the rest of the row stays
  expect((await meta(page)).pending).toBeUndefined();
});

test('availability: a pending change made before the account changed elsewhere isn’t sent or lost: the account’s wins, Settings asks which to keep', async ({ page }) => {
  const state = await app(page, { ...W('18:00', '20:00'), availabilityUpdatedAt: '2026-12-06T10:00:00.000Z' },
    { settings: W('07:00', '12:00'), meta: { userId: account.id, stamp: '2026-12-01T10:00:00.000Z', pending: true, base: '2026-12-01T10:00:00.000Z' } });
  const r = await sync(page);
  expect(r).toMatchObject({ source: 'synced', conflict: true });
  expect(await deviceHours(page)).toEqual({ start: '18:00', end: '20:00' });
  expect((await meta(page)).conflict.studyWindow).toEqual({ start: '07:00', end: '12:00' });
  expect(state.writes).toEqual([]);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Scheduling', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Keep the account’s hours' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use this device’s hours' })).toBeVisible();
  await page.getByRole('button', { name: 'Use this device’s hours' }).click();
  await expect.poll(() => (state.settings.studyWindow as Row | undefined)?.start).toBe('07:00');
  await expect(page.getByRole('button', { name: 'Use this device’s hours' })).toHaveCount(0);
});

test('availability: a device from before this contract: the account’s hours win and a different copy here is kept to choose; an account with none gets this device’s (never from a forecast)', async ({ page }) => {
  const state = await app(page, W('18:00', '20:00'), { settings: W('09:00', '17:00') });
  await sync(page);
  expect(await deviceHours(page)).toEqual({ start: '18:00', end: '20:00' });
  expect((await meta(page)).conflict.studyWindow).toEqual({ start: '09:00', end: '17:00' });
  expect(state.writes).toEqual([]);
  // An account without hours, a device with them and no record: a forecast's read writes nothing.
  state.settings = { ...BASE };
  await page.evaluate(() => { localStorage.removeItem('soma_availability_meta'); const s = JSON.parse(localStorage.getItem('soma_settings')!); s.studyWindow = { start: '10:00', end: '14:00' }; localStorage.setItem('soma_settings', JSON.stringify(s)); });
  expect(await sync(page, false)).toMatchObject({ source: 'device' });
  expect(state.writes).toEqual([]);
  // A scheduler run may: this device's hours become the account's.
  expect(await sync(page, true)).toMatchObject({ source: 'synced' });
  expect(state.settings.studyWindow).toEqual({ start: '10:00', end: '14:00' });
});

test('availability: another account’s copy on this browser is never used or sent', async ({ page }) => {
  test.setTimeout(45_000);
  const state = await app(page, W('18:00', '20:00'), { settings: W('05:00', '06:00'), meta: { userId: 'someone-else', stamp: null, pending: true, base: null } });
  expect(await sync(page)).toMatchObject({ source: 'synced' });
  expect(await deviceHours(page)).toEqual({ start: '18:00', end: '20:00' });
  expect(state.writes).toEqual([]);
  // Can't reach the account, and the copy here is someone else's: Soma's default, not theirs.
  await page.evaluate(() => localStorage.setItem('soma_availability_meta', JSON.stringify({ userId: 'someone-else', stamp: null })));
  state.offline = true;
  expect(await sync(page)).toMatchObject({ availability: null, source: 'default', offline: true });
});

test('availability: the forecast shows a change of study hours at once (its cache drops on the change)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00-08:00'));
  await app(page, { ...W('18:00', '20:00'), schedule: { usual: 120, longest: 120, breakMinutes: 0 } });
  const open = () => page.evaluate(async id => { const m = await import('/src/lib/forecastData.ts'); const e = await m.loadForecast(id); return e?.forecast?.availableMinutes ?? e?.error ?? 'no entry'; }, account.id);
  await expect.poll(open).toBe(14 * 60);
  await page.evaluate(async id => { const m: Avail = await import('/src/lib/availability.ts'); await m.saveAvailability(id, { studyWindow: { start: '18:00', end: '21:00' }, schedule: { usual: 120, longest: 120, breakMinutes: 0 } }); }, account.id);
  expect(await open()).toBe(21 * 60);
});

test('calendar (app): not connected, connected and empty, with events, and a failed read after a good one (stale, its events kept)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00-08:00'));
  const cal = { reply: { events: [] as Row[], incomplete: false, connected: 0 } as Row | null };
  await app(page, { ...W('18:00', '20:00'), schedule: { usual: 120, longest: 120, breakMinutes: 0 } });
  await page.route('**/api/google-calendar-events', route => cal.reply ? route.fulfill({ json: cal.reply }) : route.fulfill({ status: 500, json: { error: 'x' } }));
  const read = () => page.evaluate(async id => { const m = await import('/src/lib/forecastData.ts'); m.invalidateForecast(); const e = await m.loadForecast(id); return e?.forecast ? { calendar: e.forecast.dataStatus.calendar, open: e.forecast.availableMinutes, complete: e.forecast.dataStatus.complete } : e?.error; }, account.id);
  expect(await read()).toMatchObject({ calendar: 'none', open: 14 * 60, complete: true });
  cal.reply = { events: [], incomplete: false, connected: 1 };
  expect(await read()).toMatchObject({ calendar: 'empty', complete: true });
  cal.reply = { events: [{ id: 'ev', summary: 'Lab', start: { dateTime: '2026-12-08T18:00:00-08:00' }, end: { dateTime: '2026-12-08T19:00:00-08:00' }, source: { connectionId: 'c', calendarId: 'k' } }], incomplete: false, connected: 1 };
  expect(await read()).toMatchObject({ calendar: 'ok', open: 13 * 60 });
  cal.reply = null;
  expect(await read()).toMatchObject({ calendar: 'stale', open: 13 * 60, complete: false });
});
