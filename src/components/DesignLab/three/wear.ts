import { ball, brick, carve, clamp, egg, join, lch, limb, mix, noise, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Self } from '../character';
import type { Head, tone } from './heads';

type Tone = ReturnType<typeof tone>;
export type Cloth = 'fleece' | 'knit' | 'cotton' | 'puff';
export const CLOTH: Record<Self['outfit'], Cloth> = { hoodie: 'fleece', knit: 'knit', stripes: 'cotton', overalls: 'cotton', puffer: 'puff' };
const CREAM = lch(.93, .02, 85);

/** Neck, shoulders and upper arms, down to where the desk or the frame cuts them off. */
const torso: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y + 2.3, z, .98, 1.35, .68); d = join(d, limb(a, y, z, [.3, -1.32, -.02], [.92, -1.72, 0], .36, .34), .3); return join(d, limb(a, y, z, [.95, -1.76, 0], [1.1, -2.9, .22], .33, .27), .16); };
const ring = (x: number, y: number, z: number, h: number, a: number, b: number, r: number, tip: number) => { const l = Math.hypot(x / a, z / b), s = (l - 1) * Math.min(a, b); return Math.hypot(s, y - h + z * tip) - r; };
/** Cloth hangs in soft folds from the shoulders and bunches at the armpits. */
const folds = (x: number, y: number, z: number) => { const a = Math.abs(x); return (Math.sin(y * 9 + a * 5 + noise(x * 2, y * 2, z * 2) * 5) * .026 * smooth(-1.4, -2, y) * smooth(.3, .85, a) + (noise(x * 2.6, y * 1.9, z * 2.6) - .5) * .13 * smooth(-1.25, -1.7, y) + Math.sin(a * 11 - y * 6 + noise(x * 3, y * 3, 2) * 4) * .014 * smooth(-1.5, -1.25, y) * smooth(-1, -1.15, y)); };

export function outfit(of: Self['outfit'], k: Tone, step: number, above: Sdf): Shape {
  const box: Shape['box'] = [-1.65, -2.75, -1.15, 1.65, -.6, 1.15], flat = (c: RGB) => () => c;
  const roll = (x: number, y: number, z: number) => {
    let d = join(torso(x, y, z), ring(x, y, z, -1.12, .66, .56, .2, .3), .1); d = join(d, egg(x, y + 1.28, z + .62, .74, .5, .36), .16);
    return carve(d, egg(x, y + 1, z - .02, .5, .32, .4), .1) - folds(x, y, z);
  };
  const plain = (x: number, y: number, z: number) => carve(torso(x, y, z), egg(x, y + .98, z - .04, .5, .3, .44), .06) - folds(x, y, z);
  if (of === 'hoodie') return { box, step, near: above, sdf: (x, y, z) => { const d = roll(x, y, z); return join(d, brick(x, y + 2.5, z - .7, .56 + (y + 2.5) * -.25, .34, .13, .06), .02); }, color: (x, y, z) => mix(k.base, k.dark, smooth(.03, -.02, egg(x, y + 1, z - .02, .56, .36, .46)) * .8) };
  if (of === 'knit') return { box, step, near: above, sdf: (x, y, z) => { let d = join(plain(x, y, z), ring(x, y, z, -1.08, .54, .46, .17, .1), .06); d = join(d, ring(x, y, z, -.92, .52, .44, .13, .08), .05); return d - Math.sin(Math.atan2(x, z) * 34) * .012 * smooth(-1.28, -1.16, y); }, color: flat(k.base) };
  if (of === 'stripes') return { box, step: step * .55, near: above, sdf: (x, y, z) => join(plain(x, y, z), ring(x, y, z, -1.16, .56, .47, .07, .22), .03), color: (x, y, z) => { const s = Math.sin((y + z * .12 + Math.abs(x) * .22) * 19); return y > -1.24 - z * .22 && Math.hypot(x, z) < .68 ? k.base : mix(k.base, CREAM, smooth(-.2, .2, s)); } };
  if (of === 'overalls') { const bib = (x: number, y: number, z: number) => Math.min(brick(x, y + 2.42, z, .58, .58, 1.4, .1), brick(Math.abs(x) - .5 + (y + 1.8) * .16, y + 1.4, z, .13, .62, 1.4, .05)); return { box, step: step * .8, near: above, sdf: (x, y, z) => { const t = join(plain(x, y, z), ring(x, y, z, -1.16, .56, .47, .07, .22), .03); return t - .045 * smooth(.02, -.02, bib(x, y, z)); }, color: (x, y, z) => { const b = bib(x, y, z), seam = Math.abs(b + .05) < .012 && Math.sin((x + y) * 80) > -.2; return seam ? lch(.8, .13, 75) : mix(k.base, CREAM, smooth(-.012, .012, b)); } }; }
  return { box, step, near: above, sdf: (x, y, z) => { const w = y + Math.sqrt(x * x + .02) * .13; let d = join(torso(x, y, z), ring(x, y, z, -1.1, .62, .54, .24, .12), .12); d = carve(d, egg(x, y + .95, z, .46, .34, .38), .08); return d - Math.sqrt(Math.sin(w * 7.4) ** 2 + .05) * .13 + .05 - (noise(x * 5, y * 5, z * 5) - .5) * .03; }, color: (x, _y, z) => mix(k.base, k.dark, smooth(.02, .0, Math.abs(x) - .02) * smooth(0, .2, z)) };
}

