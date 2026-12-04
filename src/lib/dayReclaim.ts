import { clockOf, rangeOf, spanMinutes } from './clockRange';
import { reorderSeries } from './series';
import type { CourseItem } from './courseItems';

/**
 * Within-day reclaim (exam prep v2). No model.
 *
 * A study block that ended at least GRACE_MIN minutes ago, and that was
 * never started (no Focus, no check), is missed. Missed work moves into the
 * gaps still left today, by priority; later study stays put unless a missed
 * block fits nowhere else.
 * Calendar events and anything already started stay where they are.
 * Nothing lands after `windowEnd` (study hours). Pass `null` when study
 * hours are off or the student opted into personal time.
 *
 * A block still in Focus past its end holds the day: nothing moves until
 * `finishOverrun` runs at check-off.
 */

export type DayBlock = {
  id: string;
  title: string;
  /** "HH:mm–HH:mm", or "" when it has no time. */
  time: string;
  minutes: number;
  /** 1 low … 5 high. Missing counts as 3. */
  priority?: number;
  /** Class or calendar event. Never moved. */
  fixed?: boolean;
  /** Pinned: it gives its spot to nothing else. Missed itself, it moves. */
  pinned?: boolean;
  /** Focus was pressed or minutes were logged. */
  started?: boolean;
  done?: boolean;
  /** Focus is still running. */
  running?: boolean;
  /** Its course and reading-list sections: what it has to come after. */
  subjectId?: string;
  covers?: string[];
};

export type ReclaimMove = { id: string; from: string; to: string };

export type ReclaimResult = {
  blocks: DayBlock[];
  moved: ReclaimMove[];
  /** Missed work that did not fit before the study-hours end. */
  unplaced: string[];
  /** Blocks that traded times to keep a series in order. */
  traded?: string[];
  /** Focus is still running past the planned end. The day waits. */
  held: boolean;
};

const MIN_GAP = 15;
/**
 * Minutes after a block ends before it counts as missed. Students often
 * study without Focus and check the block off a little later; moving it the
 * minute it ended took it away before they could (owner's choice,
 * 2026-11-10: wait 15 minutes, then move it however long ago it ended).
 */
export const GRACE_MIN = 15;

const pri = (b: DayBlock) => b.priority ?? 3;
const startOf = (b: DayBlock) => (b.time ? rangeOf(b.time)[0] : 24 * 60);
/** Highest priority first; ties keep the order the student planned them in
 *  (they were sorted by title, which reshuffled the rest of the day). */
const byPriority = (a: DayBlock, b: DayBlock) => pri(b) - pri(a) || startOf(a) - startOf(b) || a.id.localeCompare(b.id);
const lenOf = (b: DayBlock) => b.minutes || (b.time ? spanMinutes(...b.time.split('–') as [string, string]) : 45);

function movable(b: DayBlock) {
  return !b.fixed && !b.done && !b.started && !b.running && !!b.time;
}

