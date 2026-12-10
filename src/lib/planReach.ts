import { namesDate } from './statedTime';

/**
 * How many days ahead Ask Soma may place blocks for one message.
 *
 * A reply plans the next seven days: a 30-day view (2026-11-05) made a month
 * of vague blocks at once and was taken out. But on 2026-12-08 the owner asked
 * for CS 61A review "starting tomorrow to the date of the cs final" (ten days
 * out), Soma planned it to Dec 17, and seven cards came back "outside the next
 * seven days". So the window reaches further only when the student names how
 * far: a date ("until 12/17", "Dec 17", "the 17th") or an exam on the calendar
 * or task list ("to the cs final", "for my finals"). Never past REACH_MAX.
 */
export const PLAN_DAYS = 7, REACH_MAX = 30;
const EXAM_WORDS = /\b(finals?|midterms?|exams?|quiz(zes)?|tests?)\b/i;
const PLURAL = /\b(finals|midterms|exams|quizzes|tests)\b/i;
const FILLER = new Set(['the', 'and', 'for', 'of', 'a', 'an', 'in', 'on', 'at', 'to', 'exam', 'exams', 'final', 'finals', 'midterm', 'midterms', 'quiz', 'quizzes', 'test', 'tests', 'review', 'session', 'study']);

export interface ExamDate {
  /** YYYY-MM-DD */
  date: string;
  /** The event or task's name, and its course when known. */
  name: string;
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const daysFrom = (today: string, date: string) => Math.round((+new Date(`${date.slice(0, 10)}T12:00:00`) - +new Date(`${today}T12:00:00`)) / 86_400_000);
const dateAfter = (today: string, n: number) => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * The number of days, counted from today, that blocks may go in: PLAN_DAYS
 * unless one of `texts` (the message, and the student's turn before it) names
 * a later date or exam, then through that day.
 */
export function planReach(texts: string[], today: string, exams: ExamDate[]): number {
  let reach = PLAN_DAYS;
  for (const text of texts) {
    for (let n = PLAN_DAYS; n < REACH_MAX; n++) if (namesDate(text, dateAfter(today, n), today)) reach = Math.max(reach, n + 1);
    if (!EXAM_WORDS.test(text)) continue;
    const said = new Set(words(text));
    const upcoming = exams.map(e => ({ ...e, n: daysFrom(today, e.date) })).filter(e => e.n >= 0 && e.n < REACH_MAX);
    const ahead = upcoming.filter(e => e.n >= PLAN_DAYS);
    // "to the cs final": the exam whose course or name the message says.
    const named = ahead.filter(e => words(e.name).some(w => !FILLER.has(w) && said.has(w)));
    // "for my finals", or the only exam coming up: all of them.
    const picked = named.length ? named : PLURAL.test(text) || new Set(upcoming.map(e => e.name.toLowerCase())).size === 1 ? ahead : [];
    for (const e of picked) reach = Math.max(reach, e.n + 1);
  }
  return reach;
}
