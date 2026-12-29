import { useEffect, type RefObject } from 'react';

/** What a face is doing. This is all a room would send: numbers, never a picture. -1 to 1, or 0 to 1 for eyes and mouth. */
export type Face = { turn: number; nod: number; roll: number; left: number; right: number; mouth: number; smile: number; brow: number; gx: number; gy: number };
export const REST: Face = { turn: 0, nod: .05, roll: 0, left: 1, right: 1, mouth: 0, smile: .1, brow: 0, gx: 0, gy: 0 };
const ASLEEP: Face = { ...REST, nod: .75, roll: .5, left: 0, right: 0, smile: .3 };
const lim = (n: number, k = 1) => Math.max(-k, Math.min(k, n)), c01 = (n: number) => Math.max(0, Math.min(1, n)), ramp = (a: number, b: number, n: number) => c01((n - a) / (b - a));

/** You. A real camera (tracker.ts) wins; without one the pointer turns your head, the buttons pull faces, and left alone you study. */
export const me = { on: true, seen: null as Face | null, face: { ...REST }, held: -1e9, turn: 0, nod: 0, act: '' as Act | '', until: 0 };
export type Act = 'talk' | 'smile' | 'wink' | 'gasp' | 'yawn';
export const act = (a: Act) => { me.act = a; me.until = performance.now() + (a === 'talk' ? 2600 : a === 'yawn' ? 2200 : 1400); };

/** Someone reading: eyes down, along a line and back, now and then a look up. */
function study(t: number, seed: number): Face {
  const s = t / 1000 + seed * 7.3, line = (s * .5) % 1, look = Math.sin(s * .37 + seed), up = look > .78, b = (s + seed) % (3.4 + seed % 3 * .7) < .14 ? 0 : 1;
  const y = (s + 5) % 41 - 39, yawn = y > 0 ? Math.sin(y / 2 * Math.PI) : 0, x = -.5 + (line < .88 ? line / .88 : (1 - line) / .12);
  return { turn: up ? Math.sin(s * .37 + seed * 2) * .45 : x * .16 + Math.sin(seed * 5) * .1, nod: up ? -.05 : .42 + Math.sin(s * .8) * .05, roll: Math.sin(s * .5) * .2, left: Math.min(b, 1 - yawn), right: Math.min(b, 1 - yawn), mouth: yawn, smile: up ? .6 : .1, brow: up ? .3 : yawn * .6, gx: up ? 0 : x * .7, gy: up ? -.1 : .55 };
}
function mine(t: number, still: boolean): Face {
  if (!me.on) return REST;
  if (me.seen) return me.seen;
  const free = t - me.held > 3500, b = t % 3700 < 140 ? 0 : 1, f = free ? (still ? { ...REST } : study(t, 0)) : { ...REST, turn: me.turn * .8, nod: me.nod * .7, roll: me.turn * .2, left: b, right: b, gx: me.turn * .5, gy: me.nod * .4 };
  if (t < me.until) {
    if (free) Object.assign(f, { nod: 0, mouth: 0, gy: 0, gx: 0 });
    if (me.act === 'talk') f.mouth = .12 + Math.abs(Math.sin(t / 95) * Math.sin(t / 210)) * .75;
    if (me.act === 'smile') Object.assign(f, { smile: 1, mouth: .35, brow: .5 });
    if (me.act === 'wink') Object.assign(f, { left: 0, right: 1, smile: 1, roll: -.6 });
    if (me.act === 'gasp') Object.assign(f, { mouth: 1, brow: 1, left: 1.1, right: 1.1, smile: -.2 });
    if (me.act === 'yawn') Object.assign(f, { mouth: 1, left: 0, right: 0, nod: -.35, brow: .6 });
  }
  return f;
}

