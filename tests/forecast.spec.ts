import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  forecastFrom, normalize, simulate, schedulerInput, capacity, localClock, nextMonday, fingerprintOf, FORECAST_VERSION,
  type ForecastSource, type RawTodo, type CanvasSource, type WorkloadForecast,
} from '../src/lib/forecast';
import { schedule } from '../src/lib/taskScheduler';
import { estimateAssignment, normalizeHistory, canvasDirectory } from '../src/lib/estimator';

/**
 * Workload forecast (Stage 3, 2026-12-05): src/lib/forecast.ts, bundled into
 * extension/forecast.js. Pure: the same source gives the same forecast.
 * Clocks are fixed; the time zone is America/Los_Angeles unless a test says.
 *
 * Fixed week: Monday 2026-12-07, 9:00 AM Pacific (17:00 UTC).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const TZ = 'America/Los_Angeles';
const MON_9AM = '2026-12-07T17:00:00.000Z';
/** Local Pacific time in December (UTC−8) as an ISO instant. */
const pst = (date: string, time: string) => new Date(`${date}T${time}:00-08:00`).toISOString();
/** Whole sittings, no breaks: a 2-hour evening holds 2 hours of work (the scheduler's defaults cut 50-minute sittings with breaks). */
const WHOLE = { usual: 120, longest: 120, breakMinutes: 0 };
const EVENINGS = { studyWindow: { start: '18:00', end: '20:00' }, schedule: WHOLE };

function source(more: Partial<ForecastSource> = {}): ForecastSource {
  return {
    now: MON_9AM, timezone: TZ, todos: [], sessions: [], history: [], subjects: [{ id: 'cs', name: 'CS 61A' }, { id: 'bio', name: 'BIO 1A' }],
    canvas: [], settings: EVENINGS, busy: [], calendar: 'ok', complete: { todos: true, sessions: true, history: true }, ...more,
  };
}
let n = 0;
const todo = (text: string, due: string | null, more: Partial<RawTodo> = {}): RawTodo => ({
  id: more.id ?? `t${++n}`, text, status: 'nothing', subjectId: 'cs', dueDate: due, rank: n, autoSchedule: true, ...more,
});
const taskOf = (f: WorkloadForecast, id: string) => f.tasks.find(t => t.id === id)!;
/** Sunday off: Monday to Saturday, 6:00 to 8:00 PM, is 12 hours in the week. */
const NO_SUNDAY = { studyWindow: { start: '18:00', end: '20:00' }, schedule: { ...WHOLE, days: { '0': { start: '18:00', end: '20:00', off: true } } } };

// ── C. Deadline feasibility ───────────────────────────────────────────────

test('fixture 1: 8h of work, 12h in the week but 4h before it’s due: 4h can’t be placed, a deadline risk though the week has room', () => {
  const f = forecastFrom(source({ settings: NO_SUNDAY, todos: [todo('Project', pst('2026-12-08', '23:59'), { id: 'p', estimatedMinutes: 480 })] }));
  expect(f.availableMinutes).toBe(12 * 60);
  const p = taskOf(f, 'p');
  expect(p.scheduledOnTimeMinutes).toBe(240);
  expect(p.unallocatedMinutes).toBe(240);
  expect(p.level).toBe('at-risk');
  expect(f.unallocatedMinutes).toBe(240);
  expect(f.status).toBe('deadline-risk');        // not "over capacity": 8h < 12h
  expect(f.planningMinutes).toBe(f.scheduledMinutes + f.unallocatedMinutes);
});

test('fixture 2: 8h of work, 12h before it’s due: nothing left over', () => {
  const f = forecastFrom(source({ settings: NO_SUNDAY, todos: [todo('Project', pst('2026-12-12', '23:59'), { id: 'p', estimatedMinutes: 480 })] }));
  const p = taskOf(f, 'p');
  expect(p.unallocatedMinutes).toBe(0);
  expect(p.scheduledOnTimeMinutes).toBe(480);
  expect(p.level).toBe('fits');
  expect(f.status).toBe('on-track');
});

