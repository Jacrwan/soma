import { test, expect } from '@playwright/test';
import { beforeNames, checkMove, dueAbsOf, minPieceOf } from '../src/lib/placementRules';
import { schedule, resolvePrefs } from '../src/lib/taskScheduler';
import { reorderSeries } from '../src/lib/series';

// 2026-11-30: the rules every mover follows (placementRules.ts).

test('"before the physics 5a discussion" names the event; clock times and days do not', () => {
  expect(beforeNames('i need to do the physics homework for about 2-3 hours thats due tomorrow before the physics 5a discussion')).toEqual(['physics 5a discussion']);
  expect(beforeNames('reading before lecture, then lab')).toEqual(['lecture']);
  expect(beforeNames('finish by 4pm')).toEqual([]);
  expect(beforeNames('finish by tuesday')).toEqual([]);
});

test('a move is refused past its due time, below the smallest piece, shortened, or onto a pinned block', () => {
  const origin = new Date(2026, 10, 30, 9, 0);
  const due = dueAbsOf('2026-11-30', origin);
  expect(due).toBe(23 * 60 + 59);
  expect(checkMove({ start: 19 * 60, end: 21 * 60, dueAbs: due })).toBeNull();
  expect(checkMove({ start: 23 * 60, end: 24 * 60, dueAbs: due })).toMatch(/after it’s due/);
  expect(checkMove({ start: 600, end: 605, minPiece: 30 })).toMatch(/shorter than 30/);
  // A block already 10 minutes long may keep its 10 minutes.
  expect(checkMove({ start: 600, end: 610, minPiece: 30, wasMinutes: 10 })).toBeNull();
  expect(checkMove({ start: 600, end: 640, wasMinutes: 60 })).toMatch(/lose 20 min/);
  expect(checkMove({ start: 600, end: 660, pinned: true })).toMatch(/set its time/);
  expect(checkMove({ start: 600, end: 660, pinned: true, covered: true })).toBeNull();
  expect(minPieceOf({ chunks: { min: 5 } })).toBe(15);
});

test('the scheduler never makes a sitting out of a 5-minute rest', () => {
  const prefs = resolvePrefs({ studyWindow: { start: '08:00', end: '23:00' } });
  // 65 minutes owed, 60 already planned: the 5 left over isn't a sitting of its own.
  const r = schedule({
    tasks: [{ id: 'essay', rank: 1, total: 65, logged: 0, due: 3 * 1440, sittings: [{ id: 's1', start: 1440 + 600, end: 1440 + 660 }] }],
    busy: [], prefs, now: 9 * 60, days: 3, weekday0: 1,
  });
  expect(r.place.filter(p => !p.id)).toEqual([]);
  expect(r.atRisk).toEqual([]);
});

// 2026-12-01: Project 4: Animator got 12:50–12:55. A missed hour filled a
// 55-minute gap, and the 5 minutes left over became a sitting of their own.
test('missed work never leaves a 5-minute sitting behind', () => {
  const prefs = resolvePrefs({ studyWindow: { start: '08:00', end: '23:00' } });
  const task = (sittings: { id: string; start: number; end: number }[], logged = 0) => ({ id: 'proj', rank: 1, total: 60, logged, due: 1440 * 2 - 1, sittings });
  const run = (busy: { start: number; end: number }[], t = task([{ id: 's1', start: 540, end: 600 }])) => schedule({ tasks: [t], busy, prefs, now: 720, days: 2, weekday0: 2 });
  // Gaps: 12:00–12:55, 1:00–1:20, then from 6 PM.
  const busy = [{ start: 775, end: 780 }, { start: 800, end: 1080 }];
  const lens = (r: ReturnType<typeof run>) => r.place.map(x => x.end - x.start);
  const r = run(busy);
  expect(Math.min(...lens(r))).toBeGreaterThanOrEqual(30);
  expect(lens(r).reduce((x, y) => x + y, 0)).toBe(60);
  // Too short to cut in two: it waits for a gap that holds it whole.
  const small = run([{ start: 750, end: 900 }], { ...task([{ id: 's1', start: 540, end: 575 }]), total: 35 });
  expect(small.place.map(x => [x.start, x.end])).toEqual([[900, 935]]);
  // A 5-minute sitting already on the plan, or missed: back to a real length, once.
  for (const start of [770, 600]) {
    const heal = run([], task([{ id: 's1', start, end: start + 5 }], 55));
    expect(heal.place.map(x => [x.id, x.end - x.start])).toEqual([['s1', 30]]);
    const [placed] = heal.place;
    expect(run([], task([{ id: 's1', start: placed.start, end: placed.end }], 55)).place).toEqual([]);
  }
  // With another sitting planned, the 5 minutes just go.
  const extra = run([], task([{ id: 's1', start: 900, end: 955 }, { id: 's2', start: 1200, end: 1205 }]));
  expect(extra.remove.map(x => x.id)).toEqual(['s2']);
  // One the student placed stays.
  expect(run([], { ...task([], 55), sittings: [{ id: 's1', start: 770, end: 775, pinned: true }] } as never).place).toEqual([]);
  // A task that only takes 5 minutes keeps its 5.
  expect(run([], { ...task([{ id: 's1', start: 770, end: 775 }]), total: 5 }).place).toEqual([]);
});

test('a series trade that would put work past its deadline is not made', () => {
  const blocks = [
    { id: 'b', subjectId: 'p', title: 'Review: lecture from 11-04', start: 600, end: 660, movable: true, due: 700 },
    { id: 'a', subjectId: 'p', title: 'Review: lecture from 11-02', start: 900, end: 960, movable: true },
  ];
  expect(reorderSeries(blocks)).toEqual([]);
  expect(reorderSeries(blocks.map(b => ({ ...b, due: undefined })))).toHaveLength(2);
});
