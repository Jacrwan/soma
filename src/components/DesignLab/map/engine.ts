/**
 * The map's rules, with no drawing. The same hours always give the same map.
 *
 * PROPOSAL, all adjustable:
 * 1. Size follows the season total: tiles grow as (hours so far) ^ zoom, so
 *    week 1 stays in the Bay Area and the last weeks reach the coasts.
 * 2. Territory spreads outward from campus over open land, nearest first, and
 *    goes around what the other school holds. That is why two campuses 35
 *    miles apart each run away from the other instead of getting stuck.
 * 3. At the end of a week, the school with more hours that week takes tiles
 *    along the shared border, more for a bigger margin.
 * 4. A boxed-in school takes border tiles from a rival that holds more than
 *    its hours have earned.
 * 5. The tiles around a campus can't be taken.
 */
import { GRID, ROWS } from './usTiles';

const { width: W, height: H } = GRID;
export const CELLS = W * H;
let stateGrid: Uint8Array | null = null;
/** State number of every tile, 0 for water. */
export function land(): Uint8Array {
  if (stateGrid) return stateGrid;
  const g = new Uint8Array(CELLS);
  ROWS.forEach((row, y) => {
    let x = 0;
    for (let i = 0; i < row.length; i += 4) {
      const v = parseInt(row.slice(i, i + 2), 36), n = parseInt(row.slice(i + 2, i + 4), 36);
      if (v) g.fill(v, y * W + x, y * W + x + n);
      x += n;
    }
  });
  return stateGrid = g;
}

const rad = Math.PI / 180, R = 6371, P1 = 29.5 * rad, P2 = 45.5 * rad, P0 = 37.5 * rad, L0 = -96 * rad;
const N = (Math.sin(P1) + Math.sin(P2)) / 2, C = Math.cos(P1) ** 2 + 2 * N * Math.sin(P1), R0 = R * Math.sqrt(C - 2 * N * Math.sin(P0)) / N;
/** A place's tile, as decimals: Albers equal-area, the way usTiles.ts was made. */
export function tileOf(lon: number, lat: number): [number, number] {
  const r = R * Math.sqrt(C - 2 * N * Math.sin(lat * rad)) / N, a = N * (lon * rad - L0);
  return [(r * Math.sin(a) - GRID.x0) / GRID.km, (-(R0 - r * Math.cos(a)) - GRID.y0) / GRID.km];
}

/** Fixed noise per tile, so fronts look grown rather than ruled. */
export const rough = (i: number) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

/** Slow and fast country, in patches about 14 tiles wide: what makes a front bend and reach. */
const patch = (x: number, y: number, seed: number) => {
  const fx = x / 14, fy = y / 14, ix = Math.floor(fx), iy = Math.floor(fy), a = fx - ix, b = fy - iy, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  const at = (i: number, j: number) => rough((iy + j) * 911 + ix + i + seed * 104729);
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
};

class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const { k, v } = this; let i = k.length; k.push(key); v.push(val);
    while (i) { const p = i - 1 >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const { k, v } = this, top: [number, number] = [k[0], v[0]], key = k.pop()!, val = v.pop()!, n = k.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; }
    return top;
  }
}

export type Rules = { zoom: number; border: number };
export const PROPOSED: Rules = { zoom: 1.9, border: 1 };
export type Season = {
  /** In order: tile, and who took it (1-based). */
  cell: Uint32Array; owner: Uint8Array;
  /** Per week: where its growth ends and where its border fight ends, as positions in `cell`. */
  grown: number[]; fought: number[];
  winner: number[]; taken: number[]; counts: number[][];
};
const SAFE = 2.6;

