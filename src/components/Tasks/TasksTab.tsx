import { useCallback, useEffect, useRef, useState } from 'react';
import TaskDetail from './TaskDetail';
import { deadlineOf } from '../../lib/taskDetails';
import { GripVertical, Pin, PinOff, ChevronDown, ChevronRight, Plus, Minus } from 'lucide-react';
import { storage } from '../../lib/storage';
import { dateAt, localDate, readPlan, setTaskStatus, type Snapshot } from '../DashboardV2/liveData';
import { clearFutureSittings, lastSchedule, setSittingPinned, tasksFrom, TASKS_CHANGED, type RescheduleResult, type TaskInfo } from '../../lib/taskSchedule';
import { raiseTask, rescheduleTasks, RESCHEDULED_ELSEWHERE } from '../../lib/reschedule';
import { estimateFor } from '../../lib/estimates';
import { canvasSnapshots } from '../../lib/canvasDeepSync';
import { parseDuration } from '../../lib/duration';
import { autoPriority, priorityWhy, rankBetween, type Priority } from '../../lib/taskScheduler';
import { formatClock, useTimeFormat } from '../../lib/timeFormat';
import type { Todo } from '../../types';
import { SkeletonBlock, SkeletonPage } from '../UI/Skeleton';
import { matches, placeTodo, readFilter, saveFilter, statusOf, tagsOf, undatedRows, type ListFilter, type ListRow, type ListTag } from '../../lib/taskList';
import PageHeader from '../shared/PageHeader';
import ui from '../shared/ui.module.css';
import frame from '../shared/PageHeader.module.css';
import styles from './TasksTab.module.css';
import WhatChanged from '../DashboardV2/WhatChanged';

/**
 * Tasks (2026-11-15): every open task with a due date, in priority order.
 * Soma schedules them (lib/taskScheduler.ts) without AI. Each shows its
 * priority, automatic until the student sets it (2026-12-03); dragging sets its place.
 * Adding a task places it right away; missed sittings move on their own.
 *
 * Since 2026-11-21 it is the whole to-do list (lib/taskList.ts): tasks with
 * no due date are listed too, with where each stands (scheduled, missed, no
 * time yet), Multi-step / Multi-session tags, and a filter.
 */
const TAG_LABEL: Record<ListTag, string> = { 'multi-step': 'Multi-step', 'multi-session': 'Multi-session' };

const hours = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function dueLabel(due: string, timeFormat: '12h' | '24h') {
  const d = due.length <= 10 ? new Date(`${due}T12:00:00`) : new Date(due);
  const today = dateAt(new Date(), 0), day = Math.round((+dateAt(d, 0) - +today) / 86_400_000);
  const name = day < 0 ? `Overdue, ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : day < 7 ? d.toLocaleDateString(undefined, { weekday: 'long' }) : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return due.length > 10 ? `${name}, ${formatClock(hm(d), timeFormat)}` : name;
}
function whenLabel(d: Date, timeFormat: '12h' | '24h') {
  const day = Math.round((+dateAt(d, 0) - +dateAt(new Date(), 0)) / 86_400_000);
  const name = day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${name} ${formatClock(hm(d), timeFormat)}`;
}

