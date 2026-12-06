import { test, expect } from '@playwright/test';
import { buildCatchUp, buildYesterday, workedYesterday, type CatchUpAssignment } from '../src/lib/catchUp';
import type { LiveBlock, Snapshot } from '../src/components/DashboardV2/liveData';
import type { SomaSettings } from '../src/lib/storage';
import type { Todo } from '../src/types';

/**
 * Catch-Up (2026-10-29): a plan for a student who fell behind, with no AI
 * call, and the yesterday card. Soma decides; nothing is checked off for them.
 */

const settings = { studyWindow: { start: '08:00', end: '23:00' }, chunks: { min: 30 }, theme: 'light', timeFormat: '12h' } as SomaSettings;
const origin = new Date(2026, 9, 29, 0, 0);               // Thu, Oct 29
const morning = new Date(2026, 9, 29, 9, 0);
const subjects = [{ id: 'math', name: 'MATH 221', color: '#42a5f5', totalTimeToday: 0 }, { id: 'phys', name: 'PHYSICS 5A', color: '#66bb6a', totalTimeToday: 0 }] as Snapshot['subjects'];
const snap = (blocks: LiveBlock[] = [], todos: Todo[] = []): Snapshot => ({ blocks, subjects, todos, sessions: [], history: [], calendarError: '', items: [] });
const todo = (id: string, text: string, extra: Partial<Todo> = {}): Todo => ({ id, text, status: 'nothing', subjectId: 'math', date: '2026-10-27', ...extra } as Todo);
const block = (id: string, todoId: string, title: string, day: number, extra: Partial<LiveBlock> = {}): LiveBlock => ({ id, todoId, title, subject: 'MATH 221', subjectId: 'math', time: '15:00–16:00', minutes: 60, color: 'blue', state: 'Planned', day, ...extra } as LiveBlock);
const canvas = (id: number, title: string, dueAt: Date, extra: Partial<CatchUpAssignment> = {}): CatchUpAssignment => ({ id, title, subjectId: 'math', subject: 'MATH 221', color: 'blue', dueAt: dueAt.toISOString(), ...extra });

test('a block that didn’t happen moves forward instead of making a copy; one with time logged is left for the yesterday card', () => {
  const plan = buildCatchUp({
    snapshot: snap([block('s1', 't1', 'Problem set 5', -2), block('s2', 't2', 'Lab 6', -1, { actualSeconds: 1200 })], [todo('t1', 'Problem set 5'), todo('t2', 'Lab 6')]),
    assignments: [], settings, origin, now: morning,
  });
  expect(plan.planned.map(p => p.title)).toEqual(['Problem set 5']);
  expect(plan.planned[0]).toMatchObject({ replaces: 's1', base: { day: -2, time: '15:00–16:00' }, day: 0, time: '09:00–10:00' });
  expect(plan.planned[0].why).toBe('Planned for Tuesday and didn’t happen.');
  expect(plan.behind).toBe(1);
});

test('work already back on the plan or checked off isn’t caught up again', () => {
  const plan = buildCatchUp({
    snapshot: snap(
      [block('s1', 't1', 'Reading 4.4', -2), block('s2', 't1', 'Reading 4.4', 1), block('s4', 't4', 'Quiz prep', -1, { state: 'Completed' })],
      [todo('t1', 'Reading 4.4'), todo('t4', 'Quiz prep', { status: 'done' })],
    ),
    assignments: [], settings, origin, now: morning,
  });
  expect(plan.planned).toEqual([]);
  expect(plan.skipped).toEqual([]);
});

// 2026-11-30: each block is its own work, so a same-named copy checked off
// doesn't hide one that wasn't.
test('a missed block is caught up even when a same-named copy is done', () => {
  const plan = buildCatchUp({
    snapshot: snap([block('s3', 't3', 'HW 6', -1)], [todo('t3', 'HW 6'), todo('t3b', 'HW 6', { status: 'done' })]),
    assignments: [], settings, origin, now: morning,
  });
  expect(plan.planned.map(p => p.title)).toEqual(['HW 6']);
});