/** `hours[school][week]`, `campuses` as [lon, lat]. Works for any number of schools. */
export function simulate(hours: number[][], campuses: [number, number][], rules: Rules = PROPOSED): Season {
  const map = land(), S = hours.length, weeks = hours[0].length;
  const own = new Uint8Array(CELLS), cells: number[] = [], owners: number[] = [];
  const out: Season = { cell: new Uint32Array(), owner: new Uint8Array(), grown: [], fought: [], winner: [], taken: [], counts: [] };
  const front = campuses.map(() => new Heap()), best = campuses.map(() => new Float64Array(CELLS).fill(Infinity));
  const size = campuses.map(() => 0), home = campuses.map(c => tileOf(...c));
  const safe = (i: number, s: number) => Math.hypot(i % W + .5 - home[s][0], Math.floor(i / W) + .5 - home[s][1]) < SAFE;
  const around = (i: number, f: (j: number) => void) => { const x = i % W; if (x) f(i - 1); if (x < W - 1) f(i + 1); if (i >= W) f(i - W); if (i < CELLS - W) f(i + W); };
  // Water can be crossed, slowly, but is never held.
  const toll = campuses.map(() => new Float64Array(CELLS));
  const step = (s: number, j: number, cost: number, far: number) => {
    const c = cost + far * (toll[s][j] ||= map[j] ? .3 + rough(j + s * 7919) * .5 + patch(j % W, Math.floor(j / W), s) ** 2 * 2.2 : 3.2);
    if (c < best[s][j]) { best[s][j] = c; front[s].push(c, j); }
  };
  const reach = (s: number, i: number, cost: number) => {
    around(i, j => step(s, j, cost, 1));
    const x = i % W, y = Math.floor(i / W);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) step(s, i + dx + dy * W, cost, 1.414);
  };
  const take = (s: number, i: number) => {
    if (own[i]) size[own[i] - 1]--;
    own[i] = s + 1; size[s]++; cells.push(i); owners.push(s + 1);
  };
  /** The nearest open tile, or false when boxed in. */
  const grow = (s: number) => {
    while (front[s].size) {
      const [c, i] = front[s].pop();
      if (c > best[s][i] || (own[i] && own[i] !== s + 1)) continue;
      if (map[i] && !own[i]) { take(s, i); reach(s, i, c); return true; }
      if (!map[i]) reach(s, i, c);
    }
    return false;
  };
  /** Up to n tiles across the border, from schools `from` allows, keeping the line solid. */
  const push = (s: number, n: number, from: (r: number) => boolean) => {
    let done = 0;
    for (let round = 0; done < n && round < 60; round++) {
      const line: [number, number][] = [];
      for (let i = 0; i < CELLS; i++) {
        const r = own[i];
        if (!r || r === s + 1 || !from(r - 1) || safe(i, r - 1)) continue;
        let mine = 0; around(i, j => { if (own[j] === s + 1) mine++; });
        if (mine) line.push([mine + rough(i + round * 31) * 1.6, i]);
      }
      if (!line.length) break;
      line.sort((a, b) => b[0] - a[0]);
      for (const [, i] of line.slice(0, Math.max(1, Math.min(n - done, Math.ceil(line.length * .7))))) {
        if (!from(own[i] - 1)) continue;
        take(s, i); done++; best[s][i] = Math.min(best[s][i], Math.hypot(i % W - home[s][0], Math.floor(i / W) - home[s][1])); reach(s, i, best[s][i]);
      }
    }
    return done;
  };

  home.forEach(([x, y], s) => { const i = Math.floor(y) * W + Math.floor(x); best[s][i] = 0; if (!own[i]) { take(s, i); reach(s, i, 0); } });
  const totals = hours.map(() => 0), end = hours.reduce((n, h) => n + h.reduce((a, b) => a + b, 0), 0);
  for (let w = 0; w < weeks; w++) {
    hours.forEach((h, s) => { totals[s] += h[w]; });
    const sum = totals.reduce((a, b) => a + b, 0), held = GRID.land * Math.min(1, sum / end) ** rules.zoom;
    const goal = totals.map(t => Math.max(1, Math.round(held * t / sum)));
    const need = goal.map((g, s) => Math.max(0, g - size[s])), most = Math.max(1, ...need), stuck = need.map(() => false);
    for (let k = 0; k < most; k++) for (let s = 0; s < S; s++)
      if (!stuck[s] && size[s] < goal[s] && Math.floor((k + 1) * need[s] / most) > Math.floor(k * need[s] / most) && !grow(s)) stuck[s] = true;
    stuck.forEach((x, s) => { if (x) push(s, goal[s] - size[s], r => size[r] > goal[r]); });
    out.grown.push(cells.length);
    const week = hours.map(h => h[w]), win = week.indexOf(Math.max(...week)), next = Math.max(...week.filter((_, s) => s !== win));
    let edge = 0;
    for (let i = 0; i < CELLS; i++) if (own[i] && own[i] !== win + 1) { let hit = false; around(i, j => { if (own[j] === win + 1) hit = true; }); if (hit) edge++; }
    const margin = (week[win] - next) / Math.max(1, week[win]);
    out.taken.push(margin > 0 && rules.border ? push(win, Math.round(edge * Math.min(4, .5 + margin * 14) * rules.border), () => true) : 0);
    out.winner.push(margin > 0 ? win : -1);
    out.fought.push(cells.length); out.counts.push([...size]);
  }
  out.cell = Uint32Array.from(cells); out.owner = Uint8Array.from(owners);
  return out;
}

/** How many of the season's moves have happened at `t` weeks: growth takes most of a week, the fight its end. */
export function movesAt(sim: Season, t: number): number {
  const w = Math.floor(t);
  if (t <= 0) return Math.min(sim.counts[0].length, sim.cell.length);
  if (w >= sim.grown.length) return sim.cell.length;
  const from = w ? sim.fought[w - 1] : sim.counts[0].length, f = t - w;
  return Math.round(f < .72 ? from + (sim.grown[w] - from) * f / .72 : sim.grown[w] + (sim.fought[w] - sim.grown[w]) * (f - .72) / .28);
}
export function ownersAt(sim: Season, t: number): Uint8Array {
  const own = new Uint8Array(CELLS), n = movesAt(sim, t);
  for (let i = 0; i < n; i++) own[sim.cell[i]] = sim.owner[i];
  return own;
}
