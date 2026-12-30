import { test, expect } from '@playwright/test';
import { setup, idOf, ask, at, type Row } from './event-day';

// Reported 2026-12-11: "im gonna do some more practice final 1 (2019) right
// now". Soma moved the block he had logged 116 min on to now, taking its
// history with it. A block with Focus time counted for it is a record of work
// done: it stays where it is (ending now if it's on now), and the new time
// gets another block of the same task, not a new task.

const TODAY = new Date(at('12:00')).toLocaleDateString('en-CA');
const USER = '11111111-1111-4111-8111-111111111111';
const TITLE = 'Practice Final 1 (2019)';
const seed = (from: string, to: string, focus: [string, string, number]) => (db: Record<string, Row[]>) => {
  db.todos.push({ id: 't-pf', user_id: USER, text: TITLE, subject_id: 'phys', status: 'in_progress', date: TODAY });
  db.todo_sessions.push({ id: 's-pf', user_id: USER, todo_id: 't-pf', date: TODAY, start_time: at(from), end_time: at(to) });
  db.timer_sessions.push({ id: 'focus-pf', user_id: USER, subject_id: 'phys', subject_name: 'Physics 5A', task_text: TITLE, date: TODAY, start_time: at(focus[0]), end_time: at(focus[1]), duration_seconds: focus[2] * 60 });
};
const moreNow = (ctx: Parameters<typeof idOf>[0]) => ({
  reply: "I'll add another Practice Final 1 block from now.",
  changes: [{ action: 'move', id: idOf(ctx, TITLE), date: TODAY, after: 'now', minutes: 60 }],
});
// The plan is put in order again after an accept; what the checks see must be
// what's left once that's done, or a slow computer passes where a fast one
// fails (it did until 2026-12-30: an extra 15 min was added a moment later).
const settled = (page: import('@playwright/test').Page) => page.clock.runFor(4000);
const patches = async (page: import('@playwright/test').Page, db: Record<string, Row[]>) => page.route('https://soma-regression.supabase.co/rest/v1/todo_sessions*', route => {
  const req = route.request();
  if (req.method() !== 'PATCH' && req.method() !== 'DELETE') return route.fallback();
  const id = new URL(req.url()).searchParams.get('id')?.slice(3);
  const row = db.todo_sessions.find(r => r.id === id);
  if (row && req.method() === 'PATCH') Object.assign(row, req.postDataJSON());
  if (row && req.method() === 'DELETE') db.todo_sessions.splice(db.todo_sessions.indexOf(row), 1);
  return route.fulfill({ json: null });
});

test('more of a logged block "right now" adds a new block of the task; the logged one stays', async ({ page }) => {
  // Planned 19:00–20:30, worked 19:05–20:25; it's 21:00, so that block is over.
  const db = await setup(page, moreNow, seed('19:00', '20:30', ['19:05', '20:25', 80]), '21:00');
  await patches(page, db);
  await ask(page, `im gonna do some more ${TITLE.toLowerCase()} right now`);
  await expect(page.locator('[data-kind=suggestion]').first()).toContainText('stays put with its 80 min logged');
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => db.todo_sessions.some(s => s.todo_id === 't-pf' && s.start_time === at('21:00'))).toBe(true);
  const old = db.todo_sessions.find(s => s.id === 's-pf')!;
  expect([old.start_time, old.end_time]).toEqual([at('19:00'), at('20:30')]);
  // The 15-min rest the app had put at 9:15 is part of the new block now.
  await expect.poll(() => db.todo_sessions.filter(s => s.todo_id === 't-pf').map(s => s.start_time).sort()).toEqual([at('19:00'), at('21:00')]);
  // Same task, not a second task with the same name.
  expect(db.todos.filter(t => t.text === TITLE)).toHaveLength(1);
});

test('a logged block still on now ends now, and the new block starts there', async ({ page }) => {
  // Planned 20:00–22:00, focused 20:00–20:50 and saved; it's 21:00.
  const db = await setup(page, moreNow, seed('20:00', '22:00', ['20:00', '20:50', 50]), '21:00');
  await patches(page, db);
  await ask(page, `doing more ${TITLE.toLowerCase()} now`);
  await expect(page.locator('[data-kind=suggestion]').first()).toContainText('that one ends at 9:00');
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => db.todo_sessions.filter(s => s.todo_id === 't-pf').length).toBe(2);
  await settled(page);
  expect(db.todo_sessions.filter(s => s.todo_id === 't-pf')).toHaveLength(2);
  const old = db.todo_sessions.find(s => s.id === 's-pf')!;
  expect(old.start_time).toBe(at('20:00'));
  await expect.poll(() => db.todo_sessions.find(s => s.id === 's-pf')!.end_time).toBe(at('21:00'));
  expect(db.todo_sessions.find(s => s.todo_id === 't-pf' && s.id !== 's-pf')!.start_time).toBe(at('21:00'));
});

test('a block with no logged time still moves as before', async ({ page }) => {
  const db = await setup(page, moreNow, (d) => { d.todos.push({ id: 't-pf', user_id: USER, text: TITLE, subject_id: 'phys', status: 'nothing', date: TODAY }); d.todo_sessions.push({ id: 's-pf', user_id: USER, todo_id: 't-pf', date: TODAY, start_time: at('22:00'), end_time: at('23:00') }); }, '21:00');
  await ask(page, `${TITLE.toLowerCase()} right now`);
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => db.todo_sessions.find(s => s.id === 's-pf')?.start_time).toBe(at('21:00'));
  expect(db.todo_sessions.filter(s => s.todo_id === 't-pf')).toHaveLength(1);
});

test('sent as a new block of the same name, it is still another block of the logged task', async ({ page }) => {
  const db = await setup(page, () => ({ reply: "I'll add another block from now.", blocks: [{ title: TITLE, subject: 'Physics 5A', date: TODAY, after: 'now', minutes: 60 }] }), seed('20:00', '22:00', ['20:00', '20:50', 50]), '21:00');
  await patches(page, db);
  await ask(page, `doing more ${TITLE.toLowerCase()} now`);
  await expect(page.locator('article', { hasText: 'stays put with its 50 min logged' }).first()).toBeVisible();
  await page.getByRole('button', { name: /Accept all/ }).click();
  await expect.poll(() => db.todo_sessions.filter(s => s.todo_id === 't-pf').map(s => s.start_time).sort()).toEqual([at('20:00'), at('21:00')]);
  await settled(page);
  expect(db.todo_sessions.filter(s => s.todo_id === 't-pf')).toHaveLength(2);
  expect(db.todo_sessions.find(s => s.id === 's-pf')!.end_time).toBe(at('21:00'));
  expect(db.todos.filter(t => t.text === TITLE)).toHaveLength(1);
});
