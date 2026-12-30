import { Bone, BufferAttribute, BufferGeometry, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3, type Material } from 'three';
import { join, limb, smooth, type RGB, type Sdf } from './forge';

/**
 * The body everyone shares, and how it bends. Shoulders a little narrower than the
 * head, sloping; upper arms that hang to elbows at desk height; one surface from
 * collar to cuff. It's sculpted with the elbows half bent, close to how it's used,
 * so cloth keeps its thickness at the joints.
 */
export const UPPER = .8, FORE = .74;
const along = (a: RGB, d: RGB, l: number): RGB => { const k = l / Math.hypot(...d); return [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k]; };
/** Joints at rest, for the side at +x. */
export const SHOULDER: RGB = [.74, -1.6, -.02], ELBOW = along(SHOULDER, [.62, -.77, .08], UPPER), WRIST = along(ELBOW, [.24, -.4, .88], FORE);
/** Where the spine bends from, and where the head sits on it. */
export const HIP: RGB = [0, -3, 0];
const unit = (a: RGB, b: RGB): RGB => { const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l]; };
const UP = unit(SHOULDER, ELBOW), FO = unit(ELBOW, WRIST), dot = (x: number, y: number, z: number, o: RGB, d: RGB) => (x - o[0]) * d[0] + (y - o[1]) * d[1] + (z - o[2]) * d[2];
const HALF = unit([0, 0, 0], [UP[0] + FO[0], UP[1] + FO[1], UP[2] + FO[2]]);

const sleeve = (a: number, y: number, z: number) => join(limb(a, y, z, SHOULDER, ELBOW, .265, .22), limb(a, y, z, ELBOW, WRIST, .22, .185), .12);
const trunk = (a: number, y: number, z: number) => {
  const wide = .74 + .12 * smooth(-2.2, -1.5, y) + .1 * smooth(-2.4, -3, y), p = a / wide, q = (y + 2.3) / 1.35, s = z / .62, k = Math.sqrt(p * p + q * q + s * s), g = Math.hypot(p / wide, q / 1.35, s / .62), d = g < 1e-6 ? -.6 : k * (k - 1) / g;
  return join(d, limb(a, y, z, [.24, -1.33, -.02], [.68, -1.58, -.02], .33, .28), .3);
};
export const torso: Sdf = (x, y, z) => { const a = Math.abs(x); if (a < .2) return trunk(a, y, z); const u = dot(a, y, z, SHOULDER, UP); return join(trunk(a, y, z), sleeve(a, y, z), .03 + .25 * smooth(.42, .05, u)); };
/** Finishes the sleeves: cut off straight at the wrist, with a thicker ring of cloth around the end. */
export const cuffed = (d: number, x: number, y: number, z: number, thick = .06) => {
  const a = Math.abs(x); if (a < WRIST[0] - .5 || y > WRIST[1] + .5) return d; const h = dot(a, y, z, WRIST, FO), r = Math.sqrt(Math.max(0, (a - WRIST[0]) ** 2 + (y - WRIST[1]) ** 2 + (z - WRIST[2]) ** 2 - h * h));
  return join(Math.max(d, h - .01), Math.hypot(r - .155, (h + .05) * .62) - thick, .025);
};
/** Whether this point is on a sleeve (0 to 1), and how far down it. */
export function onArm(x: number, y: number, z: number): { arm: number; down: number } {
  const a = Math.abs(x); if (a < .4) return { arm: 0, down: 0 }; const u = dot(a, y, z, SHOULDER, UP), own = smooth(-.07, .07, trunk(a, y, z) - sleeve(a, y, z)), h = dot(a, y, z, ELBOW, HALF), even = h * (UP[0] * HALF[0] + UP[1] * HALF[1] + UP[2] * HALF[2]);
  // Around the elbow both ways of measuring are eased into one, so nothing drawn down the sleeve breaks there.
  return { arm: smooth(-.4, .02, u) * own, down: UPPER + even + ((h > 0 ? dot(a, y, z, ELBOW, FO) : u - UPPER) - even) * smooth(0, .4, Math.abs(h)) };
}

