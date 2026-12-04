/**
 * What moves a task's automatic priority, besides its due date and kind of
 * work (2026-12-03). Each counts as it being due some days sooner, four at
 * most together, so a low grade never puts work due in three weeks above a
 * lab due tomorrow. Nothing known changes nothing. No imports: tests load it alone.
 */
export type PrioritySignals = {
  /** About how much of the course grade this one thing is, in percent. */
  share?: number;
  /** The course grade so far, in percent. */
  grade?: number;
  /** Minutes it takes. */
  minutes?: number;
  daysLeft?: number;
  /** Planned before and not done. */
  missed?: boolean;
};
export type AutoPriority = { lead: number; why: string[] };
export const MOST = 4;

export function autoLead(s: PrioritySignals): AutoPriority {
  const why: string[] = [];
  let lead = 0;
  const add = (days: number, words: string) => { lead += days; why.push(words); };
  if (s.share !== undefined && s.share >= 5) add(s.share >= 15 ? 2 : 1, `about ${Math.round(s.share)}% of your grade`);
  if (s.grade !== undefined && s.grade < 80) add(s.grade < 70 ? 2 : 1, `your grade there is ${Math.round(s.grade)}%`);
  if (s.minutes && s.daysLeft !== undefined) {
    const perDay = s.minutes / Math.max(1, s.daysLeft);
    if (perDay >= 60) add(perDay >= 120 ? 2 : 1, 'a lot of time left to put in');
  }
  if (s.missed) add(1, 'missed once already');
  return { lead: Math.min(MOST, lead), why };
}
