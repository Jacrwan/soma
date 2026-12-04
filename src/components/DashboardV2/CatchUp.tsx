import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildCatchUp, buildYesterday, catchUpDayName, workedYesterday, type CatchUpAssignment, type CatchUpItem, type YesterdayRow } from '../../lib/catchUp';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { autoOfAssignment } from '../../lib/priorityContext';
import { storage } from '../../lib/storage';
import { TASKS_CHANGED, urgencyOf, type RescheduleResult } from '../../lib/taskSchedule';
import { subjectForCourse } from '../../lib/canvasDeepSync';
import { formatClock, formatClockRange } from '../../lib/timeFormat';
import { localDate, readPlan, toneOf, type Snapshot } from './liveData';
import type { LooseEnd } from './LooseEnds';
import type { PlanBlock } from './PlanEditor';
import dash from './DashboardV2.module.css';
import styles from './CatchUp.module.css';

/**
 * Yesterday's leftovers and Catch-Up (lib/catchUp.ts), as parts the dashboard
 * puts among today's loose ends (LooseEnds.tsx), and the plan Catch up opens. Accepted in one tap, and saved the way Accept all
 * saves Soma's suggestions. What the student skipped is remembered in this
 * browser only.
 */

type Failed = { title: string; reason: string }[];
export type CatchUpSlots = {
  /** Catch up and yesterday's leftovers, as loose ends. */
  ends: LooseEnd[];
  /** What was just settled. */
  note: ReactNode;
  /** The plan Catch up opens. */
  panel: ReactNode;
  /** Yesterday's tasks with time logged; undefined until the plan loads. */
  worked?: Set<string>;
};
type Props = { onTasks: () => void; userId: string; origin: Date; onApply: (blocks: PlanBlock[]) => Promise<Failed>; children: (slots: CatchUpSlots) => ReactNode };

