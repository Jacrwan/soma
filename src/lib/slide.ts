/**
 * Missed work goes back by priority, as one queue (owner, 2026-12-03): it
 * takes the earliest time not held by something at least as urgent, and what
 * it takes time from slides down the same way, never earlier than it was and
 * never past its own due date. Miss 1, 2, 3 and have 4, 5, 6 the next day
 * (high, medium, low each) and the day reads 1, 4, 2, 5, 3, 6. Nothing moves
 * that doesn't have to. No imports: tests load it alone.
 */
export type SlideBlock = {
  id: string; start: number; end: number;
  /** Lower is more urgent. */
  rank: number;
  /** Ahead and not started: it may slide. */
  movable: boolean;
  /** Study: a break goes between it and the next. */
  study: boolean;
  /** Has to end by then. */
  due?: number;
};
export type SlideWork = { id: string; len: number; rank: number; due?: number; /** Not before. */ from?: number; /** Movable blocks it may not push. */ keep?: (id: string) => boolean };
export type SlideRules = { now: number; brk: number; /** Open hours, in absolute minutes, in order. */ windows: [number, number][]; /** Most study minutes in a day; 0 is no limit. */ most?: number; /** Days it can't go on (a few missed things there already). */ full?: (day: number) => boolean };
export type Slid = { start: number; end: number; moves: { id: string; start: number; end: number }[] };

const DAY = 1440, TRIES = 4000;
const ceil5 = (m: number) => Math.ceil(m / 5) * 5;

export function slideIn(board: SlideBlock[], work: SlideWork, rules: SlideRules): Slid | null {
  let budget = TRIES;
  const studyOn = (b: SlideBlock[], day: number) => b.filter(x => x.study && Math.floor(x.start / DAY) === day).reduce((n, x) => n + x.end - x.start, 0);
  type Out = { board: SlideBlock[]; at: Map<string, [number, number]> };
  const put = (b: SlideBlock[], w: SlideWork, root: boolean, depth: number): Out | null => {
    if (depth > 14) return null;
    const least = Math.max(rules.now, w.from ?? 0);
    const starts = new Set<number>();
    for (const [a, z] of rules.windows) {
      if (z <= least) continue;
      starts.add(ceil5(Math.max(a, least)));
      for (const x of b) if (x.end > a && x.start < z) starts.add(ceil5(Math.max(least, a, x.end + (x.study ? rules.brk : 0))));
    }
    for (const start of [...starts].sort((p, q) => p - q)) {
      if (--budget < 0) return null;
      const end = start + w.len, day = Math.floor(start / DAY);
      if (w.due !== undefined && end > w.due) return null;
      if (!rules.windows.some(([a, z]) => start >= a && end <= z)) continue;
      if (root && rules.full?.(day)) continue;
      const hit = b.filter(x => start < x.end + (x.study ? rules.brk : 0) && end + (x.study ? rules.brk : 0) > x.start);
      if (hit.some(x => !x.movable || x.rank <= w.rank || w.keep?.(x.id))) continue;
      const rest = b.filter(x => !hit.includes(x));
      if (rules.most && studyOn(rest, day) + w.len > rules.most) continue;
      let out: Out | null = { board: [...rest, { id: w.id, start, end, rank: w.rank, movable: false, study: true, due: w.due }], at: new Map([[w.id, [start, end] as [number, number]]]) };
      for (const x of [...hit].sort((p, q) => p.rank - q.rank || p.start - q.start)) {
        const next: Out | null = put(out.board, { id: x.id, len: x.end - x.start, rank: x.rank, due: x.due, from: x.start }, false, depth + 1);
        if (!next) { out = null; break; }
        out = { board: next.board, at: new Map([...out.at, ...next.at]) };
      }
      if (out) return out;
    }
    return null;
  };
  const out = put(board, work, true, 0);
  if (!out) return null;
  const [start, end] = out.at.get(work.id)!;
  return { start, end, moves: [...out.at].filter(([id]) => id !== work.id).map(([id, [s, e]]) => ({ id, start: s, end: e })) };
}
