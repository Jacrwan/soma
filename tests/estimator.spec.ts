import { test, expect } from '@playwright/test';
import {
  ESTIMATOR_CONFIG, METHOD_VERSION, estimateAssignment, estimateLine, estimateMany, formatRange, normalizeHistory,
  recencyWeights, shapeRange, weightedPercentile, type Observation, type SessionRow, type TaskRow,
} from '../src/lib/estimator';
import { estimateFor, planningAndLine } from '../src/lib/estimates';
import type { History } from '../src/components/DashboardV2/liveData';
import type { Todo } from '../src/types';

/**
 * How long work takes: src/lib/estimator.ts, and estimates.ts, which gives it
 * the student's own rows. No AI; the same inputs give the same answer.
 */

const DAY = 86_400_000;
/** Canvas groups are known by site + course + group id (Stage 2); names are only shown. */
const PSETS = 'school.instructure.com|7|10';
const T0 = Date.UTC(2026, 9, 1);
/** Finished observations, oldest first (the last is the newest). */
const obs = (minutes: number[], extra: Partial<Observation> = {}): Observation[] => minutes.map((m, i) => ({
  taskId: `${extra.group ?? extra.kind ?? 'x'}-${i}`, subjectId: 'phys', title: `Problem Set ${i + 1}`, kind: 'homework', group: 'Problem Sets', groupKey: PSETS,
  minutes: m, sessions: 1, lastAt: T0 + i * DAY, ...extra,
}));
const target = { title: 'Problem Set 9', subjectId: 'phys', subjectName: 'Physics 7A', group: 'Problem Sets', groupKey: PSETS };

/** A session row at day `d` (UTC), `min` minutes. */
let sid = 0;
const session = (min: number, d: number, more: Partial<SessionRow> = {}): SessionRow => ({
  id: `s${++sid}`, subject_id: 'phys', duration_seconds: min * 60, date: new Date(T0 + d * DAY).toISOString().slice(0, 10),
  end_time: new Date(T0 + d * DAY + 3_600_000).toISOString().replace('Z', ''), ...more,
});
const task = (id: string, text: string, more: Partial<TaskRow> = {}): TaskRow => ({ id, text, status: 'done', subjectId: 'phys', ...more });

// ── Fixtures A–E (the Stage 1 brief) ────────────────────────────────────────

test('A: five problem sets of 90–120 minutes give 1h 30m–2h, based on those five', () => {
  const e = estimateAssignment(target, obs([90, 100, 105, 110, 120]));
  expect(e).toMatchObject({ lowerMinutes: 90, upperMinutes: 120, source: 'course-group', sampleSize: 5, methodologyVersion: METHOD_VERSION });
  expect(e.planningMinutes).toBe(105);
  expect(estimateLine(e)).toBe('1h 30m–2h · Based on your last 5 in Problem Sets');
});

test('B: one 8-hour outlier is left out and doesn’t inflate the range', () => {
  const e = estimateAssignment(target, obs([90, 100, 105, 110, 480]));
  expect(e.sampleSize).toBe(4);
  expect(e.upperMinutes).toBeLessThanOrEqual(120);
  expect(formatRange(e)).toBe('1h 30m–2h');
});

test('C: three 30-minute sittings of one assignment are one 90-minute observation, not enough on their own', () => {
  const sessions = [session(30, 1, { todo_id: 'p1' }), session(30, 2, { todo_id: 'p1' }), session(30, 3, { todo_id: 'p1' })];
  const history = normalizeHistory(sessions, [task('p1', 'Problem Set 1')]);
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({ taskId: 'p1', minutes: 90, sessions: 3 });
  const e = estimateAssignment({ title: 'Problem Set 2', subjectId: 'phys' }, history);
  expect(e.source).toBe('typical');
  expect(e.sampleSize).toBe(0);
});

