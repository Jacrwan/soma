import { test, expect } from '@playwright/test';
import { autoLead, MOST } from '../src/lib/priority';
import { autoPriority, effectiveRank, priorityWhy, schedule, type ResolvedPrefs, type SchedTask } from '../src/lib/taskScheduler';

/** Priority (2026-12-03): what makes it, and what setting it does. */
const now = new Date(2026, 11, 3, 9, 0);
const due = (days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T23:59`; };

test('worth more, a lower grade, a lot left and missed each count sooner; nothing known changes nothing', () => {
  expect(autoLead({})).toEqual({ lead: 0, why: [] });
  expect(autoLead({ share: 20 }).lead).toBe(2);
  expect(autoLead({ grade: 74 }).lead).toBe(1);
  expect(autoLead({ grade: 95, share: 2 }).lead).toBe(0);
  expect(autoLead({ minutes: 300, daysLeft: 2 }).lead).toBe(2);
  expect(autoLead({ share: 30, grade: 60, minutes: 900, daysLeft: 1, missed: true }).lead).toBe(MOST);
});

test('a low grade never puts work due in three weeks above a lab due tomorrow', () => {
  const lab = { text: 'Lab 4', kind: 'lab', dueDate: due(1) };
  const far = { text: 'Reading', kind: 'reading', dueDate: due(21), auto: autoLead({ grade: 50, share: 40, minutes: 4000, daysLeft: 1, missed: true }) };
  expect(effectiveRank(lab, now)).toBeLessThan(effectiveRank(far, now));
  expect(autoPriority(lab, now)).toBe('high');
  expect(priorityWhy({ ...lab, auto: autoLead({ share: 12 }) }, now)).toBe('due tomorrow, about 12% of your grade');
});

test('undated work waits behind dated work, unless the student made it high', () => {
  const reading = { text: 'Reading with no date' }, lab = { text: 'Lab', dueDate: due(9) }, flowers = { text: 'Get flowers', priority: 'high' as const };
  expect(effectiveRank(lab, now)).toBeLessThan(effectiveRank(reading, now));
  expect(effectiveRank(flowers, now)).toBeLessThan(effectiveRank(reading, now));
  expect(effectiveRank(flowers, now)).toBeLessThan(effectiveRank(lab, now));
  expect(effectiveRank({ ...reading, priority: 'low' as const }, now)).toBeGreaterThan(effectiveRank(reading, now));
});

const prefs = { finishEarly: 0, spread: 'even', shortest: 30, usual: 60, longest: 120, brk: 10, maxPerDay: 0, windowFor: () => [540, 1260] } as unknown as ResolvedPrefs;
const D = 1440;
const run = (tasks: SchedTask[]) => schedule({ tasks, busy: [], prefs, now: 9 * 60, days: 10, weekday0: 1 });
const at = (d: number, h: number) => d * D + h * 60;

test('made high: every sitting moves up, one a day; others stay unless their time was taken', () => {
  const big: SchedTask = { id: 'big', rank: 1, total: 180, logged: 0, due: at(9, 23), high: true, first: 'take', sittings: [5, 6, 7].map(d => ({ id: `b${d}`, start: at(d, 14), end: at(d, 15) })) };
  const other: SchedTask = { id: 'other', rank: 2, total: 60, logged: 0, due: at(9, 23), sittings: [{ id: 'o', start: at(8, 10), end: at(8, 11) }] };
  const r = run([big, other]);
  const mine = r.place.filter(p => p.taskId === 'big').sort((a, b) => a.start - b.start);
  expect(mine).toHaveLength(3);
  expect(mine.map(p => Math.floor(p.start / D))).toEqual([0, 1, 2]);
  expect(mine.every(p => p.end - p.start === 60)).toBe(true);
  expect(r.place.filter(p => p.taskId === 'other')).toEqual([]);
});

test('made high: it takes a less important sitting’s time, never a pinned one’s', () => {
  const high: SchedTask = { id: 'h', rank: 1, total: 60, logged: 0, due: at(9, 23), high: true, first: 'take', sittings: [{ id: 'hs', start: at(5, 14), end: at(5, 15) }] };
  const low = (pinned: boolean): SchedTask => ({ id: 'l', rank: 2, total: 60, logged: 0, due: at(9, 23), sittings: [{ id: 'ls', start: at(0, 9) + 0, end: at(0, 10), pinned }] });
  // Nine o'clock is now; the low one starts then, so the first place is right on it.
  const soon = { ...low(false), sittings: [{ id: 'ls', start: at(0, 9) + 5, end: at(0, 10) + 5 }] };
  const took = run([high, soon]);
  expect(took.place.find(p => p.id === 'hs')!.start).toBe(at(0, 9));
  expect(took.place.find(p => p.id === 'ls')).toBeTruthy();
  const kept = run([high, { ...soon, sittings: [{ ...soon.sittings[0], pinned: true }] }]);
  expect(kept.place.find(p => p.id === 'hs')!.start).toBeGreaterThanOrEqual(at(0, 10) + 5);
  expect(kept.place.find(p => p.id === 'ls')).toBeFalsy();
});
