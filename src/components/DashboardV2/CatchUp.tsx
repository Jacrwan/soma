import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildCatchUp, buildYesterday, catchUpDayName, workedYesterday, type CatchUpAssignment, type CatchUpItem, type CatchUpMove, type YesterdayRow } from '../../lib/catchUp';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { autoOfAssignment } from '../../lib/priorityContext';
import { listMoves, type MoveEntry } from '../../lib/moveLog';
import { keepWork, keptSince, MAX_SKIPS, skipsOf } from '../../lib/skips';
import { pinnedKeys } from '../../lib/pinnedBlocks';
import { storage } from '../../lib/storage';
import { TASKS_CHANGED, urgencyOf, type RescheduleResult } from '../../lib/taskSchedule';
import { effectiveRank } from '../../lib/taskScheduler';
import { subjectForCourse } from '../../lib/canvasDeepSync';
import { dismissedInSoma, doneInSoma, recordCanvasDone } from '../../lib/canvasCompletion';
import { formatClock, formatClockRange } from '../../lib/timeFormat';
import { dateAt, localDate, readPlan, setTaskStatus, toneOf, type Snapshot } from './liveData';
import type { LooseEnd } from './LooseEnds';
import type { PlanBlock } from './PlanEditor';
import styles from './CatchUp.module.css';

/**
 * What slipped and yesterday's leftovers (lib/catchUp.ts), each its own loose
 * end (LooseEnds.tsx): one thing, one time Soma picked for it, one press.
 * There was a Catch up button with the whole plan behind it until 2026-12-03.
 */

type Failed = { title: string; reason: string }[];
export type CatchUpSlots = {
  ends: LooseEnd[];
  /** What was just settled. */
  note: ReactNode;
  /** Yesterday's tasks with time logged; undefined until the plan loads. */
  worked?: Set<string>;
};
type Props = { onTasks: () => void; userId: string; origin: Date; onApply: (blocks: PlanBlock[]) => Promise<Failed>; children: (slots: CatchUpSlots) => ReactNode };