test('overdue goes first, then by due day, and what counts for more breaks a tie', () => {
  const plan = buildCatchUp({
    snapshot: snap(), settings, origin, now: morning,
    assignments: [
      canvas(1, 'Due Sat', new Date(2026, 9, 31, 23, 59)),
      canvas(2, 'Small Fri', new Date(2026, 9, 30, 23, 59), { groupWeight: 5 }),
      canvas(3, 'Late', new Date(2026, 9, 26, 23, 59), { lateDueAt: new Date(2026, 9, 31, 23, 59).toISOString(), groupName: 'Homework', groupWeight: 20 }),
      canvas(4, 'Big Fri', new Date(2026, 9, 30, 23, 59), { groupWeight: 30 }),
    ],
  });
  expect(plan.planned.map(p => p.title)).toEqual(['Late', 'Big Fri', 'Small Fri', 'Due Sat']);
  expect(plan.planned.find(p => p.title === 'Late')!.why).toBe('Was due Monday. Canvas still takes it until Saturday. Homework is 20% of your grade.');
  expect(plan.behind).toBe(1);
});

test('three things a day at most, never after the due day, and "move one to tomorrow" lowers today', () => {
  const four = [1, 2, 3, 4].map(n => canvas(n, `Overdue ${n}`, new Date(2026, 9, 27, 23, 59)));
  const plan = buildCatchUp({ snapshot: snap(), assignments: four, settings, origin, now: morning });
  expect(plan.planned.map(p => p.day)).toEqual([0, 0, 0, 1]);
  expect(plan.lastDay).toBe(1);
  const lighter = buildCatchUp({ snapshot: snap(), assignments: four, settings, origin, now: morning, todayCap: 2 });
  expect(lighter.planned.map(p => p.day)).toEqual([0, 0, 1, 1]);

  // Due today with today already full: nowhere it can go before it's due.
  const dueToday = canvas(9, 'Due tonight', new Date(2026, 9, 29, 23, 59));
  const full = buildCatchUp({ snapshot: snap(), assignments: [...four.slice(0, 3), dueToday], settings, origin, now: morning, todayCap: 0 });
  expect(full.unplaced.map(p => p.title)).toEqual(['Due tonight']);
});

test('not worth it: very late Canvas work with no late window, and their own undated task from days ago; both can come back', () => {
  const input = {
    snapshot: snap([block('s1', 't1', 'Flashcards', -4)], [todo('t1', 'Flashcards')]),
    assignments: [canvas(1, 'Discussion post', new Date(2026, 9, 20, 23, 59)), canvas(2, 'Still open', new Date(2026, 9, 20, 23, 59), { lateDueAt: new Date(2026, 10, 1).toISOString() })],
    settings, origin, now: morning,
  };
  const plan = buildCatchUp(input);
  expect(plan.skipped.map(s => s.title).sort()).toEqual(['Discussion post', 'Flashcards']);
  expect(plan.planned.map(p => p.title)).toEqual(['Still open']);
  const back = buildCatchUp({ ...input, restored: new Set(['a:1']), skipped: new Set(['a:2']) });
  expect(back.planned.map(p => p.title)).toEqual(['Discussion post']);
  expect(back.skipped.map(s => s.title).sort()).toEqual(['Flashcards', 'Still open']);
});

test('Canvas work that already has a task isn’t listed twice', () => {
  const plan = buildCatchUp({
    snapshot: snap([], [todo('t1', 'Problem set 6 · 1 of 2', { date: '2026-10-30' })]),
    assignments: [canvas(1, 'Problem set 6', new Date(2026, 9, 30, 23, 59))], settings, origin, now: morning,
  });
  expect(plan.planned).toEqual([]);
});

