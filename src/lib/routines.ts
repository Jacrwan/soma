import { kindOf } from './planIt';
import { mondayOf, rowForWeek, sectionsIn, type Guide, type GuideRow } from './weekGuide';

/**
 * Routines Soma learns from what the student actually did. No model.
 *
 * The owner does Math 53 homework on Tuesday nights and Wednesday mornings,
 * before discussion, and it's always the previous week's set. They had said
 * so many times, and their checked-off blocks showed it week after week, yet
 * Soma still asked which homework and when (2026-11-10). This reads the last
 * eight weeks of Focus sessions and checked-off blocks for patterns, so a
 * reply can say "Tuesday night, like usual: 15.6–15.9".
 */

export type Routine = {
  subjectId: string;
  kind: string;
  /** "Tue around 21:30", in week order. */
  slots: string[];
  /** Weeks with this work in the window, and weeks the most regular day held. */
  weeks: number;
  held: number;
  /** Weeks between the lectures and doing the work: 1 = the previous week's set. */
  lag?: number;
  /** The set that routine points to this week, from the course's guide. */
  next?: GuideRow;
  guide?: string;
};

type Done = { subjectId: string; title: string; at: Date };

const WEEKS = 8;
const MIN_WEEKS = 3;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_MS = 86_400_000;

/**
 * The weekday work belongs to, and its start in minutes. Work after midnight,
 * before 4 AM, belongs to the night before (so 2:50 AM counts as 26:50).
 * Weekdays, not parts of the day: the owner's Wednesday sessions start 11:30
 * to 12:40, and a noon cut-off split that habit in two.
 */
function dayOf(at: Date): { day: number; minute: number } {
  const d = new Date(at);
  const late = d.getHours() < 4;
  if (late) d.setDate(d.getDate() - 1);
  return { day: (d.getDay() + 6) % 7, minute: at.getHours() * 60 + at.getMinutes() + (late ? 24 * 60 : 0) };
}

/** "Tue around 19:30": the middle start time, to the half hour, 24-hour like the rest of CONTEXT. */
function slotLabel(day: number, minutes: number[]): string {
  const sorted = [...minutes].sort((a, b) => a - b);
  const mid = Math.round(sorted[Math.floor((sorted.length - 1) / 2)] / 30) * 30 % (24 * 60);
  return `${DAYS[day]} around ${String(Math.floor(mid / 60)).padStart(2, '0')}:${String(mid % 60).padStart(2, '0')}`;
}

const weekKey = (at: Date) => {
  const d = new Date(at);
  if (d.getHours() < 4) d.setDate(d.getDate() - 1);
  return mondayOf(d).getTime();
};

export type RoutineInput = {
  /** Focus sessions: timer_sessions. Times are UTC strings, maybe without a zone. */
  history: { subject_id: string; task_text: string; start_time?: string; duration_seconds: number }[];
  /** Tasks and their planned sessions: a checked-off block counts as done then. */
  todos: { id: string; text: string; subjectId?: string; status: string; date?: string }[];
  sessions: { todoId: string; startTime?: string }[];
  /** Reading-list sections; the checked ones count as read. */
  items?: { subjectId: string; label: string; doneAt?: string | null }[];
};

const asUtc = (s: string) => new Date(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);

/** What was done, when: Focus of 10 minutes or more, and checked-off blocks at their planned time. */
export function doneWork(input: RoutineInput): Done[] {
  const out: Done[] = [];
  for (const h of input.history) {
    if (!h.start_time || !h.subject_id || (h.duration_seconds || 0) < 600) continue;
    const at = asUtc(h.start_time);
    if (!Number.isNaN(+at)) out.push({ subjectId: h.subject_id, title: h.task_text ?? '', at });
  }
  const byTodo = new Map(input.todos.map(t => [t.id, t]));
  for (const s of input.sessions) {
    const t = byTodo.get(s.todoId);
    if (!t || t.status !== 'done' || !t.subjectId || !s.startTime) continue;
    const at = new Date(s.startTime);
    if (!Number.isNaN(+at)) out.push({ subjectId: t.subjectId, title: t.text, at });
  }
  return out;
}

