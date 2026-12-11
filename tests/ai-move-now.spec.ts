import { test, expect } from '@playwright/test';
import { setup, idOf, ask, at, type Row } from './event-day';

// Reported 2026-12-10: "i want to do physics reading 14 right now". Soma said
// it would move the reading to now and shift HW 10 Review, but the card put
// the reading at 7:50 PM ("First open time"), ten minutes before where it
// already was. The model sent "after":"now" with no end; the app took that as
// a lower bound and looked for the first gap, which was tonight. "Right now"
// is a time the student stated: the work goes there, and what's in the way
// moves.

const TODAY = new Date(at('12:00')).toLocaleDateString('en-CA');
const USER = '11111111-1111-4111-8111-111111111111';
const block = (db: Record<string, Row[]>, id: string, text: string, from: string, to: string, extra: Row = {}) => {
  db.todos.push({ id: `t-${id}`, user_id: USER, text, subject_id: 'phys', status: 'nothing', date: TODAY });
  db.todo_sessions.push({ id: `s-${id}`, user_id: USER, todo_id: `t-${id}`, date: TODAY, start_time: at(from), end_time: at(to), ...extra });
};
const board = (d: Record<string, Row[]>) => {
  // On now since 12:45, never started; then the day is full until the reading.
  block(d, 'hw', 'HW 10 Review', '12:45', '13:55');
  block(d, 'fill1', 'Final Exam review', '15:00', '16:00');
  block(d, 'fill2', 'Review Week 5-9', '19:00', '20:00');
  block(d, 'read', 'Physics reading: 14 Special Relativity', '20:00', '21:00');
};
const startOf = (db: Record<string, Row[]>, id: string) => db.todo_sessions.find(s => s.id === id)?.start_time;
const moveNow = (minutes?: number) => (ctx: Parameters<typeof idOf>[0]) => ({
  reply: "I'll move Physics reading 14 to right now.",
  changes: [{ action: 'move', id: idOf(ctx, 'Physics reading: 14 Special Relativity'), date: TODAY, after: 'now', ...(minutes ? { minutes } : {}) }],
});

test('"do the reading right now" puts it at now, and the block on now moves out of the way', async ({ page }) => {
  const db = await setup(page, moveNow(60), board, '13:00');
  await ask(page, 'i want to do physics reading 14 right now');
  await expect(page.getByRole('log')).toContainText('right now');
  await expect(page.getByText(/First open time/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => startOf(db, 's-read')).toBe(at('13:00'));
  expect(db.todo_sessions.find(s => s.id === 's-read')!.end_time).toBe(at('14:00'));
  // HW 10 Review wasn't started, so it moves off the reading's time.
  expect(startOf(db, 's-hw')).not.toBe(at('12:45'));
});

test('with no length given, "right now" keeps the block\'s own length', async ({ page }) => {
  const db = await setup(page, moveNow(), board, '13:00');
  await ask(page, 'physics reading 14 now');
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => startOf(db, 's-read')).toBe(at('13:00'));
  expect(db.todo_sessions.find(s => s.id === 's-read')!.end_time).toBe(at('14:00'));
});

test('"not now" is not a start-now request', async ({ page }) => {
  const db = await setup(page, moveNow(60), board, '13:00');
  await ask(page, "i can't do the physics reading now, move it");
  await expect(page.getByRole('log')).toContainText('right now');
  // Placed by the app, after now; not pinned at the current minute.
  await expect(page.getByText(/1:00\s?PM.2:00\s?PM/)).toHaveCount(0);
  expect(startOf(db, 's-read')).toBe(at('20:00'));
});

// The suggestion card was boxed with the block it moved ("50 min overlap"),
// with "Proposal ·" in front of its reason. Now it's a row of its own.
test('a move suggestion is its own row, never in an overlap box with the block it moves', async ({ page }) => {
  await setup(page, ctx => ({ reply: 'Moving it.', changes: [{ action: 'move', id: idOf(ctx, 'Physics reading: 14 Special Relativity'), date: TODAY, after: '21:00', minutes: 60 }] }), board, '13:00');
  await ask(page, 'move the physics reading a bit later');
  const row = page.locator('[data-kind=suggestion]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Move here?');
  await expect(row).toContainText('Moves from 8:00 PM–9:00 PM');
  await expect(row).not.toContainText('Proposal');
  await expect(page.getByRole('group', { name: 'Overlapping commitments' }).locator('[data-kind=suggestion]')).toHaveCount(0);
  // The block it would move stays where it is, marked, until Accept.
  await expect(page.locator('article[data-moving]')).toContainText('Physics reading: 14 Special Relativity');
  await row.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(page.locator('[data-kind=suggestion]')).toHaveCount(0);
});