test('D: a new student gets the typical range for the kind, said to be general, not theirs', () => {
  const e = estimateAssignment({ title: 'Lab 3: pendulum', subjectId: 'phys' }, []);
  expect(e).toMatchObject({ source: 'typical', sampleSize: 0, confidence: 'low', lowerMinutes: 90, upperMinutes: 150 });
  expect(e.explanation).toBe('Typical for a lab; Soma learns your pace');
  expect(e.explanation).not.toMatch(/your last|based on/i);
  const g = estimateAssignment({ title: 'Week 3 check-in' }, []);
  expect(estimateLine(g)).toBe('45m–1h 15m · General estimate; Soma learns your pace');
  // E (signed out): extension-soma.spec.ts, "estimates: signed out…".
});

// ── Normalization ───────────────────────────────────────────────────────────

test('same title, different tasks stay apart; a renamed task keeps its sessions', () => {
  const tasks = [task('a', 'Homework 1'), task('b', 'Homework 1', { subjectId: 'chem' }), task('r', 'Homework 2 (resubmitted)')];
  const history = normalizeHistory([
    session(40, 1, { todo_id: 'a', task_text: 'Homework 1' }),
    session(70, 2, { todo_id: 'b', subject_id: 'chem', task_text: 'Homework 1' }),
    // Saved under its old name, linked by id: still the renamed task's.
    session(55, 3, { todo_id: 'r', task_text: 'Homework 2' }),
  ], tasks);
  expect(history.map(o => [o.taskId, o.minutes]).sort()).toEqual([['a', 40], ['b', 70], ['r', 55]]);
});

test('Canvas links: the same assignment id on two schools’ sites isn’t merged', () => {
  const tasks = [task('m', 'Essay 1', { assignmentId: 900, canvasHost: 'school-a.instructure.com' }), task('n', 'Essay 1', { assignmentId: 900, canvasHost: 'school-b.instructure.com', subjectId: 'eng' })];
  const history = normalizeHistory([
    session(60, 1, { canvas_host: 'school-a.instructure.com', canvas_assignment_id: 900 }),
    session(90, 2, { canvas_host: 'school-b.instructure.com', canvas_assignment_id: 900, subject_id: 'eng' }),
  ], tasks);
  expect(history.map(o => [o.taskId, o.minutes]).sort()).toEqual([['m', 60], ['n', 90]]);
});

test('older sessions without links still count, by course + title, but never a guess between two tasks', () => {
  const history = normalizeHistory([
    session(40, 1, { task_text: 'Homework 1 · 1 of 2' }), session(45, 2, { task_text: 'Homework 1 · 2 of 2' }),
    session(60, 3, { task_text: 'Lab 2' }),            // two tasks named Lab 2 in this course: left out
    session(50, 4, { task_text: 'Old thing' }),        // no task by that name any more: left out
  ], [task('h1', 'Homework 1'), task('l1', 'Lab 2'), task('l2', 'Lab 2')]);
  expect(history.map(o => [o.taskId, o.minutes, o.sessions])).toEqual([['h1', 85, 2]]);
});

test('a session is counted once: repeated rows, and a link plus a matching title', () => {
  const s = session(60, 1, { todo_id: 'a', task_text: 'Homework 1' });
  // 'b' has the same course + title, but the session's own link says 'a'.
  const history = normalizeHistory([s, { ...s }], [task('a', 'Homework 1'), task('b', 'Homework 1', { status: 'done' })]);
  expect(history.map(o => [o.taskId, o.minutes])).toEqual([['a', 60]]);
});

test('unfinished tasks, short sittings and bad lengths aren’t observations; the rows aren’t changed', () => {
  const sessions = [
    session(60, 1, { todo_id: 'open' }),
    session(4, 2, { todo_id: 'done' }), session(50, 3, { todo_id: 'done' }),
    { ...session(0, 4, { todo_id: 'done' }), duration_seconds: -300 }, { ...session(0, 5, { todo_id: 'done' }), duration_seconds: Number.NaN },
    { ...session(0, 6, { todo_id: 'done' }), duration_seconds: null },
  ];
  const before = JSON.stringify(sessions);
  const history = normalizeHistory(sessions, [task('open', 'Homework 7', { status: 'in_progress' }), task('done', 'Homework 6')]);
  expect(history.map(o => [o.taskId, o.minutes])).toEqual([['done', 50]]);
  expect(JSON.stringify(sessions)).toBe(before);
});

