import { dateAt, localDate, utcIso, type Snapshot } from '../components/DashboardV2/liveData';
import { withWeekday } from './courseItems';

/**
 * What the student did 8 to 60 days ago, for Soma's AI (2026-11-24). Asked "did
 * I review the 11-02 CS lecture?", Soma could only see the last seven days.
 *
 * Built from rows readPlan already loaded (tasks, their blocks, Focus time), so
 * it costs no extra reads. Only work with a record goes in: checked off, or with
 * logged time. A planned block with neither didn't happen, and listing it would
 * cost tokens on every message for nothing. Focus time logged under a name no
 * block on that day has gets its own line.
 */
export const EARLIER_FROM = 60, EARLIER_TO = 8;
/** Lines at most, newest first: a busy student's two months stay small. */
export const EARLIER_MAX = 120;

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export function earlierWork(snap: Pick<Snapshot, 'todos' | 'sessions' | 'history' | 'subjects'>, origin: Date, idOf?: (todoId: string) => string): Record<string, string[]> {
  const first = localDate(dateAt(origin, -EARLIER_FROM)), last = localDate(dateAt(origin, -EARLIER_TO));
  const inRange = (d: string) => !!d && d >= first && d <= last;
  const nameOf = (id?: string) => snap.subjects.find(s => s.id === id)?.name ?? 'Personal';
  // Focus minutes by day, course and task name, the way the plan matches them.
  const focus = new Map<string, number>();
  for (const h of snap.history) {
    if (!inRange(h.date) || !h.subject_id) continue;
    const key = JSON.stringify([h.date, h.subject_id, h.task_text ?? '']);
    focus.set(key, (focus.get(key) ?? 0) + Math.max(0, h.duration_seconds ?? 0));
  }
  const rows: { date: string; at: string; text: string }[] = [];
  const used = new Set<string>();
  // The task's id since 2026-11-30, so Soma can check it off or uncheck it.
  const add = (date: string, title: string, subjectId: string | undefined, state: string, start?: Date, end?: Date, todoId?: string) => {
    const key = JSON.stringify([date, subjectId, title]);
    const seconds = used.has(key) ? 0 : focus.get(key) ?? 0;   // a task's time goes on its first block that day
    used.add(key);
    const did = Math.round(seconds / 60);
    if (!state && did < 1) return;
    const time = start && end && !isNaN(+start) && !isNaN(+end) ? `${clock(start)}–${clock(end)} ` : '';
    rows.push({ date, at: start && !isNaN(+start) ? start.toISOString() : '', text: [`${todoId && idOf ? `${idOf(todoId)} ` : ''}${time}${title}`, nameOf(subjectId), state, did >= 1 ? `did ${did}m` : ''].filter(Boolean).join(' · ') });
  };
  const todoById = new Map(snap.todos.map(t => [t.id, t]));
  const stateOf = (status: string, doneAt?: string) => status === 'done' || doneAt ? 'Completed' : status === 'in_progress' ? 'Partially completed' : '';
  for (const s of snap.sessions) {
    const t = todoById.get(s.todoId);
    if (!t || !inRange(s.date)) continue;
    add(s.date, t.text, t.subjectId, stateOf(t.status, s.doneAt), s.startTime ? new Date(s.startTime) : undefined, s.endTime ? new Date(s.endTime) : undefined, t.id);
  }
  const withSessions = new Set(snap.sessions.map(s => s.todoId));
  for (const t of snap.todos) if (inRange(t.date) && !withSessions.has(t.id)) add(t.date, t.text, t.subjectId, stateOf(t.status), undefined, undefined, t.id);
  // Focus time with no block of that name that day.
  for (const [key, seconds] of focus) {
    if (used.has(key)) continue;
    const [date, subjectId, title] = JSON.parse(key) as [string, string, string];
    const did = Math.round(seconds / 60);
    if (did < 1) continue;
    const firstStart = snap.history.filter(h => h.date === date && h.subject_id === subjectId && (h.task_text ?? '') === title && h.start_time).map(h => new Date(utcIso(h.start_time!))).sort((a, b) => +a - +b)[0];
    rows.push({ date, at: firstStart?.toISOString() ?? '', text: [`${title || 'Focus'}`, nameOf(subjectId), `did ${did}m`, 'no block'].join(' · ') });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.at.localeCompare(b.at));
  const out: Record<string, string[]> = {};
  for (const r of rows.slice(0, EARLIER_MAX)) (out[withWeekday(r.date)] ??= []).push(r.text);
  return out;
}

