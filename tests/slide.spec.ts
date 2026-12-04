import { test, expect } from '@playwright/test';
import { slideIn, type SlideBlock, type SlideRules } from '../src/lib/slide';

/** Missed work goes back as one queue, by priority (2026-12-03). */
const B = (id: string, start: number, end: number, rank: number, x: Partial<SlideBlock> = {}): SlideBlock => ({ id, start, end, rank, movable: true, study: true, ...x });
const hours: SlideRules = { now: 540, brk: 10, windows: Array.from({ length: 7 }, (_, d) => [d * 1440 + 540, d * 1440 + 1260] as [number, number]) };
/** Puts each in, most urgent first, as a run does. */
function all(board: SlideBlock[], work: { id: string; rank: number; due?: number }[], rules = hours) {
  let b = [...board];
  for (const w of [...work].sort((p, q) => p.rank - q.rank)) {
    const r = slideIn(b, { ...w, len: 60 }, rules);
    if (!r) continue;
    b = b.map(x => { const m = r.moves.find(y => y.id === x.id); return m ? { ...x, start: m.start, end: m.end } : x; });
    b.push(B(w.id, r.start, r.end, w.rank, { due: w.due }));
  }
  return b.sort((p, q) => p.start - q.start);
}

test('miss 1, 2, 3 and have 4, 5, 6 tomorrow: 1, 4, 2, 5, 3, 6', () => {
  // High, medium, low each; a missed one is a little ahead of its equal.
  const day = [B('4', 600, 660, 10), B('5', 700, 760, 20), B('6', 800, 860, 30)];
  const after = all(day, [{ id: '1', rank: 9 }, { id: '2', rank: 19 }, { id: '3', rank: 29 }]);
  expect(after.map(b => b.id)).toEqual(['1', '4', '2', '5', '3', '6']);
  for (let i = 1; i < after.length; i++) expect(after[i].start).toBeGreaterThanOrEqual(after[i - 1].end + 10);
});

test('miss the first of three: it goes now, and the rest slide only as far as they must', () => {
  const after = all([B('2', 700, 760, 20), B('3', 900, 960, 30)], [{ id: '1', rank: 10 }], { ...hours, now: 690 });
  expect(after.map(b => [b.id, b.start])).toEqual([['1', 690], ['2', 760], ['3', 900]]);
});

test('classes and what is at least as urgent hold their time; nothing slides past its due date', () => {
  const board = [B('class', 540, 600, 0, { movable: false, study: false }), B('lab', 600, 660, 50, { due: 700 }), B('same', 680, 740, 10)];
  const r = slideIn(board, { id: 'm', len: 60, rank: 10 }, hours)!;
  // The lab is less urgent but has nowhere before it's due, so it stays; so does the equal.
  expect(r).toEqual({ start: 750, end: 810, moves: [] });
});

test('full days are passed over, and a day keeps to the most study', () => {
  expect(slideIn([], { id: 'm', len: 60, rank: 1 }, { ...hours, full: d => d < 2 })!.start).toBe(2 * 1440 + 540);
  expect(slideIn([B('a', 600, 720, 0)], { id: 'm', len: 60, rank: 1 }, { ...hours, most: 150 })!.start).toBe(1440 + 540);
  expect(slideIn([], { id: 'm', len: 60, rank: 1, due: 580 }, hours)).toBeNull();
});
