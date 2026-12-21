import type { RemainingEffort } from './taskScheduler';

/**
 * Continuous replanning (Stage 4C): the pure rules. No reads, no writes, no
 * app imports, so node tests load it on its own. The work itself goes
 * through what already exists: the reschedule queue (reschedule.ts, one run
 * at a time per account across tabs) runs the one scheduler
 * (taskSchedule.runScheduler); remaining effort is taskScheduler's
 * remainingEffort; the question reuses the Focus card's "Before this" line.
 *
 * Responsibilities, as the Stage 4C brief splits them:
 *   A. events        REPLAN_EVENTS: what can change the plan, and where it is
 *                    already caught. Ticks never are.
 *   B. remaining     taskScheduler.remainingEffort (explicit, exhausted,
 *                    unknown, completed kept apart).
 *   C. eligibility   replanNow: which events start a run right away.
 *   D. preparation   planPrep.ts (shared with the forecast).
 *   E. simulation    taskScheduler.schedule (pure; the forecast's simulate).
 *   F. policy        REPLAN_POLICY: automatic vs the student's approval.
 *   G. execution     runScheduler's conditional writes (taskSchedule.ts).
 *   H. presentation  remainingQuestion: the one question, when it's needed.
 */

/** Where each event is caught and what it starts. `free`: also for Free; `pro`: the immediate run is Pro (the next existing trigger catches it for Free). */
export const REPLAN_EVENTS = {
  'focus-end': { caught: 'TimerContext soma_timer_stopped', run: 'pro', note: 'a Focus session ended: progress changed; the scheduler runs now (Pro) or on the next trigger' },
  'task-done': { caught: 'finish paths: Tasks, due card, setSittingDone, Soma chat, the question (clearFutureSittings)', run: 'free', note: 'future sittings come off; capacity freed. The runner never deletes a done one-off block (a record)' },
  'task-reopened': { caught: 'Tasks Undo, status change', run: 'free', note: 'the scheduler places it again from what is left' },
  'sitting-ended-unfinished': { caught: 'carryOver / missedGoesNext in runScheduler', run: 'free', note: 'the carried block takes what is left' },
  'remaining-set': { caught: 'storage.setRemaining (question, Tasks)', run: 'free', note: 'the student said: placed from that amount' },
  'estimate-exhausted': { caught: 'remainingEffort exhausted', run: 'free', note: 'no run of its own: sittings kept, nothing added; asked once after Focus' },
  'deadline-changed': { caught: 'Canvas/course-site due date change → reschedule', run: 'free', note: 'existing trigger' },
  'sitting-missed': { caught: 'missedGoesNext, dashboard reclaim', run: 'free', note: 'existing trigger' },
  'availability-changed': { caught: 'HoursChangePrompt (asks first)', run: 'free', note: 'moves only after the student confirms' },
  'calendar-changed': { caught: 'calendarClashes in runScheduler', run: 'free', note: 'a block under a new event moves whole or the student decides' },
} as const;
export type ReplanEvent = keyof typeof REPLAN_EVENTS;

/** Whether an event starts a scheduler run now. Free keeps every run it had; Pro adds the immediate ones. */
export function replanNow(event: ReplanEvent, pro: boolean): boolean {
  const e = REPLAN_EVENTS[event];
  if (event === 'estimate-exhausted') return false;
  return e.run === 'free' || pro;
}

/**
 * What replanning may change by itself, and what only the student may.
 * Automatic = inside the student's existing scheduling settings and what
 * they already told Soma to manage. Everything else waits for them.
 */
export const REPLAN_POLICY = {
  automatic: [
    'when the student finishes a task: its sittings still ahead come off (their own act)',
    'shorten or drop the latest unpinned sittings when less is left',
    'add sittings in open study hours when more is left (an amount the student gave, or the estimate)',
    'move an unpinned, unstarted sitting that lost its time',
    'keep an exhausted task’s sittings as they are (nothing added, nothing dropped)',
  ],
  approval: [
    'more study hours or a higher daily limit (HoursChangePrompt)',
    'moving a pinned or hand-placed sitting (it holds; Soma says it’s pinned)',
    'anything over a calendar event or personal time (needs-you entry)',
    'changing a length the student set (estimated_minutes is never written by replanning)',
    'scheduling work Soma doesn’t manage (Schedule on Tasks)',
    'taking off a pinned sitting of a done task',
  ],
} as const;

export type QuestionTask = {
  id: string; text: string; status: string; due?: number;
  effort: RemainingEffort;
  /** Revision the student answered Later to (server copy, or this device's). */
  deferred?: string;
};

/**
 * The one question after Focus: how much is left? Asked only when the
 * plan can't tell by itself:
 *   - the task is open and its remaining effort is exhausted (Focus or
 *     checked-off time reached the estimate, or the amount the student gave)
 *   - there was progress (never for untouched work)
 *   - no Focus is running on it now (never interrupts a session)
 *   - not answered Later for this revision (a new answer, then running out
 *     again, is a new revision)
 *   - the "Before this" line isn't already asking about it
 * One at a time: the soonest due. Unknown remaining (no estimate at all)
 * isn't asked here; it shows as "Check what's left" on Tasks.
 */
export function remainingQuestion(tasks: QuestionTask[], o: { liveTaskId?: string | null; liveText?: string | null; beforeTaskId?: string | null }): (QuestionTask & { key: string }) | null {
  const open = tasks.filter(t => t.status !== 'done' && t.effort.state === 'exhausted' && t.effort.progress > 0
    && t.id !== o.liveTaskId && t.text !== o.liveText && t.id !== o.beforeTaskId && t.deferred !== questionKey(t));
  open.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.id.localeCompare(b.id));
  return open[0] ? { ...open[0], key: questionKey(open[0]) } : null;
}
/** Per task and progress revision: the same unresolved state is asked once. */
export const questionKey = (t: Pick<QuestionTask, 'effort'>) => t.effort.revision.slice(0, 100);

/** Choices the question offers, in minutes; `done` and `later` beside them. */
export const LEFT_CHOICES = [30, 60, 120] as const;

/**
 * One tab asks at a time: a claim in this browser's storage, per account,
 * taken by the first tab that would show the question and kept while it's
 * shown (older than `ttl` is free again). Other tabs see it and stay quiet.
 */
export function claimQuestion(store: Pick<Storage, 'getItem' | 'setItem'>, userId: string, key: string, tab: string, now: number, ttl = 120_000): boolean {
  const k = `soma_remaining_claim:${userId}`;
  try {
    const cur = JSON.parse(store.getItem(k) ?? 'null') as { key?: string; tab?: string; at?: number } | null;
    if (cur && cur.tab !== tab && cur.key === key && typeof cur.at === 'number' && now - cur.at < ttl) return false;
    store.setItem(k, JSON.stringify({ key, tab, at: now }));
    return true;
  } catch { return true; }
}