/** Bones are all laid out flat and placed by hand: each only says where a stretch of skin goes. */
type Rig = { mesh: SkinnedMesh; bones: Bone[] };
export function rig(geo: BufferGeometry, mat: Material, at: RGB[]): Rig {
  const bones = at.map(p => { const b = new Bone(); b.position.set(...p); return b; }), mesh = new SkinnedMesh(geo, mat);
  mesh.bind(new Skeleton(bones, at.map(p => new Matrix4().makeTranslation(-p[0], -p[1], -p[2]))), new Matrix4()); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, bones };
}
/** `weigh` fills in how much each bone pulls on a point; the four strongest count. */
export function skin(geo: BufferGeometry, n: number, weigh: (x: number, y: number, z: number, w: number[]) => void) {
  const p = geo.getAttribute('position'), I = new Uint8Array(p.count * 4), W = new Float32Array(p.count * 4), w: number[] = [];
  for (let i = 0; i < p.count; i++) {
    for (let k = 0; k < n; k++) w[k] = 0; weigh(p.getX(i), p.getY(i), p.getZ(i), w);
    let sum = 0; for (let j = 0; j < 4; j++) { let k = 0; for (let q = 1; q < n; q++) if (w[q] > w[k]) k = q; if (w[k] <= 0) break; I[i * 4 + j] = k; sum += W[i * 4 + j] = w[k]; w[k] = 0; }
    for (let j = 0; j < 4; j++) W[i * 4 + j] /= sum || 1;
  }
  geo.setAttribute('skinIndex', new BufferAttribute(I, 4)); geo.setAttribute('skinWeight', new BufferAttribute(W, 4)); return geo;
}

/** Hips, chest, then upper arm and forearm on the side at +x, then on the other. */
export const BODY: RGB[] = [HIP, HIP, SHOULDER, ELBOW, [-SHOULDER[0], SHOULDER[1], SHOULDER[2]], [-ELBOW[0], ELBOW[1], ELBOW[2]]];
export const dress = (geo: BufferGeometry) => skin(geo, 6, (x, y, z, w) => {
  const { arm } = onArm(x, y, z), chest = smooth(-3, -2.1, y), fore = smooth(-.17, .17, dot(Math.abs(x), y, z, ELBOW, HALF)), i = x > 0 ? 2 : 4;
  w[0] = (1 - arm) * (1 - chest); w[1] = (1 - arm) * chest; w[i] = arm * (1 - fore); w[i + 1] = arm * fore;
});
/** Gives sleeves their own weave, running down the arm, with a seam at the shoulder as in real clothes. `across` is how often the cloth repeats around the body. */
export function weaveArms(geo: BufferGeometry, across: number, rise = (_x: number, y: number, _z: number) => y, run = (down: number) => -down) {
  const p = geo.getAttribute('position'), uv = geo.getAttribute('uv'), idx = geo.getIndex()!, span = Math.max(1, Math.round(across * .56)) / across, side = new Vector3(), over = new Vector3(), from = new Map<number, number>(), pull: number[] = [], UV: number[] = [], out: number[] = [];
  const on = Array.from({ length: p.count }, (_, i) => onArm(p.getX(i), p.getY(i), p.getZ(i)));
  const v = new Vector3(), tri = [0, 0, 0], turn = [0, 0, 0], fall = [0, 0, 0];
  for (let i = 0; i < idx.count; i += 3) {
    let arms = 0; for (let k = 0; k < 3; k++) { tri[k] = idx.getX(i + k); arms += on[tri[k]].arm; }
    const arm = arms > 1.5;
    for (let k = 0; k < 3; k++) {
      const n = tri[k]; if (!arm) { turn[k] = uv.getX(n); fall[k] = rise(p.getX(n), p.getY(n), p.getZ(n)); continue; }
      const x = Math.abs(p.getX(n)), y = p.getY(n), z = p.getZ(n), { down } = on[n], past = smooth(-.25, .25, dot(x, y, z, ELBOW, HALF)), d = unit([0, 0, 0], [UP[0] + (FO[0] - UP[0]) * past, UP[1] + (FO[1] - UP[1]) * past, UP[2] + (FO[2] - UP[2]) * past]);
      // The seam runs along the inside of the arm.
      side.set(-1, -.3, 0).addScaledVector(v.set(...d), d[0] + d[1] * .3).normalize(); over.crossVectors(v, side); v.set(x - ELBOW[0], y - ELBOW[1], z - ELBOW[2]);
      turn[k] = Math.atan2(v.dot(over), -v.dot(side)) / Math.PI / 2 * span; fall[k] = run(down);
    }
    const gap = arm ? span : 2;
    for (let k = 1; k < 3; k++) turn[k] -= Math.round((turn[k] - turn[0]) / gap) * gap;
    for (let k = 0; k < 3; k++) { const key = tri[k] * 64 + (arm ? 32 : 0) + Math.round((turn[k] + 4) * 3.5); let n = from.get(key); if (n === undefined) { from.set(key, n = pull.length); pull.push(tri[k]); UV.push(turn[k], fall[k]); } out.push(n); }
  }
  const g = new BufferGeometry(); for (const name of Object.keys(geo.attributes)) { const a = geo.getAttribute(name), s = a.itemSize, A = new (a.array.constructor as Float32ArrayConstructor)(pull.length * s); pull.forEach((n, i) => { for (let k = 0; k < s; k++) A[i * s + k] = a.array[n * s + k]; }); g.setAttribute(name, new BufferAttribute(A, s)); }
  g.setAttribute('uv', new BufferAttribute(new Float32Array(UV), 2)); g.setIndex(out); g.computeBoundingSphere(); geo.dispose(); return g;
}