/** Turns the model's readings into a face, mirrored, as you'd see yourself. `level` is how you hold your head at rest. */
export function read(shapes: Record<string, number>, m: ArrayLike<number>, level: { nod: number; turn: number }): Face & { raw: { nod: number; turn: number } } {
  const s = (k: string) => shapes[k] ?? 0, k = Math.hypot(m[8], m[9], m[10]) || 1, turn = -Math.asin(lim(m[8] / k)) / .78, nod = Math.asin(lim(-m[9] / k)) / .42, roll = Math.atan2(m[1], m[0]) / .42;
  // A wink moves both eyes a little; count the difference more than the average.
  const l = s('eyeBlinkLeft'), r = s('eyeBlinkRight'), d = (l - r) * .5, wide = (s('eyeWideLeft') + s('eyeWideRight')) * .12, down = c01((s('eyeLookDownLeft') + s('eyeLookDownRight')) / 2);
  const shut = (n: number) => 1 - ramp(.3 + down * .2, .62 + down * .12, n) + wide;
  return {
    raw: { nod, turn }, turn: lim(turn - level.turn, 1.15), nod: lim(nod - level.nod, 1.1), roll: lim(roll, 1.2), left: shut(l + d), right: shut(r - d), mouth: ramp(.04, .62, s('jawOpen')),
    smile: lim((s('mouthSmileLeft') + s('mouthSmileRight')) * .65 - (s('mouthFrownLeft') + s('mouthFrownRight')) * .6), brow: lim(s('browInnerUp') * .8 + (s('browOuterUpLeft') + s('browOuterUpRight')) * .4 - (s('browDownLeft') + s('browDownRight')) * .4),
    gx: lim((s('eyeLookInLeft') + s('eyeLookOutRight') - s('eyeLookOutLeft') - s('eyeLookInRight')) * .7), gy: lim(down * 1.1 - (s('eyeLookUpLeft') + s('eyeLookUpRight')) * .6),
  };
}

const KEYS = Object.keys(REST) as (keyof Face)[];
/** Follows a face smoothly. Ears, gills and hats trail behind the head and swing past it: `swing`. */
export function puppet(who: 'me' | 'asleep' | number) {
  const now: Face = { ...(who === 'asleep' ? ASLEEP : REST) }; let is = who, lag = 0, v = 0, last = 0;
  return { now, be(w: typeof who) { is = w; }, get swing() { return now.turn - lag; }, step(t: number, still: boolean) {
    const dt = Math.min(60, t - last || 16) / 16.7; last = t;
    if (is === 'me') me.face = mine(t, still);
    const want = is === 'me' ? me.face : is === 'asleep' ? ASLEEP : still ? REST : study(t, is), quick = is === 'me' && me.seen ? .45 : .16;
    for (const k of KEYS) now[k] += (want[k] - now[k]) * Math.min(1, (k === 'left' || k === 'right' || k === 'mouth' ? .55 : quick) * dt);
    v = (v + (now.turn - lag) * .09 * dt) * .84 ** dt; lag += v * dt;
  }, /** Straight from a face already read, for a head worn over a video. */ wear(f: Face, t: number) {
    const dt = Math.min(90, t - last || 16) / 16.7; last = t; for (const k of KEYS) now[k] += (f[k] - now[k]) * Math.min(1, .5 * dt);
    v = (v + (now.turn - lag) * .09 * dt) * .84 ** dt; lag += v * dt;
  } };
}
/** The pointer stands in for your head, measured from the middle of `stage`. */
export function usePointerFace(stage: RefObject<HTMLElement | null>, on = true) {
  useEffect(() => {
    me.on = on;
    const move = (e: PointerEvent) => {
      const b = stage.current?.getBoundingClientRect(); if (!b) return;
      me.held = performance.now(); me.turn = lim((e.clientX - b.left - b.width / 2) / (b.width / 2)); me.nod = lim((e.clientY - b.top - b.height / 2) / (b.height / 2));
    };
    window.addEventListener('pointermove', move);
    return () => { window.removeEventListener('pointermove', move); me.on = true; };
  }, [stage, on]);
}
