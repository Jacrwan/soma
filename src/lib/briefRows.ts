/** The Daily brief's parts, kept free of runtime imports so tests load them on their own. */
export type BriefDue = { id: number | string; title: string; subject: string; dueAt: string };

/** What was missed: work past its due date, latest first, then what was planned yesterday and didn't happen. Each once. */
export function missedRows(overdue: BriefDue[], slipped: { title: string; course: string }[]): { title: string; course: string; dueAt?: string }[] {
  const out: { title: string; course: string; dueAt?: string }[] = [];
  const add = (r: typeof out[number]) => { if (!out.some(x => x.title.trim().toLowerCase() === r.title.trim().toLowerCase())) out.push(r); };
  [...overdue].sort((a, b) => b.dueAt.localeCompare(a.dueAt)).forEach(x => add({ title: x.title, course: x.subject, dueAt: x.dueAt }));
  slipped.forEach(x => add({ title: x.title, course: x.course }));
  return out;
}
