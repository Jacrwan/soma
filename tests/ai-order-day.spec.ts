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

// Reported 2026-12-11, afternoon: "today, i have to do about 5 hours of review
// week 5-9 first, then ill do physics 5a hw10 review, then practicefinal
// 1(2019)". Soma said "I'll start Review Week 5-9 right now for 5 hours, then
// …" and sent no blocks or order, so nothing was scheduled. A reply that says
// it will start or schedule work and sends nothing goes back for a retry.
test('"I\'ll start X right now, then Y" with nothing sent is sent back, and the retry\'s order is shown', async ({ page }) => {
  const asked: string[] = [];
  let turn = 0;
  await setup(page, (_ctx, body) => {
    asked.push(JSON.stringify(body.messages));
    if (turn++ === 0) return { reply: "I'll start Review Week 5-9 right now for 5 hours, then Physics HW 10 Review, then Practice Final 1 (2019), back to back. That runs well past 7 PM tonight, so tell me if you want me to extend your study hours, or I can trim the last two." };
    return {
      reply: 'Five hours of Week 5-9 review from now, then HW 10, then the practice final.',
      blocks: [
        { title: 'Review Week 5-9', subject: 'Physics 5A', minutes: 300 },
        { title: 'Physics HW 10 Review', subject: 'Physics 5A', minutes: 90 },
        { title: 'Practice Final 1 (2019)', subject: 'Physics 5A', minutes: 120 },
      ],
      sequence: { anchor: 'now', items: [0, 1, 2] },
    };
  }, undefined, '08:30');
  await ask(page, 'today, i have to do about 5 hours of review week 5-9 first, then ill do physics 5a hw10 review, then practicefinal 1(2019)');
  await expect(page.getByRole('log')).toContainText('Five hours of Week 5-9 review from now');
  await expect(page.getByRole('button', { name: 'Accept all' })).toBeVisible();
  expect(asked).toHaveLength(2);
  expect(asked[1]).toContain("I'll start Review Week 5-9 right now");
  expect(asked[1]).toContain('but no change for');
});

// Same report, third try (2026-12-11 22:08): "I'll line them up from now: 5
// hours on Review Week 5-9, then …" and still nothing on the plan. Whether the
// model sent nothing or sent something that came to nothing, a promise with no
// card is sent back once; if it still comes to nothing, the promise is cut and
// the reply says nothing was scheduled.
const PROMISED = "I'll line them up from now: 5 hours on Review Week 5-9, then HW 10 Review, then Practice Final 1 (2019). That runs well past 7 PM tonight, so trim whatever you like.";
test('a promise whose blocks all came to nothing is retried, then cut with a plain "nothing was scheduled"', async ({ page }) => {
  const asked: string[] = [];
  await setup(page, (ctx, body) => {
    asked.push(JSON.stringify(body.messages));
    // A rename to the name it already has: sent, but no card comes of it.
    return { reply: PROMISED, changes: [{ action: 'update', id: idOf(ctx, 'Midterm 1 Review'), title: 'Midterm 1 Review' }] };
  }, board, '14:00');
  await ask(page, 'today, i have to do about 5 hours of review week 5-9 first, then ill do physics 5a hw10 review, then practicefinal 1(2019)');
  await expect(page.getByRole('log')).toContainText('nothing was scheduled');
  await expect(page.getByRole('log')).not.toContainText("I'll line them up");
  expect(asked).toHaveLength(2);
  expect(asked[1]).toContain('came to nothing');
});

test('a promise with nothing sent, twice, says nothing was scheduled', async ({ page }) => {
  await setup(page, () => ({ reply: PROMISED }), board, '14:00');
  await ask(page, 'today, i have to do about 5 hours of review week 5-9 first, then ill do physics 5a hw10 review, then practicefinal 1(2019)');
  await expect(page.getByRole('log')).toContainText('nothing was scheduled');
  await expect(page.getByRole('log')).toContainText('trim whatever you like');
  await expect(page.getByRole('log')).not.toContainText("I'll line them up");
});