test('fixture 3: two that each fit alone but not together: the shared time is found short, and the higher one keeps its place', () => {
  const settings = { ...EVENINGS, schedule: { ...WHOLE, finishEarly: 0 as const } };
  const a = todo('Lab report', pst('2026-12-09', '23:59'), { id: 'a', estimatedMinutes: 240, rank: 1 });
  const b = todo('Essay draft', pst('2026-12-09', '23:59'), { id: 'b', estimatedMinutes: 240, rank: 2 });
  for (const one of [a, b]) expect(taskOf(forecastFrom(source({ settings, todos: [one] })), one.id).unallocatedMinutes).toBe(0);
  const src = source({ settings, todos: [a, b] });
  const both = forecastFrom(src);
  // Together: 4 hours short between them, and both are flagged.
  expect(taskOf(both, 'a').unallocatedMinutes + taskOf(both, 'b').unallocatedMinutes).toBe(240);
  expect(both.status).toBe('deadline-risk');
  expect(both.taskRisks.map(t => t.id).sort()).toEqual(['a', 'b']);
  // The scheduler's own rule decides who gets what (priority picks the good
  // slots but never drops a lower task to nothing): the forecast's split is
  // exactly what schedule() places for the same input.
  const input = normalize(src);
  const direct = schedule(schedulerInput(input));
  const placed = (id: string) => direct.place.filter(p => p.taskId === id).reduce((m, p) => m + p.end - p.start, 0);
  expect(taskOf(both, 'a').scheduledOnTimeMinutes).toBe(placed('a'));
  expect(taskOf(both, 'b').scheduledOnTimeMinutes).toBe(placed('b'));
  expect(direct.atRisk.reduce((m, r) => m + r.short, 0)).toBe(240);
});

test('fixture 4: the deadline moves before its sittings: they are planned again before it; a pinned one after it doesn’t count as on time', () => {
  const t = todo('Problem set', pst('2026-12-09', '23:59'), { id: 'ps', estimatedMinutes: 120 });
  const late = [
    { id: 's1', todoId: 'ps', start: pst('2026-12-11', '18:00'), end: pst('2026-12-11', '19:00') },
    { id: 's2', todoId: 'ps', start: pst('2026-12-12', '18:00'), end: pst('2026-12-12', '19:00') },
  ];
  const moved = forecastFrom(source({ todos: [t], sessions: late }));
  expect(taskOf(moved, 'ps').afterDeadlineMinutes).toBe(0);
  expect(taskOf(moved, 'ps').unallocatedMinutes).toBe(0);
  const pinned = forecastFrom(source({ todos: [t], sessions: late.map(s => ({ ...s, pinned: true })) }));
  const p = taskOf(pinned, 'ps');
  expect(p.afterDeadlineMinutes).toBe(120);
  expect(p.scheduledOnTimeMinutes).toBe(0);
  // The scheduler counts a pinned sitting as covering the task; the forecast doesn't, after the deadline.
  expect(p.unallocatedMinutes).toBe(120);
  expect(p.level).toBe('at-risk');
});

// ── A. Workload acquisition ───────────────────────────────────────────────

const HOST = 'school.instructure.com';
function site(assignments: NonNullable<CanvasSource['assignments']>, more: Partial<CanvasSource> = {}): CanvasSource {
  return {
    kind: 'canvas', host: HOST, syncedAt: '2026-12-07T16:30:00.000Z',
    courses: [{ id: 61, name: 'COMPSCI 61A' }, { id: 62, name: 'BIO 1A' }],
    groups: [{ id: 10, courseId: 61, name: 'Homework' }, { id: 20, courseId: 62, name: 'Homework' }],
    assignments, ...more,
  };
}
const asg = (id: number, name: string, dueAt: string | null, more: Record<string, unknown> = {}) =>
  ({ id, courseId: 61, name, groupId: 10, dueAt, workflowState: 'unsubmitted', submittedAt: null, submissionTypes: ['online_upload'], ...more });