const S = new Vector3(), D = new Vector3(), P = new Vector3(), E = new Vector3(), a = new Vector3(), b = new Vector3(), q = new Quaternion();
const restU = [1, -1].map(s => new Vector3(UP[0] * s, UP[1], UP[2])), restF = [1, -1].map(s => new Vector3(FO[0] * s, FO[1], FO[2]));
/**
 * Bends one arm so its wrist gets to `at`, elbow low and a little out, as arms hang.
 * Arms never stretch: too far away, the shoulder reaches first, and then the hand
 * stops short. `at` ends up where the wrist really is. `chest` moves the shoulder.
 */
export function bend(bones: Bone[], side: 1 | -1, at: Vector3, chest: Matrix4, turned: Quaternion, wide = .95) {
  const i = side > 0 ? 0 : 1, upper = bones[2 + i * 2], fore = bones[3 + i * 2], full = (UPPER + FORE) * .985;
  S.set(SHOULDER[0] * side, SHOULDER[1], SHOULDER[2]).applyMatrix4(chest); D.copy(at).sub(S); let far = D.length(); D.divideScalar(far || 1);
  // The shoulder comes along a little before the arm is straight.
  const give = Math.min(.16, Math.max(0, far - full * .86) * .7); S.addScaledVector(D, give); far = Math.max(.35, Math.min(full, far - give));
  const along = (UPPER * UPPER - FORE * FORE + far * far) / (2 * far), off = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
  P.set(side * wide, -1, -.45); P.addScaledVector(D, -P.dot(D)).normalize(); E.copy(S).addScaledVector(D, along).addScaledVector(P, off); at.copy(S).addScaledVector(D, far);
  upper.position.copy(S); a.copy(restU[i]).applyQuaternion(turned); upper.quaternion.setFromUnitVectors(a, b.copy(E).sub(S).normalize()).multiply(turned);
  fore.position.copy(E); a.copy(restF[i]).applyQuaternion(upper.quaternion); fore.quaternion.copy(upper.quaternion).premultiply(q.setFromUnitVectors(a, b.copy(at).sub(E).normalize()));
  return b;
}
