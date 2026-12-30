import { BoxGeometry, BufferAttribute, BufferGeometry, ExtrudeGeometry, LatheGeometry, Matrix4, Euler, Quaternion, Shape as Outline, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ball, brick, carve, clamp, egg, join, lch, limb, mix, noise, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Self } from '../../../lib/character';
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

const bib = (x: number, y: number) => Math.min(brick(x, y + 2.42, 0, .58, .58, 9, .1), brick(Math.abs(x) - .5 + (y + 1.8) * .16, y + 1.4, 0, .13, .62, 9, .05));
const plain: Sdf = (x, y, z) => carve(torso(x, y, z), egg(x, y + .98, z - .04, .5, .3, .44), .06) - folds(x, y, z);
const denim: Sdf = (x, y, z) => join(plain(x, y, z), ring(x, y, z, -1.16, .56, .47, .07, .22), .03) - .045 * smooth(.03, -.03, bib(x, y));
/** Where the front of a garment is, at this height. */
const front = (d: Sdf, x: number, y: number) => { let a = -.2, b = 1.4; for (let i = 0; i < 18; i++) { const c = (a + b) / 2; if (d(x, y, c) < 0) a = c; else b = c; } return a; };
/** Thread, sewn along the edge of the bib and straps. */
export const stitches = (): BufferGeometry => {
  const gold = lch(.8, .13, 75), parts: BufferGeometry[] = [], sew = (x0: number, y0: number, x1: number, y1: number) => { const l = Math.hypot(x1 - x0, y1 - y0), n = Math.round(l / .062); for (let i = 0; i < n; i++) for (const s of [1, -1]) { const t = (i + .5) / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = front(denim, x, y), dz = front(denim, x + (x1 - x0) / l * .02, y + (y1 - y0) / l * .02) - z; parts.push(put(new SphereGeometry(1, 10, 8), gold, { at: [s * x, y, z], turn: [Math.atan2(-dz, .02) * (y1 < y0 ? -1 : 0), 0, Math.atan2(y1 - y0, s * (x1 - x0))], grow: [.021, .008, .009] })); } };
  sew(.0, -1.895, .47, -1.895); sew(.53, -1.95, .53, -2.72); for (const e of [-.08, .08]) sew(.5 + e, -1.8, .5 - .75 * .16 + e, -1.05); return mergeGeometries(parts);
};

/** A down jacket: rows of stuffed channels, pulled tight at each line of stitching, a stand-up collar and a zip. */
const ROW = .27, quilt = (x: number, y: number) => y + 1.13 + Math.sqrt(x * x + .03) * .16;
const puffer: Sdf = (x, y, z) => {
  let d = join(torso(x, y, z), ring(x, y, z, -1.1, .66, .57, .2, .12), .12); d = carve(d, egg(x, y + .9, z, .52, .4, .44), .08);
  const s = Math.abs(Math.sin(quilt(x, y) * Math.PI / ROW)), t = Math.atan2(x, z), tuck = Math.exp(-((s / .42) ** 2)), pucker = Math.sin(t * 46 + noise(x * 6, y * 9, z * 6) * 7) * .009 * tuck + (noise(x * 3.4 + 5, y * 5, z * 3.4) - .5) * .05 * s;
  return d - (Math.sqrt(s) - .55) * .1 - pucker + .05 * smooth(.09, .0, Math.abs(x)) * smooth(0, .2, z);
};
/** Its zip, laid along the front of the jacket wherever the front turns out to be. */
export const zip = (): BufferGeometry => {
  const steel = lch(.78, .01, 260), parts: BufferGeometry[] = [], at = (y: number) => front(puffer, 0, y);
  for (let y = -2.7, i = 0; y < -1.02; y += .034, i++) parts.push(put(new BoxGeometry(.034, .019, .022), steel, { at: [i % 2 ? .011 : -.011, y, at(y) + .004] }));
  parts.push(put(new RoundedBoxGeometry(.075, .1, .05, 3, .015), steel, { at: [0, -1.12, at(-1.12) + .02] }), put(new RoundedBoxGeometry(.045, .17, .018, 3, .008), steel, { at: [0, -1.24, at(-1.24) + .05], turn: [.12, 0, .06] })); return mergeGeometries(parts);
};

