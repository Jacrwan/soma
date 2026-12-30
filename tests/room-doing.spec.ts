import { test, expect } from '@playwright/test';
import { doing, me, others, pace, puppet, REST } from '../src/components/Character/pose';

/**
 * What characters do at their desk while no camera shows it (2026-12-29): type,
 * read a book or write, a few minutes each. The drawing itself needs a graphics
 * chip, so it was looked at in a real browser (see docs/CHANGES.md).
 */
const MIN = 60_000, NOON = Date.UTC(2027, 0, 20, 12);

test('everyone gets all three, a few minutes each, not all changing at once', () => {
  for (const name of ['mina', 'theo', 'ana_r']) {
    const hour = Array.from({ length: 60 }, (_, i) => doing(name, NOON + i * MIN)), changes = hour.filter((w, i) => i && w !== hour[i - 1]).length;
    expect(new Set(hour).size).toBe(3);
    expect(changes).toBeGreaterThanOrEqual(14); expect(changes).toBeLessThanOrEqual(15);
  }
  // From the name and the clock only: everyone in the room sees the same.
  expect(doing('mina', NOON)).toBe(doing('mina', NOON));
  const edge = (name: string) => { let i = 0; while (doing(name, NOON + i * 1000) === doing(name, NOON)) i++; return i; };
  expect(new Set(['mina', 'theo', 'ana_r', 'jordan.k'].map(edge)).size).toBeGreaterThan(1);
});

test('hands stay within reach of the page, and pages turn only while reading', () => {
  for (const what of ['type', 'read', 'write'] as const) {
    const all = Array.from({ length: 1500 }, (_, i) => pace(i * 40, 2, what));
    for (const k of ['busy', 'up', 'line', 'row', 'lift', 'flip'] as const) { const of = all.map(h => h[k]); expect(Math.min(...of), `${what} ${k}`).toBeGreaterThanOrEqual(-1e-9); expect(Math.max(...of), `${what} ${k}`).toBeLessThanOrEqual(1 + 1e-9); }
    expect(Math.max(...all.map(h => h.flip)) > .9).toBe(what === 'read');
  }
});

/** One minute of someone at a desk. */
function minute(who: 'me' | 'asleep' | number, name: string, still = false) {
  const p = puppet(who, true), seen: { nod: number; busy: number; what: string }[] = []; p.be(who, name);
  for (let t = 100_000; t < 160_000; t += 50) { p.step(t, still); seen.push({ nod: p.now.nod, busy: p.hands.busy, what: p.hands.what }); }
  return seen.slice(40);
}

test('nobody only looks down: they look up now and then, and the hands wait', () => {
  const seen = minute(2, 'mina');
  expect(Math.min(...seen.map(s => s.nod))).toBeLessThan(.05);
  expect(Math.max(...seen.map(s => s.nod))).toBeGreaterThan(.12);
  expect(Math.max(...seen.map(s => s.busy))).toBeGreaterThan(.9);
  expect(Math.min(...seen.map(s => s.busy))).toBeLessThan(.5);
});

test('away, with a camera on, or with motion turned off: the hands rest', () => {
  expect(minute('asleep', 'mina').every(s => s.busy === 0 && s.what === 'type')).toBe(true);
  expect(minute(2, 'mina', true).every(s => s.busy === 0 && Math.abs(s.nod - REST.nod) < .01)).toBe(true);
  const at = { face: { ...REST, turn: .5 }, at: 0, loud: () => 0 }; others.set('mina', at);
  const p = puppet(2, true); p.be(2, 'mina');
  for (let t = 1000; t < 4000; t += 50) { at.at = t; p.step(t, false); }
  expect(p.hands).toMatchObject({ what: 'type', busy: 0 });
  expect(p.now.turn).toBeCloseTo(.5, 1);
  // The camera goes off: back to work.
  for (let t = 4000; t < 8000; t += 50) p.step(t, false);
  expect(p.hands.what).toBe(doing('mina'));
  others.clear();
  const mine = puppet('me', true); mine.be('me', 'me'); me.seen = { ...REST, turn: -.4 };
  for (let t = 1000; t < 4000; t += 50) mine.step(t, false);
  me.seen = null;
  expect(mine.hands.busy).toBe(0); expect(mine.now.turn).toBeCloseTo(-.4, 1);
});

test('off a desk nothing changes: the character on its own page has no hands to move', () => {
  const p = puppet('me');
  for (let t = 1000; t < 9000; t += 50) p.step(t, false);
  expect(p.hands).toMatchObject({ busy: 0, flip: 0, lift: 0 });
});
