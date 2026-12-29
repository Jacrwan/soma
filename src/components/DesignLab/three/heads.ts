import { ball, brick, carve, clamp, egg, join, lch, limb, mix, noise, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Kind } from '../character';

export type Eye = { at: RGB; r: number; pupil: 'round' | 'wide' | 'slit' | 'bead'; open: number };
export type Head = {
  shape: Shape; eye: Eye | null; skin: 'soft' | 'paint';
  /** Where a hat sits, how wide the head is there, and where headphones clamp. */
  hat: { y: number; z: number; r: number; tilt: number }; /** The head without its eyes, for hats that stretch over it. */ bare: Sdf; cups: { x: number; y: number; over: number }; glasses: { y: number; z: number; x: number; r: number };
  mouth?: { y: number; z: number; w: number; h: number; /** How far out the lips meet. */ corner: number };
};
type Mouth = { y: number; w: number; c: number; h: number; z: number; d: number; bend: number; drop: number };

/** How far the lips are apart here: widest in the middle, easing to nothing at the corners and deep inside. */
const parted = (m: Mouth, x: number, z: number) => { const t = x / m.w, s = Math.max(0, (m.z - m.bend * x * x - z) / m.d); return m.h * Math.max(0, 1 - t * t - s * s) ** 1.4; };
const lip = (m: Mouth, x: number) => { const t = Math.min(1.3, Math.abs(x) / m.w); return m.y + m.c * t * t; };
/** The hollow of an open mouth. Its top edge is the smile; the jaw hangs below. */
const hollow = (m: Mouth): Sdf => { const k = 1 / Math.hypot(1, 1.5 * m.h / m.w); return (x, y, z) => { const top = lip(m, x), g = parted(m, x, z); return -join(top - y, y - top + g, .06) * k + .12 * (1 - smooth(0, .05, g)); }; };
/** How far the jaw drops this far below the lips: the lips' own curve at first, then the whole chin together, fading out down the neck. */
const fall = (m: Mouth, g: number, chin: number, d: number) => { const u = smooth(0, .6, d); return (g * (1 - u) + chin * u) * (1 - smooth(0, m.drop, d)); };
/**
 * How far a point has to rise to close the mouth. Heads are designed with the
 * mouth shut and sculpted with the jaw swung down by exactly this much, so
 * shutting it always gives back the round chin, never one that caves in.
 */
