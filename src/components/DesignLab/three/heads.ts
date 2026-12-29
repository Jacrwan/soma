import { ball, brick, carve, clamp, egg, join, lch, limb, mix, noise, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Kind } from '../character';

export type Eye = { at: RGB; r: number; pupil: 'round' | 'wide' | 'slit' | 'bead'; open: number };
export type Head = {
  shape: Shape; eye: Eye | null; skin: 'wet' | 'fur' | 'fuzz' | 'paint';
  /** Where a hat sits, how wide the head is there, and where headphones clamp. */
  hat: { y: number; z: number; r: number; tilt: number }; cups: { x: number; y: number; over: number }; glasses: { y: number; z: number; x: number; r: number };
  mouth?: { y: number; z: number; w: number; h: number };
};
type Mouth = { y: number; w: number; c: number; h: number; z: number; d: number; bend: number; drop: number };

/** How far the lips are apart here: widest in the middle, nothing at the corners or deep inside. */
const parted = (m: Mouth, x: number, z: number) => { const t = x / m.w, s = Math.max(0, (m.z - m.bend * x * x - z) / m.d); return m.h * (1 - t * t - s * s); };
const lip = (m: Mouth, x: number) => { const t = Math.min(1.3, Math.abs(x) / m.w); return m.y + m.c * t * t; };
/** The hollow of an open mouth. Its top edge is the smile; the jaw hangs below. */
const hollow = (m: Mouth): Sdf => { const k = 1 / Math.hypot(1, 1.5 * m.h / m.w); return (x, y, z) => { const top = lip(m, x), g = parted(m, x, z); return -join(top - y, y - top + g, .06) * k; }; };
/** Shapes are sculpted mouth open; this lifts the jaw until the lips meet. */
const shut = (m: Mouth) => (x: number, y: number, z: number): RGB => {
  const gap = parted(m, x, z), top = lip(m, x); if (gap <= 0 || y >= top) return [0, 0, 0];
  const low = top - gap; if (y >= low) return [0, (top - y) * 1.02, 0];
  const s = clamp((low - y) / m.drop); return [0, gap * 1.02 * (gap / m.h) ** (s * 1.6) * (1 - s) * (1 - s) * (1 + 2 * s), 0];
};
const near = (x: number, y: number, z: number, a: number, b: number, c: number, r: number) => Math.exp(-((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2) / (r * r));
const grin = (m: Mouth) => (x: number, y: number, z: number): RGB => {
  const s = Math.sign(x) || 1, a = Math.abs(x), Z = m.z - m.bend * m.w * m.w, k = near(a, y, z, m.w, m.y + m.c, Z, .2 + m.w * .22), p = near(a, y, z, m.w + .12, m.y + m.c + .26, Z, .3);
  return [s * k * .1, k * .17 + p * .05, p * .07];
};
const brows = (e: Eye) => (x: number, y: number, z: number): RGB => { const k = near(Math.abs(x), y, z, e.at[0], e.at[1] + e.r * 1.75, e.at[2] + e.r * .2, e.r * .75); return [0, k * .12, k * .05]; };

type Tone = { base: RGB; light: RGB; dark: RGB; deep: RGB };
export const tone = (l: number, c: number, h: number): Tone => ({ base: lch(l, c, h), light: lch(Math.min(.97, l + .14), c * .5, h), dark: lch(l - .13, c * .95, h - 6), deep: lch(l - .26, c * .8, h - 10) });
const GUMS = lch(.36, .1, 18), WHITE = lch(.955, .012, 85), PINK = lch(.78, .085, 15);

const cone = (x: number, y: number, z: number, a: RGB, b: RGB, r1: number, r2: number, flat: number) => limb(x, y, z / flat, [a[0], a[1], a[2] / flat], [b[0], b[1], b[2] / flat], r1, r2) * Math.min(1, flat * 1.35);

/** Skin wraps the eye like a real socket: a hollow the ball and lids turn inside, and a round opening smaller than either, so a lid slides out from under the skin. */
const eyed = (d: number, e: Eye, x: number, y: number, z: number) => {
  const a = Math.abs(x) - e.at[0], b = y - e.at[1], c = z - e.at[2]; if (Math.hypot(a, b, c) > e.r * 2.2) return d;
  d = join(d, ball(a, b, c, Math.max(e.r * 1.32, e.r + .11)), e.r * .35); d = Math.max(d, -ball(a, b, c, e.r * 1.11));
  return carve(d, Math.max(Math.hypot(a, b) - e.r * .9, -c), e.r * .16);
};

export function head(kind: Kind, k: Tone, step: number): Head {
  const mouthed = (body: Sdf, m: Mouth, e: Eye, paint: (x: number, y: number, z: number, n: RGB) => RGB, opts: { box: Shape['box']; fur?: Sdf; lip?: number; moves?: Shape['moves'] }): Shape => {
    const gap = hollow(m), [ex, ey, ez] = e.at, near0 = (x: number, y: number) => Math.hypot(Math.abs(x) - ex, y - ey) - e.r * .9;
    return {
      step, box: opts.box, sdf: (x, y, z) => { let d = body(x, y, z); if (d > .5) return d; d = eyed(d, e, x, y, z); return carve(d, gap(x, y, z), opts.lip ?? .07); },
      color: (x, y, z, n) => { const c = paint(x, y, z, n), g = gap(x, y, z); return g < .014 ? mix(GUMS, c, smooth(0, .014, g)) : c; },
      fur: opts.fur && ((x, y, z) => opts.fur!(x, y, z) * smooth(.01, .07, gap(x, y, z)) * Math.max(smooth(.01, .12, near0(x, y)), smooth(ez, ez - .15, z))),
      moves: { shut: shut(m), grin: grin(m), brow: brows(e), ...opts.moves },
    };
  };

  if (kind === 'frog') {
    const e: Eye = { at: [.6, .66, .4], r: .37, pupil: 'wide', open: 1.02 }, m: Mouth = { y: -.3, w: .92, c: .24, h: .58, z: 1.06, d: .62, bend: .52, drop: .62 };
    const body: Sdf = (x, y, z) => {
      const a = Math.abs(x);
      let d = egg(x, y + .06, z, 1.16, .82, .96); d = join(d, egg(x, y + .4, z - .12, 1.1, .5, .86), .3); d = join(d, egg(a - .74, y + .22, z - .42, .42, .34, .42), .35);
      d = join(d, egg(x, y - .02, z - .6, .62, .4, .5), .35); d = join(d, ball(a - .6, y - .65, z - .28, .45), .24);
      d = carve(d, ball(a - .13, y - .2, z - 1.075, .035), .05);
      return d - (noise(x * 7, y * 7, z * 7) - .5) * .012 * smooth(.1, .5, y - z * .3 + .3);
    };
    const paint = (x: number, y: number, z: number): RGB => {
      const line = m.y + m.c * (x / m.w) ** 2, belly = smooth(.12, -.1, y - line) * smooth(-.35, .3, z), spots = smooth(.6, .72, noise(x * 2.6 + 4, y * 2.6, z * 2.6)) * smooth(.0, .5, y - z * .55 + .2);
      let c = mix(k.base, k.dark, smooth(-.2, .9, -z) * .5); c = mix(c, k.dark, spots * .75); c = mix(c, k.light, belly * .92);
      return mix(c, mix(k.base, PINK, .55), near(Math.abs(x), y, z, .84, -.1, .66, .2) * .6);
    };
    return { skin: 'wet', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.4, -1.1, -1.15, 1.4, 1.3, 1.35] }), hat: { y: .66, z: -.12, r: .56, tilt: -.12 }, cups: { x: 1.15, y: .02, over: 1.24 }, glasses: { y: .6, z: .86, x: .6, r: .42 }, mouth: { y: m.y, z: .58, w: .5, h: m.h } };
  }
  if (kind === 'axolotl') {
    const e: Eye = { at: [.72, .1, .67], r: .185, pupil: 'bead', open: 1.1 }, m: Mouth = { y: -.18, w: .5, c: .15, h: .44, z: 1.08, d: .5, bend: .4, drop: .45 };
    const body: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y, z, 1.22, .8, .86); d = join(d, egg(x, y + .16, z - .5, .8, .52, .56), .35); d = join(d, egg(a - .75, y + .22, z - .3, .44, .4, .46), .3); d = join(d, ball(a - .72, y - .1, z - .6, .22), .14); return carve(d, ball(a - .1, y - .05, z - 1.06, .022), .04); };
    const paint = (x: number, y: number, z: number): RGB => {
      const a = Math.abs(x), dots = smooth(.55, .85, noise(x * 7 + 9, y * 7, z * 7)) * smooth(.15, .7, y);
      let c = mix(k.base, k.light, smooth(.15, -.5, y) * .75); c = mix(c, k.dark, dots * .35); return mix(c, lch(.68, .16, 12), near(a, y, z, .84, -.17, .66, .17) * .75);
    };
    return { skin: 'wet', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.45, -1, -1.05, 1.45, 1, 1.3] }), hat: { y: .72, z: -.02, r: .66, tilt: -.08 }, cups: { x: 1.14, y: -.02, over: 1.08 }, glasses: { y: .08, z: 1.02, x: .62, r: .34 }, mouth: { y: m.y, z: .72, w: .3, h: m.h } };
  }
  if (kind === 'cat') {
    const e: Eye = { at: [.43, .06, .62], r: .325, pupil: 'slit', open: 1.03 }, m: Mouth = { y: -.46, w: .25, c: .1, h: .34, z: 1.08, d: .42, bend: .3, drop: .35 };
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
    return { skin: 'fur', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.4, -1.15, -1.1, 1.4, 1.6, 1.3], lip: .05, moves: { earL: flick(-1), earR: flick(1) }, fur: (x, y, z) => .55 + .45 * smooth(.3, -.2, z) - .5 * near(x, y, z, 0, -.2, 1, .2) - .5 * smooth(.6, .9, y) * smooth(0, .06, z) }), hat: { y: .84, z: -.02, r: .5, tilt: -.1 }, cups: { x: 1.1, y: -.05, over: 1.04 }, glasses: { y: .05, z: .99, x: .43, r: .37 }, mouth: { y: m.y, z: .78, w: .16, h: m.h } };
  }
  if (kind === 'bunny') {
    const e: Eye = { at: [.45, .08, .57], r: .29, pupil: 'round', open: 1.05 }, m: Mouth = { y: -.45, w: .22, c: .09, h: .32, z: 1.03, d: .4, bend: .3, drop: .35 };
    const lobe = (a: number, y: number, z: number, g: number, f: number) => join(cone(a, y, z, [.3, .72, -.12 + f], [.44, 1.55, -.2 + f], .17 - g, .24 - g, .42), cone(a, y, z, [.44, 1.55, -.2 + f], [.52, 2.18, -.1 + f], .24 - g, .07, .42), .1);
    const body: Sdf = (x, y, z) => {
      const a = Math.abs(x); let d = egg(x, y, z, .98, .94, .9); d = join(d, egg(a - .5, y + .32, z - .26, .54, .48, .54), .25); let t = lobe(a, y, z, 0, 0); t = carve(t, lobe(a, y, z, .07, .13), .05); d = join(d, t, .14);
      d = join(d, ball(a - .15, y + .3, z - .8, .22), .1); return join(d, ball(x, y + .55, z - .64, .24), .14);
    };
    const paint = (x: number, y: number, z: number): RGB => { const a = Math.abs(x), inner = smooth(.06, -.02, lobe(a, y, z, .05, .1)) * smooth(.8, 1, y) * smooth(-.16, -.08, z); return mix(mix(mix(k.base, k.dark, smooth(.1, .9, -z) * .3), WHITE, clamp(smooth(.42, .26, Math.hypot(x * .9, y + .4, (z - .86) * .8)) + smooth(-.45, -.8, y))), PINK, clamp(inner + near(a, y, z, .72, -.18, .62, .2) * .55)); };
    const flick = (s: number) => (x: number, y: number): RGB => { const t = x * s > 0 ? smooth(.8, 2.2, y) : 0; return [t * .42, -t * t * .12, 0]; };
    return { skin: 'fur', eye: e, shape: mouthed(body, m, e, paint, { box: [-1.25, -1.15, -1.1, 1.25, 2.45, 1.25], lip: .05, moves: { earL: flick(-1), earR: flick(1) }, fur: (x, y, z) => .8 - .5 * near(x, y, z, 0, -.18, .95, .2) - .55 * smooth(.75, 1, y) * smooth(-.12, -.04, z) }), hat: { y: .84, z: .12, r: .42, tilt: .12 }, cups: { x: 1, y: -.05, over: 1.03 }, glasses: { y: .07, z: .93, x: .45, r: .34 }, mouth: { y: m.y, z: .76, w: .14, h: m.h } };
  }
  if (kind === 'duck') {
    const e: Eye = { at: [.46, .2, .62], r: .215, pupil: 'round', open: 1 };
    const body: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y, z, .98, .97, .94); d = join(d, egg(a - .5, y + .3, z - .32, .46, .4, .46), .25); d = join(d, limb(x, y, z, [0, .9, -.05], [.05, 1.22, -.22], .12, .035), .14); d = join(d, limb(x, y, z, [.02, .9, .05], [-.12, 1.14, .08], .1, .03), .1); return eyed(d, e, x, y, z); };
    return { skin: 'fuzz', eye: e, shape: { step, box: [-1.2, -1.1, -1.15, 1.2, 1.45, 1.2], sdf: body, color: (x, y, z) => mix(mix(k.base, k.light, smooth(.2, -.7, y) * .5), lch(.76, .14, 45), near(Math.abs(x), y, z, .7, -.12, .66, .2) * .6), fur: (x, y, z) => smooth(.19, .3, Math.hypot(Math.abs(x) - .46, y - .2)) * (1 - near(x, y, z, 0, -.14, 1, .34)), moves: { brow: brows(e) } }, hat: { y: .82, z: -.02, r: .54, tilt: -.08 }, cups: { x: 1, y: -.02, over: 1.05 }, glasses: { y: .19, z: .96, x: .44, r: .32 } };
  }
  const shell: Sdf = (x, y, z) => { const a = Math.abs(x); let d = brick(x, y, z, 1.08, .84, .84, .34); d = join(d, brick(a - 1.1, y + .02, z, .14, .3, .3, .1), .03); d = carve(d, brick(x, y - .1, z - .92, .86, .52, .16, .15), .04); d = carve(d, Math.abs(y + .56) - .008 + Math.max(0, -z) * 0, .02); return join(d, ball(x, y - .84, z, .16), .04); };
  return { skin: 'paint', eye: null, shape: { step: step * .8, box: [-1.35, -1, -1, 1.35, 1.1, 1.05], sdf: shell, color: (x, y) => mix(mix(k.base, k.light, smooth(-.55, -.57, y) * .85), k.dark, Math.max(smooth(1.09, 1.11, Math.abs(x)), smooth(.85, .87, y))) }, hat: { y: .8, z: 0, r: .62, tilt: -.05 }, cups: { x: 1.2, y: 0, over: 1.02 }, glasses: { y: .14, z: .98, x: .42, r: .34 } };
}

