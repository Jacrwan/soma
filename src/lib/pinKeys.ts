/**
 * Pin and day-hold keys (pure: no storage), shared by the app's pin list
 * (pinnedBlocks.ts, user_marks) and the extension's planner, which reads the
 * same keys from user_marks (Stage 4E D2). Dates and times are the student's
 * local wall clock: date "YYYY-MM-DD", start "HH:MM".
 */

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
