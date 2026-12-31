import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The planning code the iPhone app runs (src/native/core.ts), built the way
 * the app gets it and asked the way the app asks. A change to the website that
 * would break the app fails here, without a Mac or a simulator. The app's own
 * tests are in ios/SomaUITests.
 */
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com' };
const now = new Date(), pad = (n: number) => String(n).padStart(2, '0');
const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const iso = (time: string) => new Date(`${date}T${time}:00`).toISOString();
type Row = Record<string, unknown>;
type Answer = { ok?: unknown; error?: string };
type Plan = { today: string; days: { date: string; plannedMinutes: number; blocks: { id: string; title: string; start: string; done: boolean; canCheck: boolean; color: string }[] }[]; courses: { id: string; name: string }[] };

let script = '';
test.beforeAll(() => {
  const out = mkdtempSync(join(tmpdir(), 'soma-core-'));
  execFileSync('npx', ['vite', 'build', '-c', 'ios/core/vite.config.ts', '--outDir', out, '--logLevel', 'error']);
  script = readFileSync(join(out, 'core.js'), 'utf8');
});

async function app(page: Page, settings: Row = {}) {
  const state = {
    token: 'fresh' as string | null, sent: [] as string[], status: 'active', settingsStatus: 200, created: new Date().toISOString(),
    tables: {
      settings: [{ user_id: user.id, data: { onboardingCompleted: true, canvasIcalUrl: 'https://private.example/feed', ...settings } }],
      subjects: [{ id: 'biology', user_id: user.id, name: 'Biology', color: '#66bb6a', archived: false }],
      todos: [{ id: 'review', user_id: user.id, text: 'Cell review', subject_id: 'biology', status: 'nothing', date, estimated_minutes: 45 }],
      todo_sessions: [{ id: 'slot', user_id: user.id, todo_id: 'review', date, start_time: iso('09:00'), end_time: iso('09:45') }],
      timer_sessions: [],
    } as Record<string, Row[]>,
  };
  await page.clock.install({ time: new Date(`${date}T08:00:00`) });
  await page.route('https://app.example/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Soma</title>' }));
  await page.route('https://app.example/api/**', r => r.fulfill({ json: r.request().url().endsWith('stripe') ? { status: state.status } : { events: [], incomplete: false } }));
  await page.route('https://db.example/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    state.sent.push(req.headers().authorization ?? 'none');
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { ...user, created_at: state.created } });
    if (table === 'settings' && state.settingsStatus !== 200) return route.fulfill({ status: state.settingsStatus, json: { message: 'down' } });
    const one = req.headers().accept?.includes('vnd.pgrst.object');
    if (req.method() === 'GET') { const rows = state.tables[table] ?? []; return route.fulfill({ json: one ? rows[0] ?? null : rows }); }
    if (req.method() === 'DELETE') { const id = url.searchParams.get('id')?.replace('eq.', ''), gone = (state.tables[table] ?? []).filter(r => r.id === id); state.tables[table] = (state.tables[table] ?? []).filter(r => !gone.includes(r)); return route.fulfill({ json: gone }); }
    if (req.method() === 'POST') for (const item of [req.postDataJSON()].flat() as Row[]) {
      const key = table === 'settings' ? 'user_id' : 'id', rows = state.tables[table] ??= [], old = rows.find(r => r[key] === item[key]);
      if (old) Object.assign(old, item); else rows.push(item);
    }
    return route.fulfill({ json: [] });
  });
  await page.exposeFunction('nativeToken', () => state.token);
  await page.goto('https://app.example/');
  await page.evaluate(host => {
    const w = window as unknown as { __SOMA_HOST__: unknown; webkit: unknown; nativeToken: () => Promise<string | null> };
    w.__SOMA_HOST__ = host;
    w.webkit = { messageHandlers: { somaToken: { postMessage: () => w.nativeToken() } } };
  }, { url: 'https://db.example', key: 'public', userId: user.id, email: user.email });
  await page.addScriptTag({ content: script });
  const ask = async (name: string, ...args: unknown[]) => JSON.parse(await page.evaluate(
    ([n, a]) => (window as unknown as { soma: Record<string, (...x: unknown[]) => Promise<string>> }).soma[n as string](...a as unknown[]), [name, args] as const)) as Answer;
  return { state, ask };
}

test('the plan reaches the app, with the app’s own sign-in', async ({ page }) => {
  const { state, ask } = await app(page, { university: { name: 'Stanford University' }, timeFormat: '24h' });
  expect((await ask('open')).ok).toMatchObject({ set: true, university: 'Stanford University', timeFormat: '24h', colors: null });
  const plan = (await ask('plan', 0, 7)).ok as Plan;
  expect(plan.today).toBe(date);
  expect(plan.days).toHaveLength(7);
  expect(plan.days[0].blocks).toEqual([expect.objectContaining({ title: 'Cell review', start: iso('09:00'), done: false, canCheck: true, color: '#66bb6a' })]);
  expect(plan.days[0].plannedMinutes).toBe(45);
  expect(plan.courses).toEqual([{ id: 'biology', name: 'Biology', color: '#66bb6a' }]);
  expect(new Set(state.sent)).toEqual(new Set(['Bearer fresh']));
});