const rise = (m: Mouth, x: number, y: number, z: number) => {
  const low = lip(m, x) - y; if (low <= 0) return 0; const g = parted(m, x, z); if (low <= g) return low;
  const chin = .72 * m.h * Math.exp(-((x / (m.w * 1.6 + .1)) ** 2)) * (1 - smooth(0, 1.5, (m.z - m.bend * x * x - z) / m.d)); if (g + chin < .002) return 0;
  let d = low - g; for (let i = 0; i < 9; i++) d = Math.max(0, low - fall(m, g, chin, d)); return low - d;
};
const shut = (m: Mouth) => (x: number, y: number, z: number): RGB => [0, rise(m, x, y, z), 0];
const near = (x: number, y: number, z: number, a: number, b: number, c: number, r: number) => Math.exp(-((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2) / (r * r));
const grin = (m: Mouth) => (x: number, y: number, z: number): RGB => {
  const s = Math.sign(x) || 1, a = Math.abs(x), Z = m.z - m.bend * m.w * m.w, k = near(a, y, z, m.w, m.y + m.c, Z, .22 + m.w * .3), p = near(a, y, z, m.w + .12, m.y + m.c + .26, Z, .3), up = .05 + m.w * .13;
  return [s * k * (.04 + m.w * .08), k * up + p * .03, p * .05];
};
/** "Oh" and "oo": the corners come in and the lips push out. */
const oh = (m: Mouth) => (x: number, y: number, z: number): RGB => { const k = Math.exp(-((x / (m.w * 1.15)) ** 4) - ((y - m.y + m.h * .3) / (m.h * .9 + .12)) ** 2) * smooth(m.z - m.d * 1.2, m.z - m.d * .3, z + m.bend * x * x); const t = Math.min(1, Math.abs(x) / m.w) ** 2; return [-x * (.3 + .22 * t) * k, -m.c * t * .9 * k, .07 * Math.min(1, m.w * 1.4) * k]; };
/** Turns the smile's curve over: corners down, middle up, lower lip out. Worked out on the closed mouth, so both lips take the same curve. */
const droop = (m: Mouth) => (x: number, y: number, z: number): RGB => {
  const Y = y + rise(m, x, y, z), t = Math.abs(x) / m.w, turn = m.c + Math.max(m.c, .1), k = Math.exp(-(((Y - m.y) / (Y < m.y ? .3 + turn : .2 + turn * .6)) ** 2) - (t / 1.5) ** 6) * smooth(m.z - m.d * 1.1, m.z - m.d * .25, z + m.bend * x * x);
  return [0, k * turn * (.5 - Math.min(t * t, 1.3)), k * .05 * Math.max(0, 1 - t) * smooth(m.y + .02, m.y - .08, Y)];
};
/** Pulls the skin back around the eye, for a stare. */
const wide = (e: Eye) => (x: number, y: number, z: number): RGB => {
  const s = Math.sign(x) || 1, a = Math.abs(x) - e.at[0], b = y - e.at[1], l = Math.hypot(a, b) || 1; if (z < e.at[2] || l > e.r * 2) return [0, 0, 0];
  const k = e.r * .15 * Math.exp(-(((l - e.r * .92) / (e.r * .38)) ** 2)); return [s * a / l * k, b / l * k, 0];
};
const brows = (e: Eye) => (x: number, y: number, z: number): RGB => { const k = near(Math.abs(x), y, z, e.at[0], e.at[1] + e.r * 1.75, e.at[2] + e.r * .2, e.r * .75); return [0, k * .12, k * .05]; };

type Tone = { base: RGB; light: RGB; dark: RGB; deep: RGB };
export const tone = (l: number, c: number, h: number): Tone => ({ base: lch(l, c, h), light: lch(Math.min(.97, l + .14), c * .5, h), dark: lch(l - .13, c * .95, h - 6), deep: lch(l - .26, c * .8, h - 10) });
const GUMS = lch(.36, .1, 18), WHITE = lch(.955, .012, 85), PINK = lch(.78, .085, 15);

const cone = (x: number, y: number, z: number, a: RGB, b: RGB, r1: number, r2: number, flat: number) => limb(x, y, z / flat, [a[0], a[1], a[2] / flat], [b[0], b[1], b[2] / flat], r1, r2) * Math.min(1, flat * 1.35);

/** Skin wraps the eye like a real socket: a hollow the ball and lids turn inside, and a round opening smaller than either, so a lid slides out from under the skin. */
const eyed = (d: number, e: Eye, x: number, y: number, z: number) => {
  const a = Math.abs(x) - e.at[0], b = y - e.at[1], c = z - e.at[2]; if (Math.hypot(a, b, c) > e.r * 2.2) return d;
  // Small beads just sit in the skin, half out, so they show from the side too.
  if (e.pupil === 'bead') return join(d, ball(a, b, c + e.r * .45, e.r * 1.12), e.r * .5);
  d = join(d, ball(a, b, c, Math.max(e.r * 1.3, e.r + .075)), e.r * .35); d = Math.max(d, -ball(a, b, c, e.r * 1.11));
  return carve(d, Math.max(Math.hypot(a, b) - e.r * .9, -c), e.r * .16);
};

export function head(kind: Kind, k: Tone, step: number): Head {
  const mouthed = (body: Sdf, m: Mouth, e: Eye, paint: (x: number, y: number, z: number, n: RGB) => RGB, opts: { box: Shape['box']; lip?: number; moves?: Shape['moves'] }): Shape => {
    const gap = hollow(m);
    const calm: Sdf = (x, y, z) => { const d = body(x, y, z); return d > .5 ? d : eyed(d, e, x, y, z); };
    return {
      step, box: opts.box, sdf: (x, y, z) => { const d = calm(x, y + rise(m, x, y, z), z); return d > .5 ? d : carve(d, gap(x, y, z), opts.lip ?? .05); },
      rest: { sdf: calm, at: (x, y, z) => gap(x, y, z) < .02 ? null : [x, y + rise(m, x, y, z), z] },
      color: (x, y, z, n) => { const c = paint(x, y + rise(m, x, y, z), z, n), g = gap(x, y, z); return g < .014 ? mix(GUMS, c, smooth(0, .014, g)) : c; },
      moves: { shut: shut(m), grin: grin(m), oh: oh(m), brow: brows(e), sad: droop(m), wide: wide(e), ...opts.moves },
    };
  };

  if (kind === 'frog') {
    const e: Eye = { at: [.6, .66, .4], r: .37, pupil: 'wide', open: 1.02 }, m: Mouth = { y: -.3, w: .86, c: .2, h: .46, z: 1.08, d: .7, bend: .5, drop: 1.3 };
    const body: Sdf = (x, y, z) => {
      const a = Math.abs(x);
      let d = egg(x, y + .06, z, 1.16, .82, .96); d = join(d, egg(x, y + .42, z - .14, 1.02, .5, .88), .4); d = join(d, egg(a - .7, y + .26, z - .38, .44, .36, .42), .4);
      d = join(d, egg(x, y - .02, z - .6, .62, .4, .5), .35); d = join(d, ball(a - .6, y - .65, z - .28, .45), .24);
      d = carve(d, ball(a - .13, y - .2, z - 1.075, .035), .05);
      return d - (noise(x * 7, y * 7, z * 7) - .5) * .012 * smooth(.1, .5, y - z * .3 + .3);
    };
    const paint = (x: number, y: number, z: number): RGB => {
      const line = m.y + m.c * (x / m.w) ** 2, belly = smooth(.12, -.1, y - line) * smooth(-.35, .3, z), spots = smooth(.6, .72, noise(x * 2.6 + 4, y * 2.6, z * 2.6)) * smooth(.0, .5, y - z * .55 + .2);
      let c = mix(k.base, k.dark, smooth(-.2, .9, -z) * .5); c = mix(c, k.dark, spots * .75); c = mix(c, k.light, belly * .92);
      return mix(c, mix(k.base, PINK, .55), near(Math.abs(x), y, z, .84, -.1, .66, .2) * .6);
    };
    return { skin: 'soft', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.4, -1.3, -1.15, 1.4, 1.3, 1.35] }), bare: (x, y, z) => join(body(x, y, z), ball(Math.abs(x) - .6, y - .66, z - .4, .49), .13), hat: { y: 1.13, z: .3, r: .6, tilt: -.04 }, cups: { x: 1.15, y: .02, over: 1.24 }, glasses: { y: .64, z: 1.05, x: .6, r: .4 }, mouth: { y: m.y, z: .58, w: .5, h: m.h, corner: m.w } };
  }
  if (kind === 'axolotl') {
    const e: Eye = { at: [.78, .02, .69], r: .165, pupil: 'bead', open: 1.1 }, m: Mouth = { y: -.2, w: .34, c: .09, h: .3, z: 1.04, d: .5, bend: .4, drop: .9 };
    const body: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y - .02, z, 1.2, .8, .84); d = join(d, egg(x, y + .24, z - .28, .98, .5, .7), .4); d = join(d, egg(a - .66, y + .28, z - .34, .46, .36, .44), .35); return carve(d, ball(a - .08, y - .03, z - .99, .018), .04); };
    const paint = (x: number, y: number, z: number): RGB => {
      const a = Math.abs(x), dots = smooth(.55, .85, noise(x * 7 + 9, y * 7, z * 7)) * smooth(.15, .7, y);
      let c = mix(k.base, k.light, smooth(.1, -.7, y) * .5); c = mix(c, k.dark, dots * .35); return mix(c, lch(.68, .16, 12), near(a, y, z, .72, -.27, .74, .17) * .75);
    };
    return { skin: 'soft', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.45, -1.15, -1.05, 1.45, 1.1, 1.3] }), bare: body, hat: { y: .72, z: -.02, r: .66, tilt: -.08 }, cups: { x: 1.14, y: -.02, over: 1.08 }, glasses: { y: .03, z: 1.0, x: .72, r: .29 }, mouth: { y: m.y, z: .72, w: .3, h: m.h, corner: m.w } };
  }
  if (kind === 'cat') {
    const e: Eye = { at: [.43, .06, .62], r: .325, pupil: 'slit', open: 1.03 }, m: Mouth = { y: -.46, w: .25, c: .1, h: .28, z: 1.08, d: .42, bend: .3, drop: .8 };
    const ear = (x: number, y: number, z: number, g: number) => cone(x, y, z, [.62, .56, -.05], [.84, 1.4, -.1], .37 - g, .035, .5);
    const body: Sdf = (x, y, z) => {
      const a = Math.abs(x); let d = egg(x, y, z, 1.1, .96, .94); d = join(d, egg(a - .55, y + .3, z - .28, .54, .44, .52), .25);
      let t = ear(a, y, z, 0); t = carve(t, cone(a, y, z, [.61, .5, .14], [.8, 1.2, .06], .25, .02, .5), .06); d = join(d, t, .16);
      d = join(d, ball(a - .16, y + .32, z - .84, .235), .1); d = join(d, ball(x, y + .55, z - .72, .24), .14); return join(d, egg(x, y + .06, z - .86, .15, .3, .2), .18);
    };
    const paint = (x: number, y: number, z: number): RGB => {
      const a = Math.abs(x), white = clamp(smooth(.44, .28, Math.hypot(x * .9, y + .42, (z - .9) * .8)) + smooth(-.42, -.75, y)), inner = smooth(.05, -.03, cone(a, y, z, [.61, .5, .12], [.8, 1.2, .04], .22, .02, .5)) * smooth(.5, .7, y) * smooth(-.02, .05, z);
      const stripe = smooth(.1, .5, Math.sin(a * 17 + Math.sin(y * 3) * .8 + 1.4)) * smooth(.3, .6, y) * smooth(.62, .4, a) + smooth(.2, .6, Math.sin(y * 15 + z * 3)) * smooth(.62, .85, a) * smooth(.45, .2, y);
      let c = mix(k.base, k.dark, clamp(stripe) * .85 * smooth(1.05, .8, y)); c = mix(c, WHITE, white); return mix(c, PINK, inner * .9);
    };
    const flick = (s: number) => (x: number, y: number, z: number): RGB => { const t = x * s > 0 ? smooth(.6, 1.4, y) : 0; return [t * .24, -t * t * .05, -t * .06 + z * 0]; };
    return { skin: 'soft', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.4, -1.3, -1.1, 1.4, 1.6, 1.3], lip: .05, moves: { earL: flick(-1), earR: flick(1) } }), bare: body, hat: { y: .84, z: -.02, r: .5, tilt: -.1 }, cups: { x: 1.1, y: -.05, over: 1.04 }, glasses: { y: .05, z: .99, x: .43, r: .37 }, mouth: { y: m.y, z: .78, w: .16, h: m.h, corner: m.w } };
  }
  if (kind === 'bunny') {
    const e: Eye = { at: [.45, .08, .57], r: .29, pupil: 'round', open: 1.05 }, m: Mouth = { y: -.45, w: .22, c: .09, h: .26, z: 1.03, d: .4, bend: .3, drop: .75 };
    const lobe = (a: number, y: number, z: number, g: number, f: number) => join(cone(a, y, z, [.3, .72, -.12 + f], [.44, 1.55, -.2 + f], .17 - g, .24 - g, .42), cone(a, y, z, [.44, 1.55, -.2 + f], [.52, 2.18, -.1 + f], .24 - g, .07, .42), .1);
    const body: Sdf = (x, y, z) => {
      const a = Math.abs(x); let d = egg(x, y, z, .98, .94, .9); d = join(d, egg(a - .5, y + .32, z - .26, .54, .48, .54), .25); let t = lobe(a, y, z, 0, 0); t = carve(t, lobe(a, y, z, .07, .13), .05); d = join(d, t, .14);
      d = join(d, ball(a - .15, y + .3, z - .8, .22), .1); return join(d, ball(x, y + .55, z - .64, .24), .14);
    };
    const paint = (x: number, y: number, z: number): RGB => { const a = Math.abs(x), inner = smooth(.06, -.02, lobe(a, y, z, .05, .1)) * smooth(.8, 1, y) * smooth(-.16, -.08, z); return mix(mix(mix(k.base, k.dark, smooth(.1, .9, -z) * .3), WHITE, clamp(smooth(.42, .26, Math.hypot(x * .9, y + .4, (z - .86) * .8)) + smooth(-.45, -.8, y))), PINK, clamp(inner + near(a, y, z, .72, -.18, .62, .2) * .55)); };
    const flick = (s: number) => (x: number, y: number): RGB => { const t = x * s > 0 ? smooth(.8, 2.2, y) : 0; return [t * .42, -t * t * .12, 0]; };
    return { skin: 'soft', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.25, -1.3, -1.1, 1.25, 2.45, 1.25], lip: .05, moves: { earL: flick(-1), earR: flick(1) } }), bare: body, hat: { y: .84, z: .12, r: .42, tilt: .12 }, cups: { x: 1, y: -.05, over: 1.03 }, glasses: { y: .07, z: .93, x: .45, r: .34 }, mouth: { y: m.y, z: .76, w: .14, h: m.h, corner: m.w } };
  }
  if (kind === 'duck') {
    // One piece: the bill grows out of the face, and the mouth opens inside it.
    const e: Eye = { at: [.46, .24, .62], r: .235, pupil: 'round', open: 1.03 }, m: Mouth = { y: -.22, w: .47, c: .1, h: .4, z: 1.42, d: .8, bend: 1.75, drop: .9 };
    const bill: Sdf = (x, y, z) => {
      const up = y - lip(m, x); const edge = egg(x, 0, z - .84, .57, 9, .6), r = .085; let d = Math.hypot(Math.max(0, edge + r), Math.max(0, Math.abs(up + .025) - .045)) + Math.min(0, Math.max(edge + r, Math.abs(up + .025) - .045)) - r; d = join(d, egg(x, y + .04, z - .9, .25, .2, .3), .2);
      return carve(d, egg(Math.abs(x) - .1, y - .075, z - 1.13, .022, .03, .05), .03);
    };
    const body: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y, z, .98, .97, .94); d = join(d, egg(a - .5, y + .3, z - .32, .46, .4, .46), .25); d = join(d, limb(x, y, z, [0, .9, -.05], [.05, 1.22, -.22], .12, .035), .14); d = join(d, limb(x, y, z, [.02, .9, .05], [-.12, 1.14, .08], .1, .03), .1); return join(d, bill(x, y, z), .05); };
    const paint = (x: number, y: number, z: number): RGB => {
      const skin = mix(mix(k.base, k.light, smooth(.2, -.7, y) * .5), lch(.76, .14, 45), near(Math.abs(x), y, z, .74, -.12, .66, .2) * .6);
      return mix(mix(lch(.77, .16, 64), lch(.7, .17, 50), smooth(1.05, 1.4, z) * .6), skin, smooth(.004, .026, bill(x, y, z)));
    };
    return { skin: 'soft', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.2, -1.45, -1.15, 1.2, 1.45, 1.6], lip: .045 }), bare: (x, y, z) => egg(x, y, z, .98, .97, .94), hat: { y: .82, z: -.02, r: .54, tilt: -.08 }, cups: { x: 1, y: -.02, over: 1.05 }, glasses: { y: .31, z: 1.13, x: .46, r: .29 }, mouth: { y: m.y, z: 1.06, w: .36, h: m.h, corner: m.w } };
  }
  const shell: Sdf = (x, y, z) => { const a = Math.abs(x); let d = brick(x, y, z, 1.08, .84, .84, .34); d = join(d, brick(a - 1.1, y + .02, z, .14, .3, .3, .1), .03); d = carve(d, brick(x, y - .1, z - .92, .86, .52, .16, .15), .04); d = carve(d, Math.abs(y + .56) - .008 + Math.max(0, -z) * 0, .02); return join(d, ball(x, y - .84, z, .16), .04); };
  return { skin: 'paint', eye: null, shape: { step: step * .8, box: [-1.35, -1, -1, 1.35, 1.1, 1.05], sdf: shell, color: (x, y) => mix(mix(k.base, k.light, smooth(-.55, -.57, y) * .85), k.dark, Math.max(smooth(1.09, 1.11, Math.abs(x)), smooth(.85, .87, y))) }, bare: shell, hat: { y: .87, z: 0, r: .62, tilt: -.03 }, cups: { x: 1.3, y: 0, over: 1.02 }, glasses: { y: .21, z: 1.0, x: .345, r: .29 } };
}

