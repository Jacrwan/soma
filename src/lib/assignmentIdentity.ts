/**
 * Which Soma task is linked to which Canvas assignment (Stage 4E H2).
 *
 * Canvas assignment ids are only unique within one Canvas site: two schools'
 * sites can both have assignment 123. The identity is the site (host) and the
 * id; the Canvas student on that site is fixed per connected site
 * (canvasDeepSync.sameCanvasStudent keeps another student's data out).
 *
 * Legacy rows have no site (saved before canvas_host, or when the site was
 * ambiguous). They are never given one by guessing: a task without a site
 * still counts as linked to an assignment with its id, so Soma never adopts a
 * second copy of work the student already has; an assignment from a feed
 * that names no site matches by id the same way.
 */
export type AssignmentRef = { id: number; host?: string | null };
export type LinkedTask = { assignmentId?: number | null; canvasHost?: string | null };

const lower = (h?: string | null) => (typeof h === 'string' && h ? h.toLowerCase() : null);

/** The task is for this assignment: same id, and the same site whenever both know theirs. */
export function linksTo(t: LinkedTask, a: AssignmentRef): boolean {
  if (t.assignmentId == null || t.assignmentId !== a.id) return false;
  const th = lower(t.canvasHost), ah = lower(a.host);
  return !th || !ah || th === ah;
}

/** A stable string key for an assignment: `host|id`, or `|id` when the site isn't known. */
export const assignmentRefKey = (a: AssignmentRef) => `${lower(a.host) ?? ''}|${a.id}`;
