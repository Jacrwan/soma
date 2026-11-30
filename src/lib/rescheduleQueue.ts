/**
 * One queue for every trigger that moves study blocks (2026-11-30, the
 * "single ordered engine"). Kept free of app imports so tests load it on its
 * own; `reschedule.ts` wires it to the app.
 *
 * Before this, six paths moved blocks on their own: the task scheduler (with
 * calendar clashes), the within-day reclaim, the overrun at check-off,
 * Catch-Up, the study-hours change and the course-site recheck. Each kept its
 * own "running" flag, a trigger that came mid-run was handed the run already
 * under way (planned from data read before the trigger), and two tabs could
 * place the same task twice.
 *
 * The rules:
 * - Triggers enqueue; nothing moves blocks outside a queued run.
 * - One run at a time, in this tab and across tabs (`lock`, a Web Lock per
 *   account), so a second tab plans from what the first one saved.
 * - A trigger is answered by a run that *starts after it arrived*. One that
 *   comes mid-run waits for the next run, never the stale one.
 * - Waiting triggers run in one fixed order (ORDER): what the student just
 *   said or confirmed first, then the scheduler and calendar, then today's
 *   reclaim. Scheduler and reclaim triggers waiting together run once.
 * - One failing run rejects only its own callers; the queue goes on.
 */

/**
 * The fixed order. The student's own words win (owner's rule), so moves they
 * confirmed (study hours, Catch-Up) and the check-off they just made come
 * before anything Soma decides by itself. The scheduler (sittings, calendar
 * clashes, course-site and Canvas date changes) comes before the within-day
 * reclaim, which treats sittings as fixed and fills around them.
 */
export const ORDER = ['hours', 'catch-up', 'overrun', 'scheduler', 'reclaim'] as const;
export type TriggerKind = typeof ORDER[number];

/** Kinds where waiting triggers are run once for all of them. */
const COALESCE: ReadonlySet<TriggerKind> = new Set(['scheduler', 'reclaim']);

export type Trigger<T = unknown> = {
  kind: TriggerKind;
  userId: string;
  /** Why it was asked for ("course-site", "calendar", "load"…), for logs and tests. */
  reason?: string;
  /**
   * The work itself. Missing for 'scheduler', which runs the queue's
   * scheduler. It runs inside the queue and reads what it needs when it
   * starts, never before.
   */
  run?: () => Promise<T>;
};

/** Runs `fn` holding this account's reschedule lock (shared by every tab). */
export type Lock = <T>(userId: string, fn: () => Promise<T>) => Promise<T>;

type Waiter = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
type Entry = { kind: TriggerKind; userId: string; reasons: string[]; run?: () => Promise<unknown>; waiters: Waiter[]; seq: number };

export type QueueOptions = {
  /** The task scheduler: what a 'scheduler' trigger runs. */
  scheduler: (userId: string, reasons: string[]) => Promise<unknown>;
  lock?: Lock;
  /** After every run (for the "rescheduled" event and other tabs). */
  onRun?: (info: { kind: TriggerKind; userId: string; reasons: string[]; result?: unknown; error?: unknown }) => void;
};

export type RescheduleQueue = {
  enqueue: <T = unknown>(trigger: Trigger<T>) => Promise<T>;
  /** What's running and waiting now, in run order. */
  state: () => { running: TriggerKind | null; waiting: TriggerKind[] };
  /** Resolves once nothing is running or waiting. */
  idle: () => Promise<void>;
};

const noLock: Lock = (_userId, fn) => fn();