export function outfit(of: Self['outfit'], k: Tone, step: number, above: Sdf): Shape {
  const box: Shape['box'] = [-1.65, -2.75, -1.15, 1.65, -.6, 1.15], flat = (c: RGB) => () => c;
  const roll = (x: number, y: number, z: number) => {
    let d = join(torso(x, y, z), ring(x, y, z, -1.12, .66, .56, .2, .3), .1); d = join(d, egg(x, y + 1.28, z + .62, .74, .5, .36), .16);
    return carve(d, egg(x, y + 1, z - .02, .5, .32, .4), .1) - folds(x, y, z);
  };
  if (of === 'hoodie') return { box, step, near: above, sdf: (x, y, z) => { const d = roll(x, y, z); return join(d, brick(x, y + 2.5, z - .7, .56 + (y + 2.5) * -.25, .34, .13, .06), .02); }, color: (x, y, z) => mix(k.base, k.dark, smooth(.03, -.02, egg(x, y + 1, z - .02, .56, .36, .46)) * .8) };
  if (of === 'knit') return { box, step, near: above, sdf: (x, y, z) => { let d = join(plain(x, y, z), ring(x, y, z, -1.08, .54, .46, .17, .1), .06); d = join(d, ring(x, y, z, -.92, .52, .44, .13, .08), .05); return d - Math.sin(Math.atan2(x, z) * 34) * .012 * smooth(-1.28, -1.16, y); }, color: flat(k.base) };
  if (of === 'stripes') return { box, step: step * .55, near: above, sdf: (x, y, z) => join(plain(x, y, z), ring(x, y, z, -1.16, .56, .47, .07, .22), .03), color: (x, y, z) => { const s = Math.sin((y + z * .12 + Math.abs(x) * .22) * 19); return y > -1.24 - z * .22 && Math.hypot(x, z) < .68 ? k.base : mix(k.base, CREAM, smooth(-.2, .2, s)); } };
  if (of === 'overalls') return { box, step: step * .62, near: above, sdf: denim, color: (x, y) => mix(k.base, CREAM, smooth(-.014, .014, bib(x, y))) };
  return { box, step: step * .72, near: above, sdf: puffer, color: (x, y, z) => { const s = Math.abs(Math.sin(quilt(x, y) * Math.PI / ROW)); return mix(mix(k.dark, k.base, .35 + .65 * smooth(.02, .3, s)), k.deep, smooth(.05, .02, Math.abs(x)) * smooth(0, .2, z)); } };
}

/** A forearm along y, elbow at 0 and wrist at 1, in the same cloth as the top. */
export function sleeve(of: Self['outfit'], k: Tone, step: number): Shape {
  const arm: Sdf = (x, y, z) => limb(x, y, z, [0, .06, 0], [0, .84, 0], .29, .21), cuff = (h: number, a: number, r: number): Sdf => (x, y, z) => Math.hypot(Math.hypot(x, z) - a, y - h) - r;
  const bunch: Sdf = (x, y, z) => arm(x, y, z) - (Math.sin(y * 17 + noise(x * 3, y * 3, z * 3) * 5) * .013 + (noise(x * 4, y * 3, z * 4) - .5) * .04), hem = cuff(.9, .15, .062);
  const box: Shape['box'] = [-.42, -.34, -.42, .42, 1.06, .42];
  if (of === 'puffer') return { box, step, sdf: (x, y, z) => join(arm(x, y, z) - (Math.sqrt(Math.abs(Math.sin(y * Math.PI / .26))) - .55) * .1, hem(x, y, z), .03), color: (_x, y) => mix(k.dark, k.base, .35 + .65 * smooth(.02, .3, Math.abs(Math.sin(y * Math.PI / .26)))) };
  return { box, step, sdf: (x, y, z) => join(bunch(x, y, z), hem(x, y, z), .04), color: of === 'stripes' ? (_x, y) => mix(k.base, CREAM, smooth(-.2, .2, Math.sin(y * 19))) : of === 'overalls' ? () => CREAM : () => k.base };
}

