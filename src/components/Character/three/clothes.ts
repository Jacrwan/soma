import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type MeshPhysicalMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { carve, egg, join, lch, noise, sculpt, smooth, type RGB, type Sdf } from './forge';
import { ELBOW, FORE, SHOULDER, UPPER, WRIST, cuffed, dress, onArm, torso, weaveArms } from './body';
import type { Self } from '../../../lib/character';

/**
 * What people wear, cut the way clothes are: sleeves set in at the shoulder with a
 * seam, cuffs that hold them at the wrist, collars that are pieces of their own, and
 * folds only where cloth has too much room, inside a bent elbow, above a cuff and out
 * from the armpit. Shapes have no color in them, so one cut serves every color.
 */
type Outfit = Self['outfit'];
export const CREAM = lch(.93, .02, 85), LONG = UPPER + FORE;
const ring = (x: number, y: number, z: number, h: number, a: number, b: number, r: number, tip: number) => { const l = Math.hypot(x / a, z / b), s = (l - 1) * Math.min(a, b); return Math.hypot(s, y - h + z * tip) - r; };
const CROOK = (() => { const v = SHOULDER.map((n, i) => (n + WRIST[i]) / 2 - ELBOW[i]), l = Math.hypot(...v); return v.map(n => n / l) as RGB; })();
/** How far the cloth stands out here because it's folded. `soft` is how readily this cloth folds. */
function folds(x: number, y: number, z: number, soft: number) {
  const a = Math.abs(x), { arm, down } = onArm(x, y, z); let out = (noise(x * 1.5 + 3, y * 1.5, z * 1.5) - .5) * .035;
  if (arm > .1) {
    const e = down - UPPER, left = LONG - down, inside = smooth(-.15, .2, (a - ELBOW[0]) * CROOK[0] + (y - ELBOW[1]) * CROOK[1] + (z - ELBOW[2]) * CROOK[2]);
    out += arm * (Math.cos(e * 30 + x * .8) * .026 * Math.exp(-((e / .2) ** 2)) * inside + Math.sin(left * 27 + (z - y) * 2.2) * .017 * smooth(.5, .2, left) * smooth(.05, .13, left));
  }
  if (arm < .9 && a > .1) { const dx = a - .66, dy = y + 1.93, r = Math.hypot(dx, dy); out += (1 - arm) * Math.sin(Math.atan2(dy, -dx) * 5 + x) * .015 * smooth(.12, .36, r) * smooth(.75, .36, r); }
  return out * soft;
}
const open = (d: number, x: number, y: number, z: number) => carve(d, egg(x, y + .96, z - .03, .5, .32, .43), .05);
const shirt = (soft: number): Sdf => (x, y, z) => cuffed(open(torso(x, y, z), x, y, z) - folds(x, y, z, soft), x, y, z);
const tee = shirt(.9);
/** Denim is stiff: it lies over the folds of the shirt instead of following them. */
const over: Sdf = (x, y, z) => torso(x, y, z) - .022;

/** The hood lies around the neck and hangs behind it; in front its two edges cross. */
const hoodie: Sdf = (x, y, z) => {
  const front = smooth(.1, .62, z), h = -1.05 - front * .2; let d = torso(x, y, z) - folds(x, y, z, 1.15);
  const lap = .035 * Math.exp(-(((x - .03 + (y + 1.3) * .3) / .035) ** 2)) * front;
  d = join(d, egg(x, y + 1.24, z + .56, .7, .46, .34), .07); d = join(d, ring(x, y, z, h, .6, .52, .19 - front * .035, .12) + lap, .035);
  return cuffed(carve(d, egg(x, y + .94, z - .02, .47, .36, .4), .07), x, y, z);
};
/** A thick jumper with its collar folded over once. */
const jumper: Sdf = (x, y, z) => {
  const rib = Math.sin(Math.atan2(x, z) * 28) * .01; let d = torso(x, y, z) - .02 - folds(x, y, z, .75);
  d = join(d, ring(x, y, z, -1.14, .56, .48, .13, .14) - rib, .03); d = join(d, ring(x, y, z, -.96, .54, .46, .13, .1) - rib, .06);
  return cuffed(carve(d, egg(x, y + .85, z - .02, .44, .42, .37), .06), x, y, z, .07);
};

