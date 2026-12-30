import { brick, egg, join, limb, mix, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Kind } from '../../../lib/character';
import type { tone } from './heads';

/** Fingers: how many, how far apart, how long and thick, and whether they end in a round pad. */
const FINGERS: Record<Kind, { n: number; wide: number; long: number; r: number; pad: number }> = {
  frog: { n: 3, wide: .125, long: .27, r: .05, pad: .078 }, axolotl: { n: 3, wide: .11, long: .22, r: .055, pad: .06 }, cat: { n: 3, wide: .105, long: .12, r: .085, pad: .088 },
  bunny: { n: 3, wide: .105, long: .13, r: .085, pad: .088 }, duck: { n: 3, wide: .1, long: .2, r: .085, pad: .07 }, robot: { n: 3, wide: .12, long: .2, r: .055, pad: .06 },
};
/** A hand along y, wrist at 0, its back towards z and its thumb at -x. */
export function paw(kind: Kind, k: ReturnType<typeof tone>, step: number): Shape {
  const f = FINGERS[kind], palm: Sdf = kind === 'robot' ? (x, y, z) => brick(x, y - .17, z, .17, .17, .1, .05) : (x, y, z) => egg(x, y - .16, z, .19, .23, .125);
  const tip = (i: number): RGB => { const a = i - (f.n - 1) / 2; return [a * f.wide * 1.35, .3 + f.long - Math.abs(a) * .035, -.05]; };
  return { step, box: [-.42, -.16, -.26, .36, .74, .24], color: (_x, y) => mix(k.base, k.light, smooth(.42, .62, y) * (kind === 'frog' || kind === 'axolotl' ? .55 : .2)), sdf(x, y, z) {
    let d = palm(x, y, z);
    for (let i = 0; i < f.n; i++) { const b = tip(i), a: RGB = [(i - (f.n - 1) / 2) * f.wide, .26, .015]; d = join(d, join(limb(x, y, z, a, b, f.r * 1.15, f.r), Math.hypot(x - b[0], y - b[1], z - b[2]) - f.pad, .03), .045); }
    return join(d, limb(x, y, z, [-.1, .12, -.02], [-.25, .3, -.06], .07, Math.max(.06, f.pad * .85)), .06);
  } };
}
