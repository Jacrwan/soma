import { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight, GripVertical, Plus, X } from 'lucide-react';
import { storage } from '../../lib/storage';
import { supabase } from '../../lib/supabase';
import { carriedFrom, chainOf } from '../../lib/carryOver';
import { raiseTask, rescheduleTasks } from '../../lib/reschedule';
import { clearFutureSittings, placeByHand } from '../../lib/taskSchedule';
import { studyWindowOn } from '../../lib/aiPlanning';
import SessionPicker, { type PickerOpts, type PickerSession } from './SessionPicker';
import { autoPriority, dueMoment, priorityWhy, type Priority } from '../../lib/taskScheduler';
import { parseLength, type TaskStep } from '../../lib/taskDetails';
import { kindOf } from '../../lib/planIt';
import { kindOf as kindOfWork } from '../../lib/estimator';
import { asTodoKind, type Todo, type TodoSession } from '../../types';
import styles from './TaskDetail.module.css';
import panelStyles from '../DashboardV2/DashboardV2.module.css';

/**
 * Task details (2026-11-15): open a task from its due card, the Tasks page,
 * or the brain dump to say how it should be scheduled. Your own deadline
 * ("due Wed" that's due Tue for you), the days to work on it, how many
 * sittings, or named steps that replace generic sittings (each step gets a
 * sitting of its own length, in order). Saving makes it a task Soma
 * schedules, and places it again at once (lib/taskScheduler.ts).
 *
 * 2026-12-10: steps are the task's subtasks. Drag one by its handle (or an
 * arrow key on the handle) to change the order. A task Soma split into
 * sittings on its own shows them here as parts; change any of them and they
 * become steps, each keeping its sitting. Every step checked off finishes
 * the task.
 */

/** `todo`: an existing task. `seed`: a new one (a Canvas assignment with no task yet, or a brain dump line). */
export type TaskDetailTarget = {
  todo?: Todo;
  seed?: { title: string; subjectId?: string; dueDate?: string; assignmentId?: number };
};
type Props = {
  userId: string;
  target: TaskDetailTarget;
  subjects: { id: string; name: string }[];
  sessions: TodoSession[];
  /** Soma's guess at the length, for a task with none set. */
  guess: (title: string, subjectId?: string) => number;
  onClose: (saved: boolean) => void;
  /** 'panel': in the dashboard's side panel, like Edit block (a due card opens it). Default: a dialog. */
  variant?: 'dialog' | 'panel';
};

/** A length you type, not pick: it reads what you wrote when you leave the field. */
function LengthInput({ value, onChange, label }: { value: number; onChange: (minutes: number) => void; label: string }) {
  const [text, setText] = useState(hm(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(hm(value)); setBad(false); }, [value]);
  const commit = () => {
    const minutes = parseLength(text);
    if (minutes === null) { setBad(true); return; }
    setBad(false); setText(hm(minutes)); onChange(minutes);
  };
  return <input type="text" inputMode="text" className={styles.length} aria-label={label} aria-invalid={bad || undefined} title="Type a length, like 45 min or 1h 30m"
    placeholder="45 min" value={text} onChange={e => setText(e.target.value)} onFocus={e => e.target.select()} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />;
}
/** What went wrong, in words a student can use: never the database's own (2026-12-10). */
const plain = (e: unknown, fallback: string) => {
  const m = e instanceof Error ? e.message : '';
  return !m || /violates|constraint|duplicate key|PGRST|relation |column |syntax error|JWT/i.test(m) ? fallback : m;
};
const hm = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
const pad = (n: number) => String(n).padStart(2, '0');
const dateOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const longDate = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** The estimator's kinds (estimateContent.KNOWN_KINDS), as the student reads them. */
const WORK_KINDS: [string, string][] = [['homework', 'Homework or problem set'], ['reading', 'Reading'], ['lab', 'Lab'], ['quiz', 'Quiz'], ['exam', 'Studying for an exam'], ['essay', 'Essay or paper'], ['project', 'Project'], ['discussion', 'Discussion post']];

