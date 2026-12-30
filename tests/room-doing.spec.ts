import { test, expect } from '@playwright/test';
import { Bone, Matrix4, Quaternion, Vector3 } from 'three';
import { ELBOW, FORE, SHOULDER, UPPER, WRIST, bend, onArm } from '../src/components/Character/three/body';
import { doing, glide, me, others, pace, puppet, REST } from '../src/components/Character/pose';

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
    for (const k of ['busy', 'up', 'line', 'row', 'lift', 'flip', 'pad'] as const) { const of = all.map(h => h[k]); expect(Math.min(...of), `${what} ${k}`).toBeGreaterThanOrEqual(-1e-9); expect(Math.max(...of), `${what} ${k}`).toBeLessThanOrEqual(1 + 1e-9); }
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

test('arms bend at the elbow and never stretch, wherever the hand has to go', () => {
  const bones = Array.from({ length: 6 }, () => new Bone()), chest = new Matrix4(), straight = new Quaternion();
  for (const side of [1, -1] as const) for (const [x, y, z] of [[.3, -2.35, .7], [.8, -2.2, 1], [-.3, -2.1, .8], [2.6, -2.4, 1.6], [.7, -1.7, .1], [.1, -5, 4]]) {
    const at = new Vector3(x * side, y, z), want = at.clone(); bend(bones, side, at, chest, straight);
    const [upper, fore] = side > 0 ? [bones[2], bones[3]] : [bones[4], bones[5]], shoulder = new Vector3(SHOULDER[0] * side, SHOULDER[1], SHOULDER[2]);
    expect(upper.position.distanceTo(fore.position), 'upper arm').toBeCloseTo(UPPER, 5);
    expect(fore.position.distanceTo(at), 'forearm').toBeCloseTo(FORE, 5);
    expect(upper.position.distanceTo(shoulder), 'a shoulder only gives a little').toBeLessThanOrEqual(.17);
    // Close enough to reach, the hand is exactly there, and the elbow hangs below the shoulder.
    if (want.distanceTo(shoulder) < UPPER + FORE - .1 && want.distanceTo(shoulder) > .4) { expect(at.distanceTo(want)).toBeLessThan(1e-5); expect(fore.position.y).toBeLessThan(upper.position.y); }
    // The bone turns the way the arm is drawn: its elbow lands on the next bone.
    const drawn = new Vector3(ELBOW[0] * side, ELBOW[1], ELBOW[2]).sub(shoulder).applyQuaternion(upper.quaternion).add(upper.position); expect(drawn.distanceTo(fore.position)).toBeLessThan(1e-5);
  }
});

test('the laptop faces whoever is typing on it, square, at every desk', async ({ page }) => {
  await page.goto('/privacy');
  const turned = await page.evaluate(async () => {
    const { work } = await import('/src/components/Character/three/work.ts' as string);
    return Array.from({ length: 6 }, (_, seat) => { const { root } = work(3.2, seat), l = root.getObjectByName('laptop'); return [l.rotation.x, l.rotation.y, l.rotation.z, l.position.x]; });
  });
  // They sit right behind the middle of their desk, so straight and in the middle is facing them.
  expect(turned).toEqual(Array(6).fill([0, 0, 0, 0]));
});

test('nothing drawn down a sleeve breaks at the elbow', () => {
  // Along the outside and the inside of the arm, a small step is always a small step further down.
  const along = new Vector3(WRIST[0] - SHOULDER[0], WRIST[1] - SHOULDER[1], WRIST[2] - SHOULDER[2]).normalize(), out = new Vector3((SHOULDER[0] + WRIST[0]) / 2, (SHOULDER[1] + WRIST[1]) / 2, (SHOULDER[2] + WRIST[2]) / 2).sub(new Vector3(...ELBOW)).normalize().negate();
  for (const off of [.2, .1, 0, -.1, -.2]) { let last = -1; for (let i = -40; i <= 40; i++) { const p = new Vector3(...ELBOW).addScaledVector(out, off).addScaledVector(along, i / 100), { down } = onArm(p.x, p.y, p.z); if (last >= 0) { expect(down - last).toBeGreaterThan(-.002); expect(down - last).toBeLessThan(.04); } last = down; } }
});

test('eyes go first, then the head, and the body last', () => {
  const p = puppet(2, true); p.be(2, 'mina'); let t = 100_000; const to = { face: { ...REST, turn: 1, gx: 1 }, at: 0, loud: () => 0 };
  for (; t < 104_000; t += 16) p.step(t, true);
  others.set('mina', to); const half: Record<string, number> = {}, twist = () => p.posture.twist / .2;
  for (let i = 0; i < 400; i++, t += 16) { to.at = t; p.step(t, false); for (const [k, v] of [['eyes', p.now.gx], ['head', p.now.turn], ['body', twist()]] as const) if (v > .5 && !(k in half)) half[k] = i; }
  others.clear();
  expect(half.eyes).toBeLessThan(half.head); expect(half.head).toBeLessThan(half.body);
  // Hands and bodies set off slowly and stop slowly.
  expect(glide(.1)).toBeLessThan(.02); expect(glide(.9)).toBeGreaterThan(.98); expect(glide(.5)).toBeCloseTo(.5);
});

test('off a desk nothing changes: the character on its own page has no hands to move', () => {
  const p = puppet('me');
  for (let t = 1000; t < 9000; t += 50) p.step(t, false);
  expect(p.hands).toMatchObject({ busy: 0, flip: 0, lift: 0 });
});
