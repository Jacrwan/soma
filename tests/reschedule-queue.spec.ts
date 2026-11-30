import { test, expect } from '@playwright/test';
import { createRescheduleQueue, ORDER, type Lock } from '../src/lib/rescheduleQueue';
import { checkMoveAt } from '../src/lib/placementRules';

/**
 * One queue for every trigger that moves study blocks (2026-11-30): the
 * scheduler, calendar clashes, within-day reclaim, overrun, Catch-Up, the
 * study-hours change and the course-site recheck all enqueue through
 * `reschedule(trigger)` (src/lib/reschedule.ts) instead of running on their own.
 */

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
/** A promise the test resolves by hand. */
function gate() { let open!: () => void; const p = new Promise<void>(r => { open = r; }); return { p, open }; }
/** One lock per account, shared like a Web Lock between tabs. */
function sharedLock(): Lock {
  const tails = new Map<string, Promise<unknown>>();
  return (userId, fn) => {
    const before = tails.get(userId) ?? Promise.resolve();
    const run = before.then(() => fn());
    tails.set(userId, run.catch(() => undefined));
    return run;
  };
}

test('a trigger that comes mid-run gets a fresh run, not the one under way', async () => {
  // Before: rescheduleTasks handed a second caller the run already in flight,
  // planned from data read before its change.
  const data = { due: '11-20' };
  const hold = gate();
  let runs = 0;
  const q = createRescheduleQueue({ scheduler: async () => { const seen = data.due; runs++; if (runs === 1) await hold.p; return seen; } });
  const first = q.enqueue({ kind: 'scheduler', userId: 'u', reason: 'load' });
  await tick();
  data.due = '11-18';                          // a course site moves the date mid-run
  const second = q.enqueue({ kind: 'scheduler', userId: 'u', reason: 'course-site' });
  hold.open();
  expect(await first).toBe('11-20');
  expect(await second).toBe('11-18');
  expect(runs).toBe(2);
});

test('triggers waiting together run once; the next one after that runs again', async () => {
  const hold = gate();
  const reasons: string[][] = [];
  const q = createRescheduleQueue({ scheduler: async (_u, r) => { reasons.push([...r]); if (reasons.length === 1) await hold.p; return reasons.length; } });
  const a = q.enqueue({ kind: 'scheduler', userId: 'u', reason: 'load' });
  await tick();
  const b = q.enqueue({ kind: 'scheduler', userId: 'u', reason: 'calendar' });
  const c = q.enqueue({ kind: 'scheduler', userId: 'u', reason: 'missed' });
  expect(q.state()).toEqual({ running: 'scheduler', waiting: ['scheduler'] });
  hold.open();
  expect([await a, await b, await c]).toEqual([1, 2, 2]);
  expect(reasons).toEqual([['load'], ['calendar', 'missed']]);
});

test('waiting triggers run in one fixed order: the student\'s words first, then the scheduler, then today\'s reclaim', async () => {
  expect([...ORDER]).toEqual(['hours', 'catch-up', 'overrun', 'scheduler', 'reclaim']);
  const hold = gate();
  const log: string[] = [];
  const job = (name: string) => async () => { log.push(name); return name; };
  const q = createRescheduleQueue({ scheduler: async () => { log.push('scheduler'); if (log.length === 1) await hold.p; return 'scheduler'; } });
  const all = [q.enqueue({ kind: 'scheduler', userId: 'u' })];
  await tick();
  // Arrive in the "wrong" order while the first run holds the queue.
  all.push(q.enqueue({ kind: 'reclaim', userId: 'u', run: job('reclaim') }));
  all.push(q.enqueue({ kind: 'scheduler', userId: 'u', reason: 'course-site' }));
  all.push(q.enqueue({ kind: 'catch-up', userId: 'u', run: job('catch-up') }));
  all.push(q.enqueue({ kind: 'overrun', userId: 'u', run: job('overrun') }));
  all.push(q.enqueue({ kind: 'hours', userId: 'u', run: job('hours') }));
  expect(q.state().waiting).toEqual(['hours', 'catch-up', 'overrun', 'scheduler', 'reclaim']);
  hold.open();
  await Promise.all(all);
  expect(log).toEqual(['scheduler', 'hours', 'catch-up', 'overrun', 'scheduler', 'reclaim']);
});