const LEVELS: Priority[] = ['high', 'medium', 'low'];
/** Undated work by the priority it was given; the rest as it was. */
const place = (t: Todo) => t.priority ? { high: 0, medium: 1, low: 3 }[t.priority] : 2;
/** The length between − and +: press it to type one ("45m", "1h30", "1.5h"). Enter or leaving saves, Escape doesn't. */
function TypeTime({ name, shown, minutes, title, busy, disabled, onSave }: { name: string; shown: string; minutes: number; title?: string; busy: boolean; disabled?: boolean; onSave: (minutes: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const done = useRef(false);
  if (text === null) return <button type="button" className={styles.typeTime} disabled={busy || disabled} title={disabled ? title : `${title ? `${title}. ` : ''}Press to type a time`} onClick={() => { done.current = false; setText(minutes > 0 ? hours(minutes).replace(' min', 'm') : ''); }}>{shown}</button>;
  const bad = parseDuration(text) === null;
  const finish = (save: boolean) => {
    if (done.current) return; done.current = true;
    const m = parseDuration(text); setText(null);
    if (save && m !== null && m !== minutes) onSave(m);
  };
  return <input className={styles.typeTime} aria-label={`How long for ${name}`} aria-invalid={bad || undefined} title="Like 45m, 1h30 or 1.5h" value={text} autoFocus onFocus={e => e.currentTarget.select()}
    onChange={e => setText(e.target.value)} onBlur={() => finish(true)}
    onKeyDown={e => { if (e.key === 'Enter' && !bad) { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); finish(false); } }} />;
}

const LEVEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' };
/** How much it matters: Soma's reading until the student picks one. Lighter while it's automatic. */
function SetPriority({ todo, busy, onSet }: { todo: Todo; busy: boolean; onSet: (p: Priority | null) => void }) {
  const seen = { ...todo, dueDate: deadlineOf(todo) ?? undefined }, auto = autoPriority(seen), why = priorityWhy(seen), shown = todo.priority ?? auto;
  return <label className={styles.priority} data-level={shown} data-auto={!todo.priority || undefined} title={todo.priority ? `Set by you. Soma would say ${LEVEL[auto].toLowerCase()}: ${why}.` : `${LEVEL[auto]}: ${why}. Pick one to change it.`}>
    <span className={styles.bars} aria-hidden="true"><i /><i /><i /></span><span aria-hidden="true">{LEVEL[shown]}</span>
    <select aria-label={`Priority of ${todo.text}`} disabled={busy} value={todo.priority ?? 'auto'} onChange={e => onSet(e.target.value === 'auto' ? null : e.target.value as Priority)}>
      <option value="auto">Automatic ({LEVEL[auto]})</option>
      {LEVELS.map(l => <option key={l} value={l}>{LEVEL[l]}</option>)}
    </select>
  </label>;
}

/** When it's set for. Soma sets it; pressing it changes the day, the start or the length, and pins it there. */
function SetTime({ name, start, end, format, busy, onSave }: { name: string; start: Date; end: Date; format: '12h' | '24h'; busy: boolean; onSave: (start: Date, minutes: number) => void }) {
  const [editing, setEditing] = useState(false);
  const length = Math.max(5, Math.round((+end - +start) / 60000));
  const [day, setDay] = useState(''), [at, setAt] = useState(''), [minutes, setMinutes] = useState(length);
  if (!editing) return <button type="button" className={styles.when} disabled={busy} aria-label={`Change when: ${name}, ${whenLabel(start, format)}`} title="Change when" onClick={() => { setDay(localDate(start)); setAt(hm(start)); setMinutes(length); setEditing(true); }}>{whenLabel(start, format)}</button>;
  const to = new Date(`${day}T${at}:00`), ok = !Number.isNaN(+to) && +to > Date.now() && minutes >= 5 && minutes <= 600;
  return <form className={styles.setTime} aria-label={`When to do ${name}`} onSubmit={e => { e.preventDefault(); if (!ok) return; setEditing(false); onSave(to, minutes); }} onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }}>
    <input type="date" aria-label="Day" autoFocus min={localDate(new Date())} value={day} onChange={e => setDay(e.target.value)} />
    <input type="time" aria-label="Start" value={at} onChange={e => setAt(e.target.value)} />
    <label><input type="number" aria-label="Minutes" min={5} max={600} step={5} value={minutes} onChange={e => setMinutes(Number(e.target.value))} /> min</label>
    <button type="submit" disabled={!ok}>Save</button>
    <button type="button" onClick={() => setEditing(false)}>Cancel</button>
  </form>;
}