/** Soft shapes are sculpted. Anything with a hard edge is built from exact curves instead, so the edge is clean at any size. */
export type Piece = { look: 'knit' | 'gloss' | 'metal' | 'soft' | 'wool' | 'cloth'; at?: RGB } & ({ shape: Shape; built?: undefined } | { built: () => BufferGeometry; shape?: undefined });
type At = { at?: RGB; turn?: RGB; grow?: RGB };
const put = (g: BufferGeometry, c: RGB, { at = [0, 0, 0], turn = [0, 0, 0], grow = [1, 1, 1] }: At = {}) => {
  const f = g.index ? g : mergeGeometries([g]), n = f.getAttribute('position').count; f.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn, 'YXZ')), new Vector3(...grow)));
  f.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).map((_, i) => c[i % 3]), 3)); if (!f.index) f.setIndex(Array.from({ length: n }, (_, i) => i)); return f;
};
/** A wall bent into a ring, its top edge following `top`. Rounded all the way round, so it catches light like cast metal. */
const wall = (R: number, thick: number, flare: number, top: (turn: number) => number, c: RGB) => {
  const N = 420, side = 14, cap = 6, loop: [number, number][] = [], P: number[] = [], I: number[] = [], r = thick / 2;
  for (let i = 0; i <= side; i++) loop.push([1, i / side]); for (let i = 1; i < cap; i++) loop.push([Math.cos(i / cap * Math.PI), 1 + i]); for (let i = side; i >= 0; i--) loop.push([-1, i / side]); for (let i = 1; i < cap; i++) loop.push([-Math.cos(i / cap * Math.PI), -i]);
  const M = loop.length;
  for (let u = 0; u < N; u++) { const a = u / N * Math.PI * 2, h = top(u / N); for (const [s, v] of loop) { const y = v < 0 ? -Math.sin(-v / cap * Math.PI) * r : v > 1 ? h + Math.sin((v - 1) / cap * Math.PI) * r : v * h, l = R + y * flare + s * r; P.push(Math.sin(a) * l, y, Math.cos(a) * l); } }
  for (let u = 0; u < N; u++) for (let v = 0; v < M; v++) { const a = u * M + v, b = u * M + (v + 1) % M, d = (u + 1) % N * M + v, e = (u + 1) % N * M + (v + 1) % M; I.push(a, d, b, b, d, e); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); return put(g, c);
};
const star = (r: number) => { const o = new Outline(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, l = i % 2 ? r * .46 : r; o[i ? 'lineTo' : 'moveTo'](Math.sin(a) * l, Math.cos(a) * l); } o.closePath(); return new ExtrudeGeometry(o, { depth: .008, bevelEnabled: true, bevelSize: .01, bevelThickness: .01, bevelSegments: 3 }); };
export function hat(of: Self['hat'], h: Head, step: number): Piece[] {
  const { r } = h.hat, box = (a: number, b: number, c: number): Shape['box'] => [-a, -b, -a, a, c, a];
  if (of === 'beanie') {
    // Knit stretches: wherever the head is bigger than the hat, the hat goes over it.
    const red = tone2(.6, .17, 27), R = r * 1.28, cs = Math.cos(h.hat.tilt), sn = Math.sin(h.hat.tilt), over: Sdf = (x, y, z) => h.bare(x, y * cs - z * sn + h.hat.y, y * sn + z * cs + h.hat.z) - .075, ears = !!h.plan?.ear;
    const dome: Sdf = (x, y, z) => { let d = egg(x, y - .02, z, R, R * 1.02, R); if (!ears) d = join(d, over(x, y, z), .12); return d; };
    return [{ look: 'knit', shape: { step, box: [-R - .75, -.3, -R - .5, R + .75, R * 1.25 + .2, R + .5], sdf: (x, y, z) => { const t = Math.atan2(x, z), m = dome(x, y, z); let d = Math.max(m, -y - .02); d = carve(d, egg(x, y + .1, z, R - .08, R * .95, R - .08), .02); const cuff = Math.hypot((dome(x, .06, z) - .01) * 1.15, Math.max(0, Math.abs(y - .06) - .12)) - .085; return join(d - Math.sin(t * 22) * .012 * smooth(1, .5, y / R), cuff - Math.sin(t * 40) * .01, .03); }, color: (_x, y) => mix(red[1], red[0], smooth(.24, .3, y)) } },
      { look: 'wool', at: [0, R * 1.14, 0], shape: { step: step * .7, box: box(.35, .35, .35), sdf: (x, y, z) => ball(x, y, z, .24) + (noise(x * 15 + 40, y * 15 + 40, z * 15 + 40) - .5) * .045, color: () => lch(.95, .02, 85) } }];
  }
  if (of === 'wizard') {
    const v = tone2(.38, .13, 292), gold = lch(.8, .14, 85), R = r * 1.2, cone = (y: number) => R * (.95 + (.42 - .95) * clamp((y - .05) / .8));
    return [{ look: 'cloth', shape: { step: step * .85, box: [-R - .6, -.3, -R - .6, R + .6, 2, R + .6], sdf: (x, y, z) => {
      const l = Math.hypot(x, z), brim = Math.hypot(Math.max(0, l - R - .38), y + (l - R) * .12 - Math.sin(Math.atan2(x, z) * 3) * .05 * smooth(R, R + .4, l)) - .045;
      const c1 = limb(x, y, z, [0, .05, 0], [.03, .85, -.06], R * .95, R * .42), c2 = limb(x, y, z, [.03, .85, -.06], [.36, 1.42, -.1], R * .42, .13), c3 = limb(x, y, z, [.36, 1.42, -.1], [.72, 1.4, -.02], .13, .045);
      const crease = Math.sin(y * 13 + x * 4) * .022 * smooth(.45, .9, y), d = join(join(c1, c2, .18), c3, .1) + crease; return join(Math.max(d, -y - .02), brim, .1);
    }, color: (_x, y) => mix(v[0], v[1], smooth(.2, 1.2, y)) } },
      { look: 'soft', built: () => { const lo = cone(.08) + .035, hi = cone(.25) + .03, o = [[lo - .05, .07], [lo + .005, .075], [lo + .018, .1], [hi + .02, .23], [hi + .006, .255], [hi - .05, .26]].map(([a, b]) => new Vector2(a, b));
        return mergeGeometries([put(new LatheGeometry(o, 128), gold), ...([[-.42, .42, .085], [.34, .56, .1], [-.08, .8, .07], [.95, .4, .08], [-1.25, .55, .09], [2.4, .5, .1]] as const).map(([a, y, k]) => put(star(k), gold, { at: [Math.sin(a) * (cone(y) + .012) + y * .035, y, Math.cos(a) * (cone(y) + .012) - y * .07], turn: [-.3, a, a * .7] }))]); } }];
  }
  if (of === 'crown') {
    const R = r * .98, gold = lch(.82, .14, 85), tip = (i: number, y: number): RGB => { const a = (i + .5) / 7 * Math.PI * 2 - Math.PI / 7, l = R + y * .14; return [Math.sin(a) * l, y, Math.cos(a) * l]; };
    return [{ look: 'metal', built: () => mergeGeometries([wall(R, .06, .14, u => .2 + .4 * (.5 + .5 * Math.cos(u * 7 * Math.PI * 2)) ** 1.5, gold), put(new TorusGeometry(R + .005, .05, 20, 160), gold, { at: [0, .01, 0], turn: [Math.PI / 2, 0, 0] }), put(new TorusGeometry(R + .035, .026, 16, 160), gold, { at: [0, .165, 0], turn: [Math.PI / 2, 0, 0] }), ...Array.from({ length: 7 }, (_, i) => put(new SphereGeometry(.07, 28, 20), gold, { at: tip(i, .66) }))]) },
      { look: 'gloss', built: () => mergeGeometries([0, 1, -1, 2, -2].map(i => { const a = i * Math.PI * 2 / 7, l = R + .035; return put(new SphereGeometry(.06, 28, 20), i % 2 ? lch(.5, .17, 255) : lch(.52, .21, 22), { at: [Math.sin(a) * l, .09, Math.cos(a) * l], turn: [0, a, 0], grow: [1, 1, .6] }); })) }];
  }
  if (of === 'grad') {
    const ink = lch(.25, .02, 280), gold = lch(.8, .14, 82), R = r * 1.05, o = [[R, -.1], [R + .015, -.08], [R + .015, .0], [R * .99, .12], [R * .93, .26], [R * .8, .36], [0, .37]].map(([a, b]) => new Vector2(a, b));
    return [{ look: 'cloth', built: () => mergeGeometries([put(new LatheGeometry(o, 128), ink), put(new RoundedBoxGeometry(1.52, .06, 1.52, 5, .026), ink, { at: [0, .38, 0], turn: [0, Math.PI / 4, 0] })]) },
      { look: 'metal', at: [0, .42, 0], shape: { step: step * .5, box: [-.1, -.65, -.1, .95, .12, .75], sdf: (x, y, z) => { let d = egg(x, y, z, .06, .035, .06); d = join(d, limb(x, y, z, [0, .01, 0], [.68, .015, .4], .02, .02), .02); d = join(d, limb(x, y, z, [.68, .015, .4], [.73, -.3, .44], .02, .02), .02); return join(d, limb(x, y, z, [.73, -.3, .44], [.74, -.52, .45], .04, .065), .02); }, color: () => gold } }];
  }
  if (of === 'sprout') return [{ look: 'soft', shape: { step: step * .7, box: [-.65, -.2, -.3, .65, .85, .3], sdf: (x, y, z) => { let d = limb(x, y, z, [0, -.1, 0], [0, .38, 0], .05, .032); for (const s of [1, -1]) { const u = x * s * .86 + (y - .4) * .5, v = -x * s * .5 + (y - .4) * .86, leaf = egg(u - .27, v - .03 + (u - .27) ** 2 * .5, z + u * .1, .29, .035, .17); d = join(d, leaf, .04); } return d; }, color: (x, y) => mix(lch(.66, .19, 138), lch(.8, .17, 125), smooth(.35, .6, y) * smooth(0, .4, Math.abs(x))) } }];
  return [];
}
const tone2 = (l: number, c: number, h: number): [RGB, RGB] => [lch(l, c, h), lch(l + .07, c * .95, h + 4)];