test('long work that won’t fit whole gets a first hour', () => {
  const evening = new Date(2026, 9, 29, 21, 30);
  const plan = buildCatchUp({ snapshot: snap([], [todo('t1', 'Essay', { dueDate: '2026-10-29', estimatedMinutes: 120 })]), assignments: [], settings, origin, now: evening });
  expect(plan.unplaced).toEqual([]);
  expect(plan.planned[0]).toMatchObject({ minutes: 60, time: '21:30–22:30' });
  expect(plan.planned[0].why).toContain('A first hour now');
});

test('yesterday card: logged but unchecked work gets the rest today; nothing is checked off', () => {
  const rows = buildYesterday(
    snap([block('s1', 't1', 'HW 4', -1, { minutes: 60, actualSeconds: 40 * 60 }), block('s2', 't2', 'Reading', -1, { actualSeconds: 60 }), block('s3', 't3', 'Lab', -1, { minutes: 30, actualSeconds: 45 * 60 })],
      [todo('t1', 'HW 4'), todo('t2', 'Reading'), todo('t3', 'Lab')]),
    origin, settings, new Set(), morning,
  );
  expect(rows.map(r => [r.title, r.did, r.rest, r.time, r.day])).toEqual([['HW 4', 40, 20, '09:00–09:20', 0], ['Lab', 45, 0, '', 1]]);
  // Handled once, it doesn't come back.
  expect(buildYesterday(snap([block('s1', 't1', 'HW 4', -1, { actualSeconds: 2400 })], [todo('t1', 'HW 4')]), origin, settings, new Set(['y:s1']), morning)).toEqual([]);
});

// 2026-12-02: one homework in three blocks was three rows, each asking for a
// made-up "last 20 min" though more than the planned time had been put in.
test('yesterday card: blocks of the same work are one row, and nothing is left once the planned time is in', () => {
  const t = (id: string) => todo(id, 'Math 53 homework: 16.5, 16.6, 16.7, 16.8');
  const b = (id: string, minutes: number, did: number, extra: Partial<LiveBlock> = {}) => block(id, `t-${id}`, 'Math 53 homework: 16.5, 16.6, 16.7, 16.8', -1, { minutes, actualSeconds: did * 60, ...extra });
  const blocks = [b('a', 40, 107), b('b', 65, 174), b('c', 45, 121)], todos = blocks.map(x => t(x.todoId!));
  const rows = buildYesterday(snap(blocks, todos), origin, settings, new Set(), morning);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ did: 402, planned: 150, rest: 0, time: '', keys: ['y:a', 'y:b', 'y:c'] });
  expect(rows[0].blocks.map(x => x.id)).toEqual(['a', 'b', 'c']);
  // Part of it left: one session for what's left in all, not one per block.
  const part = buildYesterday(snap([b('a', 60, 30), b('b', 60, 45)], todos), origin, settings, new Set(), morning);
  expect(part.map(r => [r.did, r.rest, r.time])).toEqual([[75, 45, '09:00–09:45']]);
  // Blocks of one task are checked off once.
  const same = buildYesterday(snap([b('a', 60, 30), b('b', 60, 45, { todoId: 't-a' })], todos), origin, settings, new Set(), morning);
  expect(same[0].blocks).toHaveLength(1);
  // Today already carries some of those sections on: nothing to suggest. A reading of them is other work.
  const on = (title: string) => buildYesterday(snap([...blocks, block('d', 't-d', title, 0)], [...todos, todo('t-d', title)]), origin, settings, new Set(), morning).length;
  expect(on('Math 53 homework: 16.6, 16.7, 16.8')).toBe(0);
  expect(on('Math 53 reading: 16.6')).toBe(1);
  expect(on('Math 53 homework: 16.9')).toBe(1);
});

test('what was worked on yesterday did happen', () => {
  expect([...workedYesterday(snap([block('a', 't1', 'HW', -1, { actualSeconds: 1800 }), block('b', 't2', 'Lab', -1), block('c', 't3', 'Quiz', 0, { actualSeconds: 1800 })]))]).toEqual(['t1']);
});