/** Sections of a course checked off as this kind of work (homework on 16.4 isn't reading it). */
export function doneSections(input: RoutineInput, subjectId: string, kind: string): Set<string> {
  const out = new Set<string>();
  for (const t of input.todos) if (t.status === 'done' && t.subjectId === subjectId && kindOf(t.text) === kind) sectionsIn(t.text).forEach(s => out.add(s));
  if (kind === 'reading') for (const i of input.items ?? []) if (i.subjectId === subjectId && i.doneAt) sectionsIn(i.label).forEach(s => out.add(s));
  return out;
}

/** The kind of work a guide lists: what most of the work naming its sections was. */
function kindOfGuide(input: RoutineInput, guide: Guide): string | undefined {
  const sections = new Set(guide.rows.flatMap(r => r.sections)), n = new Map<string, number>();
  for (const t of input.todos) {
    const kind = t.subjectId === guide.subjectId && t.status === 'done' ? kindOf(t.text) : undefined;
    if (kind && kind !== 'exam' && kind !== 'quiz' && sectionsIn(t.text).some(s => sections.has(s))) n.set(kind, (n.get(kind) ?? 0) + 1);
  }
  const top = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top ?? (input.items?.some(i => i.subjectId === guide.subjectId && i.doneAt && sectionsIn(i.label).some(s => sections.has(s))) ? 'reading' : undefined);
}

/** How far back a section left open still counts: the week asked for and the two before it. */
const CARRY_WEEKS = 2;

/**
 * Sections assigned up to the week of `monday` and not checked off, in guide
 * order. On 2026-11-30 the guide's rows were Nov 17: 16.4, 16.6, 16.7 and
 * Nov 24: 16.7, 16.5; with nothing after 16.3 done, Soma planned "16.7, 16.5",
 * last week's row alone, skipping what comes before it. Empty when the student
 * has checked off nothing from the guide: then it says nothing about them.
 */
export function openSections(guide: Guide, done: Set<string>, monday: Date): string[] {
  if (!guide.rows.some(r => r.sections.some(s => done.has(s)))) return [];
  const from = new Date(monday); from.setDate(from.getDate() - CARRY_WEEKS * 7);
  const to = new Date(monday); to.setDate(to.getDate() + 7);
  const rows = guide.rows.filter(r => r.dates[0] >= from && r.dates[0] < to);
  return [...new Set(rows.flatMap(r => r.sections))].filter(s => !done.has(s));
}

/** The week gap between a guide row's lectures and when its work was done, if the title names its sections. */
function lagOf(guide: Guide, title: string, at: Date): number | undefined {
  // The last section named, in the latest row that lists it before the work:
  // a section can run over two weeks' rows ("14.5" on Oct 6 and Oct 13).
  const last = sectionsIn(title).pop();
  const row = last ? guide.rows.filter(r => r.sections.includes(last) && r.dates[0] <= at).pop() : undefined;
  if (!row) return undefined;
  return Math.round((weekKey(at) - mondayOf(row.dates[0]).getTime()) / (7 * DAY_MS));
}

