import { test, expect } from '@playwright/test';
import { planReach } from '../src/lib/planReach';
import { setup, ask } from './event-day';

// Reported 2026-12-08: "Starting tomorrow to the date of the cs final" (ten
// days out). Soma planned CS 61A review to Dec 17 and seven cards came back
// "outside the next seven days". A reply still plans seven days, unless the
// student names a later date or exam: then it reaches that day (30 at most).

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = key(new Date());
const plus = (n: number, from = TODAY) => { const d = new Date(`${from}T12:00:00`); d.setDate(d.getDate() + n); return key(d); };

test('how far a reply may plan: seven days, or through the date or exam the student names', () => {
  const today = '2026-12-08';
  const at = (n: number) => plus(n, today);
  const exams = [{ date: at(10), name: 'CS 61A Final Exam CS 61A' }, { date: at(7), name: 'Physics 5A Final' }, { date: at(12), name: 'MATH 53 Final' }];
  expect(planReach(['plan physics'], today, exams)).toBe(7);
  expect(planReach(['plan my month'], today, exams)).toBe(7);
  expect(planReach(['starting tomorrow to the date of the cs final'], today, exams)).toBe(11);
  expect(planReach(['review until 12/17'], today, [])).toBe(10);
  expect(planReach(['review until Dec 20'], today, [])).toBe(13);
  expect(planReach(['help me plan for my finals'], today, exams)).toBe(13);
  // One final among several, unnamed: no guess.
  expect(planReach(['plan for the final'], today, exams)).toBe(7);
  expect(planReach(['plan for the final'], today, [exams[0]])).toBe(11);
  // The turn before ("yes, go ahead") counts too.
  expect(planReach(['yes do it', 'plan cs until the cs final'], today, exams)).toBe(11);
  // Never past 30 days.
  expect(planReach(['plan for my finals'], today, [{ date: at(45), name: 'CS 61A Final' }])).toBe(7);
});

test('asked to plan up to the CS final ten days out, blocks past the seventh day are placed and accepted', async ({ page }) => {
  let seen: { days: unknown[] } | undefined;
  const db = await setup(page, ctx => {
    seen = ctx as unknown as typeof seen;
    return { reply: 'Spread out.', blocks: [
      { title: 'CS 61A videos: Trees', subject: 'CS 61A', date: plus(8), minutes: 60 },
      { title: 'CS 61A practice final', subject: 'CS 61A', date: plus(9), minutes: 60 },
    ] };
  }, db => {
    db.subjects.push({ id: 'cs', user_id: '11111111-1111-4111-8111-111111111111', name: 'CS 61A', color: '#42a5f5', archived: false });
    db.todos.push({ id: 't-final', user_id: '11111111-1111-4111-8111-111111111111', text: 'CS 61A Final Exam', subject_id: 'cs', status: 'nothing', date: TODAY, due_date: `${plus(10)}T23:59:00`, kind: 'exam' });
  });
  await ask(page, 'starting tomorrow to the date of the cs final, plan my cs review');
  const log = page.getByRole('log');
  await expect(log).toContainText('Spread out.');
  await expect(log).not.toContainText('outside');
  expect(seen!.days).toHaveLength(11);
  await page.getByRole('button', { name: 'Accept all' }).click();
  const dayOf = (title: string) => { const t = db.todos.find(x => x.text === title); return db.todo_sessions.find(s => t && s.todo_id === t.id)?.date; };
  await expect.poll(() => [dayOf('CS 61A videos: Trees'), dayOf('CS 61A practice final')]).toEqual([plus(8), plus(9)]);
});
