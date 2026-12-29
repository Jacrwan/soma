import { BufferAttribute, BufferGeometry } from 'three';

/**
 * Sculpts smooth 3D shapes in the browser. A shape is a distance function
 * (below zero is inside), so parts melt into each other without a seam, and
 * every size can change without a new model file.
 */
export type Sdf = (x: number, y: number, z: number) => number;
export type RGB = [number, number, number];
type Move = (x: number, y: number, z: number) => [number, number, number];
export type Shape = {
  sdf: Sdf; box: [number, number, number, number, number, number]; step: number;
  color: (x: number, y: number, z: number, n: RGB) => RGB;
  /** Fur length, 0 to 1. */
  fur?: Sdf;
  /** Named deformations, blended live: closing a mouth, lifting a brow. */
  moves?: Record<string, Move>;
  /** What else casts soft shade on this shape. */
  near?: Sdf;
  /** The shape at rest, and where a point sits in it, when it's sculpted in another pose (a mouth, open). Shade is read there. */
  rest?: { sdf: Sdf; at: (x: number, y: number, z: number) => RGB | null };
};

export const clamp = (n: number, a = 0, b = 1) => n < a ? a : n > b ? b : n;
export const smooth = (a: number, b: number, n: number) => { const t = clamp((n - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Union, and carving away, with a rounded join `k` wide. */
export const join = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
export const carve = (a: number, b: number, k: number) => -join(-a, b, k);
export const ball = (x: number, y: number, z: number, r: number) => Math.sqrt(x * x + y * y + z * z) - r;
export const egg = (x: number, y: number, z: number, a: number, b: number, c: number) => {
  const p = x / a, q = y / b, s = z / c, k = Math.sqrt(p * p + q * q + s * s), u = p / a, v = q / b, w = s / c, g = Math.sqrt(u * u + v * v + w * w);
  return g < 1e-6 ? -Math.min(a, b, c) : k * (k - 1) / g;
};
export const brick = (x: number, y: number, z: number, a: number, b: number, c: number, r: number) => {
  const p = Math.abs(x) - a + r, q = Math.abs(y) - b + r, s = Math.abs(z) - c + r;
  return Math.hypot(Math.max(p, 0), Math.max(q, 0), Math.max(s, 0)) + Math.min(Math.max(p, q, s), 0) - r;
};
/** A limb from a to b, thicker at one end if you like. */
export const limb = (x: number, y: number, z: number, a: RGB, b: RGB, r1: number, r2: number) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz));
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (r1 + (r2 - r1) * t);
};
const h3 = (x: number, y: number, z: number) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
export const noise: Sdf = (x, y, z) => {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (n: number) => n * n * (3 - 2 * n), u = f(x - X), v = f(y - Y), w = f(z - Z);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(h3(X, Y, Z), h3(X + 1, Y, Z), u), l(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v), l(l(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), l(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v), w);
};
/** oklch, as the rest of Soma's colors are written, to the linear light 3D wants. */
export const lch = (l: number, c: number, h: number): RGB => {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180);
  const L = (l + .3963377774 * a + .2158037573 * b) ** 3, M = (l - .1055613458 * a - .0638541728 * b) ** 3, S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S].map(n => clamp(n)) as RGB;
};