/** A down jacket: stuffed channels between straight lines of stitching, all pinched flat where pieces are sewn together. */
const ROW = .33, SLEEVE = .27, channel = (x: number, y: number) => (y + 1.27 + Math.sqrt(x * x + .05) * .1) / ROW, along = (down: number) => (down - .1) / SLEEVE;
const puffer: Sdf = (x, y, z) => {
  const { arm, down } = onArm(x, y, z), a = Math.abs(x), p = arm > .5 ? along(down) : channel(x, y), full = Math.sqrt(Math.abs(Math.sin(p * Math.PI))), left = LONG - down;
  const sewn = smooth(.02, .5, Math.abs(arm * 2 - 1)) * (z > 0 ? smooth(.02, .16, a) : 1) * (arm > .5 ? smooth(.04, .12, left) : smooth(-1.08, -1.3, y));
  let d = torso(x, y, z) - .015 - full * .085 * sewn - (noise(x * 2.4 + 5, y * 2.4, z * 2.4) - .5) * .03 * sewn;
  // The collar stands up, two channels high.
  d = join(d, ring(x, y, z, -1.13, .62, .54, .15, .14) + (z > 0 ? .05 * smooth(.1, .0, a) : 0), .02); d = join(d, ring(x, y, z, -.92, .6, .52, .135, .12) + (z > 0 ? .05 * smooth(.1, .0, a) : 0), .02);
  return cuffed(carve(d, egg(x, y + .85, z - .02, .49, .5, .42), .05), x, y, z, .052);
};
const SHAPES: Record<Outfit, { sdf: Sdf; fine: number; body: (x: number, y: number, z: number) => number; arm: (down: number) => number }> = {
  hoodie: { sdf: hoodie, fine: .9, body: (_x, y) => y, arm: d => -d }, knit: { sdf: jumper, fine: .9, body: (_x, y) => y, arm: d => -d },
  stripes: { sdf: tee, fine: .9, body: (x, y, z) => y + z * .1 + Math.abs(x) * .06, arm: d => -d - .02 }, overalls: { sdf: tee, fine: .9, body: (_x, y) => y, arm: d => -d },
  puffer: { sdf: puffer, fine: .8, body: channel, arm: along },
};
/** Sculpts one, ready to bend. `across` is how often its weave repeats around the body. */
export function cut(of: Outfit, step: number, across: number, above: Sdf): BufferGeometry {
  const { sdf, fine, body, arm } = SHAPES[of], g = weaveArms(dress(sculpt({ sdf, box: [-1.75, -3.1, -1.15, 1.75, -.6, 1.15], step: step * fine, near: above, color: () => [1, 1, 1] })), across, body, arm), p = g.getAttribute('position'), C = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), o = onArm(x, y, z); C.set([body(x, y, z), o.down, o.arm], i * 3); }
  g.setAttribute('cut', new BufferAttribute(C, 3)); return g;
}
/** Draws what's sewn, printed or knitted in, per pixel, so its edges stay sharp however close you look. */
export function sew(m: MeshPhysicalMaterial, of: Outfit, base: RGB) {
  m.color = of === 'stripes' ? new Color(1, 1, 1) : new Color(...(of === 'overalls' ? CREAM : base)); const c = (v: RGB) => ({ value: new Vector3(...v) });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { dye: c(base), plain: c(CREAM) }); s.vertexShader = 'attribute vec3 cut; varying vec3 vCut;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = cut;');
    const print = of === 'stripes' ? `float line = (sleeve ? -vCut.y - .02 : vCut.x) * 4.1, w = clamp(fwidth(line), .01, .2), st = smoothstep(-w, w, abs(fract(line) - .5) - .27); diffuseColor.rgb *= sleeve && vCut.y > ${(LONG - .1).toFixed(3)} ? dye : mix(plain, dye, st);`
      : of === 'puffer' ? `float ch = sleeve ? (vCut.y - .1) / ${SLEEVE} : vCut.x, up = abs(sin(ch * 3.14159)); if (sleeve ? vCut.y < ${(LONG - .09).toFixed(3)} : true) diffuseColor.rgb *= mix(.62, 1., smoothstep(.0, .22, up));` : '';
    s.fragmentShader = 'uniform vec3 dye, plain; varying vec3 vCut;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n{ bool sleeve = vCut.z > .5; ${print} float hole = abs(vCut.z - .5); diffuseColor.rgb *= mix(.68, 1., smoothstep(.012, .05, hole)); }`);
  };
  m.customProgramCacheKey = () => 'sew' + of; return m;
}

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** The nearest spot on a garment, and which way is out there. */
function onto(d: Sdf, p: Vector3) {
  const n = V(0, 0, 0), e = .012; for (let i = 0; i < 7; i++) { n.set(d(p.x + e, p.y, p.z) - d(p.x - e, p.y, p.z), d(p.x, p.y + e, p.z) - d(p.x, p.y - e, p.z), d(p.x, p.y, p.z + e) - d(p.x, p.y, p.z - e)).normalize(); p.addScaledVector(n, -d(p.x, p.y, p.z) * .85); }
  return n;
}
const dyed = (g: BufferGeometry, c: RGB = [1, 1, 1]) => { const f = g.index ? g : mergeGeometries([g]); if (!f.index) f.setIndex(Array.from({ length: f.getAttribute('position').count }, (_, i) => i)); f.setAttribute('color', new BufferAttribute(new Float32Array(f.getAttribute('position').count * 3).map((_, i) => c[i % 3]), 3)); return f; };
/** A piece of cloth laid on a garment along a path, `half` wide to each side, with turned edges. */
function strip(d: Sdf, path: Vector3[], half: (t: number) => number, thick: number, up = 0) {
  path.forEach(q => onto(d, q));
  const N = 48, M = 18, curve = new CatmullRomCurve3(path), P: number[] = [], U: number[] = [], I: number[] = [], long = curve.getLength(), p = V(0, 0, 0), side = V(0, 0, 0);
  for (let i = 0; i <= N; i++) { const t = i / N, end = Math.min(1, Math.min(t, 1 - t) * long / .035), c = curve.getPointAt(t), along = curve.getTangentAt(t), out = onto(d, c.clone()); side.crossVectors(along, out).normalize();
    for (let j = 0; j <= M; j++) { const s = Math.sin((j / M - .5) * Math.PI), w = half(t); p.copy(c).addScaledVector(side, s * w); const n = onto(d, p), edge = Math.sqrt(Math.max(0, 1 - Math.max(0, (Math.abs(s) * w - w + .035) / .035) ** 2)) * Math.sqrt(1 - (1 - end) ** 2); p.addScaledVector(n, up * edge + thick * edge - .012 * (1 - edge)); P.push(p.x, p.y, p.z); U.push(s * w, t * long); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return dyed(g);
}
/** Thread along a line, in small even stitches. */
function thread(d: Sdf, from: Vector3, to: Vector3, lift: number, c: RGB) {
  const n = Math.round(from.distanceTo(to) / .05), parts: BufferGeometry[] = [], q = new Quaternion(), dir = to.clone().sub(from).normalize();
  for (let i = 0; i < n; i++) { const p = from.clone().lerp(to, (i + .5) / n), out = onto(d, p), g = new SphereGeometry(1, 8, 6); g.scale(.017, .0065, .0065); g.applyQuaternion(q.setFromUnitVectors(V(1, 0, 0), dir)); p.addScaledVector(out, lift); g.translate(p.x, p.y, p.z); parts.push(dyed(g, c)); }
  return parts;
}
const BIB = .43, TOP = -1.6, sides = (of: (s: number) => BufferGeometry[]) => [1, -1].flatMap(of), strap = (s: number) => [V(s * .35, TOP - .12, .8), V(s * .36, TOP + .12, .74), V(s * .4, -1.3, .42), V(s * .42, -1.18, 0), V(s * .36, -1.34, -.5), V(s * .3, -1.7, -.7)];
/** The denim part: a bib with a pocket, and straps over the shoulders. */
export const denim = () => mergeGeometries([strip(over, [V(0, TOP, .8), V(0, -2, .8), V(0, -2.4, .8), V(0, -2.95, .8)], t => BIB + t * .1, .035), strip(over, [V(0, -1.86, .8), V(0, -2, .8), V(0, -2.2, .8)], () => .2, .026, .033), ...sides(s => [strip(over, strap(s), () => .08, .026, .02)])]);
export const goldwork = () => mergeGeometries([...thread(over, V(-BIB + .05, TOP - .05, .8), V(BIB - .05, TOP - .05, .8), .037, lch(.8, .13, 75)), ...thread(over, V(-.16, -1.9, .8), V(.16, -1.9, .8), .062, lch(.8, .13, 75)), ...sides(s => thread(over, V(s * (BIB - .035), TOP - .08, .8), V(s * (BIB + .02), -2.4, .8), .037, lch(.8, .13, 75)))]);
export const buttons = () => mergeGeometries(sides(s => { const p = V(s * .355, TOP - .07, .8), out = onto(over, p), q = new Quaternion().setFromUnitVectors(V(0, 1, 0), out), gold = lch(.8, .13, 82), at = (g: BufferGeometry, up: number) => { g.applyQuaternion(q); g.translate(p.x + out.x * up, p.y + out.y * up, p.z + out.z * up); return dyed(g, gold); }; const rim = new TorusGeometry(.05, .014, 10, 28); rim.rotateX(Math.PI / 2); return [at(new CylinderGeometry(.05, .055, .022, 28), .062), at(rim, .072)]; }));
/** The drawcord: out through two eyelets, then hanging down the chest. */
export const cord = () => mergeGeometries(sides(s => { const long = s > 0 ? -1.98 : -1.88, at = [V(s * .17, -1.4, .85), V(s * .19, -1.5, .85), V(s * .215, -1.7, .85), V(s * .22, long, .85)].map((p, i) => { const n = onto(hoodie, p); return p.addScaledVector(n, i ? .022 : 0); }), tip = new CylinderGeometry(.031, .031, .09, 14), q = new Quaternion().setFromUnitVectors(V(0, -1, 0), at[3].clone().sub(at[2]).normalize()); tip.applyQuaternion(q); tip.translate(at[3].x, at[3].y - .02, at[3].z); return [dyed(new TubeGeometry(new CatmullRomCurve3(at), 40, .022, 10), CREAM), dyed(tip, lch(.86, .015, 85))]; }));
export const eyelets = () => mergeGeometries(sides(s => { const p = V(s * .17, -1.4, .85), n = onto(hoodie, p), g = new TorusGeometry(.034, .011, 10, 24); g.applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 0, 1), n)); p.addScaledVector(n, .006); g.translate(p.x, p.y, p.z); return [dyed(g, lch(.78, .01, 260))]; }));
/** The band around the neck of a T-shirt. */
export const neckband = (step: number) => sculpt({ step: step * .6, box: [-.8, -1.5, -.75, .8, -.9, .8], sdf: (x, y, z) => { const l = Math.hypot(x / .53, z / .455), s = (l - 1) * .455; return Math.hypot(s, (y + 1.155 + z * .2) * .62) - .05 - Math.sin(Math.atan2(x, z) * 60) * .003; }, color: () => [1, 1, 1] });
/** A zip with its slider and pull, down the front of the jacket wherever the front turns out to be. */
export const zip = () => {
  const steel = lch(.84, .008, 260), parts: BufferGeometry[] = [], at = (y: number) => { let a = -.2, b = 1.4; for (let i = 0; i < 18; i++) { const c = (a + b) / 2; if (puffer(0, y, c) < 0) a = c; else b = c; } return a; };
  const line = Array.from({ length: 24 }, (_, i) => { const y = -2.85 + i * .082; return V(0, y, at(y) - .012); }), tape = new TubeGeometry(new CatmullRomCurve3(line), 90, .034, 10); parts.push(dyed(tape, lch(.4, .012, 260)));
  for (let y = -2.8, i = 0; y < -.97; y += .03, i++) { const g = new RoundedBoxGeometry(.034, .019, .02, 2, .006); g.translate(i % 2 ? .006 : -.006, y, at(y) + .022); parts.push(dyed(g, steel)); }
  const slide = new RoundedBoxGeometry(.075, .1, .05, 3, .015), pull = new RoundedBoxGeometry(.045, .17, .018, 3, .008); slide.translate(0, -1.3, at(-1.3) + .036); pull.rotateX(.12); pull.translate(0, -1.42, at(-1.42) + .058); return mergeGeometries([...parts, dyed(slide, steel), dyed(pull, steel)]);
};
