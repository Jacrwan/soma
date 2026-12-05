/**
 * Placement rules every mover follows (2026-11-30, "Workflow B" in
 * docs/CHANGES.md). Kept free of runtime imports so tests load it on its own.
 *
 * A block may go to a slot only when:
 * - it ends by its deadline (the real moment, time included, not just the day);
 * - it is at least the student's smallest piece (Settings), unless the student
 *   stated that length themselves;
 * - it isn't a pinned block (one whose time the student set), unless an event
 *   now covers it.
 * A move that breaks one of these is not saved: the block stays where it is
 * and the student is told ("needs you"), never moved or shortened silently.
 *
 * Times are absolute minutes from day 0's midnight (day * 1440 + minute).
 */

/** The smallest piece in minutes (Settings → chunks.min), as aiPlanning.chunkSizes. */
export const minPieceOf = (settings: { chunks?: { min: number } }) =>
  Math.min(240, Math.max(15, Math.round(settings.chunks?.min ?? 30)));

/** "2026-11-20" is that day's 11:59 PM; "2026-11-20T16:00" is itself. */
const momentOf = (due: string) => due.length <= 10 ? new Date(`${due}T23:59:00`) : new Date(due);

/** A deadline as absolute minutes from `origin`'s midnight, or Infinity for none. */
export function dueAbsOf(due: string | undefined | null, origin: Date): number {
  if (!due) return Infinity;
  const at = momentOf(due);
  if (Number.isNaN(+at)) return Infinity;
  const base = new Date(origin); base.setHours(0, 0, 0, 0);
  return Math.round((+at - +base) / 60000);
}

export type MoveCheck = {
  /** The new slot. */
  start: number; end: number;
  /** Deadline (absolute minutes); Infinity for none. */
  dueAbs?: number;
  /** Smallest piece; 0 skips the check (a length the student stated). */
  minPiece?: number;
  /** Its length before the move: a move never shortens it on its own. */
  wasMinutes?: number;
  /** The student set its time. */
  pinned?: boolean;
  /** An event now covers it, so even a pinned block must move. */
  covered?: boolean;
};

/** Why a move breaks the rules, in plain words, or null when it's fine. */
export function checkMove(m: MoveCheck): string | null {
  const len = m.end - m.start;
  if (m.pinned && !m.covered) return 'you set its time yourself';
  if (m.dueAbs !== undefined && m.dueAbs !== Infinity && m.end > m.dueAbs) return 'it would end after it’s due';
  // A block already shorter than the smallest piece may keep its length.
  if (m.minPiece && len < m.minPiece && (m.wasMinutes === undefined || len < m.wasMinutes)) return `it would be shorter than ${m.minPiece} min`;
  if (m.wasMinutes !== undefined && len < m.wasMinutes) return `it would lose ${m.wasMinutes - len} min`;
  return null;
}

/**
 * checkMove for the movers that run on their own (the reschedule queue,
 * 2026-11-30): a deadline already behind `now` is left out, since moving
 * overdue work later can't make it any more late, and refusing it would leave
 * missed work stuck in the past.
 */
export function checkMoveAt(m: MoveCheck, now: number): string | null {
  return checkMove(m.dueAbs !== undefined && m.dueAbs <= now ? { ...m, dueAbs: undefined } : m);
}

/**
 * "Before the physics discussion", "by lecture": the event a student said
 * the work has to be done before, as the words that name it. The model is
 * asked to send `before:<event id>` for this, and sometimes doesn't; these
 * words let the app find it anyway (2026-11-30: HW10 "before the Physics 5A
 * discussion" went to 7–9 PM, after it).
 */
export function beforeNames(text: string): string[] {
  const out: string[] = [];
  const re = /\b(?:before|by|ahead of|prior to)\s+(?:the\s+|my\s+|our\s+|this\s+|today'?s\s+|tomorrow'?s\s+)?([a-z0-9][a-z0-9 .&'-]{2,48}?)(?=\s*(?:[,.;!?)]|\band\b|\bso\b|\bbut\b|\bthen\b|\bwhich\b|\btoday\b|\btomorrow\b|\btonight\b|$))/gi;
  for (const m of text.matchAll(re)) {
    const name = m[1].trim();
    // A clock time or a day isn't an event ("before 4", "by Tuesday").
    if (/^\d{1,2}(:\d{2})?\s*(am|pm)?$/i.test(name) || /^(noon|midnight|mon|tue|wed|thu|fri|sat|sun)/i.test(name) || /^(it'?s|then|now|tonight|tomorrow|today|due|end)\b/i.test(name)) continue;
    out.push(name);
  }
  return out;
}

const PLAIN = new Set(['the', 'and', 'for', 'with', 'from', 'my', 'due', 'part', 'set', 'work', 'study', 'review', 'reading', 'homework', 'lecture', 'notes']);
/**
 * Whether a message names this block by its kind, plural or not ("move the
 * two readings back", "the reviews"): words mentionsBlock leaves out because
 * many blocks share them. Enough when the student asks to move that kind of
 * work, so a pinned reading still moves (2026-12-05).
 */
export function namesKind(text: string, title: string): boolean {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const kinds = (title.toLowerCase().match(/[a-z]+/g) ?? []).filter(w => ['reading', 'review', 'homework', 'lecture', 'notes', 'study'].includes(w));
  return kinds.some(w => t.includes(` ${w} `) || t.includes(` ${w}s `) || (w === 'notes' && t.includes(' note ')));
}
/** Whether a message is about this block: by a word of its name that says something, its number, or its time. */
export function mentionsBlock(text: string, title: string, time: string): boolean {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9:.]+/g, ' ')} `;
  const words = title.toLowerCase().match(/[a-z0-9.]+/g) ?? [];
  if (words.some(w => (w.length >= 3 || /\d/.test(w)) && !PLAIN.has(w) && t.includes(` ${w} `))) return true;
  const [h, m] = time.split('–')[0].split(':').map(Number), h12 = h % 12 || 12;
  return [`${h12}${m ? `:${String(m).padStart(2, '0')}` : ''}`, `${h12}:${String(m).padStart(2, '0')}`].some(c => new RegExp(` ${c}(?: ?[ap]m)? `).test(t) && /\bmove|push|shift|change|swap|put/.test(t) && (m > 0 || new RegExp(` ${c} ?[ap]m `).test(t)));
}