export type Piece = { shape: Shape; look: 'knit' | 'gloss' | 'metal' | 'soft' | 'fur' | 'cloth'; at?: RGB };
export function hat(of: Self['hat'], h: Head, step: number): Piece[] {
  const { r } = h.hat, box = (a: number, b: number, c: number): Shape['box'] => [-a, -b, -a, a, c, a];
  if (of === 'beanie') {
    const red = tone2(.6, .17, 27), R = r * 1.28;
    return [{ look: 'knit', shape: { step, box: box(R + .3, .3, R * 1.25 + .2), sdf: (x, y, z) => { const t = Math.atan2(x, z); let d = egg(x, y - .02, z, R, R * 1.02, R); d = Math.max(d, -y - .02); d = carve(d, egg(x, y + .1, z, R - .08, R * .95, R - .08), .02); const cuff = Math.hypot((Math.hypot(x, z) - R - .01) * 1.3, Math.max(0, Math.abs(y - .06) - .12)) - .085; return join(d - Math.sin(t * 22) * .012 * smooth(1, .5, y / R), cuff - Math.sin(t * 40) * .012, .03); }, color: (_x, y) => y < .26 ? red[1] : red[0] } },
      { look: 'fur', at: [0, R * 1.08, 0], shape: { step, box: box(.3, .3, .3), sdf: (x, y, z) => ball(x, y, z, .19), color: () => lch(.95, .02, 85), fur: () => 1 } }];
  }
  if (of === 'wizard') {
    const v = tone2(.38, .13, 292), R = r * 1.2;
    return [{ look: 'cloth', shape: { step, box: [-R - .6, -.3, -R - .6, R + .6, 2, R + .6], sdf: (x, y, z) => {
      const l = Math.hypot(x, z), brim = Math.hypot(Math.max(0, l - R - .38), (y + (l - R) * .12 - Math.sin(Math.atan2(x, z) * 3) * .05 * smooth(R, R + .4, l)) * 1) - .035;
      const c1 = limb(x, y, z, [0, .05, 0], [.03, .85, -.06], R * .95, R * .42), c2 = limb(x, y, z, [.03, .85, -.06], [.36, 1.42, -.1], R * .42, .13), c3 = limb(x, y, z, [.36, 1.42, -.1], [.72, 1.4, -.02], .13, .03);
      const fold = Math.sin(y * 13 + x * 4) * .022 * smooth(.3, .8, y); let d = join(join(c1, c2, .18), c3, .1) + fold; d = Math.max(d, -y - .02); return join(d, brim, .1);
    }, color: (x, y, z) => { const star = noise(x * 5 + 3, y * 5, z * 5 + 1); return y > .07 && y < .25 && Math.hypot(x, z) < R * 1.1 ? lch(.78, .14, 85) : mix(v[0], lch(.86, .13, 92), smooth(.79, .82, star) * smooth(.3, .4, y)); } } }];
  }
  if (of === 'crown') {
    const R = r * .98;
    return [{ look: 'metal', shape: { step: step * .55, box: [-R - .25, -.15, -R - .25, R + .25, .85, R + .25], sdf: (x, y, z) => { const t = Math.atan2(x, z), l = Math.hypot(x, z), p = Math.abs(((t / Math.PI * 3.5 + 7.5) % 1) - .5) * 2, top = .2 + .4 * (1 - p) ** 1.2, wall = Math.max(Math.abs(l - R - y * .12) - .035, y - top, -y); let d = wall * .75; d = join(d, Math.hypot(l - R, y - .03) - .055, .03); d = join(d, Math.hypot(l - R - .02, y - .17) - .035, .02); const a = Math.round(t / (Math.PI / 3.5)) * (Math.PI / 3.5); return join(d, ball(x - Math.sin(a) * (R + .075), y - .66, z - Math.cos(a) * (R + .075), .07), .03); }, color: () => lch(.82, .14, 85) } },
      ...[0, 1, -1].map((i): Piece => ({ look: 'gloss', at: [Math.sin(i * .9) * (R + .05), .1, Math.cos(i * .9) * (R + .05)], shape: { step: step * .7, box: box(.12, .12, .12), sdf: (x, y, z) => egg(x, y, z, .075, .075, .06), color: () => i ? lch(.55, .18, 255) : lch(.52, .21, 22) } }))];
  }
  if (of === 'grad') {
    const ink = lch(.25, .02, 280), R = r * 1.05;
    return [{ look: 'cloth', shape: { step, box: [-1.2, -.25, -1.2, 1.2, .55, 1.2], sdf: (x, y, z) => { const c = Math.max(egg(x, y - .02, z, R, .42, R), y - .34), u = (x + z) * .7071, v = (x - z) * .7071; return join(Math.max(c, -y - .1), brick(u, y - .36, v, .76, .03, .76, .025), .05); }, color: () => ink } },
      { look: 'metal', at: [0, .4, 0], shape: { step: step * .7, box: [-.1, -.65, -.1, .85, .12, .75], sdf: (x, y, z) => { let d = ball(x, y, z, .05); d = join(d, limb(x, y, z, [0, .01, 0], [.62, .015, .4], .018, .018), .02); d = join(d, limb(x, y, z, [.62, .015, .4], [.67, -.3, .44], .018, .018), .02); return join(d, limb(x, y, z, [.67, -.3, .44], [.68, -.52, .45], .04, .065), .02); }, color: () => lch(.8, .14, 82) } }];
  }
  if (of === 'sprout') return [{ look: 'soft', shape: { step: step * .7, box: [-.65, -.2, -.3, .65, .85, .3], sdf: (x, y, z) => { let d = limb(x, y, z, [0, -.1, 0], [0, .38, 0], .05, .032); for (const s of [1, -1]) { const u = x * s * .86 + (y - .4) * .5, v = -x * s * .5 + (y - .4) * .86, leaf = egg(u - .27, v - .03 + (u - .27) ** 2 * .5, z + u * .1, .29, .035, .17); d = join(d, leaf, .04); } return d; }, color: (x, y) => mix(lch(.66, .19, 138), lch(.8, .17, 125), smooth(.35, .6, y) * smooth(0, .4, Math.abs(x))) } }];
  return [];
}
const tone2 = (l: number, c: number, h: number): [RGB, RGB] => [lch(l, c, h), lch(l + .07, c * .95, h + 4)];