export function createRescheduleQueue(opts: QueueOptions): RescheduleQueue {
  const lock = opts.lock ?? noLock;
  const waiting: Entry[] = [];
  let running: Entry | null = null;
  // `active` is cleared in the same step the loop sees nothing left, so a
  // trigger that arrives right after always starts a new drain.
  let active = false;
  let draining: Promise<void> | null = null;
  let seq = 0;

  const next = (): Entry | undefined => {
    if (!waiting.length) return undefined;
    // Fixed order by kind; within a kind, first come first served.
    let best = 0;
    for (let i = 1; i < waiting.length; i++) {
      const a = ORDER.indexOf(waiting[i].kind), b = ORDER.indexOf(waiting[best].kind);
      if (a < b || (a === b && waiting[i].seq < waiting[best].seq)) best = i;
    }
    return waiting.splice(best, 1)[0];
  };

  async function drain() {
    for (let entry = next(); entry; entry = next()) {
      running = entry;
      const e = entry;
      // `running` is cleared before anyone hears the run is over: a listener
      // that checks the queue then (the dashboard's reclaim) must not see
      // this run as still going, or it waits for a run that never comes.
      let outcome: { result?: unknown; error?: unknown; failed: boolean };
      try {
        outcome = { result: await lock(e.userId, () => e.run ? e.run() : opts.scheduler(e.userId, e.reasons)), failed: false };
      } catch (error) {
        outcome = { error, failed: true };
      }
      running = null;
      for (const w of e.waiters) outcome.failed ? w.reject(outcome.error) : w.resolve(outcome.result);
      try { opts.onRun?.({ kind: e.kind, userId: e.userId, reasons: e.reasons, ...(outcome.failed ? { error: outcome.error } : { result: outcome.result }) }); }
      catch { /* a listener's error never stops the queue */ }
    }
    active = false;
  }

  function enqueue<T>(trigger: Trigger<T>): Promise<T> {
    if (trigger.kind !== 'scheduler' && !trigger.run) return Promise.reject(new Error(`A "${trigger.kind}" trigger needs its work.`));
    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter = { resolve: v => resolve(v as T), reject };
      const reason = trigger.reason ?? trigger.kind;
      // Join a waiting run of the same kind and account; never the one running,
      // which read the plan before this trigger came.
      const same = COALESCE.has(trigger.kind) ? waiting.find(w => w.kind === trigger.kind && w.userId === trigger.userId) : undefined;
      if (same) {
        same.waiters.push(waiter);
        if (!same.reasons.includes(reason)) same.reasons.push(reason);
        // The latest reclaim check is the one to run.
        if (trigger.run) same.run = trigger.run as () => Promise<unknown>;
      } else {
        waiting.push({ kind: trigger.kind, userId: trigger.userId, reasons: [reason], run: trigger.run as (() => Promise<unknown>) | undefined, waiters: [waiter], seq: seq++ });
      }
      if (!active) { active = true; draining = drain(); }
    });
  }

  return {
    enqueue,
    state: () => ({ running: running?.kind ?? null, waiting: [...waiting].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.seq - b.seq).map(w => w.kind) }),
    idle: async () => { while (active && draining) await draining; },
  };
}

/** How long a tab may hold the fallback lock before another may take it. */
const LEASE_MS = 120_000;

/**
 * The account's reschedule lock, shared by every tab of this browser: a Web
 * Lock where there is one (every current browser), else a lease in
 * localStorage. With neither (storage blocked), runs go one at a time in this
 * tab only.
 */
export function browserLock(prefix = 'soma-reschedule'): Lock {
  return async (userId, fn) => {
    const name = `${prefix}:${userId}`;
    const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    if (locks?.request) return locks.request(name, { mode: 'exclusive' }, () => fn()) as Promise<Awaited<ReturnType<typeof fn>>>;
    return leaseLock(name, fn);
  };
}

async function leaseLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const me = Math.random().toString(36).slice(2);
  const read = () => { try { return JSON.parse(localStorage.getItem(name) ?? 'null') as { owner: string; until: number } | null; } catch { return undefined; } };
  for (;;) {
    const held = read();
    if (held === undefined) return fn();   // no storage: this tab only
    if (!held || held.until < Date.now()) {
      try { localStorage.setItem(name, JSON.stringify({ owner: me, until: Date.now() + LEASE_MS })); } catch { return fn(); }
      // Another tab may have written at the same moment: the last write wins.
      await new Promise(r => setTimeout(r, 30));
      if (read()?.owner === me) break;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  try { return await fn(); }
  finally { try { if (read()?.owner === me) localStorage.removeItem(name); } catch { /* the lease runs out */ } }
}