/** Feathery outer gills: three a side, each on its own so they can drift. */
export const gill = (step: number): Shape => ({
  step, box: [-.2, -.2, -.25, 1.15, .75, .25],
  sdf: (x, y, z) => { const bend = y - x * x * .42; let d = limb(x, bend, z, [0, 0, 0], [.92, 0, 0], .105, .035); for (let i = 0; i < 9; i++) { const b = .16 + i * .09; d = join(d, limb(x, bend, z, [b, 0, 0], [b + .1, -.24 + i * .012, .05], .034, .014), .03); d = join(d, limb(x, bend, z, [b, 0, 0], [b + .12, .15 - i * .008, -.05], .03, .013), .03); } return d * .8; },
  color: (x, y) => mix(lch(.58, .17, 12), lch(.44, .15, 8), clamp(Math.abs(y - x * x * .42) * 4)), 
});
export const bill = (lower: boolean, step: number): Shape => ({
  step, box: [-.7, -.4, -.45, .7, .45, .85],
  // Broad and flat at the tip, high where it meets the face, with a smile in its edge.
  sdf: (x, y, z) => { const w = (lower ? .36 : .42) + .1 * smooth(-.1, .5, z), up = y - z * z * .1 - x * x * .32 * (1 - z * .5), end = lower ? .5 : .62; let d = egg(x, up + (lower ? .03 : 0), z - .02, w, lower ? .07 : .105, end); if (!lower) { d = join(d, egg(x, up - .1, z + .16, .24, .2, .36), .2); d = carve(d, egg(x, up + .1, z - .02, w * .9, .09, end * .92), .03); return carve(d, ball(Math.abs(x) - .09, up - .185, z - .1, .02), .04); } return carve(d, egg(x, up - .05, z - .02, w * .84, .08, end * .85), .02); },
  color: (_x, y, z) => lower ? lch(.62, .16, 42) : mix(lch(.76, .16, 62), lch(.66, .165, 46), smooth(.3, .62, z) * .6 + smooth(.12, .3, y) * .15),
});
export const visor = (step: number): Shape => ({ step, box: [-1, -.55, .55, 1, .75, 1], sdf: (x, y, z) => brick(x, y - .1, z - .72, .84, .5, .09, .14), color: () => lch(.17, .02, 265) });
export const nose = (step: number): Shape => ({ step, box: [-.2, -.2, -.2, .2, .2, .2], sdf: (x, y, z) => join(egg(x, y - .03, z, .115, .055, .075), egg(x, y + .025, z, .05, .055, .06), .06), color: () => lch(.6, .11, 15) });