// ── Statistics ──────────────────────────────────────────────────────────────

test('newer work weighs more: the same lengths, newest long vs newest short', () => {
  const longLast = estimateAssignment(target, obs([60, 60, 60, 120, 120, 120]));
  const shortLast = estimateAssignment(target, obs([120, 120, 120, 60, 60, 60]));
  expect(longLast.medianMinutes!).toBeGreaterThan(shortLast.medianMinutes!);
  expect(recencyWeights(3)).toEqual([1, 0.85, 0.85 ** 2]);
});

test('weighted percentiles: Hazen positions with equal weights, linear between, flat beyond the ends', () => {
  const w = [1, 1, 1, 1];
  expect(weightedPercentile([10, 20, 30, 40], w, 0.5)).toBe(25);
  expect(weightedPercentile([10, 20, 30, 40], w, 0.125)).toBe(10);
  expect(weightedPercentile([10, 20, 30, 40], w, 0.05)).toBe(10);
  expect(weightedPercentile([10, 20, 30, 40], w, 0.99)).toBe(40);
  expect(weightedPercentile([40, 10, 30, 20], w, 0.25)).toBe(15);
});

test('fewer than three, or nothing, falls back without errors', () => {
  expect(estimateAssignment(target, obs([90, 100])).source).not.toMatch(/course|type/);
  expect(estimateAssignment(target, []).source).toBe('typical');
  // Three left after an outlier is enough; two isn't.
  expect(estimateAssignment(target, obs([60, 70, 80, 900])).sampleSize).toBe(3);
  expect(estimateAssignment(target, obs([60, 70, 900])).source).toBe('typical');
});

test('identical lengths still give a range; bounds round outward to 15 minutes; planning sits inside', () => {
  const same = estimateAssignment(target, obs([60, 60, 60]));
  expect([same.lowerMinutes, same.upperMinutes]).toEqual([60, 75]);
  expect(shapeRange(91, 104)).toEqual({ lowerMinutes: 90, upperMinutes: 105, planningMinutes: 100 });
  expect(shapeRange(3, 4)).toMatchObject({ lowerMinutes: 15, upperMinutes: 30 });
  expect(shapeRange(700, 900)).toMatchObject({ lowerMinutes: 585, upperMinutes: 600 });
  for (let lo = 1; lo < 400; lo += 17) for (const w of [0, 3, 14, 15, 44, 120]) {
    const r = shapeRange(lo, lo + w);
    expect(r.lowerMinutes % 15).toBe(0); expect(r.upperMinutes % 15).toBe(0);
    expect(r.upperMinutes - r.lowerMinutes).toBeGreaterThanOrEqual(15);
    expect(r.planningMinutes).toBeGreaterThanOrEqual(r.lowerMinutes);
    expect(r.planningMinutes).toBeLessThanOrEqual(r.upperMinutes);
    expect(r.planningMinutes % 5).toBe(0);
    if (lo >= 15 && lo + w <= 585) { expect(r.lowerMinutes).toBeLessThanOrEqual(lo); expect(r.upperMinutes).toBeGreaterThanOrEqual(lo + w); }
  }
  // Planning (range-v5): the range's middle, up to the scheduler's 5 minutes.
  expect(shapeRange(60, 120).planningMinutes).toBe(90);
});

test('deterministic: the same history in any order gives the same estimate', () => {
  const sessions = [10, 20, 30, 40, 50, 60].map((d, i) => session(60 + i * 7, d, { todo_id: `t${i}` }));
  const tasks = sessions.map((_, i) => task(`t${i}`, `Homework ${i}`));
  const a = estimateAssignment(target, normalizeHistory(sessions, tasks));
  const b = estimateAssignment(target, normalizeHistory([...sessions].reverse(), [...tasks].reverse()));
  expect(b).toEqual(a);
  expect(estimateAssignment(target, normalizeHistory(sessions, tasks))).toEqual(a);
});

// ── Which past work ─────────────────────────────────────────────────────────

