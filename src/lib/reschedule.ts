import { browserLock, createRescheduleQueue, type Trigger, type TriggerKind } from './rescheduleQueue';
import { raise, runScheduler, type RescheduleResult } from './taskSchedule';

/**
 * `reschedule(trigger)`: the one way anything moves study blocks
 * (2026-11-30). The rules and the fixed order are in rescheduleQueue.ts.
 *
 * Triggers and what they enqueue:
 * - 'scheduler': the task scheduler with calendar clashes (taskSchedule.ts).
 *   Asked for on dashboard load, after plan changes, a missed sitting, a
 *   Google Calendar change, the Tasks page and Task details, Plan it, and a
 *   course-site or Canvas due-date change, whichever page is open.
 * - 'reclaim': today's missed blocks (LiveDashboard runReclaim, dayReclaim.ts).
 * - 'overrun': the check-off of a block that ran late (finishOverrun).
 * - 'catch-up': Catch-Up's plan or the yesterday card, once accepted.
 * - 'hours': "Move them" after the study hours change (hoursChange.ts).
 */

export type { TriggerKind } from './rescheduleQueue';
export { ORDER } from './rescheduleQueue';

/** After a run in this tab: detail is { kind, reasons, result }. */
export const RESCHEDULED = 'soma_rescheduled';
/** Another tab of this browser moved blocks: read the plan again (don't reschedule). */
export const RESCHEDULED_ELSEWHERE = 'soma_rescheduled_elsewhere';

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('soma-reschedule') : null;
channel?.addEventListener('message', e => {
  const d = e.data as { userId?: unknown; kind?: unknown } | null;
  if (typeof d?.userId === 'string' && typeof d.kind === 'string') window.dispatchEvent(new CustomEvent(RESCHEDULED_ELSEWHERE, { detail: { userId: d.userId, kind: d.kind } }));
});

const changedPlan = (kind: TriggerKind, result: unknown) => {
  if (kind !== 'scheduler') return true;
  const r = result as RescheduleResult | undefined;
  return !!r && !!(r.moved.length || r.created || r.removed);
};

const queue = createRescheduleQueue({
  scheduler: userId => runScheduler(userId),
  lock: browserLock(),
  onRun: ({ kind, userId, reasons, result, error }) => {
    if (error) return;
    window.dispatchEvent(new CustomEvent(RESCHEDULED, { detail: { kind, reasons, result } }));
    if (changedPlan(kind, result)) try { channel?.postMessage({ userId, kind }); } catch { /* other tabs catch up on their next read */ }
  },
});

/**
 * Enqueue a trigger. Resolves with the result of a run that started after it
 * arrived. Never await this from inside a trigger's own `run`: that run would
 * wait for itself.
 */
export function reschedule(trigger: Trigger<RescheduleResult> & { kind: 'scheduler' }): Promise<RescheduleResult>;
export function reschedule<T>(trigger: Trigger<T>): Promise<T>;
export function reschedule<T>(trigger: Trigger<T>): Promise<T> {
  return queue.enqueue(trigger);
}

/** The task scheduler, through the queue. */
/** The student made it high priority: what's due keeps its time first, then its blocks move up. */
export async function raiseTask(userId: string, todoId: string): Promise<void> {
  await rescheduleTasks(userId, 'priority');
  raise(todoId);
  await rescheduleTasks(userId, 'priority-up');
}
export const rescheduleTasks = (userId: string, reason = 'plan') => reschedule({ kind: 'scheduler', userId, reason });

/** What's running and waiting (the dashboard's reclaim waits while the scheduler is on). */
export const rescheduleState = () => queue.state();
