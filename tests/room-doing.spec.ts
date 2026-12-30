import { test, expect } from '@playwright/test';
import { Bone, Box3, Matrix4, Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { alert } from '../src/components/Character/three/alert';
import { ELBOW, FORE, SHOULDER, UPPER, WRIST, bend, onArm } from '../src/components/Character/three/body';
import { doing, glide, me, others, pace, puppet, REST, type Doing } from '../src/components/Character/pose';
import { work } from '../src/components/Character/three/work';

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

// ── Taking things and putting them away (2026-12-30) ─────────────────────────
const ALL: Doing[] = ['type', 'read', 'write', 'phone'];
/** A desk with nobody drawing it. The paper's lines need a canvas; here they're left out. */
function atDesk() {
  const pen = new Proxy({}, { get: () => () => {}, set: () => true }), g = globalThis as { document?: unknown };
  g.document ??= { createElement: () => ({ getContext: () => pen }) };
  const own = work(3.1, 1), find = (n: string) => own.root.getObjectByName(n)!, laptop = find('laptop'), book = find('book'), pad = find('pad');
  const parts: Record<string, Object3D> = { lid: laptop.children.find(c => c.type === 'Group')!, book, cover: book.children.filter(c => c.type === 'Group')[1], pad, leaf: pad.children.find(c => c.type === 'Group')!, pencil: find('pencil'), phone: find('phone') };
  const hands = [new Vector3(), new Vector3()], still = pace(0, 1, 'type'); let t = 100_000;
  /** One frame on. The work itself is held still, so all that moves is what gets moved. */
  const step = (what: Doing, quiet = false) => { t += 16; own.step(t, { ...still, what, busy: 0, up: 0, lift: 0, flip: 0, pad: 0, line: 0, row: 0 }, (side, at) => { hands[side > 0 ? 0 : 1].copy(at); }, quiet); own.root.updateMatrixWorld(true); };
  /** Where a part is: its middle, and how it's turned. */
  const where = (n: string) => { const box = new Box3().setFromObject(parts[n]); return { box, at: box.getCenter(new Vector3()) }; };
  return { own, parts, hands, step, where };
}

test('nothing on the desk moves without a hand on it, from anything to anything', () => {
  for (const from of ALL) for (const to of ALL) {
    if (from === to) continue;
    const d = atDesk(), names = Object.keys(d.parts); for (let i = 0; i < 400; i++) d.step(from);
    let last = names.map(d.where), moved = 0, lastMove = 0;
    for (let i = 0; i < 400; i++) {
      d.step(to);
      const now = names.map(d.where);
      now.forEach(({ box, at }, n) => {
        const far = at.distanceTo(last[n].at); if (far < .003) return;
        moved++; lastMove = i;
        // The cover goes where the book goes. Lying on the pile, the top one gives way when the lower one is pulled out.
        const near = Math.min(...d.hands.map(h => box.distanceToPoint(h)));
        expect(near, `${from} to ${to}: ${names[n]} at ${i * 16} ms`).toBeLessThan(.5);
        expect(far, `${from} to ${to}: ${names[n]} never jumps`).toBeLessThan(.12);
      });
      last = now;
    }
    expect(moved).toBeGreaterThan(10);
    expect(lastMove * 16, `${from} to ${to} is done`).toBeLessThan(5000);
  }
});

test('everything ends up in use or put away, also when they change their mind halfway', () => {
  const settled = (what: Doing) => { const d = atDesk(); for (let i = 0; i < 5; i++) d.step(what, true); return d; };
  for (const to of ALL) for (const after of [0, 20, 60, 110]) {
    const d = atDesk(), want = settled(to); for (let i = 0; i < 300; i++) d.step('type');
    let last = Object.keys(d.parts).map(n => d.where(n).at), jump = 0;
    const go = (what: Doing) => { d.step(what); const now = Object.keys(d.parts).map(n => d.where(n).at); jump = Math.max(jump, ...now.map((at, n) => at.distanceTo(last[n]))); last = now; };
    for (let i = 0; i < after; i++) go('read'); for (let i = 0; i < after; i++) go('write'); for (let i = 0; i < 20; i++) go(to); if (after) for (let i = 0; i < 5; i++) go('read'); for (let i = 0; i < 450; i++) go(to);
    expect(jump, `${to} after ${after}`).toBeLessThan(.12);
    for (const n of Object.keys(d.parts)) {
      // Which of the two lies on top depends on what they did before; the laptop stays as it was when they take their phone.
      if ((n === 'lid' && to === 'phone')) continue;
      const off = d.where(n).at.sub(want.where(n).at); expect(Math.hypot(off.x, off.z), `${n} for ${to} after ${after}`).toBeLessThan(.06); expect(Math.abs(off.y)).toBeLessThan(.25);
    }
  }
});

test('a phone is held in both hands, and only while they’re on it', () => {
  const d = atDesk(); for (let i = 0; i < 300; i++) d.step('type');
  expect(d.own.phone).toBe(0); const apart = () => d.hands.map(h => d.where('phone').box.distanceToPoint(h));
  expect(Math.min(...apart())).toBeGreaterThan(.5);
  for (let i = 0; i < 200; i++) d.step('phone');
  expect(d.own.phone).toBe(1); expect(Math.max(...apart())).toBeLessThan(.4);
  expect(d.hands[0].x).toBeGreaterThan(0); expect(d.hands[1].x).toBeLessThan(0);
  d.step('type'); expect(d.own.phone, 'over the moment they put it away').toBe(0);
});

test('the exclamation mark shows over someone on their phone, inside the picture, and goes after', () => {
  const cam = new PerspectiveCamera(27, 1.6, .1, 80); cam.position.set(0, 5.2, 19.5); cam.lookAt(0, .35, 0); cam.updateMatrixWorld();
  for (const [y, z, top] of [[-.62, 3.2, 1.6], [3.1, -5.2, 1.6], [3.1, -5.2, 2.9]]) {
    const mark = alert(), seat = new Object3D(); seat.position.set(0, y, z); seat.add(mark.root); seat.updateMatrixWorld(true);
    mark.step(1000, false, top, cam, false, false); expect(mark.root.visible).toBe(false);
    for (let t = 1000; t < 3000; t += 16) mark.step(t, true, top, cam, false, false);
    expect(mark.root.visible).toBe(true); expect(mark.root.scale.x).toBeGreaterThan(.5);
    const high = seat.localToWorld(mark.root.position.clone().add(new Vector3(0, .35, 0))).project(cam).y; expect(high, `top of the mark, seat at ${y}, hat ${top}`).toBeLessThan(1);
    for (let t = 3000; t < 4000; t += 16) mark.step(t, false, top, cam, false, false);
    expect(mark.root.visible).toBe(false);
  }
  // Slowly round its upright line, and gone after a minute and a half, even if they never put it down. Picked up again, it's back.
  { const mark = alert(), seat = new Object3D(); seat.add(mark.root); const turn = () => mark.root.children[0].rotation.y; let t = 0; const go = (until: number, up: boolean) => { for (; t <= until; t += 50) mark.step(t, up, 1.6, cam, false, false); };
    go(2000, true); const a = turn(); go(4000, true); expect(turn() - a).toBeGreaterThan(1.5); expect(turn() - a).toBeLessThan(4);
    go(89_000, true); expect(mark.root.visible).toBe(true); go(91_000, true); expect(mark.root.visible).toBe(false); go(200_000, true); expect(mark.root.visible).toBe(false);
    go(201_000, false); go(202_000, true); expect(mark.root.visible).toBe(true); }
  // Asked for less motion: there at once, and it doesn't move.
  const mark = alert(), seat = new Object3D(); seat.add(mark.root); mark.step(1000, true, 1.6, cam, false, true); const at = mark.root.position.clone(); mark.step(5000, true, 1.6, cam, false, true);
  expect(mark.root.visible).toBe(true); expect(mark.root.position.distanceTo(at)).toBe(0);
});
