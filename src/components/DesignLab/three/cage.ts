import { BufferAttribute, BufferGeometry } from 'three';
import { clamp, smooth, type RGB, type Sdf } from './forge';

/**
 * Heads built the way character artists build them: one light mesh of
 * four-sided faces whose lines run in rings around the eyes and the mouth,
 * smoothed by subdivision, with every expression a pose of that same mesh.
 * The skin is one piece: it folds over the lid into the socket, and over the
 * lip into the mouth, so nothing has to be stuck on or cut out.
 */
type V = RGB;
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], lerp = (a: V, b: V, t: number): V => add(a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t);

export type Plan = {
  /** The head without eyes, mouth or ears. */ skull: Sdf;
  eye: { at: V; r: number; /** How far the lids stand open, in radians up, down and to the sides. */ up: number; low: number; side: number; /** Which way it faces, outward. */ out: number; /** Eyes on a bulge of their own: how far around them their skin goes. */ reach?: number };
  mouth: { y: number; w: number; /** The line of the lips, above `y`, for -1 to 1 across. */ line: (t: number) => number; hinge: [number, number]; open: number; /** A mouth out on a bill: rings from the face to the lips, each half its width, up, down, how far out, and how much it curves back. */ bill?: { rings: [number, number, number, number, number][]; z: number; bend: number } };
  ear?: { base: V; tip: V; wide: number; deep: number; dish: number; /** How wide it is on the way up, if not a plain point. */ shape?: (h: number) => number };
};
type Point = { at: V; pin: boolean; /** Eyelid: which side, how far around, and how strongly it follows the lid. */ lid?: { s: number; a: number; w: number; R: number; up: number; x: number; /** Where the edge of this lid is, and how far along it. */ edge: number; bow: number }; /** Lips: across -1 to 1, 1 above or -1 below, and how deep in the mouth. */ lip?: { t: number; side: number; deep: number }; ear?: { s: number; h: number }; rim: number; gum: number; inner: number };
const NX = 16, NY = 16, NZ = 10, EYE = [9, 13, 8, 12] as const, LIPS = [5, 11, 4, 6] as const, EAR = [10, 14, 4, 6] as const;