test('acquisition: a Canvas assignment and its Soma task count once; same title in two courses stays two', () => {
  const canvas = [site([asg(901, 'Homework 4', pst('2026-12-09', '23:59')), asg(950, 'Homework 4', pst('2026-12-09', '23:59'), { courseId: 62, groupId: 20 })])];
  const f = forecastFrom(source({ canvas, subjects: [{ id: 'cs', name: 'CS 61A', canvasCourseId: 61 }, { id: 'bio', name: 'BIO 1A', canvasCourseId: 62 }],
    todos: [todo('Homework 4', pst('2026-12-09', '23:59'), { id: 'hw', assignmentId: 901, canvasHost: HOST })] }));
  expect(f.tasks.map(t => t.id).sort()).toEqual([`canvas:${HOST}|62|950`, 'hw']);
  expect(taskOf(f, 'hw').assignmentKey).toBe(`${HOST}|61|901`);
  // A task with no site still links when only one site has the id.
  const g = forecastFrom(source({ canvas, todos: [todo('Homework 4', null, { id: 'hw2', assignmentId: 901 })] }));
  expect(g.tasks.some(t => t.id === `canvas:${HOST}|61|901`)).toBe(false);
  expect(taskOf(g, 'hw2').dueAt).toBe(pst('2026-12-09', '23:59'));   // Canvas's deadline, since the task has none
});

test('acquisition: handed in, graded, excused, done in Soma or closed work isn’t counted; overdue but open is, however old (Stage 3.1)', () => {
  const canvas = [site([
    asg(1, 'Submitted', pst('2026-12-09', '23:59'), { submittedAt: '2026-12-06T10:00:00Z', workflowState: 'submitted' }),
    asg(2, 'Graded', pst('2026-12-09', '23:59'), { workflowState: 'graded' }),
    asg(3, 'Excused', pst('2026-12-09', '23:59'), { excused: true }),
    asg(4, 'Late but open', pst('2026-12-05', '23:59'), { missing: true, lockAt: null }),
    asg(5, 'Long gone', pst('2026-11-01', '23:59'), { missing: true }),
    asg(6, 'On paper, past due', pst('2026-12-05', '23:59'), { submissionTypes: ['on_paper'] }),
    asg(7, 'Done in Soma', pst('2026-12-09', '23:59')),
    asg(8, 'Closed', pst('2026-11-20', '23:59'), { missing: true, lockAt: pst('2026-11-27', '23:59') }),
    asg(9, 'Handed in late', pst('2026-12-01', '23:59'), { submittedAt: '2026-12-03T10:00:00Z', workflowState: 'submitted' }),
    asg(10, 'Excused, past', pst('2026-12-01', '23:59'), { excused: true }),
  ])];
  const f = forecastFrom(source({ canvas, todos: [todo('Done in Soma', pst('2026-12-09', '23:59'), { id: 'd', status: 'done', assignmentId: 7, canvasHost: HOST })] }));
  // Overdue work isn't dropped for being old (no 7-day cut-off); closed work is.
  expect(f.tasks.map(t => t.title).sort()).toEqual(['Late but open', 'Long gone']);
  for (const t of f.tasks) { expect(t.overdue).toBe(true); expect(t.level).toBe('overdue'); expect(t.outside).toBe(true); expect(t.managed).toBe(false); }
  // Soma doesn't plan past-due imported work (the runner never adopts it): shown apart, not in the week's totals.
  expect(f.planningMinutes).toBe(0);
  expect(f.taskRisks.map(t => t.title).sort()).toEqual(['Late but open', 'Long gone']);
  // "Long gone" came from a sync without lock dates: it may be closed.
  expect(f.dataStatus.overdue).toMatchObject({ actionable: 2, ambiguous: 1, closed: 1, submitted: 1, excused: 1 });
  expect(f.dataStatus.overdue.upperMinutes).toBeGreaterThan(0);
});

test('acquisition: undated work gets no deadline; it is listed apart, with its range', () => {
  const f = forecastFrom(source({ todos: [todo('Read chapter 3', null, { id: 'r' })], canvas: [site([asg(8, 'Optional reading', null)])] }));
  expect(f.tasks).toEqual([]);
  expect(f.dataStatus.undated.count).toBe(2);
  expect(f.dataStatus.undated.upperMinutes).toBeGreaterThan(0);
  expect(f.planningMinutes).toBe(0);
});

test('acquisition: manual tasks follow Soma’s scheduling rules: Schedule it off means Soma adds no sittings, its own ones count', () => {
  const t = todo('Club poster', pst('2026-12-10', '23:59'), { id: 'm', estimatedMinutes: 120, autoSchedule: false });
  const none = forecastFrom(source({ todos: [t] }));
  expect(taskOf(none, 'm').scheduledOnTimeMinutes).toBe(0);
  expect(taskOf(none, 'm').level).toBe('self-planned');
  const own = forecastFrom(source({ todos: [t], sessions: [{ id: 'x', todoId: 'm', start: pst('2026-12-08', '18:00'), end: pst('2026-12-08', '20:00') }] }));
  expect(taskOf(own, 'm').scheduledOnTimeMinutes).toBe(120);
  expect(taskOf(own, 'm').level).toBe('fits');
});

