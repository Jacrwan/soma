/**
 * What was missed, or ran out unfinished, goes next by priority (2026-12-03):
 * in the first time today that isn't held by something at least as urgent.
 * Less urgent study in the way moves. Before this, missed work only went into
 * gaps. Kept free of runtime imports so tests load it on its own.
 */
export type Held = { id: string; start: number; end: number; /** Lower is more urgent. */ rank: number; /** Ahead, not started: it can move. */ movable: boolean; /** Study: a break goes between it and the next. */ study: boolean };

const snap = (m: number) => Math.ceil(m / 5) * 5;
/** The first `len` free minutes from `now` to `limit` around `held`. */
export function firstFree(held: Held[], len: number, now: number, limit: number, brk: number): number | null {
  const busy = held.map(h => h.study ? [h.start - brk, h.end + brk] : [h.start, h.end]).filter(([a, z]) => z > now && a < limit).sort((a, b) => a[0] - b[0]);
  let t = snap(now);
  for (const [a, z] of busy) {
    if (a - t >= len) break;
    t = Math.max(t, snap(z));
  }
  return t + len <= limit ? t : null;
}

/** Where it goes and what has to move for it, or null when an open gap is just as soon. `blocked`: moves that weren't possible. */
export function goesNext(held: Held[], m: { len: number; rank: number }, now: number, limit: number, brk: number, blocked: Set<string> = new Set()): { start: number; move: string[] } | null {
  const less = (h: Held) => h.movable && !blocked.has(h.id) && h.rank > m.rank;
  const open = firstFree(held, m.len, now, limit, brk);
  const start = firstFree(held.filter(h => !less(h)), m.len, now, limit, brk);
  if (start === null || (open !== null && open <= start)) return null;
  const move = held.filter(h => less(h) && h.start < start + m.len && h.end > start).sort((a, b) => a.rank - b.rank || a.start - b.start).map(h => h.id);
  return move.length ? { start, move } : null;
}
