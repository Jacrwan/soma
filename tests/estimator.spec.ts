import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  ESTIMATOR_CONFIG, METHOD_VERSION, estimateAssignment, estimateLine, estimateMany, formatRange, normalizeHistory,
  recencyWeights, shapeRange, weightedPercentile, type Observation, type SessionRow, type TaskRow,
} from '../src/lib/estimator';
import { estimateFor } from '../src/lib/estimates';
import type { History } from '../src/components/DashboardV2/liveData';
import type { Todo } from '../src/types';

/**
 * The shared estimator (Stage 1, 2026-12-05): src/lib/estimator.ts, bundled
 * into extension/estimator.js. No AI; the same inputs give the same answer.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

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

// ── One implementation, app and extension ──────────────────────────────────

test('the bundled estimator is the app’s, as built from src/lib/estimator.ts', async () => {
  const { bundle } = await import('../extension/build-estimator.mjs');
  // Out of date: run `npm run build:extension-estimator` and commit extension/estimator.js.
  expect(await bundle()).toBe(read('extension/estimator.js'));
});

test('the app and the extension give the same estimate from the same rows, groups by Canvas id', () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/estimator.js'), ctx);
  const ext = ctx.somaEstimator as typeof import('../src/lib/estimator');
  const history: History[] = [
    { id: 'h1', subject_id: 'phys', task_text: 'Problem Set 1', duration_seconds: 5400, date: '2026-10-02', todo_id: 'p1' },
    { id: 'h2', subject_id: 'phys', task_text: 'Problem Set 2 · 1 of 2', duration_seconds: 3000, date: '2026-10-05' },
    { id: 'h3', subject_id: 'phys', task_text: 'Problem Set 2 · 2 of 2', duration_seconds: 3300, date: '2026-10-06' },
    { id: 'h4', subject_id: 'phys', task_text: 'Problem Set 3', duration_seconds: 6600, date: '2026-10-09', end_time: '2026-10-09T20:00:00' },
    { id: 'h5', subject_id: 'phys', task_text: 'Lab 1', duration_seconds: 7200, date: '2026-10-10' },
  ];
  const todos = [
    { id: 'p1', text: 'Problem Set 1', status: 'done', subjectId: 'phys', date: '', assignmentId: 101, canvasHost: 'school.instructure.com' },
    { id: 'p2', text: 'Problem Set 2', status: 'done', subjectId: 'phys', date: '', assignmentId: 102 },
    { id: 'p3', text: 'Problem Set 3', status: 'done', subjectId: 'phys', date: '', assignmentId: 103 },
    { id: 'l1', text: 'Lab 1', status: 'done', subjectId: 'phys', date: '' },
  ] as Todo[];
  const snapshots = [{ kind: 'canvas', host: 'school.instructure.com', groups: [{ id: 10, courseId: 7, name: 'Problem Sets' }], assignments: [101, 102, 103, 104].map(id => ({ id, courseId: 7, groupId: 10 })) }];
  const dir = ext.canvasDirectory(snapshots);
  const extObs = ext.normalizeHistory(history, todos.map(x => ({ id: x.id, text: x.text, status: x.status, subjectId: x.subjectId, assignmentId: x.assignmentId ?? null, canvasHost: x.canvasHost ?? null })), dir.groupOfTask);
  for (const [title, assignmentId] of [['Problem Set 4', 104], ['Lab 2', undefined], ['Midterm', undefined], ['Week 3 check-in', undefined]] as const) {
    const meta = { host: 'school.instructure.com', courseId: 7, assignmentId: assignmentId ?? 999, title, ...(assignmentId ? { groupId: 10, groupName: 'Problem Sets' } : {}) };
    const app = estimateFor({ title, subjectId: 'phys', subjectName: 'Physics 7A', assignmentId, canvasHost: 'school.instructure.com' }, { history, todos }, snapshots);
    const fromExt = ext.estimateAssignment(ext.targetOf(meta, { id: 'phys', name: 'Physics 7A' }), extObs);
    expect(JSON.parse(JSON.stringify(fromExt))).toEqual(JSON.parse(JSON.stringify(app)));
  }
  expect(estimateFor({ title: 'Problem Set 4', subjectId: 'phys', assignmentId: 104 }, { history, todos }, snapshots)).toMatchObject({ source: 'course-group', sampleSize: 3 });
  // Without the synced Canvas data there's no group: the kind decides, the same in both.
  expect(estimateFor({ title: 'Problem Set 4', subjectId: 'phys', assignmentId: 104 }, { history, todos })).toMatchObject({ source: 'course-type' });
});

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

// ── range-v5: a kind the student picked, and ranges as wide as the work varies ──

test('a kind the student picked counts: vague names are compared with past work of that kind, not with everything', () => {
  const s = (id: string, task: string, min: number, day: number, todo: string): History =>
    ({ id, subject_id: 'bio', task_text: task, duration_seconds: min * 60, date: `2026-10-${String(day).padStart(2, '0')}`, todo_id: todo });
  const history: History[] = [
    s('a', 'bio stuff 1', 40, 1, 'r1'), s('b', 'bio stuff 2', 45, 3, 'r2'), s('c', 'bio stuff 3', 35, 5, 'r3'),
    s('d', 'bio stuff 4', 130, 7, 'l1'), s('e', 'bio stuff 5', 120, 9, 'l2'), s('f', 'bio stuff 6', 125, 11, 'l3'),
  ];
  const todo = (id: string, n: number, chosenKind?: string) => ({ id, text: `bio stuff ${n}`, status: 'done', subjectId: 'bio', date: '', ...(chosenKind ? { chosenKind } : {}) }) as Todo;
  const picked = [todo('r1', 1, 'reading'), todo('r2', 2, 'reading'), todo('r3', 3, 'reading'), todo('l1', 4, 'lab'), todo('l2', 5, 'lab'), todo('l3', 6, 'lab'),
    { id: 'next', text: 'bio stuff 7', status: 'nothing', subjectId: 'bio', date: '', chosenKind: 'reading' } as Todo];
  const reading = estimateFor({ taskId: 'next', title: 'bio stuff 7', subjectId: 'bio' }, { history, todos: picked });
  expect(reading).toMatchObject({ source: 'course-type', kind: 'reading', sampleSize: 3 });
  expect(reading.upperMinutes).toBeLessThanOrEqual(60);
  // Nothing picked: readings and labs are one pool, and the range has to cover both.
  const unpicked = picked.map(t => ({ ...t, chosenKind: undefined }));
  const vague = estimateFor({ taskId: 'next', title: 'bio stuff 7', subjectId: 'bio' }, { history, todos: unpicked });
  expect(vague.source).toBe('course');
  expect(vague.upperMinutes - vague.lowerMinutes).toBeGreaterThan(reading.upperMinutes - reading.lowerMinutes);
});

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