/**
 * What is planned 8 to 60 days ahead, for Soma (owner, 2026-11-30: it should
 * see everything 60 days back and forth). The next seven days (more when the
 * student named a later date or exam) are in `plan`;
 * this is the rest: blocks and dated tasks, soonest first, with the task's id
 * so Soma can check one off, uncheck it, or take it away.
 */
export const AHEAD_FROM = 7, AHEAD_TO = 60, AHEAD_MAX = 120;
export function aheadWork(snap: Pick<Snapshot, 'todos' | 'sessions' | 'subjects'>, origin: Date, idOf: (todoId: string) => string, from = AHEAD_FROM): Record<string, string[]> {
  const first = localDate(dateAt(origin, from)), last = localDate(dateAt(origin, AHEAD_TO));
  const inRange = (d: string) => !!d && d >= first && d <= last;
  const nameOf = (id?: string) => snap.subjects.find(s => s.id === id)?.name ?? 'Personal';
  const todoById = new Map(snap.todos.map(t => [t.id, t]));
  const rows: { date: string; at: string; text: string }[] = [];
  const line = (t: (typeof snap.todos)[number], date: string, start?: Date, end?: Date) => {
    const time = start && end && !isNaN(+start) && !isNaN(+end) ? `${clock(start)}–${clock(end)}` : 'unscheduled';
    rows.push({ date, at: start && !isNaN(+start) ? start.toISOString() : '', text: [`${idOf(t.id)} ${time} ${t.text}`, nameOf(t.subjectId), t.status === 'done' ? 'Completed' : t.status === 'in_progress' ? 'Partially completed' : '', t.dueDate ? `due ${withWeekday(t.dueDate)}` : ''].filter(Boolean).join(' · ') });
  };
  for (const s of snap.sessions) { const t = todoById.get(s.todoId); if (t && inRange(s.date)) line(t, s.date, s.startTime ? new Date(s.startTime) : undefined, s.endTime ? new Date(s.endTime) : undefined); }
  const withSessions = new Set(snap.sessions.map(s => s.todoId));
  for (const t of snap.todos) if (inRange(t.date) && !withSessions.has(t.id)) line(t, t.date);
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
  const out: Record<string, string[]> = {};
  for (const r of rows.slice(0, AHEAD_MAX)) (out[withWeekday(r.date)] ??= []).push(r.text);
  return out;
}

/**
 * Focus time by week, as on Insights: the last nine weeks and this one, each
 * "total 500m · CS 61A 320m · Math 53 180m". Weeks start on Monday. Only weeks
 * with time go in.
 */
export function studyWeeks(snap: Pick<Snapshot, 'history' | 'subjects'>, today: Date): Record<string, string> {
  const monday = new Date(today); monday.setHours(12, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const out: Record<string, string> = {};
  for (let w = 9; w >= 0; w--) {
    const from = new Date(monday); from.setDate(from.getDate() - 7 * w);
    const to = new Date(from); to.setDate(to.getDate() + 6);
    const a = localDate(from), z = localDate(to);
    const by = new Map<string, number>();
    for (const h of snap.history) if (h.date >= a && h.date <= z) { const k = snap.subjects.find(s => s.id === h.subject_id)?.name ?? 'Other'; by.set(k, (by.get(k) ?? 0) + Math.max(0, h.duration_seconds ?? 0)); }
    const total = Math.round([...by.values()].reduce((n, x) => n + x, 0) / 60);
    if (total < 1) continue;
    out[`week of ${withWeekday(a)}${w === 0 ? ' (this week)' : ''}`] = [`total ${total}m`, ...[...by].sort((x, y) => y[1] - x[1]).map(([k, x]) => `${k} ${Math.round(x / 60)}m`).filter(x => !x.endsWith(' 0m'))].join(' · ');
  }
  return out;
}