export function cage(plan: Plan) {
  const pts: Point[] = [], faces: number[][] = [], ids = new Map<string, number>(), { skull, eye: E, mouth: M } = plan;
  const grad = (p: V): V => { const e = .01, g: V = [skull(p[0] + e, p[1], p[2]) - skull(p[0] - e, p[1], p[2]), skull(p[0], p[1] + e, p[2]) - skull(p[0], p[1] - e, p[2]), skull(p[0], p[1], p[2] + e) - skull(p[0], p[1], p[2] - e)], l = Math.hypot(...g) || 1; return [g[0] / l, g[1] / l, g[2] / l]; };
  const onto = (p: V, n = 3) => { for (let i = 0; i < n; i++) p = add(p, grad(p), -skull(...p)); return p; };
  const front = (x: number, y: number): V => { let z = 1.6; for (let i = 0; i < 60 && z > -.5; i++) { const d = skull(x, y, z); if (d < .002) break; z -= Math.max(.004, d * .8); } return [x, y, z]; };
  const point = (at: V, more: Partial<Point> = {}) => pts.push({ at, pin: false, rim: 0, gum: 0, inner: 0, ...more }) - 1;
  // A box of squares, blown up onto the skull.
  const id = (i: number, j: number, k: number) => { const key = `${i},${j},${k}`; let n = ids.get(key); if (n === undefined) { const d: V = [Math.tan((i / NX - .5) * 1.45), Math.tan((j / NY - .5) * 1.45), Math.tan((k / NZ - .5) * 1.45)], l = Math.hypot(...d); let a = 0, b = 3; for (let q = 0; q < 24; q++) { const m = (a + b) / 2; if (skull(d[0] / l * m, d[1] / l * m, d[2] / l * m) < 0) a = m; else b = m; } n = point([d[0] / l * a, d[1] / l * a, d[2] / l * a]); ids.set(key, n); } return n; };
  const inside = (b: readonly number[], i: number, j: number) => i >= b[0] && i < b[1] && j >= b[2] && j < b[3], both = (b: readonly number[], i: number, j: number) => inside(b, i, j) || inside(b, NX - 1 - i, j);
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { if (!both(EYE, i, j) && !inside(LIPS, i, j)) faces.push([id(i, j, NZ), id(i + 1, j, NZ), id(i + 1, j + 1, NZ), id(i, j + 1, NZ)]); faces.push([id(i + 1, j, 0), id(i, j, 0), id(i, j + 1, 0), id(i + 1, j + 1, 0)]); }
  for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) { faces.push([id(NX, j, k + 1), id(NX, j, k), id(NX, j + 1, k), id(NX, j + 1, k + 1)]); faces.push([id(0, j, k), id(0, j, k + 1), id(0, j + 1, k + 1), id(0, j + 1, k)]); }
  for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) { if (!plan.ear || !both(EAR, i, k)) faces.push([id(i, NY, k + 1), id(i + 1, NY, k + 1), id(i + 1, NY, k), id(i, NY, k)]); faces.push([id(i, 0, k), id(i + 1, 0, k), id(i + 1, 0, k + 1), id(i, 0, k + 1)]); }
  /** The edge of a hole, counterclockwise from its lower left. */
  const edge = (b: readonly number[], at: (u: number, v: number) => number) => { const o: number[] = [], [x0, x1, y0, y1] = b; for (let i = x0; i < x1; i++) o.push(at(i, y0)); for (let j = y0; j < y1; j++) o.push(at(x1, j)); for (let i = x1; i > x0; i--) o.push(at(i, y1)); for (let j = y1; j > y0; j--) o.push(at(x0, j)); return o; };
  const bridge = (a: number[], b: number[]) => a.forEach((_, i) => { const n = (i + 1) % a.length; faces.push([a[i], a[n], b[n], b[i]]); });

  // Eyes. Every ring is a turn away from where the eye points, so lids lie on the ball and can slide over it.
  for (const s of [1, -1]) {
    const box = s > 0 ? EYE : [NX - EYE[1], NX - EYE[0], EYE[2], EYE[3]], loop = edge(box, (i, j) => id(i, j, NZ)), n = loop.length;
    const lidAt = (a: number, more: number, R: number, w: number) => { const c = Math.cos(a), q = Math.sin(a), at = (m: number) => { const open = 1 / Math.hypot(c / (E.side + m), q / ((q > 0 ? E.up : E.low) + m)); return [Math.sin(open) * c, Math.atan2(Math.sin(open) * q, Math.cos(open))]; }, [x, up] = at(more), [ex, edge] = at(0); return { s, a, w, R: R * E.r, up, x: x * E.r * R, edge, bow: Math.sqrt(Math.max(0, 1 - (ex / Math.sin(E.side)) ** 2)) }; };
    let last = loop;
    // Counted from the outer corner on either side, so left and right mirror each other.
    const turn = (i: number) => { const a = (i / n - .375) * Math.PI * 2; return s > 0 ? a : Math.PI - a; };
    loop.forEach((p, i) => { const a = turn(i), q = Math.sin(a); if (E.reach) { const c = Math.cos(a) * E.r * E.reach, d = E.r * .1; pts[p].at = onto([s * (E.at[0] + c * Math.cos(E.out) + d * Math.sin(E.out)), E.at[1] + q * E.r * E.reach, E.at[2] + d * Math.cos(E.out) - c * Math.sin(E.out)], 8); pts[p].pin = true; return; } const y = E.at[1] + q * E.r * (q < 0 ? 1.22 : 1.62); pts[p].at = front(s * Math.max(.05, E.at[0] + Math.cos(a) * E.r * 1.6), y); pts[p].pin = true; });
    // One ring is left loose, to blend the lids into the cheek and brow.
    const soft = loop.map((_, i) => point(lerp(pts[loop[i]].at, lidPoint(E, lidAt(turn(i), .3, 1.32, 0), lidAt(turn(i), .3, 1.32, 0).up), .5))); bridge(last, soft); last = soft;
    for (const [more, R, w, rim] of [[.26, 1.25, .18, 0], [.14, 1.18, .74, 0], [.05, 1.125, .96, .15], [0, 1.085, 1, 1], [.02, 1.03, 1, 1], [.4, 1.03, .75, 0]] as const) {
      const ring = loop.map((_, i) => { const l = lidAt(turn(i), more, R, w); return point(lidPoint(E, l, l.up), { pin: true, lid: l, rim }); });
      bridge(last, ring); last = ring;
    }
  }
  // The mouth: rings around the lips, over them, and back into a bag.
  const loop = edge(LIPS, (i, j) => id(i, j, NZ)), across = (i: number, j: number) => j === 5 ? Math.sign(i - 8) : (i - 8) / 3 * .86, where = edge(LIPS, (i, j) => i * 100 + j).map(k => ({ t: across(Math.floor(k / 100), k % 100), side: Math.sign(k % 100 - 5) }));
  const B = M.bill, lipAt = (t: number, side: number, grow: number, tall: number): V => { const x = t * (M.w + grow), y = M.y + M.line(t) + side * tall * Math.sqrt(Math.max(0, 1 - t * t)); return B ? [x, y, B.z - B.bend * x * x - tall * tall * 5] : front(x, y); };
  loop.forEach((p, i) => { const { t, side } = where[i]; pts[p].pin = true; if (B) { const [w, up, low] = B.rings[0], x = t * w; pts[p].at = front(x, M.y + M.line(t) * .6 + side * (side > 0 ? up : low) * Math.sqrt(Math.max(0, 1 - t * t))); return; } pts[p].at = lipAt(t, side, .13, side > 0 ? .115 : .17); pts[p].lip = { t, side, deep: 0 }; });
  let last = loop;
  B?.rings.slice(1).forEach(([w, up, low, z, bend]) => { const ring = where.map(({ t, side }) => { const x = t * w, bow = Math.sqrt(Math.max(0, 1 - t * t)) ** .7; return point([x, M.y + M.line(t) + side * (side > 0 ? up : low) * bow, z - bend * x * x], { pin: true, lip: { t, side, deep: 0 }, inner: 1 }); }); bridge(last, ring); last = ring; });
  for (const [grow, tall, lift, gum] of B ? [[.012, .05, .012, 0], [0, .004, -.02, .55], [-.02, .012, -.09, 1]] as const : [[.06, .068, .003, 0], [.018, .032, .011, 0], [0, .004, -.012, .55], [-.005, .012, -.07, 1]] as const) {
    const ring = where.map(({ t, side }) => { const p = lipAt(t, side, grow, tall), g: V = B ? [t * .5, 0, .87] : grad(p); return point(add(p, g, B ? lift : lift * (1 - .75 * t * t)), { pin: true, lip: { t, side, deep: gum }, gum, inner: B ? 1 : 0, rim: gum === .55 ? .6 : 0 }); }); bridge(last, ring); last = ring;
  }
  for (const [z, w, tall] of B ? [[-.16, .9, .05], [-.32, .66, .07], [-.5, .3, .04]] as const : [[-.16, 1.02, .05], [-.4, .9, .09], [-.55, .4, .05]] as const) { const mid = B ? B.z : front(0, M.y)[2]; const ring = where.map(({ t, side }) => point([t * M.w * w, M.y - .02 + (B ? M.line(t) : 0) + side * tall * Math.sqrt(Math.max(0, 1 - t * t * .9)), mid + z * (B ? 1.5 : 1) - (B ? B.bend * (t * M.w * w) ** 2 * .6 : M.w * M.w * t * t * .5 + Math.abs(t) * .03)], { pin: true, lip: { t, side, deep: 1 }, gum: 1 })); bridge(last, ring); last = ring; }
  faces.push([...last]);

  // Ears grow out of the top, hollow in front.
  if (plan.ear) for (const s of [1, -1]) {
    const A = plan.ear, box = s > 0 ? EAR : [NX - EAR[1], NX - EAR[0], EAR[2], EAR[3]], loop = edge(box, (i, k) => id(i, NY, k)).reverse(), spot = edge(box, (i, k) => i * 100 + k).reverse().map(q => [(Math.floor(q / 100) - (box[0] + 2)) / 2, q % 100 - 5]);
    const axis = [A.tip[0] - A.base[0], A.tip[1] - A.base[1], A.tip[2] - A.base[2]] as V, len = Math.hypot(...axis), side: V = [axis[1] / len, -axis[0] / len, 0];
    const at = (u: number, v: number, h: number, grow = 1): V => { const taper = A.shape?.(h) ?? (1 - h) ** .8 * .94 + .06, W = A.wide * taper * grow, D = A.deep * (.45 + .55 * taper) * grow, bow = Math.sqrt(1 - u * u * .8), front = v > 0 ? 1 - A.dish * bow * smooth(0, .25, h) * smooth(1, .8, h) : 1, p = add(add(A.base, axis, h), side, u * W); return [p[0] * s, p[1], p[2] + v * D * bow * front + h * h * .04]; };
    loop.forEach((p, i) => { const [u, v] = spot[i], q = at(u * s, v, 0, 1.12); pts[p].at = onto([q[0], q[1] + .12, q[2]], 5); pts[p].pin = true; });
    let last = loop; for (const h of [.1, .3, .52, .74, .93]) { const ring = spot.map(([u, v]) => point(at(u * s, v, h), { pin: true, ear: { s, h }, inner: v > 0 && Math.abs(u) < .9 ? smooth(.0, .2, h) * smooth(1, .85, h) : 0 })); bridge(last, ring); last = ring; }
    const c = [-.5, 0, .5].map(u => point(at(u * s, 0, 1.0), { pin: true, ear: { s, h: 1 } })), n = (u: number, v: number) => last[spot.findIndex(q => q[0] === u && q[1] === v)], up = [-.5, 0, .5], get = (u: number, v: number) => v === 0 && Math.abs(u) < 1 ? c[up.indexOf(u)] : n(u, v);
    for (const u of [-1, -.5, 0, .5]) for (const v of [-1, 0]) faces.push([get(u, v + 1), get(u + .5, v + 1), get(u + .5, v), get(u, v)]);
  }
  // Let everything in between settle evenly over the skull.
  const near: Set<number>[] = pts.map(() => new Set()); for (const f of faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; near[a].add(b); near[b].add(a); });
  for (let t = 0; t < 80; t++) { const next = pts.map((p, i) => { if (p.pin) return p.at; let c: V = [0, 0, 0]; for (const n of near[i]) c = add(c, pts[n].at, 1 / near[i].size); return onto(lerp(p.at, c, .6), 1); }); pts.forEach((p, i) => { p.at = next[i]; }); }
  for (const p of pts) if (!p.pin) p.at = onto(p.at, 8);
  // Then the skin around each eye relaxes off the skull, so lids run into cheek and brow without a ridge.
  const loose = pts.map(p => p.lid || p.lip || p.ear || p.gum ? 0 : smooth(E.r * 2.1, E.r * 1.5, Math.hypot(Math.abs(p.at[0]) - E.at[0], p.at[1] - E.at[1], p.at[2] - E.at[2])));
  for (let t = 0; t < 5; t++) { const next = pts.map((p, i) => { if (!loose[i]) return p.at; let c: V = [0, 0, 0]; for (const n of near[i]) c = add(c, pts[n].at, 1 / near[i].size); return lerp(p.at, c, loose[i] * .6); }); pts.forEach((p, i) => { p.at = next[i]; }); }
  return { pts, faces, plan };
}
/** A place on the lid, turned to `up` about the line through both corners of the eye. */
function lidPoint(E: Plan['eye'], l: NonNullable<Point['lid']>, up: number): V {
  const r = Math.sqrt(Math.max(.0001, l.R * l.R - l.x * l.x)), x = l.x, y = Math.sin(up) * r, z = Math.cos(up) * r, c = Math.cos(E.out), q = Math.sin(E.out); return [l.s * (E.at[0] + (x * c + z * q)), E.at[1] + y, E.at[2] + z * c - x * q];
}
type Cage = ReturnType<typeof cage>;