/** Band over the head and two cups, sized to whoever wears them. In head space, not hat space. */
export const headphones = (h: Head, step: number): Piece[] => {
  const { x: X, y: Y, over } = h.cups, band = (x: number, y: number, z: number) => { const c = Math.max(0, y - Y), l = Math.hypot(x / X, c / (over + .1 - Y)); return Math.hypot((l - 1) * Math.min(X, over - Y), Math.max(0, Math.abs(z) - .07), Math.min(0, y - Y) * 1) - .055; };
  const cup = (a: number, y: number, z: number) => { const p = a - X - .04, l = Math.hypot(y - Y, z); return Math.hypot(Math.max(0, Math.abs(p) - .07), Math.max(0, l - .24)) - .09; };
  return [{ look: 'gloss', shape: { step, box: [-X - .4, Y - .5, -.45, X + .4, over + .35, .45], sdf: (x, y, z) => join(band(x, y, z), cup(Math.abs(x), y, z), .05), color: () => lch(.94, .012, 85) } },
    // Its own piece, so its edge is a curve and not a line painted between points.
    { look: 'gloss', shape: { step: step * .7, box: [-X - .32, Y - .3, -.3, X + .32, Y + .3, .3], sdf: (x, y, z) => Math.hypot(Math.max(0, Math.abs(Math.abs(x) - X - .185) - .01), Math.max(0, Math.hypot(y - Y, z) - .15)) - .035, color: () => lch(.7, .15, 38) } },
    { look: 'soft', shape: { step, box: [-X - .3, Y - .5, -.45, X + .3, Y + .5, .45], sdf: (x, y, z) => { const p = Math.abs(x) - X + .1; return Math.hypot(Math.hypot(y - Y, z) - .2, p * .9) - .11; }, color: () => lch(.3, .015, 270) } }];
};
export const strings = (step: number): Shape => ({ step: step * .7, box: [-.5, -2, .3, .5, -1, 1], sdf: (x, y, z) => { const a = Math.abs(x) - .02 * Math.sin(y * 8 + (x > 0 ? 1 : 0)); return join(limb(a, y, z, [.24, -1.16, .77], [.27, x > 0 ? -1.86 : -1.72, .765], .03, .028), limb(a, y, z, [.27, x > 0 ? -1.86 : -1.72, .765], [.272, x > 0 ? -1.95 : -1.81, .765], .036, .036), .01); }, color: () => CREAM });
export const buttons = (step: number): Shape => ({ step: step * .7, box: [-.7, -2.2, .4, .7, -1.7, .95], sdf: (x, y, z) => Math.hypot(Math.max(0, Math.hypot(Math.abs(x) - .47, y + 1.93) - .07), z - .69 + clamp(Math.abs(x) - .4) * .3) - .025, color: () => lch(.8, .13, 82) });
