/** Things on at once, side by side (2026-12-03). Kept free of runtime imports so tests load it on its own. */
export type Span = { id: string | number; start: number; end: number };

/** Lanes, each in order: earliest first, the longer first when they start together; each goes in the first lane that's free. */
export function lanesOf<T extends Span>(items: T[]): T[][] {
  const lanes: T[][] = [];
  for (const x of [...items].sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start))) {
    const free = lanes.find(l => l[l.length - 1].end <= x.start);
    if (free) free.push(x); else lanes.push([x]);
  }
  return lanes;
}

/** Minutes during which two or more are on. */
export function overlapMinutes(items: Span[]): number {
  const edges = items.flatMap(x => [[x.start, 1], [x.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let on = 0, from = 0, total = 0;
  for (const [t, d] of edges) {
    if (on >= 2) total += t - from;
    on += d; from = t;
  }
  return total;
}