test('nothing runs at the same time, and one failing run doesn\'t stop the rest', async () => {
  let inside = 0, most = 0;
  const work = (fail = false) => async () => { inside++; most = Math.max(most, inside); await tick(5); inside--; if (fail) throw new Error('save failed'); return 'ok'; };
  const q = createRescheduleQueue({ scheduler: work() });
  const results = await Promise.allSettled([
    q.enqueue({ kind: 'hours', userId: 'u', run: work(true) }),
    q.enqueue({ kind: 'scheduler', userId: 'u' }),
    q.enqueue({ kind: 'reclaim', userId: 'u', run: work() }),
  ]);
  expect(results.map(r => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  expect(most).toBe(1);
  await q.idle();
  expect(q.state()).toEqual({ running: null, waiting: [] });
});

test('when a run is announced, the queue no longer counts it as running', async () => {
  // The dashboard's reclaim waits while the scheduler runs and checks again
  // when it hears the run is over; it saw "still running" and waited for a
  // minute (tests/reclaim-ui.spec.ts caught it).
  const seen: (string | null)[] = [];
  const q = createRescheduleQueue({ scheduler: async () => 'done', onRun: () => seen.push(q.state().running) });
  await q.enqueue({ kind: 'scheduler', userId: 'u' });
  expect(seen).toEqual([null]);
});

test('a non-scheduler trigger without its work is refused', async () => {
  const q = createRescheduleQueue({ scheduler: async () => 'x' });
  await expect(q.enqueue({ kind: 'hours', userId: 'u' })).rejects.toThrow(/needs its work/);
});

test('two tabs sharing the account lock never place the same task twice', async () => {
  // A tiny "database" and a scheduler that, like the real one, reads the
  // task's sittings and inserts one when it has none, with a pause between.
  const sittings: string[] = [];
  const scheduler = (tab: string) => async () => {
    const have = sittings.length;
    await tick(10);                            // reading the plan, the calendar…
    if (!have) sittings.push(`sitting from ${tab}`);
    return have;
  };
  // Without a shared lock (each tab on its own) both read "none" and both insert.
  const looseA = createRescheduleQueue({ scheduler: scheduler('A') }), looseB = createRescheduleQueue({ scheduler: scheduler('B') });
  await Promise.all([looseA.enqueue({ kind: 'scheduler', userId: 'u' }), looseB.enqueue({ kind: 'scheduler', userId: 'u' })]);
  expect(sittings).toHaveLength(2);

  sittings.length = 0;
  const lock = sharedLock();
  const tabA = createRescheduleQueue({ scheduler: scheduler('A'), lock }), tabB = createRescheduleQueue({ scheduler: scheduler('B'), lock });
  await Promise.all([tabA.enqueue({ kind: 'scheduler', userId: 'u' }), tabB.enqueue({ kind: 'scheduler', userId: 'u' })]);
  expect(sittings).toEqual(['sitting from A']);
});

test('movers on their own skip a deadline already passed, and keep every other rule', () => {
  // Overdue work may still move later (it can't get more late); work due at
  // 5 PM may not move to 6 PM.
  expect(checkMoveAt({ start: 600, end: 660, dueAbs: 500 }, 540)).toBeNull();
  expect(checkMoveAt({ start: 18 * 60, end: 19 * 60, dueAbs: 17 * 60 }, 9 * 60)).toMatch(/after it’s due/);
  expect(checkMoveAt({ start: 600, end: 630, dueAbs: 500, wasMinutes: 60 }, 540)).toMatch(/lose 30 min/);
  expect(checkMoveAt({ start: 600, end: 660, pinned: true }, 540)).toMatch(/set its time/);
});