test('a day at the student’s most study is full: what doesn’t fit goes to the next', () => {
  const missed = [1, 2, 3, 4].map(n => block(`s${n}`, `t${n}`, `Work ${n}`, -1));
  const plan = buildCatchUp({
    snapshot: snap([...missed, block('p', 'tp', 'Planned today', 0, { time: '18:00–19:00', minutes: 60 })], [...[1, 2, 3, 4].map(n => todo(`t${n}`, `Work ${n}`)), todo('tp', 'Planned today')]),
    assignments: [], settings: { ...settings, schedule: { maxPerDay: 120 } } as SomaSettings, origin, now: morning,
  });
  const on = (d: number) => plan.planned.filter(p => p.day === d).reduce((n, p) => n + p.minutes, 0);
  expect(on(0)).toBeLessThanOrEqual(60);
  expect(on(1)).toBeLessThanOrEqual(120);
  expect(plan.planned).toHaveLength(4);
});

test('days that already took a few of them are passed over', () => {
  const plan = buildCatchUp({ snapshot: snap([block('s1', 't1', 'Work 1', -1)], [todo('t1', 'Work 1')]), assignments: [], settings, origin, now: morning, usedOn: [3, 3, 0, 0, 0] });
  expect(plan.planned[0].day).toBe(2);
});

// Stage 4E D5 (2026-12-06): a yesterday row settled on one device must not be
// offered again on another, whose browser never saw that tap. Verified that
// the plan itself says so: "Add" puts a block for the work on today or
// tomorrow, "It's done" checks the blocks off, and both are read back from the
// account. The handled list in this browser is only a quick copy.
test('yesterday card: settled on another device (empty handled list here), it stays settled; unrelated new work doesn’t hide it', () => {
  const y = block('s1', 't1', 'HW 4', -1, { minutes: 60, actualSeconds: 40 * 60 });
  const fresh = new Set<string>();
  // Not settled anywhere: offered.
  expect(buildYesterday(snap([y], [todo('t1', 'HW 4')]), origin, settings, fresh, morning).map(r => r.title)).toEqual(['HW 4']);
  // "Add 20 min today" on device A saved a block for the same work: device B, with nothing in its handled list, offers nothing.
  const added = block('n1', 't1', 'HW 4', 0, { time: '09:00–09:20', minutes: 20 });
  expect(buildYesterday(snap([y, added], [todo('t1', 'HW 4')]), origin, settings, fresh, morning)).toEqual([]);
  // The same, saved by title in the course (no task link yet), also counts.
  const byName = block('n2', '', 'HW 4', 1, { todoId: undefined, time: '10:00–10:20', minutes: 20 });
  expect(buildYesterday(snap([y, byName], [todo('t1', 'HW 4')]), origin, settings, fresh, morning)).toEqual([]);
  // "It's done" on device A checked the block off: nothing here either.
  expect(buildYesterday(snap([{ ...y, state: 'Completed' }], [todo('t1', 'HW 4')]), origin, settings, fresh, morning)).toEqual([]);
  // A new block for other work (another task, another name) doesn't hide it.
  const other = block('o1', 't9', 'Lab 7', 0, { time: '11:00–12:00' });
  expect(buildYesterday(snap([y, other], [todo('t1', 'HW 4'), todo('t9', 'Lab 7')]), origin, settings, fresh, morning).map(r => r.title)).toEqual(['HW 4']);
  // Nor does the same name in another course.
  const otherCourse = block('o2', 't8', 'HW 4', 0, { subjectId: 'phys', subject: 'PHYSICS 5A', time: '13:00–14:00' });
  expect(buildYesterday(snap([y, otherCourse], [todo('t1', 'HW 4'), todo('t8', 'HW 4', { subjectId: 'phys' })]), origin, settings, fresh, morning).map(r => r.title)).toEqual(['HW 4']);
});