const bump = (x: number, y: number, a: number, b: number, r: number, q = r) => Math.exp(-(((x - a) / r) ** 2) - ((y - b) / q) ** 2);
/** Every pose of the head. Lids slide over the ball, the jaw turns on its hinge, and soft parts carry their neighbors with them. */
export function poses({ pts, plan }: Cage): Record<string, V[]> {
  const { eye: E, mouth: M } = plan, line = (x: number) => M.y + M.line(clamp(x / M.w, -1, 1));
  const all = (f: (p: Point, x: number, y: number, z: number, s: number) => V) => pts.map(p => f(p, Math.abs(p.at[0]), p.at[1], p.at[2], Math.sign(p.at[0]) || 1)), face = (z: number) => smooth(.1, .55, z);
  const lids = (f: (l: NonNullable<Point['lid']>) => number, side = 0) => all(p => p.lid && (!side || p.lid.s === side) ? lidPoint(E, { ...p.lid, R: p.lid.R * (1 + .035 * Math.min(1, Math.abs(f(p.lid)) * 2.5)) }, p.lid.up + f(p.lid) * p.lid.w) : p.at);
  // Closed, the upper lid comes most of the way down and the lower one rises to meet it.
  const meet = -E.low * .55, blink = (k: number, s: number) => lids(l => k * (meet * l.bow - l.edge + (l.edge > 0 ? -.03 : .01) * l.bow), s);
  const jaw = (p: Point, x: number, y: number, z: number) => p.lip ? p.lip.side < 0 ? 1 - Math.abs(p.lip.t) ** 5 * .5 : p.lip.side === 0 ? .42 : .0 + (p.lip.deep === 1 ? 0 : 0) : p.lid || p.ear || (M.bill && y > M.y - .1) ? 0 : smooth(line(x) + .06, line(x) - .22, y) * smooth(-.35, .3, z) * Math.exp(-((x / Math.max(.72, M.w * 1.35)) ** 4));
  const corner = (x: number, y: number, z: number, r = .2) => bump(x, y, M.w, line(M.w), r) * face(z);
  return {
    blinkL1: blink(1 / 3, -1), blinkL2: blink(2 / 3, -1), blinkL3: blink(1, -1), blinkR1: blink(1 / 3, 1), blinkR2: blink(2 / 3, 1), blinkR3: blink(1, 1),
    wide: lids(l => l.up >= 0 ? .16 * Math.sin(Math.max(0, l.a)) : .12 * Math.sin(l.a)),
    squint: all((p, x, y, z) => p.lid ? p.lid.up < 0 ? lidPoint(E, { ...p.lid, R: p.lid.R * (1.03 + .1 * (1 - p.lid.w)) }, p.lid.up + .34 * p.lid.w * Math.abs(Math.sin(p.lid.a))) : p.at : add(p.at, [0, .05, .035], bump(x, y, .5, E.at[1] - E.r * 1.5, .26, .14) * face(z))),
    lidSad: lids(l => l.up >= 0 ? -.55 * Math.abs(Math.sin(l.a)) * (.2 + .8 * smooth(-.6, .9, Math.cos(l.a))) : 0), lidMad: lids(l => l.up >= 0 ? -.58 * Math.abs(Math.sin(l.a)) * (.3 + .7 * smooth(.6, -.9, Math.cos(l.a))) : .06 * Math.abs(Math.sin(l.a))),
    jaw: all((p, x, y, z) => { const a = M.open * jaw(p, x, y, z); if (!a) return p.at; const Y = y - M.hinge[0], Z = z - M.hinge[1], c = Math.cos(a), q = Math.sin(a); return [p.at[0] * (1 - .05 * a / M.open), M.hinge[0] + Y * c - Z * q, M.hinge[1] + Z * c + Y * q]; }),
    smile: all((p, x, y, z, s) => { const k = corner(x, y, z, .19), c = bump(x, y, M.w + .22, line(M.w) + .2, .2) * face(z) * (p.lid ? 0 : 1); return add(add(p.at, [s * .075, .1, -.035], k), [s * .02, .05, .05], c); }),
    frown: all((p, x, y, z, s) => { const k = corner(x, y, z, .16), c = bump(x, y, 0, M.y, .14, .12) * face(z); return add(add(p.at, [s * .02, -.1, -.01], k), [0, .035, .015], c); }),
    oh: all((p, x, y, z, s) => { const k = bump(x, y, 0, M.y - .02, M.w * 1.25, .2) * face(z) * (p.lip?.deep === 1 ? .8 : 1), side = p.lip ? p.lip.side : Math.sign(y - line(x)); return add(p.at, [-s * x * .46, side * Math.abs(p.lip?.t ?? 0) ** 2 * .05, .075], k); }),
    upper: all((p, x, y, z) => { const k = (p.lip ? p.lip.side > 0 ? 1 - Math.abs(p.lip.t) ** 3 : 0 : smooth(line(x), line(x) + .1, y) * smooth(.12, -.12, y - line(x) - .12)) * bump(x, 0, 0, 0, M.w, 1) * face(z); return add(p.at, [0, .06, .015], k); }),
    browIn: all((p, x, y, z) => add(p.at, [0, .16, .04], bump(x, y, .19, E.at[1] + E.r * 1.5, .19, .18) * face(z) * (p.lid ? .3 * (1 - p.lid.w) : 1))),
    browOut: all((p, x, y, z) => add(p.at, [0, .11, .01], bump(x, y, .58, E.at[1] + E.r * 1.45, .22, .17) * face(z) * (p.lid ? .3 * (1 - p.lid.w) : 1))),
    browDown: all((p, x, y, z, s) => add(p.at, [-s * .045, -.1, .05], bump(x, y, .24, E.at[1] + E.r * 1.5, .24, .16) * face(z) * (p.lid ? .35 * (1 - p.lid.w) : 1))),
    ...plan.ear && Object.fromEntries((['earL', 'earR'] as const).map((n, i) => [n, all(p => { const e = p.ear, s = i ? 1 : -1; if (!e || e.s !== s) return p.at; const a = .62 * smooth(0, .8, e.h), B = plan.ear!.base, X = p.at[0] * s - B[0], Y = p.at[1] - B[1] - .1, c = Math.cos(a), q = Math.sin(a); return [s * (B[0] + X * c + Y * q), B[1] + .1 + Y * c - X * q, p.at[2] - .05 * e.h]; })])),
  };
}