test('same course + Canvas group first, then the kind in the course, then the kind anywhere', () => {
  const group = obs([200, 210, 220], { group: 'Projects', groupKey: 'school.instructure.com|7|30', kind: undefined, title: 'Ants' });
  const kindHere = obs([60, 65, 70], { group: 'Weekly', groupKey: 'school.instructure.com|7|31', kind: 'homework' });
  const kindElsewhere = obs([30, 30, 35], { group: undefined, groupKey: undefined, subjectId: 'chem', kind: 'homework' });
  const all = [...group.map((o, i) => ({ ...o, taskId: `g${i}` })), ...kindHere.map((o, i) => ({ ...o, taskId: `k${i}` })), ...kindElsewhere.map((o, i) => ({ ...o, taskId: `e${i}` }))];
  expect(estimateAssignment({ title: 'Homework 9', subjectId: 'phys', group: 'Projects', groupKey: 'school.instructure.com|7|30' }, all)).toMatchObject({ source: 'course-group', sampleSize: 3 });
  // A group with the same name on another school's site is another group.
  expect(estimateAssignment({ title: 'Homework 9', subjectId: 'phys', group: 'Projects', groupKey: 'other.edu|7|30' }, all).source).toBe('course-type');
  // A name with no identity is never matched by name.
  expect(estimateAssignment({ title: 'Homework 9', subjectId: 'phys', group: 'Projects' }, all).source).toBe('course-type');
  // Not enough in the group: the kind in this course.
  const e = estimateAssignment({ title: 'Homework 9', subjectId: 'phys', subjectName: 'Physics 7A', group: 'Labs', groupKey: 'school.instructure.com|7|32' }, all);
  expect(e).toMatchObject({ source: 'course-type', sampleSize: 3 });
  expect(e.explanation).toBe('Based on your last 3 homework assignments in Physics 7A');
  // A new course: the kind across courses.
  expect(estimateAssignment({ title: 'Homework 1', subjectId: 'bio' }, all)).toMatchObject({ source: 'type', explanation: 'Based on your last 6 homework assignments across your courses' });
});

test('different kinds in one course aren’t pooled', () => {
  const labs = obs([120, 130, 140], { kind: 'lab', group: undefined, groupKey: undefined, title: 'Lab' });
  const readings = obs([20, 25, 30], { kind: 'reading', group: undefined, groupKey: undefined, title: 'Reading' });
  const all = [...labs.map((o, i) => ({ ...o, taskId: `l${i}` })), ...readings.map((o, i) => ({ ...o, taskId: `r${i}` }))];
  const e = estimateAssignment({ title: 'Essay 2', subjectId: 'phys' }, all);
  expect(e.source).toBe('typical');
  // 120–140 minutes, widened for how they vary (range-v5).
  expect(estimateAssignment({ title: 'Lab 4', subjectId: 'phys' }, all)).toMatchObject({ source: 'course-type', sampleSize: 3, lowerMinutes: 105 });
});

test('at most the 8 most recent; the target’s own task never counts', () => {
  const twelve = obs([300, 300, 300, 300, 60, 60, 60, 60, 60, 60, 60, 60]);
  const e = estimateAssignment(target, twelve);
  expect(e.sampleSize).toBe(8);
  expect(e.upperMinutes).toBe(75);
  const own = estimateAssignment({ ...target, taskId: 'Problem Sets-11' }, obs([60, 60, 60]).concat(obs([999], { taskId: 'Problem Sets-11', lastAt: T0 + 50 * DAY })));
  expect(own.sampleSize).toBe(3);
  expect(estimateMany([target, target], twelve)).toEqual([e, e]);
});

test('confidence reflects evidence, never a percentage', () => {
  expect(estimateAssignment(target, obs([90, 95, 100, 105, 110])).confidence).toBe('high');
  expect(estimateAssignment(target, obs([30, 90, 200])).confidence).toMatch(/medium|low/);
  expect(estimateAssignment(target, []).confidence).toBe('low');
  expect(JSON.stringify(estimateAssignment(target, obs([90, 95, 100, 105, 110])))).not.toMatch(/%/);
});

// ── In the app ──────────────────────────────────────────────────────────────

