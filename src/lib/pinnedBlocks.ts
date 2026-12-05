/**
 * Blocks whose time the student chose: a time they told Soma ("from 3 to 4"),
 * or one they set by hand in Edit plan. Soma moves the student's other blocks
 * to make room for new work ("move stuff around unless I've said a specific
 * time"); these it leaves where they are. Remembered per task, date and start,
 * so a block that moves somewhere the student didn't choose is no longer
 * pinned. Kept in this browser and, since 2026-11-30, on the account
 * (user_marks, via userMarks.ts) so another device leaves it alone too.
 */
const KEY = 'soma_pinned_blocks';

type Stored = { userId: string; keys: string[] };

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** A task's block on a date at a start time ("14:30"). */
export const pinKey = (todoId: string, date: string, start: string) => `${todoId}@${date}T${start}`;
/**
 * A task's block kept on a date the student named ("move it to tomorrow"),
 * with no time (owner, 2026-12-05): it may move within that day, never off it.
 * Stored with the pins (same list and account rows), told apart by having no time.
 */
export const dayKey = (todoId: string, date: string) => `${todoId}@${date}`;
/** Pinned at that time, or kept to that day: either way, movers that change its day leave it. */
export const heldOn = (keys: Set<string>, todoId: string, date: string, start: string) => keys.has(pinKey(todoId, date, start)) || keys.has(dayKey(todoId, date));

function read(userId: string): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
    if (!stored || stored.userId !== userId || !Array.isArray(stored.keys)) return [];
    // Past days drop out.
    return stored.keys.filter(k => typeof k === 'string' && k.slice(k.lastIndexOf('@') + 1, k.lastIndexOf('@') + 11) >= today());
  } catch { return []; }
}

export function pinnedKeys(userId: string, sessions?: { todoId: string; startTime?: string; pinned?: boolean }[]): Set<string> {
  const keys = new Set(read(userId));
  // Sittings pinned on the account count too, so every mover reads one set
  // of pins (2026-11-30: the reclaim and Catch-Up only read this browser's,
  // and moved blocks pinned on another device).
  for (const s of sessions ?? []) if (s.pinned && s.startTime) {
    const d = new Date(s.startTime);
    keys.add(pinKey(s.todoId, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`));
  }
  return keys;
}

export function pinBlock(userId: string, key: string) {
  const keys = new Set(read(userId));
  keys.add(key);
  try { localStorage.setItem(KEY, JSON.stringify({ userId, keys: [...keys] })); } catch { /* not remembered on this device */ }
  // Saved to the account too (userMarks.ts, 2026-11-30), so another device keeps it.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MARK_CHANGED, { detail: { userId, kind: 'pin', add: [key], remove: [] } }));
}
/** The student took the pin off: here and on the account. */
export function unpinBlock(userId: string, key: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ userId, keys: [...read(userId)].filter(k => k !== key) })); } catch { /* the account still hears */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MARK_CHANGED, { detail: { userId, kind: 'pin', add: [], remove: [key] } }));
}
export const MARK_CHANGED = 'soma_mark_changed';
/** Pins read from the account, added to this browser's (userMarks.pullMarks). */
export function mergePinned(userId: string, add: string[]) {
  if (!add.length) return;
  const keys = new Set([...read(userId), ...add]);
  try { localStorage.setItem(KEY, JSON.stringify({ userId, keys: [...keys] })); } catch { /* this device only */ }
}