/** One round of Catmull-Clark, kept as a recipe, so every pose is smoothed exactly alike. */
function round(count: number, faces: number[][]) {
  const mix: [number, number][][] = Array.from({ length: count }, () => []), F = faces.map(f => mix.push(f.map(v => [v, 1 / f.length])) - 1), edges = new Map<number, { a: number; b: number; f: number[]; id: number }>(), key = (a: number, b: number) => Math.min(a, b) * 1e6 + Math.max(a, b);
  faces.forEach((f, n) => f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = key(a, b), e = edges.get(k); if (e) e.f.push(n); else edges.set(k, { a, b, f: [n], id: 0 }); }));
  const vf: number[][] = Array.from({ length: count }, () => []), ve: { a: number; b: number; f: number[] }[][] = Array.from({ length: count }, () => []); faces.forEach((f, n) => f.forEach(v => vf[v].push(n)));
  for (const e of edges.values()) { ve[e.a].push(e); ve[e.b].push(e); e.id = mix.push(e.f.length < 2 ? [[e.a, .5], [e.b, .5]] : [[e.a, .25], [e.b, .25], ...e.f.flatMap(f => faces[f].map((v): [number, number] => [v, .25 / faces[f].length]))]) - 1; }
  for (let v = 0; v < count; v++) { const rim = ve[v].filter(e => e.f.length < 2), n = ve[v].length; mix[v] = rim.length ? [[v, .75], ...rim.map((e): [number, number] => [e.a === v ? e.b : e.a, .25 / rim.length])] : [[v, (n - 3) / n + 1 / n], ...ve[v].map((e): [number, number] => [e.a === v ? e.b : e.a, 1 / n / n]), ...vf[v].flatMap(f => faces[f].map((u): [number, number] => [u, 1 / n / n / faces[f].length]))]; }
  const next = faces.flatMap((f, n) => f.map((v, i) => [v, edges.get(key(v, f[(i + 1) % f.length]))!.id, F[n], edges.get(key(v, f[(i + f.length - 1) % f.length]))!.id]));
  return { faces: next, count: mix.length, apply: (from: Float32Array, size: number) => { const to = new Float32Array(mix.length * size); mix.forEach((m, i) => { for (const [v, w] of m) for (let k = 0; k < size; k++) to[i * size + k] += from[v * size + k] * w; }); return to; } };
}

