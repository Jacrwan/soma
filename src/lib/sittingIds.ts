/**
 * Deterministic ids for sittings a planner adds (Stage 4C, shared in 4E).
 * Two clients planning from the same rows name the same new sitting the same
 * way, so an insert with ignore-duplicates keeps one row, not two. Pure (Web
 * Crypto only), so the extension bundles it unchanged.
 */
export async function sittingIdFor(userId: string, taskId: string, basis: string, start: string, end: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${userId}|${taskId}|${basis}|${start}|${end}`)));
  const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type BasisRow = { id: string; todoId: string; startTime?: string | null; endTime?: string | null; doneAt?: string | null };
const iso = (s?: string | null) => s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`).toISOString() : '';
/** The rows a task's plan was made from: ids, times and check-offs, in order. */
export const basisOfRows = (rows: BasisRow[], taskId: string) => rows.filter(s => s.todoId === taskId)
  .map(s => `${s.id}@${iso(s.startTime)}-${iso(s.endTime)}${s.doneAt ? ':d' : ''}`).sort().join(',');
