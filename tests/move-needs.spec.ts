import { test, expect } from '@playwright/test';
import { alreadyLogged, stillNeeds } from '../src/lib/moveNeeds';
import type { MoveEntry } from '../src/lib/moveLog';

// 2026-12-02: the dashboard said "51 blocks need you". Every scheduler run
// logged the same stuck block again.
const now = new Date(2026, 11, 2, 10, 0);
const iso = (day: number, h: number) => new Date(2026, 11, day, h).toISOString();
const entry = (id: string, extra: Partial<MoveEntry> = {}): MoveEntry => ({ id, at: iso(2, 8), title: 'Essay 2', sessionId: 's1', todoId: 't1', from: { start: iso(2, 17), end: iso(2, 18) }, to: null, trigger: 'scheduler', reason: 'why', status: 'needs-you', ...extra });

test('a stuck block counts once, however many runs logged it', () => {
  const runs = Array.from({ length: 17 }, (_, i) => entry(`e${i}`, { at: iso(1, i) }));
  expect(stillNeeds([...runs, entry('other', { sessionId: 's2' })], now).map(e => e.id).sort()).toEqual(['e16', 'other']);
});

test('it stops needing the student once it moved, was dismissed, was checked off, or its day is over', () => {
  expect(stillNeeds([entry('a'), entry('b', { at: iso(2, 9), status: 'moved', to: { start: iso(2, 20), end: iso(2, 21) } })], now)).toEqual([]);
  // Dismissing the newest dismisses the older copies with it.
  expect(stillNeeds([entry('a', { at: iso(2, 7) }), entry('b', { status: 'undone' })], now)).toEqual([]);
  expect(stillNeeds([entry('a')], now, new Set(['t2']))).toEqual([]);
  expect(stillNeeds([entry('a')], now, new Set(['t1']))).toHaveLength(1);
  expect(stillNeeds([entry('a', { from: { start: iso(1, 17), end: iso(1, 18) } })], now)).toEqual([]);
  // Stuck again after a move: it does need them.
  expect(stillNeeds([entry('a', { status: 'moved', at: iso(2, 7) }), entry('b')], now)).toHaveLength(1);
});

test('a run logs a block again only if it was moved or sits somewhere else now', () => {
  const e = entry('new');
  expect(alreadyLogged([], e)).toBe(false);
  expect(alreadyLogged([entry('a')], e)).toBe(true);
  expect(alreadyLogged([entry('a', { status: 'undone' })], e)).toBe(true);
  expect(alreadyLogged([entry('a', { from: { start: iso(2, 12), end: iso(2, 13) } })], e)).toBe(false);
  expect(alreadyLogged([entry('m', { status: 'moved', to: { start: iso(2, 17), end: iso(2, 18) } }), entry('a')], e)).toBe(false);
});
