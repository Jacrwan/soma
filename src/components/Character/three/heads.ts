import { ball, brick, carve, clamp, egg, join, lch, limb, mix, smooth, type RGB, type Sdf, type Shape } from './forge';
import type { Kind } from '../../../lib/character';
import type { Plan } from './cage';

export type Eye = { at: RGB; r: number; pupil: 'round' | 'wide' | 'slit' | 'bead'; open: number };
export type Head = {
  shape: Shape; eye: Eye | null; skin: 'soft' | 'paint';
  /** Where a hat sits, how wide the head is there, and where headphones clamp. */
  hat: { y: number; z: number; r: number; tilt: number }; /** The head without its eyes, for hats that stretch over it. */ bare: Sdf; cups: { x: number; y: number; over: number }; glasses: { y: number; z: number; x: number; r: number };
  /** Built as one skin with real lids and lips (cage.ts), not sculpted. */ plan?: Plan; coat?: string; /** The color inside the ears, or of a bill. */ accent?: RGB; tuft?: Shape;
  mouth?: { y: number; z: number; w: number; h: number; /** How far out the lips meet. */ corner: number };
};
type Tone = { base: RGB; light: RGB; dark: RGB; deep: RGB };
export const tone = (l: number, c: number, h: number): Tone => ({ base: lch(l, c, h), light: lch(Math.min(.97, l + .14), c * .5, h), dark: lch(l - .13, c * .95, h - 6), deep: lch(l - .26, c * .8, h - 10) });

/** Pattern shared by the coats, drawn per pixel: soft spots, blush, and brows that show only when they have something to say. */
const BROW = (x: number, y: number, long = .8) => `float br = say * edge(.12 - length(vec2(a - ${x}, p.y - ${y} + (a - ${x}) * (a - ${x}) * .8) * vec2(${long}, 3.4)), .012) * step(0., p.z);`;