export default function TasksTab({ userId }: { userId: string }) {
  const timeFormat = useTimeFormat();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [schedule, setSchedule] = useState<RescheduleResult | null>(() => lastSchedule());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [details, setDetails] = useState<Todo | null>(null);
  // The task just checked off, as it was, for Undo.
  const [undo, setUndo] = useState<Todo | null>(null);
  // "+ Add task": the Task details popup, empty (2026-11-17, replacing the add row).
  const [adding, setAdding] = useState(false);
  const [filter, setFilterState] = useState<ListFilter>(() => readFilter(userId));
  const setFilter = (f: ListFilter) => { setFilterState(f); saveFilter(userId, f); };

  const load = useCallback(async () => {
    const data = await readPlan(userId, dateAt(new Date(), 0), 0, 1);
    setSnapshot(data);
    return data;
  }, [userId]);
  /** Save, then let Soma place everything again, then show what it decided. */
  const after = useCallback(async (message?: string) => {
    try {
      const r = await rescheduleTasks(userId, 'tasks-page');
      setSchedule(r);
      if (r.skipped) setError(r.skipped);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not schedule your tasks.'); }
    await load().catch(() => {});
    if (message) setStatus(message);
  }, [userId, load]);

  useEffect(() => {
    load().then(() => after()).catch(e => setError(e instanceof Error ? e.message : 'Could not load your tasks.'));
    const changed = (e: Event) => { const d = (e as CustomEvent<RescheduleResult>).detail; if (d) setSchedule(d); };
    // Another tab moved blocks: show them (that tab already scheduled).
    const elsewhere = () => { void load().catch(() => {}); };
    window.addEventListener(TASKS_CHANGED, changed);
    window.addEventListener(RESCHEDULED_ELSEWHERE, elsewhere);
    return () => { window.removeEventListener(TASKS_CHANGED, changed); window.removeEventListener(RESCHEDULED_ELSEWHERE, elsewhere); };
  }, [load, after]);

  if (!snapshot) return error
    ? <div className={frame.frame}><p role="alert" className={styles.error}>{error}</p></div>
    : <div className={frame.frame}><SkeletonPage label="Loading your tasks…">{[0, 1, 2, 3].map(i => <div key={i} className={styles.skeletonRow}><SkeletonBlock width="60%" height={14} /></div>)}</SkeletonPage></div>;

  const subjects = snapshot.subjects.filter(s => !s.archived);
  // What Soma schedules, and what it could (not overdue yet). Old open to-dos
  // long past their date (from Day View and earlier versions) aren't tasks to plan.
  const today = localDate(new Date());
  const allTasks = tasksFrom(snapshot, userId).filter(t => t.managed || t.todo.dueDate!.slice(0, 10) >= today);
  const rowOf = (t: TaskInfo): ListRow => ({ todo: t.todo, status: statusOf(t.todo, snapshot.sessions, snapshot.history), tags: tagsOf(t.todo, snapshot.sessions) });
  const tasks = allTasks.filter(t => matches(rowOf(t), filter));
  const undated = undatedRows(snapshot).filter(r => matches(r, filter)).sort((a, b) => place(a.todo) - place(b.todo));
  const filtered = filter.course !== 'all' || filter.status !== 'all' || filter.type !== 'all' || filter.due !== 'all';
  const statusText = (r: ListRow) => r.status.kind === 'scheduled' ? `Scheduled ${whenLabel(r.status.at, timeFormat)}` : r.status.kind === 'missed' ? `Missed ${r.status.day.toLocaleDateString(undefined, { weekday: 'short' })}` : 'No time yet';
  const tagPills = (tags: ListTag[]) => tags.map(tag => <span key={tag} className={styles.tag}>{TAG_LABEL[tag]}</span>);
  const subjectOf = (t: TaskInfo) => snapshot.subjects.find(s => s.id === t.todo.subjectId);
  const lengthGuess = (text: string, subjectId?: string) => { const sb = subjects.find(x => x.id === subjectId); return sb && text.trim() ? estimateFor({ title: text, subjectId: sb.id, subjectName: sb.name }, snapshot, canvasSnapshots()).planningMinutes : 60; };

  async function act(work: () => Promise<void>, message?: string) {
    if (busy) return;
    setBusy(true); setError(''); setStatus('');
    try { await work(); await after(message); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please retry.'); }
    finally { setBusy(false); }
  }

  /** Drop `id` at position `to` in the list: its rank goes between its new neighbours. */
  const moveTo = (id: string, to: number) => {
    const from = tasks.findIndex(t => t.todo.id === id);
    if (from < 0 || to === from) return;
    const rest = tasks.filter(t => t.todo.id !== id);
    const at = Math.max(0, Math.min(rest.length, to > from ? to - 1 : to));
    const rank = rankBetween(rest[at - 1]?.rank, rest[at]?.rank);
    const task = tasks[from];
    void act(() => storage.saveTodo({ ...task.todo, rank }), `Moved “${task.todo.text}” to ${at === 0 ? 'the top' : `number ${at + 1}`}.`);
  };

  const setTotal = (t: TaskInfo, minutes: number) => act(() => storage.saveTodo({ ...t.todo, estimatedMinutes: Math.max(15, Math.min(1200, minutes)) }));
  /**
   * What's left, typed (Stage 4C). With nothing done yet "left" is the whole
   * length, so it stays the length the student sets. Once there is progress
   * it's saved as what's left (storage.setRemaining), apart from the length
   * and the original estimate, so work already done isn't counted again.
   * Before remaining_effort_migration.sql: the length, as before.
   */
  const setLeft = (t: TaskInfo, minutes: number) => {
    const m = Math.max(0, Math.min(1200, Math.round(minutes)));
    if (!t.effort.progress && !t.todo.remaining) return setTotal(t, m);
    return act(async () => {
      try { await storage.setRemaining(t.todo.id, m, t.effort.progress); }
      catch (e) { if (e instanceof Error && /remaining_effort_migration/.test(e.message)) await storage.saveTodo({ ...t.todo, estimatedMinutes: Math.max(15, Math.min(1200, t.effort.progress + m)) }); else throw e; }
    });
  };
  const finish = async (t: TaskInfo) => {
    await act(async () => {
      await setTaskStatus(userId, snapshot, t.todo, 'done');
      await clearFutureSittings(userId, snapshot.sessions.filter(s => s.todoId === t.todo.id));
    }, `Done: “${t.todo.text}”.`);
    setUndo(t.todo);
  };
  /** Undo a check-off: the task is open again, and Soma places its sittings again. */
  const undoFinish = async () => {
    const todo = undo; if (!todo) return;
    setUndo(null);
    await act(() => storage.saveTodo(todo), `“${todo.text}” is back on your list.`);
  };
  const setManaged = (t: TaskInfo, on: boolean) => act(() => storage.saveTodo({ ...t.todo, autoSchedule: on }), on ? `Soma is scheduling “${t.todo.text}”.` : `Soma stopped scheduling “${t.todo.text}”. Its sittings stay on your plan.`);
  const pin = (sessionId: string, pinned: boolean) => act(() => setSittingPinned(userId, sessionId, pinned));

  /** Takes its new place in the list, so a spot it was dragged to before is let go. */
  const setPriority = (todo: Todo, priority: Priority | null) => act(async () => { await storage.saveTodo({ ...todo, priority, ...(todo.rank != null ? { rank: null } : {}) }); if (priority === 'high') await raiseTask(userId, todo.id); }, `“${todo.text}” is ${priority ? `${LEVEL[priority].toLowerCase()} priority` : 'back to automatic priority'}.`);
  /** The student's own time for it: saved, pinned, and everything else is placed around it. */
  const setWhen = (sessionId: string, name: string, start: Date, minutes: number) => act(async () => {
    await storage.updateTodoSession(sessionId, { startTime: start.toISOString(), endTime: new Date(+start + minutes * 60000).toISOString() });
    await setSittingPinned(userId, sessionId, true).catch(() => undefined);
  }, `“${name}” is at ${whenLabel(start, timeFormat)}, and pinned there.`);

  return (
    <div className={frame.frame}>
      <PageHeader title="Tasks" description="Soma fits these in before they’re due. Change a priority, or drag, to say what goes first.">
        <button type="button" className={ui.primary} data-tour="tasks" onClick={() => setAdding(true)}><Plus size={15} /> Add task</button>
      </PageHeader>

      <div className={ui.filters} role="group" aria-label="Filter tasks">
        <select className={ui.select} aria-label="Course" value={filter.course} onChange={e => setFilter({ ...filter, course: e.target.value })}>
          <option value="all">All courses</option>
          {subjects.filter(sb => sb.name !== 'Personal commitments').map(sb => <option key={sb.id} value={sb.id}>{sb.name}</option>)}
          <option value="personal">Personal</option>
        </select>
        <select className={ui.select} aria-label="Status" value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value as ListFilter['status'] })}>
          <option value="all">Any status</option><option value="scheduled">Scheduled</option><option value="none">No time yet</option><option value="missed">Missed</option>
        </select>
        <select className={ui.select} aria-label="Type" value={filter.type} onChange={e => setFilter({ ...filter, type: e.target.value as ListFilter['type'] })}>
          <option value="all">Any type</option><option value="single">Single</option><option value="multi-step">Multi-step</option><option value="multi-session">Multi-session</option>
        </select>
        <select className={ui.select} aria-label="Due date" value={filter.due} onChange={e => setFilter({ ...filter, due: e.target.value as ListFilter['due'] })}>
          <option value="all">Any due date</option><option value="dated">Has a due date</option><option value="undated">No due date</option>
        </select>
        {filtered && <button type="button" className={ui.textBtn} onClick={() => setFilter({ course: 'all', status: 'all', type: 'all', due: 'all' })}>Clear filters</button>}
      </div>

      <div className={styles.live} aria-live="polite">
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {status && !error && <p className={styles.status}>{status}{undo && status.startsWith('Done:') && <> <button type="button" className={styles.link} disabled={busy} onClick={() => void undoFinish()}>Undo</button></>}</p>}
        {busy && <p className={styles.status}>Scheduling…</p>}
      </div>

      {filter.due !== 'undated' && <div className={ui.sectionHead}><h2>With a due date</h2>{tasks.length > 0 && <span className={ui.count}>{tasks.length}</span>}</div>}
      {filter.due === 'undated' ? null : !tasks.length ? <p className={styles.empty}>{filtered ? 'No tasks with a due date match these filters.' : 'No tasks with a due date yet. Add one with Add task.'}</p> : (
        <ol className={styles.list} aria-label="Tasks, most important first" onDragOver={e => e.preventDefault()}>
          {tasks.map((t, i) => {
            const subject = subjectOf(t);
            const now = Date.now();
            const ahead = t.sittings.filter(s => !s.done && +s.end > now);
            const next = ahead[0];
            const short = t.managed ? schedule?.atRisk[t.todo.id] ?? 0 : 0;
            const finishBy = schedule?.finishBy[t.todo.id];
            const expanded = open.has(t.todo.id);
            return (
              <li
                key={t.todo.id}
                className={`${styles.row}${dragId === t.todo.id ? ` ${styles.dragging}` : ''}${overIndex === i && dragId && dragId !== t.todo.id ? ` ${styles.dropAbove}` : ''}`}
                onDragOver={e => { e.preventDefault(); setOverIndex(i); }}
                onDrop={e => { e.preventDefault(); if (dragId) moveTo(dragId, i); setDragId(null); setOverIndex(null); }}
              >
                <div className={styles.rowMain}>
                  <button
                    type="button"
                    className={styles.handle}
                    draggable={!filtered}
                    disabled={busy || filtered}
                    aria-label={`Reorder ${t.todo.text}. Use the up and down arrow keys.`}
                    title="Drag to change the order"
                    onDragStart={e => { setDragId(t.todo.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.todo.id); }}
                    onDragEnd={() => { setDragId(null); setOverIndex(null); }}
                    onKeyDown={e => {
                      if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); moveTo(t.todo.id, i - 1); }
                      if (e.key === 'ArrowDown' && i < tasks.length - 1) { e.preventDefault(); moveTo(t.todo.id, i + 2); }
                    }}
                  ><GripVertical size={15} /></button>
                  <input type="checkbox" className={styles.check} aria-label={`Done: ${t.todo.text}`} disabled={busy} onChange={() => void finish(t)} />
                  <span className={styles.dot} style={{ background: subject?.color ?? 'var(--text-muted)' }} />
                  <div className={styles.info}>
                    <button type="button" className={styles.title} aria-label={`Details: ${t.todo.text}`} onClick={() => setDetails(t.todo)}>{t.todo.text}</button>
                    <span className={styles.meta}>{tagPills(rowOf(t).tags)}{subject?.name ?? 'Personal'} · {t.todo.myDue ? 'Due for you' : 'Due'} {dueLabel(deadlineOf(t.todo)!, timeFormat)}{t.todo.steps?.length ? ` · ${t.todo.steps.length} ${t.todo.steps.length === 1 ? 'step' : 'steps'}` : ''}</span>
                  </div>
                  <SetPriority todo={t.todo} busy={busy} onSet={p => void setPriority(t.todo, p)} />
                  <div className={styles.left} role="group" aria-label={`Time for ${t.todo.text}`}>
                    <button type="button" disabled={busy || t.total <= 15 || !!t.todo.steps?.length} aria-label={`30 minutes less for ${t.todo.text}`} onClick={() => void (t.todo.remaining ? setLeft(t, t.left - 30) : setTotal(t, t.total - 30))}><Minus size={13}/></button>
                    <TypeTime name={t.todo.text} shown={t.left ? `${hours(t.left)} left` : t.effort.state === 'exhausted' || t.effort.state === 'unknown' ? 'Check what’s left' : 'Covered'} minutes={t.left} title={t.todo.steps?.length ? 'Set by its steps' : t.todo.remaining ? `You said ${hours(t.todo.remaining.minutes)} left · ${hours(t.total)} in all` : t.basis ? `Soma's guess: ${t.basis}` : `${hours(t.total)} in all`} busy={busy} disabled={!!t.todo.steps?.length} onSave={m => void setLeft(t, m)} />
                    <button type="button" disabled={busy || !!t.todo.steps?.length} aria-label={`30 minutes more for ${t.todo.text}`} onClick={() => void (t.todo.remaining ? setLeft(t, t.left + 30) : setTotal(t, t.total + 30))}><Plus size={13}/></button>
                  </div>
                  <div className={styles.next}>
                    {!t.managed ? <button type="button" className={styles.link} disabled={busy} onClick={() => void setManaged(t, true)}>Schedule</button>
                      : next ? <SetTime name={t.todo.text} start={next.start} end={next.end} format={timeFormat} busy={busy} onSave={(a, m) => void setWhen(next.id, t.todo.text, a, m)} />
                      : t.left ? <span className={styles.muted}>Waiting for open time</span> : <span className={styles.muted}>Nothing left to place</span>}
                    {short > 0 && <span className={styles.risk}>{hours(short)} doesn’t fit{finishBy ? ` by ${finishBy.toLocaleDateString(undefined, { weekday: 'short' })}` : ''}</span>}
                  </div>
                  <button type="button" className={styles.expand} aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} sittings for ${t.todo.text}`} onClick={() => setOpen(o => { const n = new Set(o); if (n.has(t.todo.id)) n.delete(t.todo.id); else n.add(t.todo.id); return n; })}>
                    {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </button>
                </div>
                {expanded && (
                  <div className={styles.detail}>
                    {ahead.length ? <ul className={styles.sittings}>
                      {ahead.map(s => (
                        <li key={s.id}>
                          <span>{whenLabel(s.start, timeFormat)} – {formatClock(hm(s.end), timeFormat)}{s.stepId && t.todo.steps?.find(x => x.id === s.stepId) ? ` · ${t.todo.steps.find(x => x.id === s.stepId)!.title}` : ''}</span>
                          <span className={styles.muted}>{hours(Math.round((+s.end - +s.start) / 60000))}{s.started ? ' · started' : ''}</span>
                          <button type="button" className={styles.pin} disabled={busy} aria-pressed={s.pinned} aria-label={s.pinned ? 'Unpin this block' : 'Pin this block so it keeps its spot'} title={s.pinned ? 'Pinned: it keeps its spot' : 'Pin it: it keeps its spot'} onClick={() => void pin(s.id, !s.pinned)}>
                            {s.pinned ? <Pin size={13} /> : <PinOff size={13} />}{s.pinned ? 'Pinned' : 'Pin'}
                          </button>
                        </li>
                      ))}
                    </ul> : <p className={styles.muted}>No study blocks ahead.</p>}
                    <p className={styles.detailFoot}>
                      {LEVEL[t.todo.priority ?? autoPriority({ ...t.todo, dueDate: deadlineOf(t.todo) ?? undefined })]} priority{t.todo.priority ? ', set by you' : `: ${priorityWhy({ ...t.todo, dueDate: deadlineOf(t.todo) ?? undefined })}`} · {hours(t.total)} in all{t.logged ? ` · ${hours(t.logged)} logged` : ''}{t.basis ? ` · Soma's guess (${t.basis})` : ''}
                      {t.managed && <> · <button type="button" className={styles.link} disabled={busy} onClick={() => void setManaged(t, false)}>Stop scheduling</button></>}
                    </p>
                  </div>
                )}
              </li>
            );
          })}
          <li className={`${styles.endDrop}${overIndex === tasks.length ? ` ${styles.dropAbove}` : ''}`} aria-hidden="true"
            onDragOver={e => { e.preventDefault(); setOverIndex(tasks.length); }}
            onDrop={e => { e.preventDefault(); if (dragId) moveTo(dragId, tasks.length); setDragId(null); setOverIndex(null); }} />
        </ol>
      )}
      {filter.due !== 'dated' && <>
        <div className={ui.sectionHead}><h2>No due date</h2>{undated.length > 0 && <span className={ui.count}>{undated.length}</span>}</div>
        {!undated.length ? <p className={styles.empty}>{filtered ? 'Nothing here matches these filters.' : 'Work you take off the calendar, and to-dos with no due date, wait here.'}</p> : (
          <ul className={styles.list} aria-label="Tasks with no due date">
            {undated.map(r => {
              const subject = snapshot.subjects.find(sb => sb.id === r.todo.subjectId);
              return (
                <li key={r.todo.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <input type="checkbox" className={styles.check} aria-label={`Done: ${r.todo.text}`} disabled={busy} onChange={() => void act(async () => { await setTaskStatus(userId, snapshot, r.todo, 'done'); }, `Done: “${r.todo.text}”.`)} />
                    <span className={styles.dot} style={{ background: subject?.color ?? 'var(--text-muted)' }} />
                    <div className={styles.info}>
                      <button type="button" className={styles.title} aria-label={`Details: ${r.todo.text}`} onClick={() => setDetails(r.todo)}>{r.todo.text}</button>
                      <span className={styles.meta}>{tagPills(r.tags)}{subject?.name ?? 'Personal'}{r.status.kind !== 'scheduled' && <> · <span className={r.status.kind === 'missed' ? styles.risk : undefined}>{statusText(r)}</span></>}</span>
                    </div>
                    <SetPriority todo={r.todo} busy={busy} onSet={p => void setPriority(r.todo, p)} />
                    {(() => {
                      // Its length: the student's, else the time it's set for, else Soma's guess.
                      const sn = r.status.kind === 'scheduled' ? snapshot.sessions.find(x => x.todoId === r.todo.id && x.startTime && x.endTime && +new Date(x.startTime) === +(r.status as { at: Date }).at) : undefined;
                      const set = (sn ? Math.round((+new Date(sn.endTime!) - +new Date(sn.startTime!)) / 60000) : 0) || r.todo.estimatedMinutes || lengthGuess(r.todo.text, r.todo.subjectId);
                      const change = (by: number) => void act(async () => {
                        const minutes = Math.max(15, Math.min(600, set + by));
                        if (sn) await storage.updateTodoSession(sn.id, { endTime: new Date(+new Date(sn.startTime!) + minutes * 60000).toISOString() });
                        await storage.saveTodo({ ...r.todo, estimatedMinutes: minutes });
                      });
                      return <div className={styles.left} role="group" aria-label={`Time for ${r.todo.text}`}>
                        <button type="button" disabled={busy || set <= 15} aria-label={`15 minutes less for ${r.todo.text}`} onClick={() => change(-15)}><Minus size={13}/></button>
                        <TypeTime name={r.todo.text} shown={hours(set)} minutes={set} title={r.todo.estimatedMinutes ? undefined : 'Set by Soma'} busy={busy} onSave={m => change(m - set)} />
                        <button type="button" disabled={busy} aria-label={`15 minutes more for ${r.todo.text}`} onClick={() => change(15)}><Plus size={13}/></button>
                      </div>;
                    })()}
                    <div className={styles.next}>
                      {r.status.kind === 'scheduled' ? (() => { const at = r.status.at, sn = snapshot.sessions.find(x => x.todoId === r.todo.id && x.startTime && x.endTime && +new Date(x.startTime) === +at); return sn ? <SetTime name={r.todo.text} start={at} end={new Date(sn.endTime!)} format={timeFormat} busy={busy} onSave={(a, m) => void setWhen(sn.id, r.todo.text, a, m)} /> : <span>{whenLabel(at, timeFormat)}</span>; })()
                        : <button type="button" className={styles.link} disabled={busy} aria-label={`Schedule ${r.todo.text}`} onClick={() => void act(async () => {
                          const minutes = r.todo.estimatedMinutes || lengthGuess(r.todo.text, r.todo.subjectId);
                          const at = await placeTodo(userId, r.todo, minutes);
                          if (!at) throw new Error(`No open ${hours(minutes)} in the next week for “${r.todo.text}”.`);
                        }, `Scheduled “${r.todo.text}”.`)}>Schedule it</button>}
                    </div>
                    <span className={styles.expandSpot} aria-hidden="true" />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </>}
      <WhatChanged userId={userId} />
      {details && <TaskDetail userId={userId} target={{ todo: details }} subjects={subjects} sessions={snapshot.sessions} guess={lengthGuess}
        onClose={saved => { setDetails(null); if (saved) void after('Saved. Soma placed it again.'); }} />}
      {adding && <TaskDetail userId={userId} target={{ seed: { title: '' } }} subjects={subjects} sessions={snapshot.sessions} guess={lengthGuess}
        onClose={saved => { setAdding(false); if (saved) void after('Added. Soma placed it.'); }} />}
    </div>
  );
}