const read = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* remembered for this visit only */ } };
const spanOf = (time: string) => { const [a, z] = time.split('–').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; }); return z > a ? z - a : z + 1440 - a; };
const durOf = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m} min`;

/** Canvas work not handed in, under the student's own course. */
function assignments(): CatchUpAssignment[] {
  const subjects = storage.getSubjects(), marked = storage.getAssignmentStatus(), todos = storage.getTodos(), dismissed = storage.getDismissedTodos();
  return storage.getCachedAssignments().flatMap(a => {
    // Done in Soma here or on another device (Stage 4E D3), or handed in; or its task was deleted (D4).
    if (!a.dueAt || doneInSoma(a, todos, marked) || dismissedInSoma(a, dismissed)) return [];
    const subject = subjectForCourse(subjects, a.courseId, a.courseName);
    if (!subject || subject.archived) return [];
    return [{ id: a.id, ...(a.host ? { host: a.host } : {}), title: a.name, subjectId: subject.id, subject: subject.name, color: toneOf(subject.color), dueAt: a.dueAt, groupName: a.groupName, groupWeight: a.groupWeight, lateDueAt: a.lateDueAt, auto: autoOfAssignment(a.id, subject.id) }];
  });
}

export default function CatchUp({ onTasks, userId, origin, onApply, children }: Props) {
  const today = localDate(origin);
  const keys = { handled: `soma_yesterday_handled:${userId}`, placed: `soma_catchup_placed:${userId}`, dropped: `soma_dropped:${userId}` };
  const [dropped, setDropped] = useState(() => new Set(read<string[]>(`soma_dropped:${userId}`, [])));
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [handled, setHandled] = useState(() => new Set(read<string[]>(keys.handled, [])));
  // How many were put on each day, so no day takes more than a few of them.
  const [placed, setPlaced] = useState(() => read<Record<string, number>>(keys.placed, {}));
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const [moves, setMoves] = useState<MoveEntry[]>([]);
  const load = useCallback(() => readPlan(userId, origin, -7, 14).then(x => { setSnapshot(x); void listMoves(userId).then(setMoves); }).catch(() => { setSnapshot(null); setFailed(true); }), [userId, origin]);
  useEffect(() => {
    void load();
    // A scheduler run that changed the plan changes which times are open.
    const again = (e: Event) => { const d = (e as CustomEvent<RescheduleResult | null>).detail; if (!d || d.moved.length || d.created || d.removed) void load(); };
    window.addEventListener(TASKS_CHANGED, again);
    // Work just checked off is no longer behind.
    const listed = () => void load();
    const events = ['soma_todos_changed', CANVAS_CHANGED];
    events.forEach(e => window.addEventListener(e, listed));
    return () => { window.removeEventListener(TASKS_CHANGED, again); events.forEach(e => window.removeEventListener(e, listed)); };
  }, [load]);

  const settings = storage.getSomaSettings();
  const usedOn = Array.from({ length: 5 }, (_, d) => placed[localDate(dateAt(origin, d))] ?? 0);
  // What slipped or has no time, and for each on its own: where it goes and what that moves.
  const slipped = useMemo(() => {
    if (!snapshot) return null;
    const work = assignments(), base = { snapshot, assignments: work, settings, origin, usedOn, pins: pinnedKeys(userId, snapshot.sessions) };
    const all = buildCatchUp(base);
    const isToday = (due?: string) => !!due && localDate(new Date(due.length > 10 ? due : `${due}T12:00:00`)) === today;
    // Due today with no time is a loose end of its own already (DashboardV2).
    const dueToday = (p: CatchUpItem) => p.base === undefined && isToday(p.key.startsWith('a:') ? work.find(a => `a:${a.id}` === p.key)?.dueAt : snapshot.todos.find(t => `t:${t.id}` === p.key)?.dueDate);
    const items = [...all.planned, ...all.unplaced].filter(p => !dueToday(p) && !dropped.has(p.key));
    return items.map(p => {
      const only = { ...base, skipped: new Set(items.filter(o => o.key !== p.key).map(o => o.key)) };
      const find = (x: ReturnType<typeof buildCatchUp>) => x.planned.find(y => y.key === p.key);
      const moving = buildCatchUp(only), open = buildCatchUp({ ...only, still: true });
      // Open time first: missed work moves others only when its day has no room, work not due yet only when nothing else would do.
      const a = find(open), b = find(moving), alone = a && (!p.base || !b || a.day! <= b.day!) && a.minutes >= (b?.minutes ?? 0) ? open : moving;
      return { item: alone.planned.find(x => x.key === p.key) ?? p, moves: alone.moves, work: work.find(a => `a:${a.id}` === p.key) };
    });
  }, [snapshot, placed, dropped]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => snapshot ? buildYesterday(snapshot, origin, settings, handled) : [], [snapshot, handled]); // eslint-disable-line react-hooks/exhaustive-deps

  const worked = useMemo(() => snapshot ? workedYesterday(snapshot) : failed ? new Set<string>() : undefined, [snapshot, failed]);

  if (!slipped) return <>{children({ ends: [], note: null, worked })}</>;
  const urgency = (title: string) => urgencyOf(snapshot?.todos.find(t => t.text === title && t.status !== 'done'));
  const dayOf = (d: number) => d === 0 ? 'today' : d === 1 ? 'tomorrow' : catchUpDayName(d, origin);
  const ends = slipped.map(({ item: p, moves: aside0, work }): LooseEnd => {
    const todoId = p.base !== undefined && !work ? snapshot!.blocks.find(b => b.id === p.replaces)?.todoId : undefined, todo = snapshot!.todos.find(t => t.id === todoId);
    const skips = todoId && !todo?.dueDate ? skipsOf(moves, todoId, keptSince(userId, todoId)) : 0;
    const when = p.time ? p.day === 0 ? formatClock(p.time.split('–')[0]) : dayOf(p.day!) : '';
    const aside = aside0.length ? ` That moves ${aside0.map(m => `“${m.title}” to ${m.to.day === 0 ? formatClock(m.to.time.split('–')[0]) : dayOf(m.to.day)}`).join(', ')}.` : '';
    return {
      key: `slip-${p.key}`,
      rank: work ? effectiveRank({ text: p.title, dueDate: work.dueAt, auto: work.auto }) : urgency(p.title),
      text: <><strong>{p.title}</strong>. {skips >= MAX_SKIPS ? `You’ve skipped this ${skips} times. Keep it, or drop it?` : p.why}{p.time ? aside : ' There’s no room before then.'}</>,
      suggest: p.time
        ? { words: `${skips >= MAX_SKIPS ? 'Keep it:' : p.base ? 'Move to' : 'Schedule for'} ${when}`, label: `${p.base ? 'Move' : 'Schedule'} ${p.title}: ${dayOf(p.day!)} ${formatClockRange(p.time)}`, title: `${catchUpDayName(p.day!, origin)} ${formatClockRange(p.time)}, ${durOf(p.minutes)}`, disabled: saving, onClick: () => { if (todoId && skips >= MAX_SKIPS) keepWork(userId, todoId); void place(p, aside0); } }
        : { words: 'Open tasks', onClick: onTasks },
      done: { label: `It’s done: ${p.title}`, disabled: saving, onClick: () => void finish(p, work) },
      ...(skips >= MAX_SKIPS ? { leaveWords: 'Drop it', onLeave: () => void drop(p) } : {}),
    };
  });
  /** Where it goes, with whatever that moves, saved as Accept all saves a suggestion. */
  async function place(p: CatchUpItem, moves: CatchUpMove[]) {
    setSaving(true); setError('');
    // Blocks moved aside go first, so the work taking their time finds it free.
    const moved: PlanBlock[] = moves.flatMap(m => {
      const b = snapshot!.blocks.find(x => String(x.id) === String(m.blockId));
      return b ? [{ ...b, id: `catchup:${crypto.randomUUID()}`, time: m.to.time, minutes: m.to.time ? spanOf(m.to.time) : b.minutes, day: m.to.day, state: 'Proposal' as const, replaces: b.id, changeKind: 'move' as const, base: m.from, note: m.why }] : [];
    });
    try {
      const unsaved = await onApply([...moved, {
        id: `catchup:${crypto.randomUUID()}`, title: p.title, subject: p.subject, time: p.time!, minutes: p.minutes, color: p.color as PlanBlock['color'], state: 'Proposal', day: p.day!, note: 'Catch-up',
        ...(p.replaces !== undefined ? { replaces: p.replaces, changeKind: 'move' as const, ...(p.base ? { base: p.base } : {}) } : {}),
      }]);
      const date = localDate(dateAt(origin, p.day!)), next = { ...placed, [date]: (placed[date] ?? 0) + 1 };
      if (!unsaved.length) { setPlaced(next); write(keys.placed, Object.fromEntries(Object.entries(next).filter(([d]) => d >= today))); }
      setDone(unsaved.length ? `Couldn’t save “${p.title}”. It’s waiting above for you to accept.` : `“${p.title}” is ${dayOf(p.day!)} at ${formatClock(p.time!.split('–')[0])}.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please retry.'); }
    finally { setSaving(false); }
  }
  /** Off the plan; the task stays on the Tasks list. */
  async function drop(p: CatchUpItem) {
    setSaving(true); setError('');
    try {
      if (p.base && p.replaces !== undefined) await storage.deleteTodoSession(String(p.replaces));
      const next = new Set([...dropped, p.key]);
      setDropped(next); write(keys.dropped, [...next].slice(-100));
      setDone(`“${p.title}” is off your plan. It’s still on Tasks.`);
      window.dispatchEvent(new Event('soma_todos_changed'));
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please retry.'); }
    finally { setSaving(false); }
  }
  /** Checked off: the block that was missed, else the task or the Canvas work itself. */
  async function finish(p: CatchUpItem, work?: CatchUpAssignment) {
    const assignmentId = work?.id;
    setSaving(true); setError('');
    try {
      if (p.base && p.replaces !== undefined) {
        const unsaved = await onApply([{ id: `catchup:${crypto.randomUUID()}`, title: p.title, subject: p.subject, color: p.color as PlanBlock['color'], state: 'Proposal', time: p.base.time, minutes: 0, day: p.base.day, replaces: p.replaces, changeKind: 'complete', base: p.base }]);
        if (unsaved.length) throw new Error(`Couldn’t check off “${p.title}”. Please retry.`);
      } else if (assignmentId !== undefined) {
        // Saved on the account (Stage 4E D3), so other devices, the scheduler and the extension agree; this browser's mark is the quick copy.
        const a = storage.getCachedAssignments().find(x => x.id === assignmentId && (!work?.host || x.host === work.host));
        if (a) await recordCanvasDone(storage, userId, a, work?.subjectId, true, snapshot!.todos, today);
        storage.setAssignmentStatus({ ...storage.getAssignmentStatus(), [assignmentId]: 'done' });
        await storage.fetchAllTodos();
        window.dispatchEvent(new Event(CANVAS_CHANGED));
      } else {
        const todo = snapshot!.todos.find(t => `t:${t.id}` === p.key);
        if (!todo) throw new Error('That task is no longer there.');
        await setTaskStatus(userId, snapshot!, todo, 'done');
        await storage.fetchAllTodos();
        window.dispatchEvent(new Event('soma_todos_changed'));
      }
      setDone(`Checked off “${p.title}”.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please retry.'); }
    finally { setSaving(false); }
  }

  const yesterday = rows.map((r): LooseEnd => ({
    key: `y-${r.key}`, rank: urgency(r.title),
    text: `Yesterday you put in ${durOf(r.did)} on ${r.title}${r.rest ? `; about ${durOf(r.rest)} is left.` : `, ${r.did >= r.planned ? `of ${durOf(r.planned)} planned` : `nearly all of the ${durOf(r.planned)} planned`}. It’s still open.`}`,
    suggest: r.add
      ? { words: `Add ${durOf(r.add.minutes)} ${r.add.day ? 'tomorrow' : `at ${formatClock(r.add.time.split('–')[0])}`}`, label: `Add ${durOf(r.add.minutes)} for ${r.title}`, title: `${r.add.day ? 'Tomorrow' : 'Today'} ${formatClockRange(r.add.time)}`, disabled: saving, onClick: () => void settle(r, 'add') }
      : { words: 'Open tasks', onClick: onTasks },
    done: { label: `It’s done: ${r.title}`, disabled: saving, onClick: () => void settle(r, 'done') },
  }));
  const note = done || error ? <>{done && <p className={styles.yesterdayDone} role="status">{done}</p>}{error && <p role="alert" className={styles.error}>{error}</p>}</> : null;
  async function settle(r: YesterdayRow, how: 'done' | 'add') {
    setSaving(true); setError('');
    const base = { title: r.title, subject: r.subject, color: r.color, state: 'Proposal' as const };
    const blocks: PlanBlock[] = how === 'done'
      ? r.blocks.map(b => ({ ...base, id: `yesterday:${crypto.randomUUID()}`, time: b.base.time, minutes: 0, day: -1, replaces: b.id, changeKind: 'complete', base: b.base }))
      : r.add ? [{ ...base, id: `yesterday:${crypto.randomUUID()}`, time: r.add.time, minutes: r.add.minutes, day: r.add.day, note: 'The rest of yesterday’s work' }] : [];
    try {
      const unsaved = await onApply(blocks);
      const next = new Set([...handled, ...r.keys]);
      setHandled(next); write(keys.handled, [...next].slice(-100));
      setDone(unsaved.length ? `Couldn’t save “${r.title}”. It’s waiting above for you to accept.` : how === 'done' ? `Checked off “${r.title}”.` : `Added ${durOf(r.add!.minutes)} for “${r.title}”${r.add!.day ? ' tomorrow' : ''}.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please retry.'); }
    finally { setSaving(false); }
  }
  return <>{children({ ends: [...yesterday, ...ends], note, worked })}</>;
}
