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

test('a series trade that would put work past its deadline is not made', () => {
  const blocks = [
    { id: 'b', subjectId: 'p', title: 'Review: lecture from 11-04', start: 600, end: 660, movable: true, due: 700 },
    { id: 'a', subjectId: 'p', title: 'Review: lecture from 11-02', start: 900, end: 960, movable: true },
  ];
  expect(reorderSeries(blocks)).toEqual([]);
  expect(reorderSeries(blocks.map(b => ({ ...b, due: undefined })))).toHaveLength(2);
});
