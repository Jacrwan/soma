/**
 * A deadline on the block that works toward it (2026-12-02): the same
 * assignment showed as a Due card and as a block. Kept free of runtime
 * imports so tests load it on its own.
 */

type Clock = (hhmm: string) => string;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const days = (a: Date, b: Date) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() - new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()) / 86_400_000);

/** "Due 11:59 PM" on the block's own day, "Due Thu 11:59 PM" within a week, "Due Dec 14" beyond; "Was due" once it passed. */
export function dueWords(dueAt: string, blockDay: Date, now: Date, clock: Clock): string {
  const at = new Date(dueAt), verb = at < now ? 'Was due' : 'Due';
  const away = days(blockDay, at);
  if (away === 0) return `${verb} ${clock(hm(at))}`;
  if (Math.abs(days(now, at)) <= 6 && Math.abs(away) <= 6) return `${verb} ${at.toLocaleDateString('en-US', { weekday: 'short' })} ${clock(hm(at))}`;
  return `${verb} ${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/** A block carries the deadline while there's still work in it: open, and not over yet today. */
export const carries = (b: { state: string; external?: boolean; time: string; day: number }, nowMin: number): boolean => {
  if (b.external || b.state === 'Proposal' || b.state === 'Completed') return false;
  if (b.day !== 0 || !b.time) return true;
  const [f, t] = b.time.split('–').map(x => { const [h, m] = x.split(':').map(Number); return h * 60 + m; });
  return (t <= f ? t + 1440 : t) > nowMin;
};

/** "1 of 3 sittings done · 25 min logged", or nothing when nothing's planned or logged. */
export function progressWords(plan?: { total: number; done: number; minutes: number }): string {
  const logged = plan?.minutes ? `${plan.minutes >= 60 ? `${Math.floor(plan.minutes / 60)}h${plan.minutes % 60 ? ` ${plan.minutes % 60}m` : ''}` : `${plan.minutes} min`} logged` : '';
  const sat = plan && plan.total > 0 ? plan.total > 1 ? `${plan.done} of ${plan.total} sittings done` : plan.done ? 'Sitting done' : 'Sitting planned' : '';
  return [sat, logged].filter(Boolean).join(' · ');
}