export function findRoutines(input: RoutineInput, guides: Guide[], now = new Date()): Routine[] {
  const since = mondayOf(now).getTime() - WEEKS * 7 * DAY_MS;
  const work = doneWork(input).filter(w => +w.at >= since && +w.at <= +now);
  const groups = new Map<string, Done[]>();
  for (const w of work) {
    const kind = kindOf(w.title);
    if (!kind || kind === 'exam' || kind === 'quiz') continue;
    const key = `${w.subjectId}|${kind}`;
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  const out: Routine[] = [];
  for (const [key, list] of groups) {
    const [subjectId, kind] = key.split('|');
    const weeks = new Set(list.map(w => weekKey(w.at))).size;
    if (weeks < MIN_WEEKS) continue;
    const byDay = new Map<number, { weeks: Set<number>; minutes: number[] }>();
    for (const w of list) {
      const { day, minute } = dayOf(w.at);
      const entry = byDay.get(day) ?? { weeks: new Set(), minutes: [] };
      entry.weeks.add(weekKey(w.at)); entry.minutes.push(minute);
      byDay.set(day, entry);
    }
    const slots = [...byDay.entries()]
      .map(([day, e]) => ({ day, n: e.weeks.size, slot: slotLabel(day, e.minutes) }))
      .filter(s => s.n >= MIN_WEEKS && s.n * 2 >= weeks)
      .sort((a, b) => b.n - a.n || a.day - b.day)
      .slice(0, 3)
      // In week order, so "Tue …, Wed …" reads like the week does.
      .sort((a, b) => a.day - b.day);
    const guide = guides.find(g => g.subjectId === subjectId);
    // Which week's set: the gap seen most, when most of the titled work agrees.
    // Each week votes once for each gap it showed (a set split over two
    // sittings counts once). A steady gap wins clearly: in 3+ weeks, 60% of
    // the weeks that voted, and more weeks than any other gap. The owner's
    // Physics reading splits evenly between reading ahead and just after; a
    // tie is no pattern, not whichever came last.
    const votes = new Map<number, Set<number>>();
    for (const w of guide ? list : []) {
      const lag = lagOf(guide!, w.title, w.at);
      if (lag !== undefined && lag >= 0 && lag <= 2) votes.set(lag, (votes.get(lag) ?? new Set()).add(weekKey(w.at)));
    }
    const ranked = [...votes.entries()].map(([gap, ws]) => ({ gap, n: ws.size })).sort((a, b) => b.n - a.n || a.gap - b.gap);
    const voting = new Set([...votes.values()].flatMap(ws => [...ws])).size;
    const [top, second] = ranked;
    const steadyLag = top && top.n >= MIN_WEEKS && top.n * 10 >= voting * 6 && (!second || top.n > second.n) ? top.gap : undefined;
    if (!slots.length && steadyLag === undefined) continue;
    const target = mondayOf(now); target.setDate(target.getDate() - (steadyLag ?? 0) * 7);
    const row = guide && steadyLag !== undefined ? rowForWeek(guide, target) : undefined;
    // What's still open before that set comes first, in guide order.
    const open = guide && row ? openSections(guide, doneSections(input, subjectId, kind), target) : [];
    const next = row && open.length ? { ...row, sections: open } : row;
    out.push({
      subjectId, kind, slots: slots.map(s => s.slot), weeks, held: Math.max(0, ...slots.map(s => s.n)),
      ...(steadyLag !== undefined ? { lag: steadyLag } : {}),
      ...(next && guide ? { next, guide: guide.fileName } : {}),
    });
  }
  return out;
}

const LAG = ['the same week as the lectures', 'the previous week\'s set', 'the set from two weeks back'];

/** One short line per routine for Soma's context. */
export function routineLines(routines: Routine[], subjectName: (id: string) => string | undefined): string[] {
  return routines.flatMap(r => {
    const name = subjectName(r.subjectId);
    if (!name) return [];
    const when = r.slots.length ? `usually ${r.slots.join(', ')} (${r.held} of the last ${r.weeks} weeks with this work)` : '';
    const which = r.lag !== undefined ? `always ${LAG[r.lag]}` : '';
    const next = r.next ? `that's ${r.next.sections.join(', ')} now, in this order (up to lectures ${r.next.label}, "${r.guide}")` : '';
    return [`${name} ${r.kind}: ${[when, which, next].filter(Boolean).join('; ')}`];
  });
}

/** This week's and last week's rows of each course's guide: "last week's homework" without a search. */
export function guideWeeks(guides: Guide[], subjectName: (id: string) => string | undefined, now = new Date(), input?: RoutineInput): Record<string, { thisWeek?: string; lastWeek?: string; open?: string; file: string }> {
  const out: Record<string, { thisWeek?: string; lastWeek?: string; open?: string; file: string }> = {};
  const monday = mondayOf(now);
  const last = new Date(monday.getTime() - 7 * DAY_MS);
  for (const g of guides) {
    const name = subjectName(g.subjectId);
    if (!name || out[name]) continue;
    const row = (r?: GuideRow) => r ? `${r.label}: ${r.sections.join(', ')}` : undefined;
    const thisWeek = row(rowForWeek(g, monday)), lastWeek = row(rowForWeek(g, last));
    const kind = input && kindOfGuide(input, g);
    const open = kind ? openSections(g, doneSections(input, g.subjectId, kind), monday) : [];
    if (thisWeek || lastWeek) out[name] = { ...(thisWeek ? { thisWeek } : {}), ...(lastWeek ? { lastWeek } : {}), ...(open.length ? { open: open.join(', ') } : {}), file: g.fileName };
  }
  return out;
}
