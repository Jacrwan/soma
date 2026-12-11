import { test, expect } from '@playwright/test';
import { setup, idOf, ask, type Row, type Ctx } from './event-day';

// Reported 2026-12-11, near midnight: "Schedule about 7 hours of Review Week
// 5-9 tomorrow, then midterm 1 Review after that, then HW 10 Review after
// that." Soma answered "there's no new request in your message, so I haven't
// changed anything", then asked about an unchecked block. An order on a named
// day had no anchor the app took (only "now", a time or an id), so the reply
// was sent back; the model read the app's retry note as the student's turn,
// and that reply, changing nothing, had no problems, so it was the one shown.

const d = new Date(); d.setDate(d.getDate() + 1);
const TOMORROW = d.toLocaleDateString('en-CA');
const on = (t: string) => new Date(`${TOMORROW}T${t}:00`).toISOString();
const USER = '11111111-1111-4111-8111-111111111111';
const board = (db: Record<string, Row[]>) => {
  db.subjects.push({ id: 'cs', user_id: USER, name: 'CS 61A', color: '#42a5f5', archived: false });
  db.todos.push({ id: 't-mid', user_id: USER, text: 'Midterm 1 Review', subject_id: 'cs', status: 'nothing', date: TOMORROW });
  db.todos.push({ id: 't-hw', user_id: USER, text: 'HW 10 Review', subject_id: 'phys', status: 'nothing', date: TOMORROW });
  db.todo_sessions.push({ id: 's-mid', user_id: USER, todo_id: 't-mid', date: TOMORROW, start_time: on('10:00'), end_time: on('11:00') });
  db.todo_sessions.push({ id: 's-hw', user_id: USER, todo_id: 't-hw', date: TOMORROW, start_time: on('13:00'), end_time: on('14:30') });
};
const MESSAGE = 'Schedule about 7 hours of Review Week 5-9 tomorrow, then midterm 1 Review after that, then HW 10 Review after that.';
const ordered = (anchor?: string) => (ctx: Ctx) => ({
  reply: 'Seven hours of Week 5-9 review first, then the midterm review, then HW 10.',
  blocks: [{ title: 'Review Week 5-9', subject: 'CS 61A', date: TOMORROW, minutes: 420 }],
  sequence: { ...(anchor ? { anchor } : {}), items: [0, idOf(ctx, 'Midterm 1 Review'), idOf(ctx, 'HW 10 Review')] },
});
const startOf = (db: Record<string, Row[]>, todo: string) => db.todo_sessions.find(s => s.todo_id === todo)?.start_time;

for (const [name, anchor] of [['its date', TOMORROW], ['"tomorrow"', 'tomorrow'], ['no anchor', undefined]] as const) {
  test(`an order on tomorrow (${name}) runs from the start of tomorrow's study hours, in order`, async ({ page }) => {
    const db = await setup(page, ordered(anchor), board, '23:40');
    await ask(page, MESSAGE);
    await expect(page.getByRole('log')).toContainText('Week 5-9 review first');
    await page.getByRole('button', { name: 'Accept all' }).click();
    await expect.poll(() => db.todo_sessions.find(s => s.todo_id !== 't-mid' && s.todo_id !== 't-hw' && s.start_time)?.start_time).toBe(on('08:00'));
    const review = db.todo_sessions.find(s => s.todo_id !== 't-mid' && s.todo_id !== 't-hw')!;
    expect(review.end_time).toBe(on('15:00'));
    await expect.poll(() => startOf(db, 't-mid')).toBe(on('15:00'));
    expect(startOf(db, 't-hw')).toBe(on('16:00'));
  });
}

test('a retry restates the request, and one that drops everything never replaces a reply that planned it', async ({ page }) => {
  const asked: string[] = [];
  let turn = 0;
  await setup(page, (ctx, body) => {
    asked.push(JSON.stringify(body.messages));
    // First reply: an anchor the app can't read. Retry: the reported answer.
    return turn++ === 0 ? ordered('tomorrow morning')(ctx) : { reply: "It's nearly midnight and there's no new request in your message, so I haven't changed anything. Did you finish the Physics block? You logged 121 min on it." };
  }, board, '23:40');
  await ask(page, MESSAGE);
  await expect(page.getByRole('log')).toContainText('Week 5-9 review first');
  await expect(page.getByRole('log')).not.toContainText('no new request');
  await expect(page.getByRole('button', { name: 'Accept all' })).toBeVisible();
  expect(asked[1]).toContain(`still answering the student's last message, which was: \\"${MESSAGE}\\"`);
});
