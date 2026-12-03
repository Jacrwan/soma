import type { SnapshotChange } from './canvasDeepSync';
import { formatDateTime } from './timeFormat';

/** A change on Canvas, Gradescope or WebAssign in words: Deadlines' What changed and the Daily brief. */

export const CHANGE_LABELS: Record<SnapshotChange['type'], string> = {
  new: 'New', due_moved: 'Due date moved', graded: 'Graded', announcement: 'Announcement',
};

/** "Thu, Oct 29, 2:00 PM": a moved due date often keeps its time, so the day has to show. */
const at = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${formatDateTime(d)}`;
};

export function changeDetail(c: SnapshotChange): string {
  if (c.type === 'due_moved') return `now ${at(c.to)}${c.from ? `, was ${at(c.from)}` : ''}`;
  if (c.type === 'new') return c.to ? `due ${at(c.to)}` : 'no due date';
  if (c.type === 'graded') return c.score != null && c.maxScore ? `${c.score} / ${c.maxScore}` : 'grade posted';
  return '';
}