/** Band over the head and two cups, sized to whoever wears them. In head space, not hat space. */
export const headphones = (h: Head, step: number): Piece[] => {
  const { x: X, y: Y, over } = h.cups, band = (x: number, y: number, z: number) => { const c = Math.max(0, y - Y), l = Math.hypot(x / X, c / (over + .1 - Y)); return Math.hypot((l - 1) * Math.min(X, over - Y), Math.max(0, Math.abs(z) - .07), Math.min(0, y - Y) * 1) - .055; };
  const cup = (a: number, y: number, z: number) => { const p = a - X - .04, l = Math.hypot(y - Y, z); return Math.hypot(Math.max(0, Math.abs(p) - .07), Math.max(0, l - .24)) - .09; };
  return [{ look: 'gloss', shape: { step, box: [-X - .4, Y - .5, -.45, X + .4, over + .35, .45], sdf: (x, y, z) => join(band(x, y, z), cup(Math.abs(x), y, z), .05), color: (x, y, z) => Math.abs(x) > X + .1 && Math.hypot(y - Y, z) < .2 ? lch(.7, .15, 38) : lch(.94, .012, 85) } },
    { look: 'soft', shape: { step, box: [-X - .3, Y - .5, -.45, X + .3, Y + .5, .45], sdf: (x, y, z) => { const p = Math.abs(x) - X + .1; return Math.hypot(Math.hypot(y - Y, z) - .2, p * .9) - .11; }, color: () => lch(.3, .015, 270) } }];
};
export const strings = (step: number): Shape => ({ step: step * .7, box: [-.5, -2, .3, .5, -1, 1], sdf: (x, y, z) => { const a = Math.abs(x) - .02 * Math.sin(y * 8 + (x > 0 ? 1 : 0)); return join(limb(a, y, z, [.24, -1.16, .77], [.27, x > 0 ? -1.86 : -1.72, .765], .03, .028), limb(a, y, z, [.27, x > 0 ? -1.86 : -1.72, .765], [.272, x > 0 ? -1.95 : -1.81, .765], .036, .036), .01); }, color: () => CREAM });
export const buttons = (step: number): Shape => ({ step: step * .7, box: [-.7, -2.2, .4, .7, -1.7, .95], sdf: (x, y, z) => Math.hypot(Math.max(0, Math.hypot(Math.abs(x) - .47, y + 1.93) - .07), z - .69 + clamp(Math.abs(x) - .4) * .3) - .025, color: () => lch(.8, .13, 82) });