test('a check-off is saved, and can be taken back', async ({ page }) => {
  const { state, ask } = await app(page);
  await ask('open');
  const read = async () => ((await ask('plan', 0, 1)).ok as Plan).days[0].blocks[0];
  const block = await read();
  expect(await ask('check', block.id, date, true)).toEqual({ ok: null });
  expect(state.tables.todos[0].status).toBe('done');
  expect((await read()).done).toBe(true);
  expect(await ask('check', block.id, date, false)).toEqual({ ok: null });
  expect(state.tables.todos[0].status).toBe('nothing');
  expect(await ask('check', 'gone', date, true)).toEqual({ error: 'changed_elsewhere' });
});

test('signed out, the shared code reads nothing', async ({ page }) => {
  const { state, ask } = await app(page);
  state.token = null;
  for (const [name, ...args] of [['open'], ['plan', 0, 7], ['check', 'x', date, true], ['refresh'], ['saveColors', 'soma'], ['locked']] as const) expect(await ask(name, ...args)).toEqual({ error: 'signed_out' });
  expect(state.sent).toEqual([]);
});

test('colors save without losing the rest, and never after a failed read', async ({ page }) => {
  const { state, ask } = await app(page);
  await ask('open');
  expect(await ask('saveColors', 'soma')).toEqual({ ok: null });
  expect(state.tables.settings[0].data).toMatchObject({ colors: 'soma', canvasIcalUrl: 'https://private.example/feed', onboardingCompleted: true });
  // The Canvas link is private: the app's copy of the settings never holds it.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('private.example');
  state.settingsStatus = 500;
  expect((await ask('saveColors', 'berkeley.edu')).error).toBeTruthy();
  expect(state.tables.settings[0].data).toMatchObject({ colors: 'soma', canvasIcalUrl: 'https://private.example/feed' });
});

test('closed to the same subscriptions as the website', async ({ page }) => {
  const { state, ask } = await app(page);
  for (const [status, says] of [['active', null], ['trialing', null], ['free', null], ['past_due', 'payment'], ['unpaid', 'payment'], ['canceled', 'ended']] as const) {
    state.status = status;
    expect(await ask('locked'), status).toEqual({ ok: says });
  }
  // Billing couldn't be checked: that may be someone who pays.
  await page.route('https://app.example/api/stripe', r => r.fulfill({ status: 500 }));
  expect(await ask('locked')).toEqual({ ok: null });
});

test('a block moved on the phone moves on the website, and removing it keeps the task', async ({ page }) => {
  const { state, ask } = await app(page);
  await ask('open');
  const block = ((await ask('plan', 0, 1)).ok as Plan).days[0].blocks[0];
  expect(await ask('blockSave', { id: block.id, was: date, title: 'Cell review', courseId: 'biology', day: date, start: '14:30', minutes: 60 })).toEqual({ ok: null });
  expect(state.tables.todo_sessions[0]).toMatchObject({ todo_id: 'review', start_time: iso('14:30'), end_time: iso('15:30') });
  // Words for the student come back as themselves, and nothing is saved.
  expect(await ask('blockSave', { id: null, title: '  ', day: date, start: null, minutes: 30 })).toEqual({ error: 'say:Give it a name.' });
  expect(await ask('blockSave', { id: 'gone', title: 'x', day: date, start: null, minutes: 30 })).toEqual({ error: 'changed_elsewhere' });
  expect(state.tables.todos).toHaveLength(1);
  expect(await ask('blockRemove', block.id, date, false)).toEqual({ ok: null });
  expect(state.tables.todo_sessions).toEqual([]);
  expect(state.tables.todos).toHaveLength(1);
});