// The saved reply, at last (2026-12-11 22:39): "sequence":{"anchor":"now",
// "items":[{"id":"bec57iw","minutes":300},{"id":"b94ixgu","minutes":300},…]}.
// Items as {"id","minutes"} were skipped without a word, so nothing was placed.
test('order items given as {id, minutes} are placed in order at those lengths', async ({ page }) => {
  const db = await setup(page, (ctx) => ({
    reply: 'Five hours of Week 5-9 review from now, then the midterm review, then HW 10.',
    blocks: [{ title: 'Review Week 5-9', subject: 'CS 61A' }],
    sequence: { anchor: 'now', items: [{ id: 0, minutes: 300 }, { id: idOf(ctx, 'Midterm 1 Review'), minutes: 120 }, { id: idOf(ctx, 'HW 10 Review'), minutes: 90 }] },
  }), board, '07:00');
  await ask(page, 'today, i have to do about 5 hours of review week 5-9 first, then midterm 1 review for 2 hours, then hw 10 review');
  await page.getByRole('button', { name: 'Accept all' }).click();
  const span = (r: Row) => (Date.parse(String(r.end_time)) - Date.parse(String(r.start_time))) / 60000;
  await expect.poll(() => db.todo_sessions.find(s => s.todo_id !== 't-mid' && s.todo_id !== 't-hw' && s.start_time)?.start_time).toBeTruthy();
  const review = db.todo_sessions.find(s => s.todo_id !== 't-mid' && s.todo_id !== 't-hw')!;
  await expect.poll(() => db.todo_sessions.find(s => s.todo_id === 't-mid')?.start_time).toBe(review.end_time);
  const mid = db.todo_sessions.find(s => s.todo_id === 't-mid')!, hw = db.todo_sessions.find(s => s.todo_id === 't-hw')!;
  expect(span(review)).toBe(300);
  expect(span(mid)).toBe(120);
  expect(span(hw)).toBe(90);
  expect(Date.parse(String(hw.start_time))).toBeGreaterThanOrEqual(Date.parse(String(mid.end_time)));
});

// 2026-12-11, 11:23 PM: "im planning to start hw 10 around 1 am today and then
// the physics practice final 1 right after that". The order's anchor "01:00"
// was read as 1 AM that morning, already gone ("That start time has passed").
// A passed time is tonight's.
test('an order anchored at a time already gone today starts tonight', async ({ page }) => {
  const db = await setup(page, (ctx) => ({
    reply: 'HW 10 Review at 1 AM, then the midterm review right after.',
    studyUntil: '05:00',
    sequence: { anchor: '01:00', items: [idOf(ctx, 'HW 10 Review'), idOf(ctx, 'Midterm 1 Review')] },
  }), board, '23:20');
  // No clock time typed, so nothing here is pinned by what the student wrote.
  await ask(page, 'hw 10 around one tonight, then midterm 1 review right after that');
  await expect(page.getByRole('log')).not.toContainText('start time has passed');
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => startOf(db, 't-hw')).toBe(on('01:00'));
  await expect.poll(() => startOf(db, 't-mid')).toBe(on('02:30'));
});

// The same night: cards Soma placed past study hours (accepted at 3 PM for
// 8 PM–11:21 PM, and at 11:23 PM for 3 AM) were moved straight back out by
// the scheduler after Accept: "That time is outside your study hours". A
// card accepted past study hours holds its time (pinned).
test('a card accepted past study hours is pinned, so the scheduler leaves it', async ({ page }) => {
  await setup(page, (ctx) => ({
    reply: 'HW 10 Review from now, then the midterm review.',
    sequence: { anchor: 'now', items: [idOf(ctx, 'HW 10 Review'), idOf(ctx, 'Midterm 1 Review')] },
  }), board, '23:20');
  const pins: string[] = [];
  page.on('request', r => { if (r.method() === 'PATCH' && r.url().includes('todo_sessions') && /"pinned":true/.test(r.postData() ?? '')) pins.push(r.url()); });
  await ask(page, 'hw 10 review now, then midterm 1 review after it');
  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => pins.some(u => u.includes('s-hw'))).toBe(true);
  await expect.poll(() => pins.some(u => u.includes('s-mid'))).toBe(true);
});

// 2026-12-12, 1 AM: "after homework 10 I'm not going to do practice final one
// I'm going to do homework eight and nine review". The model answered in plain
// text ("I'd drop Practice Final 1 … and put Review HW 8 and Review HW 9 right
// after HW 10 Review … I'll clear it with it"), with no JSON, so nothing could
// change; the prose was shown as the answer. A planning reply in plain text is
// sent back once for the JSON.
test('a planning reply in plain text is sent back for the JSON', async ({ page }) => {
  const asked: string[] = [];
  await setup(page, (ctx, body) => {
    asked.push(JSON.stringify(body.messages));
    if (asked.length === 1) return "I'd put HW 10 Review right after Midterm 1 Review. The other block goes with it, so I'll clear it.";
    return { reply: 'HW 10 Review right after the midterm review.', sequence: { anchor: idOf(ctx, 'Midterm 1 Review'), items: [idOf(ctx, 'HW 10 Review')] } };
  }, board, '09:00');
  await ask(page, "after midterm 1 review i'm going to do hw 10 review instead");
  await expect(page.getByRole('button', { name: 'Accept all' })).toBeVisible();
  expect(asked).toHaveLength(2);
  expect(asked[1]).toContain('it was plain text');
});