/** Surface nets over the cells that can hold the surface, then every point pulled exactly onto it. */
export function sculpt({ sdf, box, step, color, fur, moves = {}, near, rest }: Shape): BufferGeometry {
  const [x0, y0, z0, x1, y1, z1] = box, B = 4;
  const nx = Math.ceil((x1 - x0) / step / B) * B, ny = Math.ceil((y1 - y0) / step / B) * B, nz = Math.ceil((z1 - z0) / step / B) * B;
  const sx = nx + 1, sxy = sx * (ny + 1), val = new Float32Array(sxy * (nz + 1)).fill(NaN), at = (i: number, j: number, k: number) => i + j * sx + k * sxy;
  const cell = new Int32Array(sxy * (nz + 1)).fill(-1), pos: number[] = [], quads: number[] = [];
  const v = (i: number, j: number, k: number) => { const n = at(i, j, k); if (Number.isNaN(val[n])) val[n] = sdf(x0 + i * step, y0 + j * step, z0 + k * step); return val[n]; };
  const reach = step * B * .87 * (rest ? 2.8 : 1.7);
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) {
    if (Math.abs(sdf(x0 + (I + B / 2) * step, y0 + (J + B / 2) * step, z0 + (K + B / 2) * step)) > reach) continue;
    for (let k = K; k < K + B; k++) for (let j = J; j < J + B; j++) for (let i = I; i < I + B; i++) {
      let n = 0, px = 0, py = 0, pz = 0, inside = 0;
      const c = [v(i, j, k), v(i + 1, j, k), v(i, j + 1, k), v(i + 1, j + 1, k), v(i, j, k + 1), v(i + 1, j, k + 1), v(i, j + 1, k + 1), v(i + 1, j + 1, k + 1)];
      for (const q of c) if (q < 0) inside++;
      if (inside === 0 || inside === 8) continue;
      for (let a = 0; a < 8; a++) for (let ax = 1; ax < 8; ax <<= 1) { const b = a | ax; if (b === a || (c[a] < 0) === (c[b] < 0)) continue; const t = c[a] / (c[a] - c[b]); px += (a & 1) + (ax === 1 ? t : 0); py += (a >> 1 & 1) + (ax === 2 ? t : 0); pz += (a >> 2) + (ax === 4 ? t : 0); n++; }
      cell[at(i, j, k)] = pos.length / 3; pos.push(x0 + (i + px / n) * step, y0 + (j + py / n) * step, z0 + (k + pz / n) * step);
    }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) quads.push(a, c, b, a, d, c); else quads.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const n = at(i, j, k); if (cell[n] < 0) continue;
    const s = val[n] < 0;
    if (s !== val[n + 1] < 0) quad(cell[n], cell[n - sx], cell[n - sx - sxy], cell[n - sxy], !s);
    if (s !== val[n + sx] < 0) quad(cell[n], cell[n - sxy], cell[n - sxy - 1], cell[n - 1], !s);
    if (s !== val[n + sxy] < 0) quad(cell[n], cell[n - 1], cell[n - 1 - sx], cell[n - sx], !s);
  }
  const count = pos.length / 3, P = new Float32Array(pos), N = new Float32Array(count * 3), C = new Float32Array(count * 3), F = new Float32Array(count); let e = .004;
  const grad = (x: number, y: number, z: number): RGB => { const a = sdf(x + e, y, z) - sdf(x - e, y, z), b = sdf(x, y + e, z) - sdf(x, y - e, z), c = sdf(x, y, z + e) - sdf(x, y, z - e), l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
  for (let i = 0; i < count; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], g = grad(x, y, z);
    for (let t = 0; t < 2; t++) { const d = clamp(sdf(x, y, z), -step * .6, step * .6); x -= g[0] * d * .9; y -= g[1] * d * .9; z -= g[2] * d * .9; }
    P.set([x, y, z], i * 3); N.set(g, i * 3);
  }
  // A sharp fold lands between grid points and comes out as a saw edge. Find those points and pull them into line with their neighbors.
  const S = new Float32Array(count * 3), sum = new Uint16Array(count), around = (from: Float32Array) => { S.fill(0); sum.fill(0); const link = (a: number, b: number) => { for (let k = 0; k < 3; k++) { S[a * 3 + k] += from[b * 3 + k]; S[b * 3 + k] += from[a * 3 + k]; } sum[a]++; sum[b]++; }; for (let i = 0; i < quads.length; i += 3) { link(quads[i], quads[i + 1]); link(quads[i + 1], quads[i + 2]); } };
  around(N); const fold = new Float32Array(count); for (let i = 0; i < count; i++) { const l = Math.hypot(S[i * 3], S[i * 3 + 1], S[i * 3 + 2]) || 1; fold[i] = smooth(.985, .9, (N[i * 3] * S[i * 3] + N[i * 3 + 1] * S[i * 3 + 1] + N[i * 3 + 2] * S[i * 3 + 2]) / l); }
  for (let t = 0; t < 3; t++) { around(P); for (let i = 0; i < count; i++) if (fold[i] > 0 && sum[i]) for (let k = 0; k < 3; k++) P[i * 3 + k] += (S[i * 3 + k] / sum[i] - P[i * 3 + k]) * .6 * fold[i]; }
  e = step * .45;
  for (let i = 0; i < count; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; const g = grad(x, y, z), full = sdf, X0 = x, Y0 = y, Z0 = z; N.set(g, i * 3);
    const home = rest?.at(x, y, z), sdfAt = home ? rest!.sdf : full; let up = g; if (home) { [x, y, z] = home; const a = sdfAt(x + e, y, z) - sdfAt(x - e, y, z), b = sdfAt(x, y + e, z) - sdfAt(x, y - e, z), c = sdfAt(x, y, z + e) - sdfAt(x, y, z - e), l = Math.hypot(a, b, c) || 1; up = [a / l, b / l, c / l]; }
    // Soft shade baked in: how much of the way out from here is blocked.
    let dark = 0;
    for (const [h, w] of [[.05, 3], [.14, 1.5], [.32, .8], [.6, .4]]) { const X = x + up[0] * h, Y = y + up[1] * h, Z = z + up[2] * h; dark += Math.max(0, h - Math.min(sdfAt(X, Y, Z), near ? near(X, Y, Z) : 9)) * w; }
    const ao = clamp(1 - dark * .85, .12), col = color(X0, Y0, Z0, g);
    // Shade keeps some of the color, as light through skin does.
    C[i * 3] = col[0] * ao ** .8; C[i * 3 + 1] = col[1] * ao; C[i * 3 + 2] = col[2] * ao; F[i] = fur ? fur(X0, Y0, Z0) : 0;
  }
  const geo = new BufferGeometry(), idx = new Uint32Array(quads);
  geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setIndex(new BufferAttribute(idx, 1));
  const UV = new Float32Array(count * 2); for (let i = 0; i < count; i++) { UV[i * 2] = Math.atan2(P[i * 3], P[i * 3 + 2]) / Math.PI; UV[i * 2 + 1] = P[i * 3 + 1]; }
  geo.setAttribute('uv', new BufferAttribute(UV, 2)); geo.setAttribute('color', new BufferAttribute(C, 3)); geo.setAttribute('fur', new BufferAttribute(F, 1));
  const names = Object.keys(moves);
  if (names.length) {
    geo.computeVertexNormals(); const base = (geo.getAttribute('normal').array as Float32Array).slice(), mp: BufferAttribute[] = [], mn: BufferAttribute[] = [];
    for (const name of names) {
      const D = new Float32Array(count * 3), T = new Float32Array(count * 3), g = new BufferGeometry(); g.setIndex(geo.getIndex());
      for (let i = 0; i < count; i++) { const d = moves[name](P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); for (let a = 0; a < 3; a++) { D[i * 3 + a] = d[a]; T[i * 3 + a] = P[i * 3 + a] + d[a]; } }
      g.setAttribute('position', new BufferAttribute(T, 3)); g.computeVertexNormals(); const M = g.getAttribute('normal').array as Float32Array; for (let i = 0; i < M.length; i++) M[i] -= base[i];
      mp.push(new BufferAttribute(D, 3)); mn.push(new BufferAttribute(M, 3));
    }
    geo.morphAttributes.position = mp; geo.morphAttributes.normal = mn; geo.morphTargetsRelative = true; geo.userData.names = names;
  }
  geo.setAttribute('normal', new BufferAttribute(N, 3)); geo.computeBoundingSphere();
  return geo;
}