const read = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* remembered for this visit only */ } };
const daysApart = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000);
const spanOf = (time: string) => { const [a, z] = time.split('–').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; }); return z > a ? z - a : z + 1440 - a; };
const durOf = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m} min`;

/** Canvas work not handed in, under the student's own course. */
function assignments(): CatchUpAssignment[] {
  const subjects = storage.getSubjects(), marked = storage.getAssignmentStatus();
  return storage.getCachedAssignments().flatMap(a => {
    if (!a.dueAt || a.submittedAt || (marked[a.id] ?? a.status) === 'done') return [];
    const subject = subjectForCourse(subjects, a.courseId, a.courseName);
    if (!subject || subject.archived) return [];
    return [{ id: a.id, title: a.name, subjectId: subject.id, subject: subject.name, color: toneOf(subject.color), dueAt: a.dueAt, groupName: a.groupName, groupWeight: a.groupWeight, lateDueAt: a.lateDueAt, auto: autoOfAssignment(a.id, subject.id) }];
  });
}

export default function CatchUp({ onTasks, userId, origin, onApply, children }: Props) {
  const today = localDate(origin);
  const keys = { seen: `soma_catchup_seen:${userId}`, skips: `soma_catchup_skips:${userId}`, handled: `soma_yesterday_handled:${userId}` };
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  // Days since the dashboard was last opened in this browser, read once.
  const [away] = useState(() => { const last = read<string>(keys.seen, ''); return last ? daysApart(last, today) : 0; });
  useEffect(() => { write(keys.seen, today); }, [keys.seen, today]);
  const forced = useMemo(() => new URLSearchParams(window.location.search).has('catchup'), []);
  const [skips, setSkips] = useState(() => read<{ skipped: string[]; restored: string[] }>(keys.skips, { skipped: [], restored: [] }));
  const [handled, setHandled] = useState(() => new Set(read<string[]>(keys.handled, [])));
  const [open, setOpen] = useState(forced);
  const [todayCap, setTodayCap] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [caughtUp, setCaughtUp] = useState<string | null>(null);
  // The student's own blocks they said Catch-Up may move.
  const [movePinned, setMovePinned] = useState<Set<string>>(new Set());

  const load = useCallback(() => readPlan(userId, origin, -7, 14).then(setSnapshot).catch(() => { setSnapshot(null); setFailed(true); }), [userId, origin]);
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
  const plan = useMemo(() => snapshot && buildCatchUp({
    snapshot, assignments: assignments(), settings, origin,
    skipped: new Set(skips.skipped), restored: new Set(skips.restored), todayCap: todayCap ?? undefined,
    // Blocks the student placed move too: it's no AI, and it's saved only on their yes (2026-12-03).
    pins: new Set(), movePinned,
  }), [snapshot, skips, todayCap, movePinned]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => snapshot ? buildYesterday(snapshot, origin, settings, handled) : [], [snapshot, handled]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSkips = (next: typeof skips) => { setSkips(next); write(keys.skips, next); };

  const worked = useMemo(() => snapshot ? workedYesterday(snapshot) : failed ? new Set<string>() : undefined, [snapshot, failed]);

  if (!plan) return <>{children({ ends: [], note: null, panel: null, worked })}</>;

  // The button shows when something fell behind and the plan has something to say about it (a slot, or no room
  // before it's due), counting what it would add; ?catchup opens the plan whenever there's anything in it.
  const canCatchUp = !caughtUp && (forced ? plan.planned.length + plan.skipped.length > 0 : plan.behind > 0 && plan.planned.length + plan.unplaced.length > 0);
  const urgency = (title: string) => urgencyOf(snapshot?.todos.find(t => t.text === title && t.status !== 'done'));
  const catchUp: LooseEnd[] = canCatchUp && !open ? [{
    key: 'catch-up', rank: Math.min(Infinity, ...plan.planned.map(p => urgency(p.title))),
    text: plan.planned.length ? `${plan.planned.length} ${plan.planned.length === 1 ? 'thing' : 'things'} fell behind. Soma has a plan for ${plan.planned.length === 1 ? 'it' : 'them'}.` : 'Some work fell behind.',
    suggest: { words: 'Catch up', label: `Catch up on ${plan.planned.length} ${plan.planned.length === 1 ? 'thing' : 'things'}`, onClick: () => setOpen(true) },
  }] : [];

  function catchUpPlan() {
    if (!plan || !canCatchUp || !open) return null;
    const todayCount = plan.planned.filter(p => p.day === 0).length;
    const by = plan.lastDay === 0 ? 'today' : `by ${catchUpDayName(plan.lastDay, origin)}`;
    const skip = (item: CatchUpItem) => saveSkips(item.notWorthIt
      ? { ...skips, restored: skips.restored.filter(k => k !== item.key) }
      : { ...skips, skipped: [...skips.skipped, item.key] });
    const bringBack = (item: CatchUpItem) => saveSkips(item.notWorthIt
      ? { ...skips, restored: [...skips.restored, item.key] }
      : { ...skips, skipped: skips.skipped.filter(k => k !== item.key) });
    async function add() {
      setSaving(true); setError('');
      // Blocks moved aside go first, so the work taking their time finds it free.
      const moved: PlanBlock[] = plan!.moves.flatMap(m => {
        const b = snapshot!.blocks.find(x => String(x.id) === String(m.blockId));
        return b ? [{ ...b, id: `catchup:${crypto.randomUUID()}`, time: m.to.time, minutes: m.to.time ? spanOf(m.to.time) : b.minutes, day: m.to.day, state: 'Proposal' as const, replaces: b.id, changeKind: 'move' as const, base: m.from, note: m.why }] : [];
      });
      const blocks: PlanBlock[] = [...moved, ...plan!.planned.map((p): PlanBlock => ({
        id: `catchup:${crypto.randomUUID()}`, title: p.title, subject: p.subject, time: p.time!, minutes: p.minutes, color: p.color, state: 'Proposal', day: p.day!, note: 'Catch-up',
        ...(p.replaces !== undefined ? { replaces: p.replaces, changeKind: 'move' as const, ...(p.base ? { base: p.base } : {}) } : {}),
      }))];
      try {
        const failed = await onApply(blocks);
        const left = plan!.skipped.length;
        setCaughtUp(failed.length
          ? `Saved ${blocks.length - failed.length} of ${blocks.length} changes. ${failed.length === 1 ? 'One is' : `${failed.length} are`} still waiting below for you to accept.`
          : `You’re on track to be caught up ${by}.${left ? ` ${left} ${left === 1 ? 'thing' : 'things'} left out on purpose.` : ''}`);
      } catch (e) { setError(e instanceof Error ? e.message : 'Could not add the plan. Please retry.'); }
      finally { setSaving(false); }
    }
    const days = [...new Set(plan.planned.map(p => p.day!))];
    return (
      <section className={styles.card} aria-labelledby="catchup-title">
        <h2 id="catchup-title">{away >= 2 ? 'Welcome back.' : 'A few things slipped.'}</h2>
        <p className={styles.lead}>{away >= 2 ? 'You missed a few days, so' : 'Nothing to worry about:'} Soma made a plan to get you caught up {by}.</p>
        <>
          {days.map(day => {
            const items = plan.planned.filter(p => p.day === day);
            return <div key={day} className={styles.day}>
              <div className={styles.dayHead}><h3>{catchUpDayName(day, origin)}</h3><span>{durOf(items.reduce((n, p) => n + p.minutes, 0))}</span></div>
              <ul className={styles.list}>{items.map(p => <li key={p.key} className={dash[p.color]}>
                <span className={styles.when}>{day === 0 ? formatClockRange(p.time!) : durOf(p.minutes)}</span>
                <span className={styles.what}><strong>{p.title}</strong> <em>{p.subject}</em><small>{p.why}</small></span>
                <button type="button" className={styles.quiet} aria-label={`Skip ${p.title}`} onClick={() => skip(p)}>Skip</button>
              </li>)}</ul>
            </div>;
          })}
          {plan.moves.length > 0 && <div className={styles.day}>
            <div className={styles.dayHead}><h3>Moved to make room</h3></div>
            <ul className={styles.list}>{plan.moves.map(m => <li key={m.key} className={dash[m.color]}>
              <span className={styles.when}>{catchUpDayName(m.to.day, origin)}{m.to.day === 0 ? ` ${formatClockRange(m.to.time)}` : ''}</span>
              <span className={styles.what}><strong>{m.title}</strong> <em>{m.subject}</em><small>{m.why} Was {m.from.day === 0 ? '' : `${catchUpDayName(m.from.day, origin)} `}{formatClockRange(m.from.time)}.</small></span>
            </li>)}</ul>
          </div>}
          {plan.offers.length > 0 && <div className={styles.day}>
            <div className={styles.dayHead}><h3>You placed these yourself</h3></div>
            <ul className={styles.list}>{plan.offers.map(o => <li key={String(o.blockId)}>
              <span className={styles.what}><strong>{o.title}</strong><small>You put this at {formatClockRange(o.time)}. Move it so “{o.forTitle}” can go today?</small></span>
              <button type="button" className={styles.quiet} aria-label={`Move ${o.title}`} onClick={() => setMovePinned(new Set([...movePinned, String(o.blockId)]))}>Move it</button>
            </li>)}</ul>
          </div>}
          {todayCap === null && todayCount > 1 && <button type="button" className={styles.quiet} onClick={() => setTodayCap(todayCount - 1)}>Today looks like too much? Move one thing to tomorrow</button>}
          {todayCap !== null && <p className={styles.note}>Moved one thing off today. <button type="button" className={styles.quiet} onClick={() => setTodayCap(null)}>Undo</button></p>}
          {plan.unplaced.length > 0 && <div className={styles.day}>
            <div className={styles.dayHead}><h3>No room before it’s due</h3></div>
            <ul className={styles.list}>{plan.unplaced.map(p => <li key={p.key} className={dash[p.color]}>
              <span className={styles.what}><strong>{p.title}</strong> <em>{p.subject}</em><small>{p.why} Make room on your calendar, or ask Soma.</small></span>
            </li>)}</ul>
          </div>}
          {plan.skipped.length > 0 && <div className={styles.day}>
            <div className={styles.dayHead}><h3>Not worth catching up on</h3></div>
            <p className={styles.note}>These won’t move your grade much now. Soma keeps them, just doesn’t plan them.</p>
            <ul className={`${styles.list} ${styles.skipped}`}>{plan.skipped.map(p => <li key={p.key} className={dash[p.color]}>
              <span className={styles.what}><strong>{p.title}</strong> <em>{p.subject}</em><small>{p.notWorthIt ? p.why : 'You chose to skip this.'}</small></span>
              <button type="button" className={styles.quiet} aria-label={`Do ${p.title} anyway`} onClick={() => bringBack(p)}>Do it anyway</button>
            </li>)}</ul>
          </div>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={styles.primary} disabled={saving || !plan.planned.length} onClick={() => void add()}>{saving ? 'Adding…' : 'Add to my plan'}</button>
            <button type="button" disabled={saving} onClick={() => setOpen(false)}>Not now</button>
          </div>
          <p className={styles.note}>You can move anything later, like any other block.</p>
        </>
      </section>
    );
  }

  const yesterday = rows.map((r): LooseEnd => ({
    key: `y-${r.key}`, rank: urgency(r.title),
    text: `Yesterday you put in ${durOf(r.did)} on ${r.title}${r.rest ? `; about ${durOf(r.rest)} is left.` : `, ${r.did >= r.planned ? `of ${durOf(r.planned)} planned` : `nearly all of the ${durOf(r.planned)} planned`}. It’s still open.`}`,
    suggest: r.add
      ? { words: `Add ${durOf(r.add.minutes)} ${r.add.day ? 'tomorrow' : `at ${formatClock(r.add.time.split('–')[0])}`}`, label: `Add ${durOf(r.add.minutes)} for ${r.title}`, title: `${r.add.day ? 'Tomorrow' : 'Today'} ${formatClockRange(r.add.time)}`, disabled: saving, onClick: () => void settle(r, 'add') }
      : { words: 'Open tasks', onClick: onTasks },
    done: { label: `It’s done: ${r.title}`, disabled: saving, onClick: () => void settle(r, 'done') },
  }));
  const note = done || error ? <>{done && <p className={styles.yesterdayDone} role="status">{done}</p>}{error && !open && <p role="alert" className={styles.error}>{error}</p>}</> : null;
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
  return <>{children({ ends: [...yesterday, ...catchUp], note, panel: caughtUp ? <p className={styles.done} role="status">{caughtUp}</p> : catchUpPlan(), worked })}</>;
}