export function head(kind: Kind, k: Tone, step: number): Head {
  /** What the older parts of a head need to know about one built on the cage: its surface, and that ears can move. */
  const solid = (skull: Sdf): Shape => ({ step, box: [-1.4, -1.3, -1.1, 1.4, 1.6, 1.3], sdf: skull, color: () => k.base });
  if (kind === 'frog') {
    const e: Eye = { at: [.6, .66, .42], r: .36, pupil: 'wide', open: 1 };
    const skull: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y + .06, z, 1.16, .82, .96); d = join(d, egg(x, y + .42, z - .14, 1.02, .5, .88), .4); d = join(d, egg(a - .7, y + .26, z - .38, .44, .36, .42), .4); d = join(d, egg(x, y - .02, z - .6, .62, .4, .5), .35); return join(d, ball(a - .6, y - .65, z - .36, .43), .22); };
    const plan: Plan = { skull, eye: { at: e.at, r: e.r, up: 1.02, low: .86, side: 1.08, out: .1, reach: 1.24 }, mouth: { y: -.3, w: .8, line: t => .19 * t * t, hinge: [-.05, -.1], open: .42 } };
    return { skin: 'soft', eye: e, plan, coat: `
      vec3 coat(vec3 p) { float a = abs(p.x), line = p.y + .3 - .3 * a * a;
        vec3 c = mix(base, dark, .3 * smoothstep(.2, -.9, p.z));
        float s = max(max(edge(.12 - length(p - vec3(.0, .62, -.35)), .02), edge(.1 - length(vec3(a, p.yz) - vec3(.5, .55, -.55)), .02)), max(edge(.085 - length(vec3(a, p.yz) - vec3(.9, .28, -.3)), .02), edge(.07 - length(vec3(a, p.yz) - vec3(.27, .72, -.05)), .02)));
        c = mix(c, dark, s * .55); c = mix(c, light, smoothstep(.1, -.1, line) * smoothstep(-.35, .3, p.z) * .95);
        c = mix(c, mix(base, pink, .6), .6 * exp(-dot(vec3(a, p.yz) - vec3(.88, -.06, .6), vec3(a, p.yz) - vec3(.88, -.06, .6)) * 26.));
        return mix(c, dark * .6, edge(.03 - length(vec2(a - .12, (p.y - .16) * 1.3)), .008) * step(.3, p.z)); }`,
      shape: solid(skull), bare: (x, y, z) => join(skull(x, y, z), ball(Math.abs(x) - .6, y - .66, z - .4, .49), .13), hat: { y: 1.13, z: .3, r: .6, tilt: -.04 }, cups: { x: 1.15, y: .02, over: 1.24 }, glasses: { y: .64, z: 1.05, x: .6, r: .4 }, mouth: { y: -.3, z: .62, w: .5, h: .46, corner: .8 } };
  }
  if (kind === 'axolotl') {
    const e: Eye = { at: [.75, .13, .63], r: .19, pupil: 'bead', open: 1 };
    const skull: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y - .02, z, 1.2, .8, .84); d = join(d, egg(x, y + .26, z - .24, .98, .5, .68), .6); d = join(d, egg(a - .62, y + .34, z - .28, .44, .34, .4), .5); return join(d, ball(a - e.at[0], y - e.at[1], z - e.at[2], .2), .26); };
    const plan: Plan = { skull, eye: { at: e.at, r: e.r, up: 1.12, low: 1.02, side: 1.12, out: .55, reach: 1.3 }, mouth: { y: -.35, w: .34, line: t => .1 * t * t, hinge: [-.05, 0], open: .36 } };
    return { skin: 'soft', eye: e, plan, coat: `
      vec3 coat(vec3 p) { float a = abs(p.x); vec3 c = mix(base, light, .5 * smoothstep(.1, -.7, p.y));
        float s = max(max(edge(.035 - length(vec3(a, p.yz) - vec3(.3, .6, .42)), .01), edge(.026 - length(vec3(a, p.yz) - vec3(.42, .52, .5)), .01)), edge(.024 - length(vec3(a, p.yz) - vec3(.17, .56, .58)), .01)); c = mix(c, dark, s * .5);
        c = mix(c, vec3(.9, .2, .24), .5 * exp(-dot(vec3(a, p.yz) - vec3(.68, -.27, .74), vec3(a, p.yz) - vec3(.68, -.27, .74)) * 34.));
        ${BROW(.62, .44, 1.1)} c = mix(c, dark * .55, br);
        return mix(c, dark * .7, edge(.018 - length(vec2(a - .075, p.y + .06)), .006) * step(.3, p.z)); }`,
      shape: solid(skull), bare: skull, hat: { y: .72, z: -.02, r: .66, tilt: -.08 }, cups: { x: 1.14, y: -.02, over: 1.08 }, glasses: { y: .13, z: 1.02, x: .78, r: .29 }, mouth: { y: -.35, z: .72, w: .26, h: .3, corner: .34 } };
  }
  if (kind === 'cat') {
    const e: Eye = { at: [.41, .07, .625], r: .3, pupil: 'slit', open: 1 };
    const skull: Sdf = (x, y, z) => {
      const a = Math.abs(x); let d = egg(x, y - .02, z, 1.06, .92, .9); d = join(d, egg(a - .52, y + .3, z - .26, .54, .42, .52), .3); d = join(d, egg(a - .36, y - .4, z - .58, .4, .2, .24), .4);
      d = join(d, ball(a - e.at[0], y - e.at[1], z - e.at[2], .325), .3); d = join(d, egg(x, y + .02, z - .76, .17, .34, .24), .24); d = join(d, egg(a - .16, y + .35, z - .84, .235, .19, .24), .1); return join(d, egg(x, y + .56, z - .72, .23, .17, .22), .12);
    };
    const plan: Plan = { skull, eye: { at: e.at, r: e.r, up: .84, low: .74, side: .96, out: .17 }, mouth: { y: -.47, w: .25, line: t => .038 * Math.cos(t * Math.PI * 2) + .045 * t * t - .02, hinge: [-.2, 0], open: .42 }, ear: { base: [.54, .64, -.04], tip: [.8, 1.42, -.1], wide: .33, deep: .15, dish: 1.45 } };
    return { skin: 'soft', eye: e, plan, coat: `
      vec3 coat(vec3 p) {
        float a = abs(p.x), w = sin(p.y * 9. + p.z * 4.) * .012 + sin(p.y * 21. + a * 17.) * .005;
        float s = band(a + w, 0., .055 * smoothstep(.36, .62, p.y) * smoothstep(1.02, .8, p.y)) + band(a + w, .2 + (p.y - .5) * .12, .05 * smoothstep(.44, .7, p.y) * smoothstep(1., .82, p.y)) ;
        float c = p.y + (a - .8) * .35 + w; s += band(c, -.02, .04 * smoothstep(.72, .92, a) * smoothstep(-.75, -.2, p.z + .1)) + band(c, -.24, .045 * smoothstep(.7, .95, a) * smoothstep(-.75, -.2, p.z + .1));
        s += band(p.z + w * 2., -.35, .07 * smoothstep(.2, .5, p.y)) + band(p.z + w * 2., -.68, .07 * smoothstep(.0, .3, p.y));
        // Pale brow marks, as tabbies have. They ride on the skin, so the brows can be read.
        vec2 b = vec2(a - .37, p.y - .5 + (a - .37) * (a - .37) * .7); vec3 c0 = mix(base, light, .9 * edge(.135 - length(b * vec2(.8, 2.7)), .02) * step(0., p.z));
        c0 = mix(c0, dark, clamp(s, 0., 1.));
        float muzzle = min(length(vec2(a - .13, (p.y + .37) * 1.05)) - .245, length(vec2(p.x, p.y + .62)) - .27); muzzle = min(muzzle, max(a - .055 - (.12 - p.y) * .12, p.y - .2 + a * 2.));
        c0 = mix(c0, white, edge(-muzzle + w * .8, .022) * smoothstep(.1, .35, p.z)); return c0;
      }`,
      shape: solid(skull), bare: skull, hat: { y: .84, z: -.02, r: .5, tilt: -.1 }, cups: { x: 1.08, y: -.05, over: 1.03 }, glasses: { y: .07, z: 1.02, x: .42, r: .36 }, mouth: { y: -.47, z: .82, w: .17, h: .3, corner: .25 } };
  }
  if (kind === 'bunny') {
    const e: Eye = { at: [.42, .06, .6], r: .27, pupil: 'round', open: 1 };
    const skull: Sdf = (x, y, z) => {
      const a = Math.abs(x); let d = egg(x, y - .02, z, .96, .94, .88); d = join(d, egg(a - .48, y + .33, z - .26, .54, .48, .54), .3); d = join(d, ball(a - e.at[0], y - e.at[1], z - e.at[2], .28), .3);
      d = join(d, egg(x, y + .04, z - .74, .16, .3, .2), .22); d = join(d, egg(a - .15, y + .33, z - .8, .22, .185, .22), .1); return join(d, egg(x, y + .56, z - .68, .22, .17, .22), .12);
    };
    const plan: Plan = { skull, eye: { at: e.at, r: e.r, up: .9, low: .8, side: .98, out: .18 }, mouth: { y: -.46, w: .21, line: t => .03 * Math.cos(t * Math.PI * 2) + .045 * t * t - .02, hinge: [-.2, 0], open: .4 },
      ear: { base: [.3, .76, -.1], tip: [.5, 2.16, -.12], wide: .25, deep: .12, dish: 1.5, shape: h => .62 + .5 * smooth(.05, .5, h) - 1.02 * smooth(.62, 1.08, h) } };
    return { skin: 'soft', eye: e, plan, coat: `
      vec3 coat(vec3 p) { float a = abs(p.x); vec3 c = mix(base, dark, .25 * smoothstep(-.1, -.9, p.z));
        float m = min(length(vec2(a - .12, (p.y + .35) * 1.05)) - .23, length(vec2(p.x, p.y + .62)) - .25); c = mix(c, white, smoothstep(.06, -.06, m) * smoothstep(.1, .35, p.z));
        c = mix(c, pink, .5 * exp(-dot(vec3(a, p.yz) - vec3(.72, -.2, .6), vec3(a, p.yz) - vec3(.72, -.2, .6)) * 26.));
        ${BROW(.36, .47)} return mix(c, dark * .35, br); }`,
      shape: solid(skull), bare: skull, hat: { y: .84, z: .12, r: .42, tilt: .12 }, cups: { x: 1, y: -.05, over: 1.03 }, glasses: { y: .07, z: 1.0, x: .43, r: .34 }, mouth: { y: -.46, z: .78, w: .14, h: .28, corner: .21 } };
  }
  if (kind === 'duck') {
    const e: Eye = { at: [.43, .24, .63], r: .235, pupil: 'round', open: 1 };
    const skull: Sdf = (x, y, z) => { const a = Math.abs(x); let d = egg(x, y, z, .98, .97, .94); d = join(d, egg(a - .5, y + .3, z - .32, .46, .4, .46), .25); return join(d, ball(a - e.at[0], y - e.at[1], z - e.at[2], .25), .3); };
    const line = (t: number) => .1 * t * t, plan: Plan = { skull, eye: { at: e.at, r: e.r, up: .95, low: .84, side: 1, out: .2, reach: 1.42 }, mouth: { y: -.24, w: .44, line, hinge: [-.2, .35], open: .5, bill: { z: 1.42, bend: 1.7, rings: [[.4, .2, .14, 0, 0], [.4, .205, .13, .9, .5], [.47, .15, .12, 1.02, 1.1], [.54, .11, .115, 1.18, 1.4], [.545, .095, .115, 1.33, 1.6], [.5, .075, .095, 1.42, 1.72]] } } };
    return { skin: 'soft', eye: e, plan, accent: lch(.75, .165, 60), tuft: { step, box: [-.4, .75, -.5, .4, 1.4, .3], sdf: (x, y, z) => join(limb(x, y, z, [0, .85, -.05], [.05, 1.22, -.22], .13, .035), limb(x, y, z, [.02, .85, .05], [-.12, 1.14, .08], .11, .03), .1), color: () => k.base }, coat: `
      vec3 coat(vec3 p) { float a = abs(p.x); vec3 c = mix(base, light, .5 * smoothstep(.2, -.7, p.y));
        c = mix(c, vec3(1., .45, .2), .4 * exp(-dot(vec3(a, p.yz) - vec3(.74, -.12, .64), vec3(a, p.yz) - vec3(.74, -.12, .64)) * 26.)); ${BROW(.4, .62)} return mix(c, dark * .5, br); }`,
      shape: solid(skull), bare: skull, hat: { y: .82, z: -.02, r: .54, tilt: -.08 }, cups: { x: 1, y: -.02, over: 1.05 }, glasses: { y: .29, z: 1.1, x: .45, r: .3 }, mouth: { y: -.24, z: 1.1, w: .34, h: .42, corner: .44 } };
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