test('pushed back from the Lock Screen: a quarter of an hour, or to Soma’s next open time', async ({ page }) => {
  const { state, ask } = await app(page, { studyWindow: { start: '09:00', end: '22:00' } });
  state.tables.todos.push({ id: 'lab', user_id: user.id, text: 'Lab report', subject_id: 'biology', status: 'nothing', date, estimated_minutes: 60 });
  state.tables.todo_sessions.push({ id: 'lab-slot', user_id: user.id, todo_id: 'lab', date, start_time: iso('10:00'), end_time: iso('11:00') });
  await page.clock.setFixedTime(new Date(`${date}T09:02:00`));
  await ask('open');
  // From now, on a five-minute mark, and as long as it was.
  expect(await ask('blockLater', 'slot', date, 15)).toEqual({ ok: { start: iso('09:20') } });
  expect(state.tables.todo_sessions.find(s => s.id === 'slot')).toMatchObject({ start_time: iso('09:20'), end_time: iso('10:05') });
  // Rescheduled: after the time it had, and clear of the other work.
  const answer = await ask('blockLater', 'slot', date, null);
  expect(answer.error).toBeUndefined();
  const at = (answer.ok as { start: string }).start;
  const lab = state.tables.todo_sessions.find(s => s.id === 'lab-slot')!, moved = state.tables.todo_sessions.find(s => s.id === 'slot')!;
  expect(moved.start_time).toBe(at);
  expect(+new Date(at)).toBeGreaterThanOrEqual(+new Date(iso('10:05')));
  expect(+new Date(at) >= +new Date(lab.end_time as string) || +new Date(moved.end_time as string) <= +new Date(lab.start_time as string)).toBe(true);
  expect(await ask('blockLater', 'gone', date, 15)).toEqual({ error: 'changed_elsewhere' });
});

test('the evening: a streak that could end, and one thing to move off a day with a lot', async ({ page }) => {
  const { state, ask } = await app(page, { studyWindow: { start: '09:00', end: '22:00' }, schedule: { maxPerDay: 0 } });
  const day = (n: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const on = (n: number, time: string) => new Date(`${day(n)}T${time}:00`).toISOString();
  const work = (id: string, text: string, from: string, to: string, minutes: number, more: Row = {}) => {
    state.tables.todos.push({ id, user_id: user.id, text, subject_id: 'biology', status: 'nothing', date: day(1), estimated_minutes: minutes, ...more });
    state.tables.todo_sessions.push({ id: `${id}-slot`, user_id: user.id, todo_id: id, date: day(1), start_time: on(1, from), end_time: on(1, to) });
  };
  work('essay', 'Essay draft', '09:00', '12:00', 180, { due_date: day(1), kind: 'homework' });
  work('cards', 'Flashcards', '13:00', '14:30', 90);
  await ask('open');
  type Nights = { streak: { days: number; today: boolean }; evenings: { day: string; minutes: number; due: string[]; first: { title: string; at: string } | null; offer: { id: string; title: string; to: string } | null }[] };
  let n = (await ask('nights')).ok as Nights;
  expect(n.streak).toEqual({ days: 0, today: false });
  expect(n.evenings.map(e => e.day)).toEqual([day(1), day(2), day(3)]);
  expect(n.evenings[0]).toMatchObject({ minutes: 270, due: ['Essay draft'], first: { title: 'Essay draft', at: on(1, '09:00') }, offer: null });

  // Studied the last three days, not today. And now tomorrow is a lot.
  for (const back of [-1, -2, -3]) state.tables.timer_sessions.push({ id: `s${back}`, user_id: user.id, date: day(back), subject_id: 'biology', task_text: 'Cell review', start_time: on(back, '10:00'), end_time: on(back, '11:00'), duration_seconds: 3600 });
  work('notes', 'Rewrite notes', '15:00', '16:00', 60);
  await page.evaluate(() => window.dispatchEvent(new Event('soma_insights_changed')));
  n = (await ask('nights')).ok as Nights;
  expect(n.streak).toEqual({ days: 3, today: false });
  // Never what's due that day; and it lands on another day.
  const offer = n.evenings[0].offer!;
  expect(n.evenings[0].minutes).toBe(330);
  expect(['Flashcards', 'Rewrite notes']).toContain(offer.title);
  expect(+new Date(offer.to)).toBeGreaterThanOrEqual(+new Date(on(2, '00:00')));
  // Saying yes puts it where the note said.
  expect(await ask('blockLater', offer.id, day(1), null, true)).toEqual({ ok: { start: offer.to } });
});

test('setup saves as it goes, and an account from before it never sees it', async ({ page }) => {
  const { state, ask } = await app(page, { onboardingCompleted: undefined });
  expect((await ask('setup')).ok).toMatchObject({ done: false, step: 1, birthYear: null });
  expect(await ask('setupStep', 2, 2007, null, null)).toEqual({ ok: null });
  // A university only counts for a college or grad student.
  expect(await ask('setupStep', 7, null, 'high', { name: 'Stanford University', country: 'US' })).toEqual({ ok: null });
  expect(state.tables.settings[0].data).toMatchObject({ setupStep: 7, birthYear: 2007, educationLevel: 'high', canvasIcalUrl: 'https://private.example/feed' });
  expect((state.tables.settings[0].data as Row).university).toBeUndefined();
  expect((await ask('setup')).ok).toMatchObject({ done: false, step: 7, education: 'high' });
  expect(await ask('setupDone')).toEqual({ ok: null });
  expect((await ask('setup')).ok).toMatchObject({ done: true });

  state.tables.settings = []; state.created = '2026-03-01T00:00:00Z';
  expect((await ask('setup')).ok).toMatchObject({ done: true });
});