/** Free [from, to) gaps inside [start, limit), around occupied ranges. */
function gapsBetween(occupied: [number, number][], start: number, limit: number): [number, number][] {
  const occ = occupied
    .filter(([a, z]) => z > start && a < limit)
    .map(([a, z]) => [Math.max(a, start), Math.min(z, limit)] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let cursor = start;
  for (const [a, z] of occ) {
    if (a - cursor >= MIN_GAP) gaps.push([cursor, a]);
    cursor = Math.max(cursor, z);
  }
  if (limit - cursor >= MIN_GAP) gaps.push([cursor, limit]);
  return gaps;
}

const snap = (m: number) => Math.ceil(m / 5) * 5;

/**
 * Place `pool` (already in priority order) into gaps. Returns the new time
 * per id that landed, and ids that did not fit.
 */
function pack(pool: DayBlock[], gaps: [number, number][]): { times: Map<string, string>; unplaced: string[] } {
  const times = new Map<string, string>();
  const unplaced: string[] = [];
  const left = gaps.map(g => [...g] as [number, number]);
  for (const b of pool) {
    const len = lenOf(b);
    // Starts land on the next 5 minutes: a class ending at 12:59 put the
    // moved block at 12:59–1:59 and left a 1-minute gap before 2:00.
    const at = left.findIndex(([a, z]) => z - snap(a) >= len);
    if (at < 0) { unplaced.push(b.id); continue; }
    const [a, z] = left[at];
    const start = snap(a);
    times.set(b.id, `${clockOf(start)}–${clockOf(start + len)}`);
    const restStart = start + len;
    left.splice(at, 1, ...(z - restStart >= MIN_GAP ? [[restStart, z] as [number, number]] : []));
  }
  return { times, unplaced };
}

function applyTimes(blocks: DayBlock[], times: Map<string, string>, clear: Set<string>): { blocks: DayBlock[]; moved: ReclaimMove[] } {
  const moved: ReclaimMove[] = [];
  const next = blocks.map(b => {
    if (clear.has(b.id) && b.time) {
      moved.push({ id: b.id, from: b.time, to: '' });
      return { ...b, time: '' };
    }
    const to = times.get(b.id);
    if (!to || to === b.time) return b;
    moved.push({ id: b.id, from: b.time, to });
    const [a, z] = to.split('–');
    return { ...b, time: to, minutes: spanMinutes(a, z) };
  });
  return { blocks: next, moved };
}

/**
 * Repack today from `nowMin` when something was missed.
 * `windowEnd` is minutes from midnight, or null for no cap.
 */
export function reclaimDay(blocks: DayBlock[], nowMin: number, windowEnd: number | null, items: CourseItem[] = []): ReclaimResult {
  const running = blocks.find(b => b.running && !b.done && b.time);
  if (running) {
    const [, end] = rangeOf(running.time);
    if (end <= nowMin) return { blocks, moved: [], unplaced: [], held: true };
  }

  const missed = blocks.filter(b => movable(b) && rangeOf(b.time)[1] + GRACE_MIN <= nowMin);
  if (!missed.length) return { blocks, moved: [], unplaced: [], held: false };

  const limit = windowEnd == null ? 24 * 60 : Math.min(24 * 60, windowEnd);
  const placeAround = (pool: DayBlock[]) => {
    const ids = new Set(pool.map(b => b.id));
    const occupied = blocks.filter(b => !ids.has(b.id) && b.time).map(b => rangeOf(b.time));
    return pack(pool, gapsBetween(occupied, nowMin, limit));
  };
  // Only the missed blocks move, into the free time left today; what the
  // student planned later stays where it is (2026-11-10: an untouched 8 PM
  // block was pulled to 2:59 PM). Only when a missed block fits nowhere does
  // later never-started study make room, by priority.
  let { times, unplaced } = placeAround([...missed].sort(byPriority));
  if (unplaced.length) {
    const later = blocks.filter(b => movable(b) && !b.pinned && rangeOf(b.time)[0] >= nowMin);
    const second = placeAround([...missed, ...later].sort(byPriority));
    // Later study makes room only when every one of them still has a place.
    if (!second.unplaced.some(id => later.some(l => l.id === id))) ({ times, unplaced } = second);
  }
  // What fits nowhere keeps its time (2026-11-21): it used to come off the
  // clock to "wait for catch-up" and showed as Any time / Unscheduled, which
  // read as lost. It stays where it was, missed; Catch-Up offers it tomorrow.
  const applied = keepOrder(applyTimes(blocks, times, new Set()), nowMin, limit, items);
  return { ...applied, unplaced, held: false };
}

/**
 * Work that has to come first stays first (2026-11-21, reworked 2026-11-22):
 * when a missed chapter 5 lands after chapter 6, the two trade slots, so no
 * time changes and nothing is pushed later (series.ts). Only blocks that
 * haven't started and are still ahead trade.
 */
function keepOrder(r: { blocks: DayBlock[]; moved: ReclaimMove[] }, nowMin: number, _limit: number, items: CourseItem[]): { blocks: DayBlock[]; moved: ReclaimMove[]; traded?: string[] } {
  if (!r.moved.some(m => m.to)) return r;
  const swaps = reorderSeries(r.blocks.filter(b => b.time).map(b => ({ id: b.id, title: b.title, subjectId: b.subjectId, covers: b.covers, start: rangeOf(b.time)[0], end: rangeOf(b.time)[1], movable: movable(b) && !b.pinned && rangeOf(b.time)[0] >= nowMin })), items);
  if (!swaps.length) return r;
  const moved = [...r.moved];
  const blocks = r.blocks.map(b => {
    const s = swaps.find(x => x.id === b.id);
    if (!s) return b;
    const to = `${clockOf(s.to[0])}–${clockOf(s.to[1])}`;
    const at = moved.findIndex(m => m.id === b.id);
    if (at >= 0) moved[at] = { ...moved[at], to }; else moved.push({ id: b.id, from: b.time, to });
    return { ...b, time: to };
  });
  return { blocks, moved, traded: swaps.map(x => String(x.id)) };
}

/**
 * The student checked off a block that ran long. Its end becomes `endedAtMin`,
 * then never-started study that overlaps that end is packed into the rest
 * of the day. Finishing early does not move anything else.
 */
export function finishOverrun(blocks: DayBlock[], id: string, endedAtMin: number, windowEnd: number | null): ReclaimResult {
  const block = blocks.find(b => b.id === id);
  if (!block?.time) return { blocks, moved: [], unplaced: [], held: false };
  const [start, plannedEnd] = rangeOf(block.time);
  if (endedAtMin <= plannedEnd) {
    const done = blocks.map(b => b.id === id ? { ...b, done: true, running: false, started: true } : b);
    return { blocks: done, moved: [], unplaced: [], held: false };
  }
  const end = Math.min(endedAtMin, 24 * 60);
  const time = `${clockOf(start)}–${clockOf(end)}`;
  const closed = blocks.map(b => b.id === id
    ? { ...b, time, minutes: spanMinutes(clockOf(start), clockOf(end)), done: true, running: false, started: true }
    : b);
  const pool = closed.filter(b => movable(b) && rangeOf(b.time)[0] < end).sort(byPriority);
  if (!pool.length) {
    const moved = time === block.time ? [] : [{ id, from: block.time, to: time }];
    return { blocks: closed, moved, unplaced: [], held: false };
  }
  const poolIds = new Set(pool.map(b => b.id));
  const occupied = closed.filter(b => !poolIds.has(b.id) && b.time).map(b => rangeOf(b.time));
  const limit = windowEnd == null ? 24 * 60 : Math.min(24 * 60, windowEnd);
  const { times, unplaced } = pack(pool, gapsBetween(occupied, end, limit));
  // What fits nowhere keeps its time (missed; Catch-Up offers it), as for the
  // within-day reclaim since 2026-11-21. It used to come off the clock.
  const applied = applyTimes(closed, times, new Set<string>());
  if (time !== block.time) applied.moved.unshift({ id, from: block.time, to: time });
  return { ...applied, unplaced, held: false };
}