/** Feathery outer gills: three a side, each on its own so they can drift. */
export const gill = (step: number): Shape => ({
  step, box: [-.2, -.2, -.25, 1.15, .75, .25],
  sdf: (x, y, z) => { const bend = y - x * x * .42; let d = limb(x, bend, z, [0, 0, 0], [.92, 0, 0], .105, .035); for (let i = 0; i < 9; i++) { const b = .16 + i * .09; d = join(d, limb(x, bend, z, [b, 0, 0], [b + .1, -.24 + i * .012, .05], .034, .014), .03); d = join(d, limb(x, bend, z, [b, 0, 0], [b + .12, .15 - i * .008, -.05], .03, .013), .03); } return d * .8; },
  color: (x, y) => mix(lch(.58, .17, 12), lch(.44, .15, 8), clamp(Math.abs(y - x * x * .42) * 4)), 
});
export const visor = (step: number): Shape => ({ step, box: [-1, -.55, .55, 1, .75, 1], sdf: (x, y, z) => brick(x, y - .1, z - .72, .84, .5, .09, .14), color: () => lch(.17, .02, 265) });
export const nose = (step: number): Shape => ({ step, box: [-.2, -.2, -.2, .2, .2, .2], sdf: (x, y, z) => join(egg(x, y - .03, z, .115, .055, .075), egg(x, y + .025, z, .05, .055, .06), .06), color: () => lch(.6, .11, 15) });