/** The finished head: smooth skin with every pose as a named, blendable shape. `rest` keeps each point's place at rest, for painting the coat. */
export function head(c: Cage, rounds: number, shade?: Sdf) {
  let { faces } = c, count = c.pts.length; const steps: ReturnType<typeof round>[] = []; for (let i = 0; i < rounds; i++) { const r = round(count, faces); steps.push(r); faces = r.faces; count = r.count; }
  const fine = (a: Float32Array, size: number) => steps.reduce((v, r) => r.apply(v, size), a), flat = (v: V[]) => new Float32Array(v.flat());
  const P = fine(flat(c.pts.map(p => p.at)), 3), tags = fine(new Float32Array(c.pts.flatMap(p => [p.rim, p.gum, p.inner])), 3), index = new Uint32Array(faces.flatMap(([a, b, d, e]) => [a, b, d, a, d, e]));
  const normals = (p: Float32Array) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p, 3)); g.setIndex(new BufferAttribute(index, 1)); g.computeVertexNormals(); return g.getAttribute('normal').array as Float32Array; };
  const N = normals(P), geo = new BufferGeometry(), names: string[] = [], mp: BufferAttribute[] = [], mn: BufferAttribute[] = [];
  for (const [name, at] of Object.entries(poses(c))) { const Q = fine(flat(at), 3), n = normals(Q); for (let i = 0; i < Q.length; i++) { Q[i] -= P[i]; n[i] -= N[i]; } names.push(name); mp.push(new BufferAttribute(Q, 3)); mn.push(new BufferAttribute(n, 3)); }
  const ao = new Float32Array(count); for (let i = 0; i < count; i++) { let d = 0; if (shade) for (const [h, w] of [[.06, 2.4], [.16, 1.3], [.34, .7]]) d += Math.max(0, h - shade(P[i * 3] + N[i * 3] * h, P[i * 3 + 1] + N[i * 3 + 1] * h, P[i * 3 + 2] + N[i * 3 + 2] * h)) * w; ao[i] = clamp(1 - d * .42, .45); }
  geo.setIndex(new BufferAttribute(index, 1)); geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setAttribute('normal', new BufferAttribute(N, 3)); geo.setAttribute('rest', new BufferAttribute(P.slice(), 3)); geo.setAttribute('tags', new BufferAttribute(tags, 3)); geo.setAttribute('shade', new BufferAttribute(ao, 1));
  const UV = new Float32Array(count * 2); for (let i = 0; i < count; i++) { UV[i * 2] = Math.atan2(P[i * 3], P[i * 3 + 2]) / Math.PI; UV[i * 2 + 1] = P[i * 3 + 1]; } geo.setAttribute('uv', new BufferAttribute(UV, 2));
  geo.morphAttributes.position = mp; geo.morphAttributes.normal = mn; geo.morphTargetsRelative = true; geo.userData = { names, quads: c.faces.length }; geo.computeBoundingSphere(); return geo;
}
