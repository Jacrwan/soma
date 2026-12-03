import type { MoveEntry } from './moveLog';

/**
 * Which "needs you" entries still need the student (2026-12-02: the dashboard
 * said "51 blocks need you"). The scheduler runs on every load and every
 * change, and each run logged the same stuck block again. A block counts once,
 * and only while it's still stuck: not once it moved, was dismissed, was
 * checked off or deleted, or its day is over. Kept free of runtime imports.
 */

/** The block an entry is about. */
export const blockKey = (e: Pick<MoveEntry, 'sessionId' | 'todoId' | 'title'>) => e.sessionId ?? e.todoId ?? e.title.trim().toLowerCase();
const startOf = (e: Pick<MoveEntry, 'from'>) => e.from ? +new Date(e.from.start) : 0;

/** Already logged for the block where it sits now, whether or not the student dismissed it. */
export const alreadyLogged = (log: MoveEntry[], e: Omit<MoveEntry, 'id' | 'at'>) => {
  const last = log.find(x => blockKey(x) === blockKey(e));   // newest first
  return !!last && last.status !== 'moved' && last.to == null && startOf(last) === startOf(e);
};

/** `open`: ids of tasks not done, or undefined when tasks aren't loaded. */
export function stillNeeds(moves: MoveEntry[], now = new Date(), open?: Set<string>): MoveEntry[] {
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const seen = new Set<string>(), out: MoveEntry[] = [];
  for (const e of [...moves].sort((a, b) => b.at.localeCompare(a.at))) {
    const key = blockKey(e);
    if (seen.has(key)) continue;
    seen.add(key);   // what happened to the block last is what counts
    if (e.status !== 'needs-you') continue;
    if (e.from && new Date(e.from.end) < midnight) continue;
    if (open && e.todoId && !open.has(e.todoId)) continue;
    out.push(e);
  }
  return out;
}