test('the scheduler gets the planning length; a length the student set is kept', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const { totalFor } = await import('/src/lib/taskSchedule.ts');
    const { estimateFor } = await import('/src/lib/estimates.ts');
    const history = [60, 70, 80].map((m, i) => ({ id: `h${i}`, subject_id: 'phys', task_text: `Homework ${i}`, duration_seconds: m * 60, date: `2026-10-0${i + 1}`, todo_id: `t${i}` }));
    const todos = [0, 1, 2].map(i => ({ id: `t${i}`, text: `Homework ${i}`, status: 'done', subjectId: 'phys', date: '' }));
    const subjects = [{ id: 'phys', name: 'Physics 7A' }];
    const next = { id: 'n', text: 'Homework 9', status: 'nothing', subjectId: 'phys', date: '' };
    const e = estimateFor({ taskId: 'n', title: 'Homework 9', subjectId: 'phys', subjectName: 'Physics 7A' }, { history, todos } as never);
    return {
      e, total: totalFor(next as never, { subjects, history, todos } as never),
      set: totalFor({ ...next, estimatedMinutes: 200 } as never, { subjects, history, todos } as never),
    };
  });
  expect(r.e.source).toBe('course-type');
  expect(r.total.minutes).toBe(r.e.planningMinutes);
  expect(r.total.minutes).toBeGreaterThanOrEqual(r.e.lowerMinutes);
  expect(r.total.minutes).toBeLessThanOrEqual(r.e.upperMinutes);
  expect(r.total.basis).toBe(estimateLine(r.e));
  // Set by the student: kept, whatever the estimate says.
  expect(r.set.minutes).toBe(200);
  expect(ESTIMATOR_CONFIG.planningStep).toBe(5);
});

// ── Ranges as wide as the work varies ───────────────────────────────────────

test('ranges widen to how much the work varies (never narrower), and the planning length stays the middle of the plain range', () => {
  const steady = estimateAssignment(target, obs([90, 92, 95, 97, 100]));
  const plain = estimateAssignment(target, obs([90, 92, 95, 97, 100]), { ...ESTIMATOR_CONFIG, looWiden: false });
  expect(steady).toMatchObject({ lowerMinutes: plain.lowerMinutes, upperMinutes: plain.upperMinutes, planningMinutes: plain.planningMinutes });
  const erratic = obs([40, 150, 60, 200, 90]);
  const wide = estimateAssignment(target, erratic), narrow = estimateAssignment(target, erratic, { ...ESTIMATOR_CONFIG, looWiden: false });
  expect(wide.lowerMinutes).toBeLessThanOrEqual(narrow.lowerMinutes);
  expect(wide.upperMinutes).toBeGreaterThanOrEqual(narrow.upperMinutes);
  expect(wide.upperMinutes - wide.lowerMinutes).toBeGreaterThan(narrow.upperMinutes - narrow.lowerMinutes);
  expect(wide.planningMinutes).toBe(narrow.planningMinutes);
});

const past = (rows: [string, number][], subject = 'bio') => ({
  history: rows.map(([text, m], i): History => ({ id: `h${i}`, subject_id: subject, task_text: text, duration_seconds: m * 60, date: `2026-10-0${i + 1}` })),
  todos: [...new Set(rows.map(([text]) => text.replace(/ · \d+ of \d+$/, '')))].map((text, i) => ({ id: `t${i}`, text, status: 'done', subjectId: subject, date: '' }) as Todo),
});
const paper = { title: 'Paper Summary 9', subjectId: 'bio', subjectName: 'Cell Biology' };

test('app: past work of the same kind in the course, then the course, then what is typical', () => {
  const papers = past([['Paper Summary 1 · 1 of 2', 60], ['Paper Summary 1 · 2 of 2', 60], ['Paper Summary 2', 120], ['Paper Summary 3', 120], ['Lab 3', 30]]);
  // Two sittings are one paper of two hours.
  expect(estimateFor(paper, papers)).toMatchObject({ source: 'course-type', sampleSize: 3, medianMinutes: 120 });
  expect(planningAndLine(estimateFor(paper, papers)).basis).toMatch(/ · Based on your last 3 essays in Cell Biology$/);
  // Names that say nothing about the kind of work: the course's own work decides.
  expect(estimateFor({ ...paper, title: 'Week 4' }, past([['Week 1', 60], ['Week 2', 60], ['Week 3', 60]]))).toMatchObject({ source: 'course', sampleSize: 3 });
  expect(planningAndLine(estimateFor(paper, { history: [], todos: [] }))).toEqual({ minutes: 180, basis: '2–4h · Typical for an essay; Soma learns your pace' });
});