export default function TaskDetail({ userId, target, subjects, sessions, guess, onClose, variant = 'dialog' }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const todo = target.todo;
  const seed = target.seed;
  // Imported work keeps its name, course and posted due date; yours can change.
  const imported = !!(todo?.assignmentId ?? seed?.assignmentId) || !!todo?.kind;
  const posted = todo?.dueDate ?? seed?.dueDate;
  const postedAt = posted ? dueMoment(posted) : null;
  const deadline = todo?.myDue ? dueMoment(todo.myDue) : postedAt;

  const [title, setTitle] = useState(todo?.text ?? seed?.title ?? '');
  const [subjectId, setSubjectId] = useState(todo?.subjectId ?? seed?.subjectId ?? '');
  // What kind of work, when the name doesn't say ("bio stuff"): the estimator learns by kind.
  const [workKind, setWorkKind] = useState(todo?.chosenKind ?? '');
  const askKind = !imported && (!!todo?.chosenKind || !kindOfWork(title));
  const [dueDay, setDueDay] = useState(deadline ? dateOf(deadline) : '');
  const [dueTime, setDueTime] = useState(deadline ? timeOf(deadline) : '23:59');
  const [minutes, setMinutes] = useState(() => todo?.estimatedMinutes ?? guess(todo?.text ?? seed?.title ?? '', todo?.subjectId ?? seed?.subjectId));
  const [count, setCount] = useState<number | ''>(todo?.sittingCount ?? '');
  const [from, setFrom] = useState(todo?.workFrom ?? '');
  const [until, setUntil] = useState(todo?.workUntil ?? '');
  // The task's sittings, a block and what carried on from it as one, in order.
  const [parts] = useState(() => {
    if (todo?.steps?.length) return [];
    const mine = sessions.filter(x => x.todoId === todo?.id && x.startTime && x.endTime);
    const heads = mine.filter(x => !carriedFrom(x, mine)).sort((a, b) => +new Date(a.startTime!) - +new Date(b.startTime!));
    return heads.length < 2 ? [] : heads.map((h, i) => {
      const chain = chainOf(h, mine);
      return { id: crypto.randomUUID().slice(0, 8), title: `Part ${i + 1}`, sessions: chain.map(x => x.id),
        minutes: Math.max(5, Math.round(chain.reduce((n, x) => n + (+new Date(x.endTime!) - +new Date(x.startTime!)), 0) / 60000)), done: chain.some(x => !!x.doneAt) };
    });
  });
  const [steps, setStepList] = useState<TaskStep[]>(() => parts.length
    ? parts.map(p => ({ id: p.id, title: p.title, minutes: p.minutes, ...(p.done ? { done: true } : {}) }))
    : (todo?.steps ?? []).map(s => ({
      ...s, done: s.done || sessions.some(x => x.todoId === todo?.id && x.stepId === s.id && !!x.doneAt) || undefined,
    })));
  // Soma's own split, shown as parts until one is changed; then they're steps.
  const [auto, setAuto] = useState(parts.length > 0);
  const setSteps = (next: TaskStep[] | ((list: TaskStep[]) => TaskStep[])) => { setAuto(false); setStepList(next); };
  const ownSteps = auto ? [] : steps;
  const [drag, setDrag] = useState<string | null>(null);
  const moveStep = (id: string, to: number) => setSteps(list => {
    const from = list.findIndex(s => s.id === id);
    if (from < 0 || to < 0 || to >= list.length || from === to) return list;
    const next = [...list]; next.splice(to, 0, next.splice(from, 1)[0]); return next;
  });
  const [priority, setPriority] = useState<Priority | null>(todo?.priority ?? null);
  // The rest, out of the way. Open when the task already uses some of it.
  const [more, setMore] = useState(() => !!(todo?.workFrom || todo?.workUntil || todo?.sittingCount || todo?.steps?.length));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Times chosen in the session picker, saved with the task (pinned). Null: Soma picks.
  const [planned, setPlanned] = useState<{ id?: string | null; start: Date; minutes: number; title: string }[] | null>(null);
  const [picker, setPicker] = useState<Omit<PickerOpts, 'onSave' | 'onCancel'> | null>(null);
  const [split, setSplit] = useState(false);

  useEffect(() => { if (variant === 'dialog' && !dialog.current?.open) dialog.current?.showModal?.(); }, [variant]);
  const close = (saved: boolean) => { dialog.current?.close?.(); onClose(saved); };
  /**
   * Delete task (2026-11-21): the one place work is deleted for good. Taking
   * a block off the calendar keeps the task on the Tasks list; this takes the
   * task and all its blocks. Recorded study time stays in Insights.
   */
  async function deleteTask() {
    if (!todo || !window.confirm(`Delete "${todo.text}" for good? It comes off your plan and your Tasks list. Recorded study time stays in Insights.`)) return;
    setBusy(true); setError('');
    try {
      for (const sn of sessions.filter(x => x.todoId === todo.id)) await storage.deleteTodoSession(sn.id);
      await storage.deleteTodo(todo.id);
      await storage.fetchAllTodos();
      window.dispatchEvent(new Event('soma_todos_changed'));
      close(true);
    } catch (e) { setError(plain(e, 'Could not delete the task.')); }
    finally { setBusy(false); }
  }
  const deleteButton = todo ? <button type="button" className={styles.danger} onClick={() => void deleteTask()} disabled={busy}>Delete task</button> : null;

  const today = dateOf(new Date());
  const stepTotal = ownSteps.reduce((n, s) => n + s.minutes, 0);
  const dueAt = dueDay ? new Date(`${dueDay}T${dueTime || '23:59'}:00`) : null;
  const moved = !!(imported && postedAt && dueAt && Math.abs(+dueAt - +postedAt) >= 60_000);
  // When each step is on the plan: its sitting's day and time.
  const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const whenOf = (stepId: string): string => {
    const part = parts.find(p => p.id === stepId);
    const sitting = sessions.find(x => x.todoId === todo?.id && (part ? x.id === part.sessions[part.sessions.length - 1] : x.stepId === stepId) && x.startTime && x.endTime);
    if (!sitting) return '';
    const a = new Date(sitting.startTime!), z = new Date(sitting.endTime!);
    const day = dateOf(a) === today ? 'Today' : longDate(a);
    return `${sitting.doneAt ? 'Done · ' : ''}${day}, ${clock(a)}–${clock(z)}`;
  };

  // This task's sittings still ahead, as they are on the plan now. The Tasks
  // list called a task Multi-session from these while Task details showed
  // none (2026-12-05), so they're listed here.
  const now = new Date();
  const ahead = sessions.filter(x => x.todoId === todo?.id && x.startTime && x.endTime && +new Date(x.endTime) > +now && !x.doneAt)
    .sort((a, b) => +new Date(a.startTime!) - +new Date(b.startTime!));
  const stepTitle = (stepId?: string) => steps.find(s => s.id === stepId)?.title ?? '';
  const shown = planned ?? ahead.map(x => ({ id: x.id, start: new Date(x.startTime!), minutes: Math.round((+new Date(x.endTime!) - +new Date(x.startTime!)) / 60000), title: stepTitle(x.stepId), pinned: x.pinned }));
  const range = (a: Date, m: number) => { const z = new Date(+a + m * 60000); return `${dateOf(a) === today ? 'Today' : longDate(a)}, ${clock(a)}–${clock(z)}`; };

  async function openPicker() {
    setError('');
    let settings;
    try { settings = await storage.getSettings(); } catch { settings = null; }
    const days = Array.from({ length: 21 }, (_, i) => {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
      return { date: dateOf(d), window: settings ? studyWindowOn(settings, d) : [480, 1380] as [number, number] };
    });
    const names = new Map(storage.getTodos().map(t => [t.id, t.text]));
    const blocks: PickerOpts['blocks'] = sessions
      .filter(x => x.todoId !== todo?.id && x.startTime && x.endTime && +new Date(x.endTime) > +now)
      .map(x => ({ start: x.startTime!, end: x.endTime!, label: x.todoText ?? names.get(x.todoId) ?? 'Study block', kind: 'block' as const }));
    for (const e of storage.getCachedGoogleEvents()) {
      if (e.start?.dateTime && e.end?.dateTime && +new Date(e.end.dateTime) > +now) blocks.push({ start: e.start.dateTime, end: e.end.dateTime, label: e.summary ?? 'Busy', kind: 'event' });
    }
    const total = ownSteps.length ? stepTotal : minutes;
    setPicker({ days, blocks, sessions: shown.map(s => ({ id: s.id, start: s.start.toISOString(), minutes: s.minutes, title: s.title })), total });
  }
  function choose(list: PickerSession[], how: { split: boolean }) {
    setPlanned(list.map(s => ({ id: s.id, start: new Date(s.start), minutes: s.minutes, title: s.title ?? '' })));
    setSplit(how.split);
    setPicker(null);
  }

  function problem(): string {
    if (!title.trim()) return 'Give it a name.';
    if (!dueDay) return 'Pick when it’s due.';
    if (from && until && until < from) return '“Until” comes before “from”.';
    if (until && dueDay && until > dueDay) return '“Until” is after it’s due.';
    if (from && dueDay && from > dueDay) return '“From” is after it’s due.';
    if (ownSteps.some(s => !s.title.trim())) return 'Name each step, or remove the empty one.';
    return '';
  }

  async function save() {
    const why = problem();
    if (why) { setError(why); if (/“|step/.test(why)) setMore(true); return; }
    setBusy(true); setError('');
    try {
      const due = `${dueDay}T${dueTime || '23:59'}`;
      const assignmentId = todo?.assignmentId ?? seed?.assignmentId;
      const base: Todo = todo ?? {
        id: crypto.randomUUID(), text: title.trim(), status: 'nothing', date: today,
        ...(assignmentId ? { assignmentId, kind: asTodoKind(kindOf(title)) ?? 'homework' } : { kind: asTodoKind(kindOf(title)) }),
      };
      let cleanSteps = ownSteps.map(s => ({ id: s.id, title: s.title.trim(), minutes: s.minutes, ...(s.done ? { done: true } : {}) }));
      // Chosen times: named sessions become the task's steps (done steps stay), else that many sittings.
      const chosen = planned?.map(p => ({ ...p, stepId: undefined as string | undefined }));
      if (chosen) {
        const named = split && chosen.some(p => p.title.trim());
        if (named) {
          const was = (id?: string | null) => sessions.find(x => x.id === id)?.stepId;
          cleanSteps = [...cleanSteps.filter(s => s.done), ...chosen.map((p, i) => {
            p.stepId = was(p.id) && !cleanSteps.find(s => s.id === was(p.id))?.done ? was(p.id)! : crypto.randomUUID().slice(0, 8);
            return { id: p.stepId, title: p.title.trim() || `Session ${i + 1}`, minutes: p.minutes };
          })];
        } else cleanSteps = [];
      }
      const doneBefore = sessions.filter(x => x.todoId === todo?.id && x.startTime && x.endTime && (x.doneAt || +new Date(x.endTime) <= +new Date()))
        .reduce((n, x) => n + Math.round((+new Date(x.endTime!) - +new Date(x.startTime!)) / 60000), 0);
      const plannedMinutes = chosen ? doneBefore + chosen.reduce((n, p) => n + p.minutes, 0) : 0;
      // Every step checked off: the task is done. One unchecked again: it isn't.
      const status: Todo['status'] = cleanSteps.length && cleanSteps.every(s => s.done) ? 'done' : cleanSteps.length && base.status === 'done' ? 'in_progress' : base.status;
      const next: Todo = {
        ...base,
        status,
        text: imported ? base.text : title.trim(),
        subjectId: subjectId || undefined,
        // Imported work keeps its posted date; a different one is yours.
        dueDate: imported && posted ? posted : due,
        myDue: imported && moved ? due : null,
        estimatedMinutes: chosen ? plannedMinutes : cleanSteps.length ? stepTotal : minutes,
        sittingCount: chosen ? (cleanSteps.length ? null : chosen.length) : cleanSteps.length ? null : count || null,
        workFrom: from || null,
        workUntil: until || null,
        steps: cleanSteps.length ? cleanSteps : null,
        autoSchedule: true,
        // Sent only when picked or cleared, so saving works before kind_choice_migration.sql.
        ...(askKind && workKind !== (todo?.chosenKind ?? '') ? { chosenKind: workKind || null } : {}),
        // Sent only when there's one to set or clear.
        ...(priority || todo?.priority ? { priority } : {}),
        ...(priority !== (todo?.priority ?? null) && todo?.rank != null ? { rank: null } : {}),
      };
      // Parts that became steps keep their sittings: each sitting is now its step's.
      for (const p of parts) {
        if (auto || !cleanSteps.some(s => s.id === p.id)) continue;
        for (const id of p.sessions) {
          const { error: e } = await supabase.from('todo_sessions').update({ step_id: p.id }).eq('id', id).eq('user_id', userId);
          if (e) throw new Error(/step_id/.test(e.message) ? 'Run task_details_migration.sql in Supabase to save steps.' : e.message);
        }
      }
      await storage.saveTodo(next);
      if (status === 'done' && base.status !== 'done') await clearFutureSittings(userId, sessions.filter(x => x.todoId === next.id));
      else if (chosen) await placeByHand(userId, next.id, chosen.map(p => ({ id: p.id, start: p.start, end: new Date(+p.start + p.minutes * 60000), stepId: p.stepId })), sessions);
      if (priority === 'high' && todo?.priority !== 'high') await raiseTask(userId, next.id);
      else await rescheduleTasks(userId, 'task-details');
      window.dispatchEvent(new Event('soma_todos_changed'));
      close(true);
    } catch (e) { setError(plain(e, 'Could not save. Please retry.')); }
    finally { setBusy(false); }
  }

  const setStep = (id: string, patch: Partial<TaskStep>) => setSteps(list => list.map(s => s.id === id ? { ...s, ...patch } : s));
  const addStep = () => setSteps(list => [...list, { id: crypto.randomUUID().slice(0, 8), title: '', minutes: list.length ? list[list.length - 1].minutes : 30 }]);

  const body = <>
        {imported
          ? <p className={styles.name}>{title}<span>{subjects.find(s => s.id === subjectId)?.name ?? 'Personal'}</span></p>
          : <>
            <label className={styles.field}><span>Name</span>
              <input type="text" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} required />
            </label>
            <label className={styles.field}><span>Course</span>
              <select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
                <option value="">Personal (not for a course)</option>
                {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            {askKind && <label className={styles.field}><span>What kind of work is it?</span>
              <select value={workKind} onChange={e => setWorkKind(e.target.value)}>
                <option value="">Not sure</option>
                {WORK_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
              <small className={styles.hint}>The name doesn’t say, so Soma can’t compare it with your past work yet.</small>
            </label>}
          </>}

        <fieldset className={styles.field}>
          <legend>{imported ? 'Your deadline' : 'Due'}</legend>
          <div className={styles.row}>
            <input type="date" aria-label={imported ? 'Your deadline, day' : 'Due day'} value={dueDay} onChange={e => setDueDay(e.target.value)} required />
            <input type="time" aria-label={imported ? 'Your deadline, time' : 'Due time'} value={dueTime} onChange={e => setDueTime(e.target.value)} />
            {moved && postedAt && <button type="button" className={styles.link} onClick={() => { setDueDay(dateOf(postedAt)); setDueTime(timeOf(postedAt)); }}>Use the posted date</button>}
          </div>
          {imported && postedAt && <p className={styles.hint}>{moved ? `Posted as due ${longDate(postedAt)}. Soma works to yours.` : `As posted: ${longDate(postedAt)}. Change it if it’s due sooner for you.`}</p>}
        </fieldset>

        {ownSteps.length
          ? <p className={`${styles.field} ${styles.hint}`}>{hm(stepTotal)} in all, from its steps.</p>
          : <label className={styles.field}><span>How long, in all</span>
            <LengthInput label="How long, in all" value={minutes} onChange={m => { if (auto && m !== minutes) setSteps([]); setMinutes(m); }} />
          </label>}

        <fieldset className={styles.field}>
          <legend>Sessions</legend>
          {shown.length > 0
            ? <ol className={styles.sessions} aria-label="Sessions on your plan">
              {shown.map((s, i) => <li key={s.id ?? i}>
                <span>{range(s.start, s.minutes)}</span>
                {s.title && <span className={styles.sessionTitle}>{s.title}</span>}
                {(!!planned || ('pinned' in s && !!s.pinned)) && <small>Set by you</small>}
              </li>)}
            </ol>
            : !picker && <p className={styles.hint}>Not on your plan yet. Soma picks times when you save, or choose them yourself.</p>}
          {planned && !picker && <p className={styles.hint}>Saved when you save the task. Soma won’t move these.</p>}
          {picker
            ? <SessionPicker {...picker} onSave={choose} onCancel={() => setPicker(null)} />
            : <div className={styles.row}>
              <button type="button" className={styles.addStep} onClick={() => void openPicker()}>{shown.length ? 'Change times' : 'Choose times'}</button>
              {planned && <button type="button" className={styles.link} onClick={() => setPlanned(null)}>Undo</button>}
            </div>}
        </fieldset>

        <button type="button" className={styles.more} aria-expanded={more} onClick={() => setMore(!more)}><ChevronRight size={15} aria-hidden="true" /> Advanced</button>
        {more && <div className={styles.advanced}>
        <label className={styles.field}><span>Priority</span>
          <select aria-label="Priority" value={priority ?? 'auto'} onChange={e => setPriority(e.target.value === 'auto' ? null : e.target.value as Priority)}>
            <option value="auto">Automatic{dueAt ? ` (${{ high: 'High', medium: 'Medium', low: 'Low' }[autoPriority({ text: title, kind: todo?.kind, auto: todo?.auto, dueDate: `${dueDay}T${dueTime || '23:59'}` })]})` : ''}</option>
            <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
          <small className={styles.hint}>{priority === 'high' ? 'Goes as early as it can, unless something else would be late.' : priority ? '' : dueAt ? `Soma goes by ${priorityWhy({ text: title, kind: todo?.kind, auto: todo?.auto, dueDate: `${dueDay}T${dueTime || '23:59'}` })}.` : 'Soma goes by the due date, what it’s worth and your grade.'}</small>
        </label>

        <fieldset className={styles.field}>
          <legend>Work on it</legend>
          <div className={styles.row}>
            <label className={styles.inline}>From <input type="date" aria-label="Earliest day to work on it" value={from} min={today} max={dueDay || undefined} onChange={e => setFrom(e.target.value)} /></label>
            <label className={styles.inline}>until <input type="date" aria-label="Latest day to work on it" value={until} min={from || today} max={dueDay || undefined} onChange={e => setUntil(e.target.value)} /></label>
            {(from || until) && <button type="button" className={styles.link} onClick={() => { setFrom(''); setUntil(''); }}>Clear</button>}
          </div>
          <p className={styles.hint}>{from || until ? 'Study blocks stay between these days.' : 'Leave blank and Soma picks the days, finishing a day early if it can.'}</p>
        </fieldset>

        {planned ? <p className={`${styles.field} ${styles.hint}`}>Steps and sittings come from the times you chose.</p> : <>
        <fieldset className={styles.field}>
          <legend>Steps</legend>
          {steps.length > 0 && <ol className={styles.steps}>
            {steps.map((s, i) => <li key={s.id} data-dragging={drag === s.id || undefined}
              onDragOver={e => { if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (drag !== s.id) moveStep(drag, i); }}
              onDrop={e => { e.preventDefault(); setDrag(null); }}>
              <button type="button" className={styles.grip} draggable aria-label={`Move step ${i + 1}: ${s.title || 'unnamed'}`} title="Drag to reorder, or use ↑ and ↓"
                onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.id); const li = e.currentTarget.closest('li'); if (li) e.dataTransfer.setDragImage(li, 12, 12); setDrag(s.id); }}
                onDragEnd={() => setDrag(null)}
                onKeyDown={e => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); moveStep(s.id, i + (e.key === 'ArrowUp' ? -1 : 1)); requestAnimationFrame(() => (e.target as HTMLElement).focus()); }}><GripVertical size={14} aria-hidden="true" /></button>
              <input type="checkbox" aria-label={`Step ${i + 1} done`} checked={!!s.done} onChange={e => setStep(s.id, { done: e.target.checked || undefined })} />
              <input type="text" aria-label={`Step ${i + 1}`} placeholder={`Step ${i + 1}, e.g. Problems 1–3`} value={s.title} maxLength={120} onChange={e => setStep(s.id, { title: e.target.value })} />
              <LengthInput label={`Step ${i + 1} length`} value={s.minutes} onChange={m => setStep(s.id, { minutes: m })} />
              <button type="button" className={styles.x} aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(list => list.filter(x => x.id !== s.id))}><X size={14} /></button>
              <span className={styles.when}>{whenOf(s.id) || (s.done ? 'Done' : 'Not on your plan yet. It gets a time when you save.')}</span>
            </li>)}
          </ol>}
          <button type="button" className={styles.addStep} onClick={addStep}><Plus size={14} /> Add a step</button>
          <p className={styles.hint}>{auto ? `Soma split this into ${steps.length} sittings. Rename, reorder or change one and they become steps.` : steps.length ? 'Each step gets its own time, in this order. Drag to reorder.' : 'Name the parts and each gets its own time.'}</p>
        </fieldset>

        {!ownSteps.length && <label className={styles.field}><span>Sittings</span>
          <input type="number" aria-label="Sittings" min={1} max={20} step={1} inputMode="numeric" placeholder={ahead.length > 1 ? `Automatic (${ahead.length} planned)` : 'Automatic'} value={count}
            onChange={e => { const n = Math.round(Number(e.target.value)); if (auto) setSteps([]); setCount(e.target.value && n >= 1 ? Math.min(20, n) : ''); }} />
          <small className={styles.hint}>{count ? `${count} ${count === 1 ? 'sitting' : 'sittings'} of ${hm(Math.max(5, Math.round(minutes / count / 5) * 5))}.` : 'Leave blank and Soma splits it for you.'}</small>
        </label>}
        </>}
        </div>}
  </>;

  const heading = todo ? 'Task details' : seed?.title ? 'Make it a task' : 'Add a task';
  if (variant === 'panel') return (
    <section className={`${panelStyles.editor} ${styles.panel}`} aria-label={heading}>
      <div className={panelStyles.sectionHeading}><h2>{heading}</h2><button type="button" onClick={() => close(false)} disabled={busy} aria-label="Close task details">Close</button></div>
      <p className={panelStyles.description}>How Soma schedules this: your deadline, the days you’ll work on it, and its sittings or steps.</p>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        {body}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={panelStyles.editorButtons}>
          {deleteButton}
          <button type="button" onClick={() => close(false)} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy}>{busy ? 'Saving…' : todo ? 'Save' : 'Schedule it'}</button>
        </div>
      </form>
    </section>
  );

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); if (!busy) close(false); }}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <div className={styles.head}>
          <h3 id={titleId}>{heading}</h3>
          <button type="button" className={styles.x} aria-label="Close" onClick={() => close(false)} disabled={busy}><X size={16} /></button>
        </div>

        {body}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.actions}>
          {deleteButton}
          <button type="button" onClick={() => close(false)} disabled={busy}>Cancel</button>
          <button type="submit" className={styles.confirm} disabled={busy}>{busy ? 'Saving…' : todo ? 'Save' : 'Schedule it'}</button>
        </div>
      </form>
    </dialog>
  );
}
