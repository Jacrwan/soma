import { brick, egg, join, limb, mix, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Kind } from '../../../lib/character';
import type { tone } from './heads';

/** Fingers: how many, how far apart, how long and thick, and whether they end in a round pad. */
const FINGERS: Record<Kind, { n: number; wide: number; long: number; r: number; pad: number }> = {
  frog: { n: 3, wide: .135, long: .27, r: .056, pad: .083 }, axolotl: { n: 3, wide: .12, long: .23, r: .06, pad: .066 }, cat: { n: 3, wide: .118, long: .15, r: .086, pad: .09 },
  bunny: { n: 3, wide: .118, long: .16, r: .086, pad: .09 }, duck: { n: 3, wide: .115, long: .2, r: .082, pad: .076 }, robot: { n: 3, wide: .13, long: .2, r: .06, pad: .065 },
};
const KNUCKLE = .25, THUMB: RGB = [-.12, .1, -.02], THUMB_TIP: RGB = [-.25, .27, -.07];
const base = (i: number, wide: number): RGB => [(i - 1) * wide, KNUCKLE, .01], tip = (i: number, f: { wide: number; long: number }): RGB => [(i - 1) * f.wide * 1.2, KNUCKLE + .05 + f.long - Math.abs(i - 1) * .035, -.02];
/** Its bones: the palm, a knuckle and a middle joint for each finger from the thumb side, then the thumb. */
export const joints = (kind: Kind): RGB[] => { const f = FINGERS[kind]; return [[0, 0, 0], ...[0, 1, 2].flatMap(i => { const a = base(i, f.wide), b = tip(i, f); return [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as RGB]; }), THUMB]; };
export const grips = (kind: Kind) => { const f = FINGERS[kind]; return (x: number, y: number, z: number, w: number[]) => {
  const ds = [0, 1, 2].map(i => limb(x, y, z, base(i, f.wide), tip(i, f), 0, 0)), near = Math.min(...ds), i = ds.indexOf(near), th = limb(x, y, z, THUMB, THUMB_TIP, 0, 0) - .02;
  const thumb = smooth(.03, -.03, th - Math.min(near, Math.hypot(x, (y - .14) * .7, z) - .02)) * smooth(.1, .2, y - x * .4), bent = smooth(KNUCKLE - .05, KNUCKLE + .09, y) * (1 - thumb), b = tip(i, f), mid = (KNUCKLE + b[1]) / 2, far = smooth(mid - .05, mid + .05, y);
  w[0] = (1 - bent) * (1 - thumb); w[7] = thumb; w[1 + i * 2] = bent * (1 - far); w[2 + i * 2] = bent * far;
}; };
/** A hand along y, wrist at 0, its back towards z and its thumb at -x. */
export function paw(kind: Kind, k: ReturnType<typeof tone>, step: number): Shape {
  const f = FINGERS[kind], palm: Sdf = kind === 'robot' ? (x, y, z) => brick(x, y - .15, z, .19, .19, .1, .06) : (x, y, z) => join(egg(x, y - .17, z, .205, .2, .125), limb(x, y, z, [0, -.1, 0], [0, .08, 0], .11, .13), .1);
  return { step, box: [-.44, -.24, -.24, .4, .76, .24], color: (_x, y) => mix(k.base, k.light, smooth(.42, .62, y) * (kind === 'frog' || kind === 'axolotl' ? .55 : .2)), sdf(x, y, z) {
    let d = palm(x, y, z);
    for (let i = 0; i < f.n; i++) { const b = tip(i, f); d = join(d, join(limb(x, y, z, base(i, f.wide), b, f.r * 1.15, f.r), Math.hypot(x - b[0], y - b[1], z - b[2]) - f.pad, .03), .04); }
    return join(d, limb(x, y, z, THUMB, THUMB_TIP, .078, Math.max(.066, f.pad * .88)), .06);
  } };
}