test('app: work not checked off yet is not a finished length', () => {
  const { history, todos } = past([['Lab 1', 20], ['Lab 2', 20], ['Lab 3', 20]]);
  expect(estimateFor({ title: 'Lab 4', subjectId: 'bio' }, { history, todos }).source).toBe('course-type');
  expect(estimateFor({ title: 'Lab 4', subjectId: 'bio' }, { history, todos: todos.map(t => ({ ...t, status: 'in_progress' as const })) }).source).toBe('typical');
});

test('app: asked by name or as the task itself, the answer is the same, Canvas group included', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const { setLocalSnapshot, normalizeSnapshot } = await import('/src/lib/canvasDeepSync.ts');
    const { estimateFor } = await import('/src/lib/estimates.ts');
    const { totalFor } = await import('/src/lib/taskSchedule.ts');
    const ids = [1, 2, 3, 4];
    setLocalSnapshot(normalizeSnapshot({
      kind: 'canvas', v: 1, host: 'school.instructure.com', syncedAt: new Date().toISOString(), courses: [{ id: 7, name: 'Biology' }],
      groups: [{ id: 10, courseId: 7, name: 'Weekly Work' }], assignments: ids.map(id => ({ id, courseId: 7, groupId: 10, name: `Unit ${id}` })), announcements: [],
    })!);
    const todos = ids.map(id => ({ id: `t${id}`, text: `Unit ${id}`, status: id < 4 ? 'done' : 'nothing', subjectId: 'bio', assignmentId: id, date: '' }));
    const history = [1, 2, 3].map(id => ({ id: `h${id}`, subject_id: 'bio', task_text: `Unit ${id}`, duration_seconds: 5400, date: `2026-10-0${id}` }));
    const rows = { history, todos } as never;
    return {
      byName: estimateFor({ title: 'Unit 4', subjectId: 'bio', subjectName: 'Biology' }, rows),
      byAssignment: estimateFor({ title: 'Unit 4', subjectId: 'bio', subjectName: 'Biology', assignmentId: 4 }, rows),
      task: totalFor(todos[3] as never, { subjects: [{ id: 'bio', name: 'Biology' }], history, todos } as never),
    };
  });
  expect(r.byName).toMatchObject({ source: 'course-group', sampleSize: 3 });
  expect(r.byAssignment).toEqual(r.byName);
  expect(r.task).toEqual({ minutes: r.byName.planningMinutes, basis: estimateLine(r.byName) });
});

test('app: one task on its own is still measured against all of the student’s work', async ({ page }) => {
  // Checking a block off asks about that task alone: without the rest it was measured against the typical lab, not theirs.
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const { tasksFrom } = await import('/src/lib/taskSchedule.ts');
    const done = [1, 2, 3].map(i => ({ id: `t${i}`, text: `Lab ${i}`, status: 'done', subjectId: 'bio', date: '' }));
    const next = { id: 'n', text: 'Lab 4', status: 'nothing', subjectId: 'bio', date: '', dueDate: '2027-01-08' };
    const snap = { subjects: [{ id: 'bio', name: 'Biology' }], sessions: [], todos: [...done, next], history: [1, 2, 3].map(i => ({ id: `h${i}`, subject_id: 'bio', task_text: `Lab ${i}`, duration_seconds: 1200, date: `2026-10-0${i}` })) };
    const [all] = tasksFrom(snap as never, 'u'), [alone] = tasksFrom({ ...snap, todos: [next] } as never, 'u', new Date(), snap.todos as never);
    return { all: all.total, alone: alone.total };
  });
  expect(r.all).toBeLessThan(60);
  expect(r.alone).toBe(r.all);
});