test('acquisition: 350 Canvas assignments are all counted, none cut off', () => {
  const many = Array.from({ length: 350 }, (_, i) => asg(10_000 + i, `Reading ${i}`, pst(`2026-12-${String(8 + (i % 20)).padStart(2, '0')}`, '23:59')));
  const t0 = Date.now();
  const f = forecastFrom(source({ canvas: [site(many)] }), { recommendations: false });
  expect(f.tasks.length).toBe(350);
  expect(new Set(f.tasks.map(t => t.id)).size).toBe(350);
  expect(Date.now() - t0).toBeLessThan(20_000);
});

test('acquisition: a course Canvas wouldn’t fully read, a stale sync, or a capped read is shown as partial, never "on track"', () => {
  const partial = forecastFrom(source({ canvas: [site([], { incomplete: [{ courseId: 62, reason: 'forbidden' }] })] }));
  expect(partial.dataStatus.canvas.state).toBe('partial');
  expect(partial.dataStatus.complete).toBe(false);
  expect(partial.status).toBe('incomplete');
  const stale = forecastFrom(source({ canvas: [site([], { syncedAt: '2026-12-05T10:00:00Z' })] }));
  expect(stale.dataStatus.canvas.state).toBe('stale');
  expect(stale.status).toBe('incomplete');
  const capped = forecastFrom(source({ complete: { todos: true, sessions: true, history: false } }));
  expect(capped.dataStatus.history).toBe('partial');
  expect(capped.status).toBe('incomplete');
  // No Canvas at all: Soma tasks only, said so, but not "partial".
  const none = forecastFrom(source());
  expect(none.dataStatus.canvas.state).toBe('none');
  expect(none.status).toBe('empty');
});

// ── B. Capacity ───────────────────────────────────────────────────────────

test('capacity: calendar events take time away; overlapping ones count once; elapsed time is gone; a task’s own sittings aren’t subtracted', () => {
  // Monday 7:00 PM: an hour of today's evening is left.
  const evening = forecastFrom(source({ now: pst('2026-12-07', '19:00') }));
  expect(evening.dailyBreakdown[0].availableMinutes).toBe(60);
  expect(evening.availableMinutes).toBe(60 + 6 * 120);
  const busy = [
    { start: pst('2026-12-08', '18:00'), end: pst('2026-12-08', '19:00'), label: 'Club' },
    { start: pst('2026-12-08', '18:30'), end: pst('2026-12-08', '19:30'), label: 'Call' },   // overlaps Club
  ];
  const f = forecastFrom(source({ busy }));
  expect(f.dailyBreakdown[1].availableMinutes).toBe(30);       // 7:30–8:00
  const t = todo('Lab', pst('2026-12-10', '23:59'), { id: 'l', estimatedMinutes: 60 });
  const own = forecastFrom(source({ todos: [t], sessions: [{ id: 's', todoId: 'l', start: pst('2026-12-09', '18:00'), end: pst('2026-12-09', '19:00') }] }));
  expect(own.dailyBreakdown[2].availableMinutes).toBe(120);     // its sitting is the work, not in the way
  expect(own.dailyBreakdown[2].scheduledMinutes).toBe(60);
  expect(taskOf(own, 'l').scheduledOnTimeMinutes).toBe(60);
});

test('capacity: no study hours at all is zero, not unknown; no settings means the default hours, said to be assumed', () => {
  const allOff = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map(d => [d, { start: '18:00', end: '20:00', off: true }]));
  const zero = forecastFrom(source({ settings: { studyWindow: { start: '18:00', end: '20:00' }, schedule: { days: allOff } }, todos: [todo('Quiz prep', pst('2026-12-09', '23:59'), { id: 'q', estimatedMinutes: 60 })] }));
  expect(zero.availableMinutes).toBe(0);
  expect(zero.dataStatus.availability).toBe('set');
  expect(zero.status).toBe('over-capacity');
  const assumed = forecastFrom(source({ settings: null }));
  expect(assumed.dataStatus.availability).toBe('assumed');
  expect(assumed.availableMinutes).toBeGreaterThan(0);
});

test('capacity: a calendar that failed to load is unknown, not free: "fits" becomes "can’t confirm", a shortfall still shows', () => {
  const t = [todo('Small', pst('2026-12-12', '23:59'), { id: 's', estimatedMinutes: 60 }), todo('Big', pst('2026-12-08', '23:59'), { id: 'b', estimatedMinutes: 600 })];
  const f = forecastFrom(source({ calendar: 'failed', todos: t }));
  expect(f.dataStatus.calendar).toBe('failed');
  expect(f.dataStatus.complete).toBe(false);
  expect(taskOf(f, 's').level).toBe('unknown');
  expect(taskOf(f, 'b').level).toBe('at-risk');
  const ok = forecastFrom(source({ calendar: 'failed', todos: [t[0]] }));
  expect(ok.status).toBe('incomplete');
});

test('capacity: across the daylight saving change, study hours stay at 6–8 PM local and every day has its 2 hours', () => {
  // Saturday 2027-03-13, 9 AM PST; clocks go forward Sunday 2027-03-14.
  const now = new Date('2027-03-13T09:00:00-08:00').toISOString();
  const f = forecastFrom(source({ now, todos: [todo('Essay', '2027-03-18', { id: 'e', estimatedMinutes: 240 })] }));
  expect(f.dailyBreakdown.map(d => d.availableMinutes)).toEqual([120, 120, 120, 120, 120, 120, 120]);
  expect(f.startDate).toBe('2027-03-13');
  expect(f.endDate).toBe('2027-03-19');
  expect(f.windowEnd).toBe('2027-03-20T07:00:00.000Z');          // midnight PDT
  const input = normalize(source({ now, todos: [todo('Essay', '2027-03-18', { id: 'e', estimatedMinutes: 240 })] }));
  const sim = simulate(input);
  // Every sitting starts at 6 PM local, before and after the change.
  for (const s of sim.outcomes.get('e')!.sittings) expect(new Date(input.clock.msOf(s.start)).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric' })).toBe('6 PM');
  const c = localClock(TZ, Date.parse(now));
  expect(c.iso(1 * 1440 + 18 * 60)).toBe('2027-03-15T01:00:00.000Z');   // Sunday 6 PM PDT
  expect(c.iso(0 * 1440 + 18 * 60)).toBe('2027-03-14T02:00:00.000Z');   // Saturday 6 PM PST
});

// ── D. Work due after the window ──────────────────────────────────────────

test('later work: a project due in three weeks counts only what the plan puts in this week, not all of it', () => {
  const f = forecastFrom(source({ settings: { studyWindow: { start: '16:00', end: '22:00' } }, todos: [todo('Final project', pst('2026-12-28', '23:59'), { id: 'fp', estimatedMinutes: 900 })] }));
  const p = taskOf(f, 'fp');
  expect(p.dueInWindow).toBe(false);
  expect(p.windowMinutes).toBe(p.scheduledInWindowMinutes);
  expect(p.windowMinutes).toBeLessThan(900);
  expect(f.planningMinutes).toBe(p.windowMinutes);
  expect(p.unallocatedMinutes).toBe(0);
  // Its range is scaled to this week's share.
  expect(p.windowRange.upperMinutes).toBeLessThanOrEqual(900);
});

test('later work that won’t fit before its own deadline is a later risk, not this week’s shortfall', () => {
  const f = forecastFrom(source({ todos: [todo('Thesis chapter', pst('2026-12-16', '23:59'), { id: 'th', estimatedMinutes: 3000 })] }));
  const t = taskOf(f, 'th');
  expect(t.unallocatedMinutes).toBeGreaterThan(0);
  expect(f.unallocatedMinutes).toBe(0);
  expect(f.laterRisks).toBe(1);
  expect(f.planningMinutes).toBe(f.scheduledMinutes);
});

// ── E. Remaining effort ───────────────────────────────────────────────────

test('remaining effort: Focus time counts once (its own sessions, plus older ones by title); another same-named task’s time isn’t its', () => {
  const t = todo('Lab report', pst('2026-12-10', '23:59'), { id: 'lr', estimatedMinutes: 180 });
  const history = [
    { todo_id: 'lr', subject_id: 'cs', task_text: 'Lab report', duration_seconds: 3600, start_time: '2026-12-05T02:00:00', end_time: '2026-12-05T03:00:00' },
    { todo_id: null, subject_id: 'cs', task_text: 'Lab report', duration_seconds: 1800, start_time: '2026-12-04T02:00:00', end_time: '2026-12-04T02:30:00' },
    { todo_id: 'other', subject_id: 'cs', task_text: 'Lab report', duration_seconds: 7200, start_time: '2026-11-01T02:00:00', end_time: '2026-11-01T04:00:00' },
  ];
  const f = forecastFrom(source({ todos: [t, todo('Lab report', null, { id: 'other', status: 'done' })], history }));
  expect(taskOf(f, 'lr').loggedMinutes).toBe(90);
  expect(taskOf(f, 'lr').remainingMinutes).toBe(90);
});

test('remaining effort: a length the student set is used as is; past it and still open is "check what’s left", never done or zero', () => {
  const set = forecastFrom(source({ todos: [todo('Essay', pst('2026-12-10', '23:59'), { id: 'e', estimatedMinutes: 150 })] }));
  expect(taskOf(set, 'e').estimateSource).toBe('set');
  expect(taskOf(set, 'e').remainingRange).toEqual({ lowerMinutes: 150, upperMinutes: 150 });
  const history = [{ todo_id: 'e', subject_id: 'cs', task_text: 'Essay', duration_seconds: 160 * 60, start_time: '2026-12-06T02:00:00', end_time: '2026-12-06T04:40:00' }];
  const over = forecastFrom(source({ todos: [todo('Essay', pst('2026-12-10', '23:59'), { id: 'e', estimatedMinutes: 150 })], history }));
  const e = taskOf(over, 'e');
  expect(e.level).toBe('needs-review');
  expect(over.taskRisks.map(t => t.id)).toContain('e');
  expect(over.dataStatus.needsReview).toBe(1);
  expect(over.status).not.toBe('empty');
  expect(over.tasks).toHaveLength(1);                      // still listed: not done
});

test('remaining effort: forecasting changes nothing it was given (original estimates and lengths stay as they were)', () => {
  const src = source({ todos: [todo('Essay', pst('2026-12-10', '23:59'), { id: 'e', estimatedMinutes: 150 })], canvas: [site([asg(901, 'Homework 4', pst('2026-12-09', '23:59'))])] });
  const before = JSON.stringify(src);
  forecastFrom(src);
  expect(JSON.stringify(src)).toBe(before);
});

// ── F. Recommendations ────────────────────────────────────────────────────

test('recommendations: each one, simulated again, frees time before deadlines; none lands on an event or after a deadline', () => {
  const src = source({ settings: NO_SUNDAY, todos: [todo('Project', pst('2026-12-09', '23:59'), { id: 'p', estimatedMinutes: 480 })] });
  const f = forecastFrom(src);
  expect(f.recommendations.length).toBeGreaterThan(0);
  for (const r of f.recommendations) {
    expect(r.unallocatedAfter).toBeLessThan(r.unallocatedBefore);
    expect(r.reducedMinutes).toBeGreaterThanOrEqual(15);
    if (r.kind === 'more-hours') {
      expect(r.date! <= '2026-12-09').toBe(true);                 // a day before it's due
      expect(r.hours!.end <= '23:00' && r.hours!.start >= '07:00').toBe(true);
    }
  }
  expect(f.recommendations.map(r => r.kind)).toContain('start-today');
  // An event on the hour that would be added: that day isn't suggested.
  const evening = (d: string) => ({ start: pst(d, '20:00'), end: pst(d, '21:00'), label: 'Work shift' });
  const blocked = forecastFrom({ ...src, busy: [evening('2026-12-08'), evening('2026-12-09'), { start: pst('2026-12-08', '17:00'), end: pst('2026-12-08', '18:00') }, { start: pst('2026-12-09', '17:00'), end: pst('2026-12-09', '18:00') }] });
  expect(blocked.recommendations.filter(r => r.kind === 'more-hours')).toEqual([]);
});

test('recommendations: a pinned sitting is never moved by them; the student’s number of sittings or start day is offered back only when it helps', () => {
  const pinned = { id: 'pin', todoId: 'p', start: pst('2026-12-08', '18:00'), end: pst('2026-12-08', '19:00'), pinned: true };
  const src = source({ settings: NO_SUNDAY, sessions: [pinned], todos: [todo('Project', pst('2026-12-11', '23:59'), { id: 'p', estimatedMinutes: 480, workFrom: '2026-12-10' })] });
  const input = normalize(src);
  const base = simulate(input);
  expect(base.result.place.some(p => p.id === 'pin')).toBe(false);
  const f = forecastFrom(src);
  expect(f.recommendations.map(r => r.kind)).toContain('start-earlier');
  // Without a start day there's nothing to give back.
  const plain = forecastFrom(source({ settings: NO_SUNDAY, todos: [todo('Project', pst('2026-12-11', '23:59'), { id: 'p', estimatedMinutes: 300 })] }));
  expect(plain.recommendations.filter(r => r.kind === 'start-earlier' || r.kind === 'split')).toEqual([]);
});

test('recommendations: a Canvas assignment not yet in Soma is shown but can’t be applied until it’s added', () => {
  // Due Wednesday noon: range-v5 plans a project at 4h, more than the evenings before it hold.
  const f = forecastFrom(source({ settings: NO_SUNDAY, canvas: [site([asg(901, 'Group project', pst('2026-12-09', '12:00'))])], subjects: [{ id: 'cs', name: 'CS', canvasCourseId: 61 }] }));
  const id = `canvas:${HOST}|61|901`;
  expect(taskOf(f, id).unallocatedMinutes).toBeGreaterThan(0);
  const mine = f.recommendations.filter(r => r.taskId === id);
  expect(mine.length).toBeGreaterThan(0);
  for (const r of mine) expect(r.applicable).toBe(false);
});

test('fingerprint: same inputs, same fingerprint at another minute; any change to the plan gives a new one (stale changes are refused)', () => {
  const src = source({ todos: [todo('Essay', pst('2026-12-10', '23:59'), { id: 'e', estimatedMinutes: 150 })] });
  const a = forecastFrom(src), b = forecastFrom({ ...src, now: '2026-12-07T17:07:00.000Z' });
  expect(a.fingerprint).toBe(b.fingerprint);
  const c = forecastFrom({ ...src, sessions: [{ id: 'n', todoId: 'e', start: pst('2026-12-08', '18:00'), end: pst('2026-12-08', '19:00') }] });
  expect(c.fingerprint).not.toBe(a.fingerprint);
  const d = forecastFrom({ ...src, busy: [{ start: pst('2026-12-08', '18:00'), end: pst('2026-12-08', '19:00') }] });
  expect(d.fingerprint).not.toBe(a.fingerprint);
  expect(fingerprintOf(normalize(src))).toBe(a.fingerprint);
});

// ── G. One engine ─────────────────────────────────────────────────────────

test('one engine: estimates are the shared estimator’s, placements the shared scheduler’s', () => {
  const history = [
    { todo_id: 'old1', subject_id: 'cs', task_text: 'Homework 1', duration_seconds: 5400, start_time: '2026-11-20T02:00:00', end_time: '2026-11-20T03:30:00' },
    { todo_id: 'old2', subject_id: 'cs', task_text: 'Homework 2', duration_seconds: 4800, start_time: '2026-11-27T02:00:00', end_time: '2026-11-27T03:20:00' },
    { todo_id: 'old3', subject_id: 'cs', task_text: 'Homework 3', duration_seconds: 6000, start_time: '2026-12-03T02:00:00', end_time: '2026-12-03T03:40:00' },
  ];
  const done = ['1', '2', '3'].map(i => todo(`Homework ${i}`, null, { id: `old${i}`, status: 'done' }));
  const t = todo('Homework 4', pst('2026-12-10', '23:59'), { id: 'h4' });
  const src = source({ todos: [...done, t], history });
  const f = forecastFrom(src);
  const obs = normalizeHistory(history, src.todos.map(x => ({ id: x.id, text: x.text, status: x.status, subjectId: x.subjectId ?? null })), canvasDirectory([]).groupOfTask);
  const e = estimateAssignment({ taskId: 'h4', title: 'Homework 4', subjectId: 'cs', subjectName: 'CS 61A' }, obs);
  expect(taskOf(f, 'h4').remainingMinutes).toBe(e.planningMinutes);
  expect(taskOf(f, 'h4').remainingRange).toEqual({ lowerMinutes: e.lowerMinutes, upperMinutes: e.upperMinutes });
  const input = normalize(src);
  expect(simulate(input).result).toEqual(schedule(schedulerInput(input)));
  expect(f.methodologyVersion).toBe(FORECAST_VERSION);
});

test('totals add up: tasks to courses to the week; planned = placed + not placed; days add to the week', () => {
  const f = forecastFrom(source({ settings: NO_SUNDAY, todos: [
    todo('Project', pst('2026-12-08', '23:59'), { id: 'p', estimatedMinutes: 480 }),
    todo('Reading', pst('2026-12-11', '23:59'), { id: 'r', estimatedMinutes: 60, subjectId: 'bio' }),
    todo('Errand', pst('2026-12-10', '23:59'), { id: 'x', estimatedMinutes: 30, subjectId: null }),
  ] }));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  expect(sum(f.courseBreakdown.map(c => c.windowMinutes))).toBe(f.planningMinutes);
  expect(sum(f.courseBreakdown.map(c => c.lowerMinutes))).toBe(f.workloadRange.lowerMinutes);
  expect(sum(f.tasks.map(t => t.windowMinutes))).toBe(f.planningMinutes);
  expect(f.planningMinutes).toBe(f.scheduledMinutes + f.unallocatedMinutes);
  expect(sum(f.dailyBreakdown.map(d => d.scheduledMinutes))).toBe(f.scheduledMinutes);
  expect(sum(f.dailyBreakdown.map(d => d.availableMinutes))).toBe(f.availableMinutes);
  expect(f.courseBreakdown.find(c => c.courseKey === null)?.windowMinutes).toBe(30);   // not in a course: its own line
});

test('the weekly notice’s window is the coming Monday to Sunday, local', () => {
  const sunEvening = new Date('2026-12-13T19:00:00-08:00').getTime();
  expect(nextMonday(TZ, sunEvening)).toBe('2026-12-14');
  // Sunday 11:30 PM in Los Angeles is already Monday in UTC: still the coming week.
  expect(nextMonday(TZ, new Date('2026-12-13T23:30:00-08:00').getTime())).toBe('2026-12-14');
  const f = forecastFrom(source({ now: new Date(sunEvening).toISOString(), window: { startDate: '2026-12-14', days: 7 } }));
  expect(f.startDate).toBe('2026-12-14');
  expect(f.endDate).toBe('2026-12-20');
  expect(f.dailyBreakdown).toHaveLength(7);
  expect(capacity(normalize(source({ now: new Date(sunEvening).toISOString(), window: { startDate: '2026-12-14', days: 7 } }))).perDay).toHaveLength(7);
});

// ── One implementation, app and extension ──────────────────────────────────

test('the bundled forecast is the app’s, as built from src/lib/forecast.ts', async () => {
  const { bundle } = await import('../extension/build-forecast.mjs');
  // Out of date: run `npm run build:extension-forecast` and commit extension/forecast.js.
  expect(await bundle()).toBe(read('extension/forecast.js'));
});

test('the extension and the app give the same forecast from the same source', () => {
  const ctx: Record<string, unknown> = { Intl, Date };
  vm.runInNewContext(read('extension/forecast.js'), ctx);
  const ext = ctx.somaForecast as typeof import('../src/lib/forecast');
  const src = source({
    settings: NO_SUNDAY,
    todos: [todo('Project', pst('2026-12-08', '23:59'), { id: 'p', estimatedMinutes: 480 }), todo('Essay', pst('2026-12-11', '23:59'), { id: 'e', estimatedMinutes: 180 }), todo('Notes', null, { id: 'u' })],
    busy: [{ start: pst('2026-12-09', '18:00'), end: pst('2026-12-09', '19:00'), study: false }],
  });
  expect(JSON.parse(JSON.stringify(ext.forecastFrom(src)))).toEqual(JSON.parse(JSON.stringify(forecastFrom(src))));
});

test('screens only show the forecast: no scheduler, no risk worked out in the UI', () => {
  for (const f of ['src/components/Forecast/WorkloadForecast.tsx', 'extension/forecast-card.js']) {
    const code = read(f);
    expect(code, f).not.toMatch(/taskScheduler|somaScheduler|\bschedule\(|forecastFrom\(|simulate\(/);
  }
  // The card asks the background; it never reads the database or Canvas itself.
  expect(read('extension/forecast-card.js')).not.toMatch(/fetch\(|supabase|\/api\/v1\//);
});
