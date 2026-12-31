import { examBlockLabel } from '../../lib/legacyExamBlocks';
import { Fragment, useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import AiBudgetMeter from '../UI/AiBudgetMeter';
import { useAiBudget, budgetUsedUp } from '../../lib/aiBudget';
import { Check, Play, Pause, ArrowUpRight, CalendarDays, Mic, Square, ChevronLeft, ChevronRight, Bookmark, Trash2, LayoutGrid, GripVertical, Ellipsis, Pin } from 'lucide-react';
import { useSpeechInput } from '../../lib/useSpeechInput';
import { progressSegments, overlapGroups, clockLabel } from './progress';
import { rangeOf } from '../../lib/clockRange';
import PlanEditor, { type PlanState, type PlanBlock, type EditorDraft } from './PlanEditor';
import { lanesOf, overlapMinutes } from '../../lib/overlapLanes';
import LooseEnds, { type LooseEnd } from './LooseEnds';
import PlanIt, { type ScheduleOutcome } from './PlanIt';
import type { PlanTarget } from '../../lib/planIt';
import { formatClock, formatClockRange, formatClockWithSeconds, useTimeFormat } from '../../lib/timeFormat';
import type { BriefDue } from '../../lib/briefRows';
import { carries, dueWords, progressWords } from '../../lib/dueOnBlock';
import type { SubjectColor } from '../../types';
import WidgetGrid from './WidgetGrid';
import { SuggestWidget, WidgetIdeasButton } from './WidgetIdeas';
import { DueSoon, StudyWeek, UpNext, WeekGlance } from './Widgets';
import { DEFAULT_LAYOUT, sameLayout, type DashboardLayout, type WidgetId } from '../../lib/dashboardLayout';
import { DrawnCheck, Shimmer } from '../shared/Motion';
import styles from './DashboardV2.module.css';
import { aiErrorMessage } from '../../lib/aiResponse';

type State = PlanState;

type Block = PlanBlock;
const initial: Block[] = [
  { id: 1, title: 'Cell structure review', subject: 'Biology', time: '09:00–09:45', minutes: 45, color: 'green', state: 'Completed', actualSeconds: 25*60, day: 0 },
  { id: 2, title: 'Calculus lecture', subject: 'Google Calendar · Read-only', time: '10:00–11:00', minutes: 60, color: 'neutral', state: 'Planned', day: 0, external: true },
  { id: 3, title: 'Problem set 04', subject: 'Mathematics', time: '13:00–14:00', minutes: 60, color: 'blue', state: 'Planned', day: 0 },
  { id: 4, title: 'Read & annotate chapter 6', subject: 'Literature', time: '14:30–15:15', minutes: 45, color: 'purple', state: 'Partially completed', actualSeconds: 18*60, day: 0 },
  { id: 5, title: 'Lab report outline', subject: 'Biology', time: '16:00–16:30', minutes: 30, color: 'green', state: 'Missed', day: 0 },
  { id: 7, title: 'Office hours', subject: 'Google Calendar · Read-only', time: '13:15–13:45', minutes: 30, color: 'neutral', state: 'Planned', day: 0, external: true },
  { id: 8, title: 'Email professor', subject: 'Personal', time: '', minutes: 0, color: 'blue', state: 'Completed', day: 2 },
  { id: 9, title: 'Organize notes', subject: 'Personal', time: '', minutes: 0, color: 'purple', state: 'Planned', day: 2 },
  { id: 6, title: 'Practice derivatives', subject: 'Mathematics', time: '13:00–14:00', minutes: 60, color: 'blue', state: 'Planned', day: 1 },
];
export interface DashboardRuntime {
 initialConversation: {role:string;text:string}[]; onConversationChange:(items:{role:string;text:string}[])=>void;
 blocks: Block[]; focus: ReactNode; activeId: string | number | null; timerActive: boolean;
 /** The brain dump (live dashboard only), as a widget. */
 dump?: ReactNode;
 /** Habits (live dashboard only), as a widget. */
 habits?: ReactNode;
 /** Rivalry week (Leaderboard/RivalryWidget.tsx). Missing: not offered. */
 rivalry?: ReactNode;
 /** Friends online (Friends/FriendsWidget.tsx). */
 friends?: ReactNode;
 /** The student's widgets, and saving a new arrangement (lib/dashboardLayout.ts). */
 layout?: DashboardLayout; onLayout?: (layout: DashboardLayout) => Promise<void>;
 /** Synced Canvas work not handed in yet, by day: fills the subject bar and week strip when nothing is planned. */
 due?: { id: number | string; day: number; subject: string; subjectId?: string; color: string; title: string; dueAt: string;
  /** The task it's filed as, when it has one. */
  todoId?: string;
  /** Plan it's sittings for it: how many, how many checked off, and the minutes logged on them. */
  plan?: { total: number; done: number; minutes: number };
  /** A course-site task Soma schedules (id is the todo id), shown on its due day while its sittings sit earlier. */
  task?: boolean;
  /** On a card moved to the student's own deadline (task details): when it was posted as due. */
  posted?: string;
  /** A faint card left on the posted day: the real one moved to `mine`, the student's deadline. */
  ghost?: boolean; mine?: string;
  /** Checked off: it stays on its day, checked; the check undoes it. */
  done?: boolean }[];
 /** The due work a block is time for: its deadline shows on the block. */
 dueFor?: (block: Block) => NonNullable<DashboardRuntime['due']>[number] | undefined;
 /** Schedule it: a due assignment becomes a task Soma schedules (src/lib/taskSchedule.ts). */
 planIt?: {
  estimate: (target: PlanTarget) => { minutes: number; basis: string };
  place: (target: PlanTarget, choice: { minutes: number }) => Promise<ScheduleOutcome>;
  log: (target: PlanTarget, date: string, minutes: number, start?: string) => Promise<void>;
 };
 /** Open Plan it on this, e.g. from Deadlines. */
 initialPlan?: PlanTarget;
 /** Start focus on a due assignment, and mark one handed in. */
 onFocusDue?: (id: number | string) => void; onDueDone?: (id: number | string) => void;
 /** A due item's task details for the side panel, like Edit block: your deadline, work days, sittings, steps (Tasks/TaskDetail.tsx). */
 duePanel?: (id: number | string, close: () => void) => ReactNode;
 /** On a suggestion that moves other blocks to make room: add it without those moves (they overlap). */
 onKeepBoth?: (id: string | number) => Promise<void>;
 onSave: (block: Block) => Promise<void>;
 onState: (id: string | number, state: State, opts?: { deleteLoggedTime?: boolean }) => Promise<void>;
 onDismiss: (id: string | number) => void;
 /** Apply every pending suggestion in one go. */
 onAcceptAll?: () => Promise<void>;
 onFocus: (block: Block) => void;
 /** The reply, plus the day to show when the proposals landed on another day. */
 /** `onReply` gets the reply as it streams in, before the finished answer resolves. */
 onPropose: (text: string, day: number, onReply?: (soFar: string) => void) => Promise<{ reply: string; day?: number }>;
 pulseSeconds: number; pulseDays: number[];
 subjectNames: string[]; usedColors: SubjectColor[];
 /** First day on screen, in days from today (negative = the past), and a way to move it. */
 rangeStart?: number; onRange?: (start: number) => void;
 /** The day to open on, in days from today; today when left out. */
 initialDay?: number;
 /** Recorded focus sessions for a block, newest first. */
 logsFor: (block: Block) => { id: string; date: string; minutes: number }[];
 /** Correct a recorded session's length, e.g. after leaving the timer running overnight. */
 /** `startTime` ("HH:MM") is set when the session was corrected by when it
  *  ran rather than how long; without it the start is left where it was. */
 onEditSession: (sessionId: string, minutes: number, startTime?: string, date?: string) => Promise<void>;
 /** Remove a recorded session entirely. */
 onDeleteSession: (sessionId: string) => Promise<void>;
 /** Record study time the timer never captured, e.g. a session run without starting it. */
 /** `startTime` ("HH:MM") is set when the student gave a clock range rather
  *  than just a length; without it the entry falls back to the block's
  *  planned start. */
 onAddSession: (block: Block, date: string, minutes: number, startTime?: string) => Promise<void>;
 /** Read part of a block's sections: everything through `itemId` is done, the rest goes back to open. */
 onStoppedAt?: (id: string | number, itemId: string) => Promise<void>;
 /** Delete one of the student's own blocks from the plan. */
 onDelete?: (id: string | number, opts?: { task?: boolean }) => Promise<void>;
 /** What moved in today's plan, and what doesn't fit (PlanPreview.tsx). */
 preview?: () => ReactNode;
 /** The Daily brief widget, given what's due and what's past due. */
 brief?: (due: { today: BriefDue[]; coming: BriefDue[]; overdue: BriefDue[]; done: number }) => ReactNode;
 /** Why a block is where it is, and putting it back. */
 blockNote?: (block: Block) => string | undefined;
 blockUndo?: (block: Block) => (() => Promise<void>) | undefined;
 /** The student set its time, by hand or by telling Soma: the AI leaves it. */
 placedByYou?: (block: Block) => boolean;
 /** Pin it where it is, or take the pin off. */
 onPin?: (block: Block, pinned: boolean) => Promise<void>;
 /** How urgent a due item is, lower first. */
 dueRank?: (x: { id: number | string; title: string; dueAt: string; subjectId?: string }) => number;
 /** Small decisions, behind one line under the plan (LooseEnds.tsx), and what was just settled. */
 looseEnds?: (edit: (block: Block) => void) => LooseEnd[]; looseNote?: ReactNode;
 /** Where "Leave it" is kept: per account and day. */ looseKey?: string;
 /** Leave the plan in place while the student edits its blocks or sessions. */
 onEditingChange?: (editing: boolean) => void;
}
export default function DashboardV2({runtime}:{runtime?:DashboardRuntime}) {
  const timeFormat = useTimeFormat();
  const onEditingChange = runtime?.onEditingChange;
  useEffect(() => () => onEditingChange?.(false), [onEditingChange]);
  // Keep the newest message in view as the conversation scrolls inside its panel.
  const logRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const [origin] = useState(() => new Date());
  /** Day 0 as YYYY-MM-DD, for the block editor's date fields. */
  const originDate = `${origin.getFullYear()}-${String(origin.getMonth()+1).padStart(2,'0')}-${String(origin.getDate()).padStart(2,'0')}`;
  const [day, setDay] = useState(() => runtime?.initialDay ?? 0);
  const [planning, setPlanning] = useState<PlanTarget | null>(() => runtime?.initialPlan ?? null);
  const rangeStart = runtime?.rangeStart ?? 0;
  // The block panel was opened from the week widget: it comes out at the side.
  const [weekOff] = useState(() => { try { return localStorage.getItem('soma_week_off') === '1'; } catch { return false; } });
  // The arrows step a day at a time: the strip and the chosen day move together.
  function setPlanEditing(value: boolean) { setEditing(value); runtime?.onEditingChange?.(value); }
  function step(by: number) { runtime?.onRange?.(rangeStart+by); setDay(d => d+by); setEditor(null); setPlanEditing(false); }
  function backToToday() { runtime?.onRange?.(0); setDay(0); setEditor(null); setPlanEditing(false); }
  const [demoBlocks, setBlocks] = useState(initial);
  const blocks = runtime?.blocks ?? demoBlocks;
  const [demoActive, setActive] = useState<string | number | null>(null);
  const active = runtime ? runtime.activeId : demoActive;
  const [started, setStarted] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [tracking, setTracking] = useState(true);
  const [stopping, setStopping] = useState(false);
  const [conversation, setConversation] = useState<{role: string; text: string}[]>(() => runtime?.initialConversation ?? []);
  useEffect(() => { runtime?.onConversationChange(conversation); }, [conversation, runtime]);
  const [draft, setDraft] = useState('');
  // Soma's reply as it streams in (live dashboard only).
  const [streaming, setStreaming] = useState('');
  // A request in flight: Send stays off and a "planning" bubble shows until
  // text arrives (2026-11-16: nothing showed, so the owner sent it twice).
  const [thinking, setThinking] = useState(false);
  const sending = useRef(false);
  const voice = useSpeechInput(setDraft);
  const [message, setMessage] = useState('');
  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [conversation, message]);
  const [editing,setEditing]=useState(false);
  // Edit mode: a block dragged by its grip to a new time on the same day, over
  // open time or anything already there (2026-11-16). `at`: the start it would get.
  const [dragging,setDragging]=useState<{id:Block['id'];minutes:number;at:number|null;x:number;y:number}|null>(null);
  // This month's Soma: shown under the chat box; used up, asking pauses.
  const budget = useAiBudget(!!runtime);
  const paused = budgetUsedUp(budget);
  const [editor,setEditor]=useState<EditorDraft | null>(null);
  // Finished work due that day is one line; its cards (and their undo) open from it.
  const [showDone,setShowDone]=useState(false);
  // What's over today is one line until opened; kept open on this device if it was left open.
  const [showEarlier,setShowEarlier]=useState(()=>{try{return localStorage.getItem('soma_plan_earlier')==='1';}catch{return false;}});
  function toggleEarlier() { const next=!showEarlier; setShowEarlier(next); try{if(next)localStorage.setItem('soma_plan_earlier','1');else localStorage.removeItem('soma_plan_earlier');}catch{ /* this visit only */ } }
  const [planMenu,setPlanMenu]=useState(false);
  const [dueOpen,setDueOpen]=useState<number | string | null>(null);
  // Customize: the layout being changed, kept apart from the saved one until Done.
  const [customizing,setCustomizing]=useState(false);
  const [suggesting,setSuggesting]=useState(false);
  const [draftLayout,setDraftLayout]=useState<DashboardLayout>(DEFAULT_LAYOUT);
  const [savingLayout,setSavingLayout]=useState(false);
  const [layoutError,setLayoutError]=useState('');
  useEffect(() => { document.title = runtime ? 'Dashboard | Soma' : 'Dashboard preview | Soma'; const id = window.setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  const date = new Date(origin); date.setDate(date.getDate() + day);
  const visible = blocks.filter(b => b.day === day).sort((a,b) => a.time.localeCompare(b.time));
  // Suggestions sit on their own line at their time: never in an overlap box
  // with the block they move, or with what they'd push aside (2026-12-10: a
  // move 10 minutes earlier drew a "50 min overlap" box around itself and its
  // own block). Each is one group, in time order with the rest.
  /** Blocks a suggestion would move: shown faded where they are until it's accepted. */
  const movingAway = new Set(blocks.filter(b => b.state === 'Proposal' && b.replaces !== undefined && (b.changeKind === 'move' || b.changeKind === 'update') && b.time).map(b => b.replaces));
  const groups = [...overlapGroups(visible.filter(b => b.state !== 'Proposal')), ...visible.filter(b => b.state === 'Proposal' && b.time).map(b => { const [start, end] = rangeOf(b.time); return { items: [b], start, end }; })].sort((a, b) => a.start - b.start);
  const unscheduled = visible.filter(b=>!b.time);
  const study = visible.filter(b => !b.external && b.state !== 'Proposal');
  const plannedMinutes = study.reduce((sum,b)=>sum+b.minutes,0);
  const current = blocks.find(b => b.id === active);
  const seconds = elapsed + (started === null ? 0 : Math.max(0, Math.floor((now.getTime() - started) / 1000)));
  const progressItems = study.map(b=>({...b, actualSeconds:(b.actualSeconds ?? 0)+(active===b.id ? seconds : 0)}));
  // Nothing planned for the day: the bar shows what's due that day, by subject.
  const dueOn = (d: number) => (runtime?.due ?? []).filter(x => x.day === d && !x.ghost && !x.done);
  const doneOn = (d: number) => (runtime?.due ?? []).filter(x => x.day === d && x.done);
  const ghostsOn = (d: number) => (runtime?.due ?? []).filter(x => x.day === d && x.ghost);
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const segments = progressItems.length
    ? progressSegments(progressItems)
    : progressSegments(dueOn(day).map(x => ({ subject: x.subject, color: x.color, minutes: 0, actualSeconds: 0, state: 'Planned' })));
  const progress = segments.reduce((sum,s)=>sum+s.weight*s.fill,0)/(segments[0]?.total || 1);
  const [dropLogged,setDropLogged]=useState<Set<string|number>>(new Set());
  // Checked off, still saving: its check draws now, and goes away again if the save fails.
  const [checking,setChecking]=useState<string | number | null>(null);
  async function update(id: string | number, state: State, opts?: { deleteLoggedTime?: boolean }) { if(runtime){if(state==='Completed')setChecking(id);try{await runtime.onState(id,state,opts);setMessage('Plan saved.');}catch(err){setMessage(err instanceof Error ? err.message : 'Could not save.');}finally{setChecking(now=>now===id ? null : now);}return;} setBlocks(bs => bs.map(b => b.id === id ? { ...b, state } : b)); }
  async function progressStep(fn: () => Promise<void>, done: string) { try { await fn(); setMessage(done); } catch (err) { setMessage(err instanceof Error ? err.message : 'Could not save.'); } }
  // A block covering several reading-list sections can be finished part way.
  // The bookmark only appears once the block has Focus time on it; before
  // that there is nothing to have stopped part way through.
  const [stopMenu,setStopMenu]=useState<string|number|null>(null);
  useEffect(()=>{
    if(stopMenu===null)return;
    const close=(e:Event)=>{if(e instanceof KeyboardEvent ? e.key==='Escape' : !(e.target as Element).closest?.('[data-stop-menu]'))setStopMenu(null);};
    document.addEventListener('mousedown',close);document.addEventListener('keydown',close);
    return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};
  },[stopMenu]);
  function stoppedAt(b: Block) {
    if (!runtime?.onStoppedAt || b.external || b.state === 'Proposal' || b.state === 'Completed' || !b.covers?.length) return null;
    const worked = (b.actualSeconds ?? 0) + (active === b.id ? seconds : 0);
    if (worked < 60 || active === b.id) return null;
    const stops = b.covers.filter(c => !c.done).slice(0, -1);
    if (!stops.length) return null;
    const open = stopMenu === b.id;
    return <span className={styles.stopWrap} data-stop-menu>
      <button type="button" className={styles.stopButton} aria-label={`Stopped part way: ${b.title}`} title="Stopped part way? Mark how far you got" aria-haspopup="menu" aria-expanded={open} onClick={() => setStopMenu(open ? null : b.id)}><Bookmark size={14}/></button>
      {open && <div role="menu" className={styles.stopMenu} aria-label={`How far you got on ${b.title}`}>
        <p>Read through…</p>
        {stops.map(c => <button key={c.id} type="button" role="menuitem" onClick={() => { setStopMenu(null); void progressStep(() => runtime.onStoppedAt!(b.id, c.id), `Marked through ${c.label} as read. The rest is back on your list.`); }}>{c.label}</button>)}
      </div>}
    </span>;
  }
  useEffect(()=>{
    if(!planMenu)return;
    const close=(e:Event)=>{if(e instanceof KeyboardEvent ? e.key==='Escape' : !(e.target as Element).closest?.('[data-plan-menu]'))setPlanMenu(false);};
    document.addEventListener('mousedown',close);document.addEventListener('keydown',close);
    return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};
  },[planMenu]);
  function start(id: string | number) { if(runtime){const block=blocks.find(b=>b.id===id);if(block)runtime.onFocus(block);return;} if (active !== null && active !== id) return; setActive(id); setStarted(Date.now()); setNow(new Date()); setStopping(false); }
  function pause() { setElapsed(seconds); setStarted(null); }
  function finish(state: State) { if (active !== null) setBlocks(bs=>bs.map(b=>b.id===active ? {...b,state,actualSeconds:(b.actualSeconds ?? 0)+seconds} : b)); setActive(null); setStarted(null); setElapsed(0); setStopping(false); setMessage(state === 'Completed' ? 'Study block completed in this demo.' : 'Progress kept in this demo. Planned times stayed the same.'); }
  // Synced Canvas work due this day, as a block of its own unless a plan block already covers it.
  // A suggestion with its name (Plan it's) doesn't cover it until it's accepted.
  // Since 2026-12-02 a block working toward it carries the deadline ("Due 11:59
  // PM"), so it shows once. With no open block left that day it keeps a slim
  // row (2026-11-16: Quiz 7's deadline was hidden behind a block that didn't
  // say it), and finishing the assignment is in the block's editor.
  const dueToday = dueOn(day).filter(x => !visible.some(b => carries(b, now.getHours()*60+now.getMinutes()) && runtime?.dueFor?.(b)?.id === x.id));
  function dueCard(x: NonNullable<DashboardRuntime['due']>[number]) {
    // The whole card body opens its details in the side panel, as a block's opens Edit block.
    const dueBody = (children: ReactNode) => runtime?.duePanel && day >= 0
      ? <button type="button" className={styles.blockBody} aria-label={`Details: ${x.title}`} onClick={()=>{setEditor(null);setPlanning(null);setDueOpen(x.id);}}>{children}</button>
      : <div className={styles.blockBody}>{children}</div>;
    const at = new Date(x.dueAt);
    const clock = `${String(at.getHours()).padStart(2,'0')}:${String(at.getMinutes()).padStart(2,'0')}`;
    // Where it was posted as due, after the student moved it: faint, and it only opens the details.
    if (x.ghost) return <article key={`due-ghost-${x.id}`} data-kind="due-ghost" className={`${styles.block} ${styles[x.color as Block['color']] ?? ''} ${styles.dueSlim} ${styles.dueGhost}`}><div className={styles.blockTime}>Posted<span>{formatClock(clock,timeFormat)}</span></div>{dueBody(<><span className={styles.subject}>{x.subject}</span><h3>{x.title}</h3><span className={styles.state}>Posted as due this day{x.mine && <> · you moved it to {shortDay(x.mine)}</>}</span></>)}</article>;
    // Checked off: still on its day, looking like a completed block; its check undoes it.
    if (x.done) return <article key={`due-done-${x.id}`} data-kind="due-done" className={`${styles.block} ${styles[x.color as Block['color']] ?? ''} ${styles.dueSlim} ${styles.dueDone}`}><div className={styles.blockTime}>Due<span>{formatClock(clock,timeFormat)}</span></div>{dueBody(<><span className={styles.subject}>{x.subject}</span><h3>{x.title}</h3><span className={styles.state}>Completed<Check size={13}/></span></>)}<div className={styles.actions}>{runtime?.onDueDone ? <button className={styles.dueDoneCheck} aria-pressed="true" aria-label={`Undo done: ${x.title}`} title="Completed. Click to undo" onClick={()=>runtime.onDueDone!(x.id)}><Check size={18}/></button> : <Check size={18}/>}</div></article>;
    // How the planned sittings are going, or a quiet note when nothing is planned and it's close.
    const words = progressWords(x.plan);
    const progress = words ? <span className={styles.dueProgress}>{words}</span>
      : runtime?.planIt && x.day <= 3 ? <span className={styles.dueUnplanned}>Not planned yet</span> : null;
    return <article key={`due-${x.id}`} data-kind="due" className={`${styles.block} ${styles[x.color as Block['color']] ?? ''} ${styles.dueSlim}`}><div className={styles.blockTime}>Due<span>{formatClock(clock,timeFormat)}</span></div>{dueBody(<><span className={styles.subject}>{x.subject}</span><h3>{x.title}</h3><span className={styles.state}>{x.task ? 'Scheduled by Soma' : 'From Canvas · not handed in'}{x.posted && <> · Your deadline (posted for {shortDay(x.posted)})</>}{progress && <> · {progress}</>}</span></>)}<div className={styles.actions}>{runtime?.onFocusDue && day>=0 && <button disabled={runtime.timerActive} aria-label={`Start focus: ${x.title}`} onClick={()=>runtime.onFocusDue!(x.id)}><Play size={13}/> Focus</button>}{runtime?.onDueDone && <button aria-label={`${x.task ? 'Done' : 'Handed in'}: ${x.title}`} title={x.task ? 'Done' : 'Handed in'} onClick={()=>runtime.onDueDone!(x.id)}><Check size={14}/></button>}</div></article>;
  }
  // The live plan is read first (2026-12-03: it had 34 buttons): plain rows,
  // where hovering shows Focus and the check and clicking opens the block.
  // Suggestions and Edit plan keep the cards, which need their buttons.
  const reading = !!runtime && !editing;
  const nowMin = now.getHours()*60+now.getMinutes();
  const endOf = (b: Block) => { const [f,t]=b.time.split('–').map(x=>{const [h,m]=x.split(':').map(Number);return h*60+m;}); return t<=f ? t+1440 : t; };
  /** The running block, else the next one to start: the only one that shows Focus without hovering. */
  const nextUp = day!==0 ? undefined : (visible.find(b=>b.id===active) ?? visible.find(b=>!b.external && b.time && (b.state==='Planned' || b.state==='Partially completed') && endOf(b)>nowMin))?.id;
  /** Filled while pinned; an outline on hover to pin it. Pinned, it gives its spot to nothing else; missed, or under a calendar event, it moves. */
  function pinButton(b: Block, title: string) {
    if (b.external || !b.time || b.state === 'Completed' || b.day < 0 || (b.day === 0 && endOf(b) <= nowMin) || !runtime?.placedByYou) return null;
    const on = runtime.placedByYou(b);
    return <button type="button" className={styles.rowPin} aria-pressed={on} aria-label={`${on ? 'Unpin' : 'Pin'}: ${title}`} title={on ? 'Pinned: it keeps its spot. Click to unpin.' : 'Pin it: it keeps its spot.'}
      onClick={() => void runtime.onPin?.(b, !on).catch(e => setMessage(e instanceof Error ? e.message : 'Could not change the pin.'))}><Pin size={13} aria-hidden="true" fill={on ? 'currentColor' : 'none'}/></button>;
  }
  function rowCard(b: Block, x: { title: string; heading: string; under?: string; due: ReactNode; moved?: string; stop: ReactNode }, cell = false) {
    const [from] = b.time.split('–');
    const isNext = b.id === nextUp, finished = b.state === 'Completed' || b.id === checking;
    const state = b.external ? (b.manual ? 'Personal commitment' : 'Read-only commitment') : active===b.id ? 'Timer on' : b.state;
    const body = <>
      <span className={styles.srOnly}>{b.subject} </span>
      <h3>{x.heading}</h3>
      {/* Said to everyone when it's news; "Planned" and "Completed" show by themselves. */}
      <span className={styles.rowSub}><span className={state==='Planned' || finished || b.external ? styles.srOnly : undefined}>{state}</span>{x.under && <> <span aria-hidden="true" className={state==='Planned' || finished || b.external ? styles.srOnly : undefined}>· </span>{x.under}</>}{x.due && <span className={x.under || !(state==='Planned' || finished || b.external) ? undefined : styles.dueFirst}>{x.due}</span>}</span>
      {x.moved && <span className={styles.movedNote}>{x.moved}</span>}
    </>;
    return <article key={b.id} data-kind={b.external ? 'event' : 'study'} data-next={isNext || undefined} data-done={finished || undefined} data-moving={movingAway.has(b.id) || undefined} className={`${styles.row} ${cell ? styles.cell : ''} ${styles[b.color] ?? ''}`}>
      <div className={styles.rowTime} title={formatClockRange(b.time,timeFormat) || undefined}>{isNext && <em>{active===b.id ? 'Now' : b.time && rangeStartMin(b)<=nowMin ? 'Now' : 'Next'}</em>}<span aria-hidden="true">{cell ? formatClockRange(b.time,timeFormat) : from ? formatClock(from,timeFormat) : 'Any time'}</span><span className={styles.srOnly}>{formatClockRange(b.time,timeFormat) || 'Any time'}</span></div>
      <i className={styles.rowDot} aria-hidden="true"/>
      {canEdit(b) ? <button type="button" className={styles.rowBody} aria-label={`Edit: ${x.title}`} onClick={()=>openEditor(b)}>{body}</button> : <div className={styles.rowBody}>{body}</div>}
      {!b.external && !finished && <div className={`${styles.rowActs}${isNext ? ` ${styles.rowActsShown}` : ''}`}>{tracking && day>=0 && <button disabled={runtime!.timerActive} aria-label={`Start focus: ${x.title}`} onClick={()=>start(b.id)}><Play size={13}/> Focus</button>}{x.stop}<button className={isNext ? styles.rowCheck : undefined} disabled={active===b.id} aria-label={`Complete: ${x.title}`} title="Mark done" onClick={()=>update(b.id,'Completed')}><Check size={14}/></button></div>}
      <span className={styles.rowLen}>{!finished && b.minutes ? `${b.minutes} min` : ''}{!b.external && <DrawnCheck on={finished} label="Completed"/>}</span>
      {/* Its place is kept when there is none, so every length lines up. */}
      <span className={styles.rowPinSpot}>{pinButton(b, x.title)}</span>
    </article>;
  }
  /**
   * A suggestion on the plan, read like the rows around it (2026-12-10: it
   * was a bordered card with "Proposal ·" and the block it moved boxed with
   * it). Where it would go, what it is, one line of why, and its two buttons.
   */
  function suggestionRow(b: Block, title: string, heading: string) {
    const label = b.replaces !== undefined ? 'Move here?' : 'Suggested';
    const why = [b.step ? title : undefined, b.note].filter(Boolean).join(' · ');
    return <article key={b.id} data-kind="suggestion" className={`${styles.row} ${styles.suggestRow} ${styles[b.color] ?? ''}`} aria-label={`Suggestion: ${title}, ${formatClockRange(b.time,timeFormat)}`}>
      <div className={styles.rowTime}><em>{label}</em><span aria-hidden="true">{formatClock(b.time.split('–')[0],timeFormat)}</span></div>
      <i className={styles.rowDot} aria-hidden="true"/>
      <div className={styles.rowBody}>
        <h3>{heading}</h3>
        <span className={styles.rowSub}>{formatClockRange(b.time,timeFormat)}{why && ` · ${why}`}</span>
      </div>
      <div className={styles.suggestActs}>
        <button className={styles.suggestAccept} onClick={()=>update(b.id,'Planned',{deleteLoggedTime:dropLogged.has(b.id)})}>Accept</button>
        {b.bumps?.length && runtime?.onKeepBoth ? <button aria-label={`Keep both: ${title}`} title="Add this without moving what's there" onClick={()=>void runtime.onKeepBoth!(b.id).catch(e=>setMessage(e instanceof Error ? e.message : 'Could not add it.'))}>Keep both</button> : null}
        <button className={styles.suggestDismiss} onClick={()=>runtime ? runtime.onDismiss(b.id) : setBlocks(bs=>bs.filter(x=>x.id!==b.id))}>Dismiss</button>
      </div>
      <span className={styles.rowLen}>{b.minutes ? `${b.minutes} min` : ''}</span>
      <span className={styles.rowPinSpot}/>
    </article>;
  }
  const rangeStartMin = (b: Block) => { const [h,m]=b.time.split('–')[0].split(':').map(Number); return h*60+m; };
  // Over for today: folded, unless it's running or waiting for an answer.
  const isOver = (b: Block) => reading && day===0 && b.id!==active && b.state!=='Proposal' && (b.time ? endOf(b)<=nowMin : b.state==='Completed');
  const earlierGroups = groups.filter(g=>g.items.every(isOver)), laterGroups = groups.filter(g=>!g.items.every(isOver));
  const earlierAny = unscheduled.filter(isOver), laterAny = unscheduled.filter(b=>!isOver(b));
  /** Open time before a group, 15 minutes or more: from now, today, when the time before it is over. Longer gaps stand taller. */
  function freeLine(index: number, group: typeof groups[number]) {
    const before = laterGroups[index-1] ?? (day===0 ? earlierGroups[earlierGroups.length-1] : undefined);
    if (!before && day!==0) return null;
    const from = day===0 ? Math.max(before?.end ?? 0, nowMin) : before!.end, free = group.start-from;
    if (free<15) return null;
    return <p className={styles.freeLine} style={{ '--free': `${Math.min(30, Math.round(free/8))}px` } as CSSProperties}><span>{free>=60 ? `${Math.floor(free/60)}h${free%60 ? ` ${free%60}m` : ''}` : `${free} min`} free</span><i aria-hidden="true"/></p>;
  }
  /** Things on at once share a box, side by side, with how long they overlap. Past three, they're rows in the box. */
  function overlapBox(group: typeof groups[number]) {
    const spans = group.items.map(b => ({ id: b.id, start: rangeStartMin(b), end: endOf(b), block: b }));
    const lanes = lanesOf(spans), minutes = overlapMinutes(spans);
    return <div className={styles.clashGroup} role="group" aria-label="Overlapping commitments">
      <p className={styles.clashLabel}>{minutes>=60 ? `${Math.floor(minutes/60)}h${minutes%60 ? ` ${minutes%60}m` : ''}` : `${minutes} min`} overlap</p>
      {lanes.length<=3 && !group.items.some(b=>b.state==='Proposal')
        ? <div className={styles.lanes}>{lanes.map(l=><div key={l[0].id}>{l.map(x=>blockCard(x.block,true))}</div>)}</div>
        : group.items.map(b=>blockCard(b))}
    </div>;
  }
  function earlierWords() {
    const all=[...earlierGroups.flatMap(g=>g.items),...earlierAny], work=all.filter(b=>!b.external);
    const done=work.filter(b=>b.state==='Completed').length+(reading && day===0 ? doneOn(0).length : 0), open=work.length-work.filter(b=>b.state==='Completed').length, events=all.length-work.length;
    const parts=[done && `${done} done`, open && `${open} incomplete`, !done && !open && events && `${events} ${events===1 ? 'event' : 'events'}`].filter(Boolean);
    return parts.length ? `Earlier today: ${parts.join(', ')}` : '';
  }
  /** Opens Plan it for due work: how long, then Soma finds the times. */
  const planDue = (x: { id: number | string; title: string; subject: string; subjectId?: string; color: string; dueAt: string }) => { setEditor(null); setDueOpen(null); setPlanning({ key: `canvas-${x.id}`, title: x.title, subject: x.subject, subjectId: x.subjectId, color: x.color, due: x.dueAt }); };
  /** Due today with no time on it: a loose end, with what its card's buttons did. */
  const dueEnds = (): LooseEnd[] => dueToday.map(x => ({
    key: `due-${x.id}`, rank: runtime?.dueRank?.(x) ?? 0,
    text: <>{runtime?.duePanel ? <button type="button" className={styles.looseName} aria-label={`Details: ${x.title}`} onClick={() => { setEditor(null); setPlanning(null); setDueOpen(x.id); }}>{x.title}</button> : <strong>{x.title}</strong>} is due at {formatClock(hmOf(x.dueAt),timeFormat)}. {progressWords(x.plan) ? `${progressWords(x.plan)}. No more time is set for it.` : 'No time is set for it.'}</>,
    suggest: runtime?.planIt && !x.task
      ? { words: 'Schedule it', label: `Schedule it: ${x.title}`, onClick: () => planDue(x) }
      : { words: 'Start focus', label: `Start focus: ${x.title}`, disabled: !runtime?.onFocusDue || runtime.timerActive, onClick: () => runtime?.onFocusDue?.(x.id) },
    ...(runtime?.onDueDone ? { done: { label: `It’s done: ${x.title}`, onClick: () => runtime.onDueDone!(x.id) } } : {}),
  }));
  const hmOf = (iso: string) => { const d=new Date(iso); return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };
  // One card for both the timed agenda and the unscheduled list.
  function blockCard(b: Block, cell = false) {
    const stop = stoppedAt(b);
    const moved = b.external || b.state === 'Proposal' || active === b.id ? undefined : runtime?.blockNote?.(b);
    const title = examBlockLabel(b);
    // A step's sitting leads with the step; the task's name goes under it (2026-11-17).
    // Its deadline, while there's work left in it.
    const dueItem = carries(b, -Infinity) ? runtime?.dueFor?.(b) : undefined;
    const blockDate = new Date(origin); blockDate.setDate(blockDate.getDate() + b.day);
    const due = dueItem ? <><span className={styles.sep}> · </span><strong className={styles.dueWords}>{dueWords(dueItem.dueAt, blockDate, now, c => formatClock(c, timeFormat))}</strong></> : null;
    const heading = b.step ?? title, under = b.step ? title : b.note;
    if (reading && b.state !== 'Proposal') return rowCard(b, { title, heading, under, due, moved, stop }, cell);
    if (reading && b.time && (!b.changeKind || b.changeKind === 'move' || b.changeKind === 'update')) return suggestionRow(b, title, heading);
    return <article key={b.id} {...dropZone(b.time)} data-dragging={dragging?.id===b.id || undefined} data-kind={b.external ? 'event' : 'study'} className={`${styles.block} ${styles[b.color]} ${b.state==='Proposal' ? styles.proposal : ''}${b.changeKind==='remove' && b.loggedMinutes ? ` ${styles.blockWithChoice}` : ''}`}>{dragGrip(b, title)}<div className={styles.blockTime}>{b.changeKind==='remove' ? (b.deleteTask ? 'Delete' : 'Off the clock') : b.changeKind==='complete' ? 'Done' : b.changeKind==='reopen' ? 'Not done' : b.changeKind==='unread' ? 'Not read' : b.changeKind==='steps' ? 'Steps' : b.changeKind==='habit' ? 'Habit' : b.changeKind==='progress' ? 'Read' : formatClockRange(b.time,timeFormat) || 'Any time'}<span>{b.changeKind==='remove' ? (b.deleteTask ? 'task' : 'stays on your list') : b.changeKind==='complete' ? 'mark complete' : b.changeKind==='reopen' ? 'uncheck' : b.changeKind==='unread' ? 'unmark' : b.changeKind==='steps' ? (b.steps?.length ? 'of a task' : 'cleared') : b.changeKind==='habit' ? (b.habitDone ? 'check off' : 'uncheck') : b.changeKind==='progress' ? 'mark progress' : b.minutes ? `${b.minutes} min` : 'Unscheduled'}</span></div>{canEdit(b) ? <button type="button" className={styles.blockBody} aria-label={`Edit: ${title}`} onClick={()=>openEditor(b)}><span className={styles.subject}>{b.subject}</span><h3>{heading}</h3><span className={styles.state}>{b.external ? 'Personal commitment' : active===b.id ? (started ? 'In progress' : 'Paused') : b.state}{under && ` · ${under}`}{due}{b.state==='Completed' && <Check size={13}/>}</span>{moved && <span className={styles.movedNote}>{moved}</span>}</button> : <div className={styles.blockBody}><span className={styles.subject}>{b.subject}</span><h3>{heading}</h3><span className={styles.state}>{b.external ? (b.manual ? 'Personal commitment' : 'Read-only commitment') : active===b.id ? (started ? 'In progress' : 'Paused') : b.state}{under && ` · ${under}`}{b.state==='Completed' && <Check size={13}/>}</span></div>}{b.changeKind==='remove' && !!b.loggedMinutes && <label className={styles.dropLogged}><input type="checkbox" checked={dropLogged.has(b.id)} aria-label={`Also delete the ${b.loggedMinutes} minutes recorded on ${title}`} onChange={e=>setDropLogged(prev=>{const next=new Set(prev);if(e.target.checked)next.add(b.id);else next.delete(b.id);return next;})}/> Also delete {b.loggedMinutes} min of recorded study time</label>}{(!b.external || (editing && canEdit(b) && !!runtime?.onDelete)) && <div className={`${styles.actions}${stop ? ` ${styles.actionsWide}` : ''}`}>{b.state==='Proposal' ? <><button onClick={()=>update(b.id,'Planned',{deleteLoggedTime:dropLogged.has(b.id)})}>Accept</button>{b.bumps?.length && runtime?.onKeepBoth ? <button aria-label={`Keep both: ${title}`} title="Add this without moving what's there" onClick={()=>void runtime.onKeepBoth!(b.id).catch(e=>setMessage(e instanceof Error ? e.message : 'Could not add it.'))}>Keep both</button> : null}<button onClick={()=>runtime ? runtime.onDismiss(b.id) : setBlocks(bs=>bs.filter(x=>x.id!==b.id))}>Dismiss</button></> : editing && canEdit(b) && runtime?.onDelete ? <button className={styles.deleteBlock} aria-label={`${b.time ? 'Remove' : 'Delete'}: ${title}`} onClick={()=>void removeBlock(b)}><Trash2 size={13}/> {b.time ? 'Remove' : 'Delete'}</button> : b.state==='Completed' ? <Check size={18}/> : <>{tracking && day>=0 && <button disabled={runtime ? runtime.timerActive : active!==null} aria-label={`Start focus: ${title}`} onClick={()=>start(b.id)}><Play size={13}/> Focus</button>}{stop}<button disabled={active===b.id} aria-label={`Complete: ${title}`} onClick={()=>update(b.id,'Completed')}><Check size={14}/></button></>}</div>}</article>;
  }

  /**
   * Remove takes the block off the calendar and the task waits on the Tasks
   * list (2026-11-21). Delete task, or Remove on a block with no time, deletes
   * the task for good; asked first. Recorded time stays either way.
   */
  async function removeBlock(b: Block, task = !b.time) {
    if (!runtime?.onDelete) return;
    const logged = Math.round((b.actualSeconds ?? 0) / 60);
    const ask = task ? `Delete "${b.title}" for good? It comes off your plan and your Tasks list.${logged ? ` Its ${logged} min of recorded study time stays in Insights.` : ''}`
      : `Take "${b.title}" off the clock? It stays on your list: on your Tasks page, and on the day view only if it’s due that day.`;
    if (!window.confirm(ask)) return;
    try { await runtime.onDelete(b.id, { task }); if (editor?.block?.id === b.id) setEditor(null); setMessage(task ? `Deleted "${b.title}".` : `Took "${b.title}" off the clock. It's still on your list.`); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Could not delete the block.'); }
  }
  /** Rows a dragged block can land on: each stands for its stretch of the day. */
  function dropZone(time: string, end?: number) {
    if (!editing || !dragging || !time && end === undefined) return {};
    const [a, z] = end === undefined ? time.split('–').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; }) : [Number(time), end];
    return { 'data-drop-start': a, 'data-drop-end': z < a ? z + 1440 : z, 'data-drop-over': dragging.at !== null && dragging.at >= a && dragging.at < (z < a ? z + 1440 : z) || undefined };
  }
  function dropAt(x: number, y: number): number | null {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-start]');
    if (!row) return null;
    const a = Number(row.dataset.dropStart), z = Number(row.dataset.dropEnd), box = row.getBoundingClientRect();
    const at = a + ((y - box.top) / Math.max(1, box.height)) * (z - a);
    return Math.min(1440 - 5, Math.max(0, Math.round(at / 5) * 5));
  }
  function dragGrip(b: Block, title: string) {
    if (!editing || !b.time || !canEdit(b) || !runtime) return null;
    const minutes = b.minutes || 30;
    return <button type="button" className={styles.dragGrip} aria-label={`Drag to move: ${title}`} title="Drag to a new time"
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDragging({ id: b.id, minutes, at: null, x: e.clientX, y: e.clientY }); }}
      onPointerMove={e => { if (dragging?.id === b.id) setDragging({ ...dragging, at: dropAt(e.clientX, e.clientY), x: e.clientX, y: e.clientY }); }}
      onPointerUp={e => { const d = dragging; setDragging(null); const at = d ? dropAt(e.clientX, e.clientY) : null; if (d && at !== null) void moveBlock(b, at); }}
      onPointerCancel={() => setDragging(null)}><GripVertical size={14}/></button>;
  }
  /** Dropped: the same length from the new start, saved like an edit (which pins it). */
  async function moveBlock(b: Block, start: number) {
    if (!runtime) return;
    const minutes = b.minutes || 30, time = `${clockLabel(start)}–${clockLabel((start + minutes) % 1440)}`;
    if (time === b.time) return;
    try { await runtime.onSave({ ...b, time, minutes }); setMessage(`Moved "${b.title}" to ${formatClockRange(time, timeFormat)}.`); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Could not move the block.'); }
  }
  /** Dropped on another day of the week widget: the same time, saved like an edit. */
  async function moveToDay(b: Block, to: number) {
    if (!runtime) return;
    const d = new Date(origin); d.setDate(d.getDate() + to);
    try { await runtime.onSave({ ...b, day: to }); setMessage(`Moved "${b.title}" to ${d.toLocaleDateString(undefined, { weekday: 'long' })}.`); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Could not move the block.'); }
  }
  useEffect(() => {
    if (!dragging) return;
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') setDragging(null); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [dragging]);
  function canEdit(block: Block) {
    return (!block.external || !!block.manual) && block.state !== 'Proposal' && active !== block.id;
  }

  function openEditor(block?: Block, start='12:00', end='12:30') {
    setEditor({block,start:block?.time.split('–')[0] || start,end:block?.time.split('–')[1] || end,day});
  }
  async function saveBlock(block:Block) {
    // A block saved onto another date leaves the day on screen: say where it went.
    if(runtime){const moved=editor && block.day!==editor.day;await runtime.onSave(block);setEditor(null);setMessage(moved ? `Saved on ${(()=>{const d=new Date(origin);d.setDate(d.getDate()+block.day);return d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});})()}.` : 'Plan saved.');return;}
    setBlocks(bs=>bs.some(b=>b.id===block.id) ? bs.map(b=>b.id===block.id ? block : b) : [...bs,block]);
    setEditor(null);setMessage('Plan updated in this demo. Progress and planning context are up to date.');
  }
  function gapBox(start:number,end:number) {
    return <button className={styles.editGap} {...dropZone(String(start), end)} onClick={()=>openEditor(undefined,clockLabel(start),clockLabel(end))} aria-label={`Add block in gap ${formatClock(clockLabel(start))}–${formatClock(clockLabel(end))}`}><span>{formatClock(clockLabel(start))}–{formatClock(clockLabel(end))}</span><strong>+ Add in this free time</strong></button>;
  }
  async function propose() {
    if (!draft.trim()) return;
    if(runtime){if(sending.current)return;sending.current=true;setThinking(true);const text=draft.trim();setDraft('');setConversation(items=>[...items,{role:'You',text}]);setMessage('');try{const result=await runtime.onPropose(text,day,setStreaming);setStreaming('');setConversation(items=>[...items,{role:'Soma',text:result.reply}]);if(result.day!==undefined && result.day!==day){setDay(result.day);setEditor(null);}setMessage('');}catch(err){setStreaming('');setMessage('');setConversation(items=>[...items,{role:'Soma',text:`${aiErrorMessage(err)} Your message is still in the box — press Send to try again.`}]);setDraft(text);}finally{sending.current=false;setThinking(false);}return;}
    let slot=9*60;
    for(const group of groups){if(group.end<=slot)continue;if(group.start-slot>=30)break;slot=Math.max(slot,group.end);}
    if(slot+30>24*60){setConversation(items=>[...items,{role:'You',text:draft.trim()},{role:'Soma',text:'Your current plan has no free 30-minute slot after 09:00. Edit a block or choose another day.'}]);setDraft('');return;}
    const slotTime=`${clockLabel(slot)}–${clockLabel(slot+30)}`;
    setBlocks(bs => [...bs, { id: Date.now(), title: draft.trim(), subject: 'Personal', time: slotTime, minutes: 30, color: 'blue', state: 'Proposal', day }]);
    setConversation(items => [...items, {role:'You',text:draft.trim()}, {role:'Soma',text:`I’ve made an example 30-minute block at ${formatClockRange(slotTime,timeFormat)}, using your current plan of ${visible.length} blocks (${plannedMinutes} study minutes). You can accept or dismiss it. This demo finds a free slot in your visible plan; real AI and calendar sync are not connected.`}]);
    setDraft(''); setMessage('Example proposal ready for review.');
  }
  // The dashboard's parts: on the live dashboard each is a widget (WidgetGrid);
  // the standalone preview keeps its fixed two columns.
  const progressSection = <section aria-label="Day progress" className={styles.progress}><div><strong>{plannedMinutes ? `${plannedMinutes>=60 ? `${Math.floor(plannedMinutes/60)}h${plannedMinutes%60 ? ` ${plannedMinutes%60}m` : ''}` : `${plannedMinutes} min`} planned` : progressItems.length ? 'Your assignments by subject' : segments.length ? 'Due, by subject' : 'Nothing due'}</strong><span>{day === 0 ? '' : date.toLocaleDateString(undefined, {month:'short',day:'numeric'})}</span></div><div className={styles.rail} role="progressbar" aria-label="Study progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress*100)} aria-valuetext={`${Math.round(progress*100)}% of your plan covered. Each subject combines its assignments.`}>{segments.map(segment => <span key={segment.subject} data-testid={`progress-${segment.subject}`} title={`${segment.subject}: ${Math.round(segment.actual)} min worked; ${segment.planned} min planned. ${Math.round(segment.fill*100)}% covered, including credit for finished assignments.`} className={`${styles.segment} ${styles[segment.color]} ${segment.fill===1 ? styles.fullSegment : ''}`} style={{ flexGrow:segment.weight, '--fill': `${segment.fill*100}%` } as CSSProperties}><span className={styles.segmentFill}/></span>)}</div><div className={styles.subjectLegend}>{segments.map(segment=><span key={segment.subject} className={styles[segment.color]}><i/>{segment.subject} <strong>{segment.hasSchedule ? `${segment.planned} min` : `${segment.count} ${progressItems.length ? (segment.count===1 ? 'assignment' : 'assignments') : 'due'}`}</strong>{segment.weight>segment.planned && segment.hasSchedule && <em>+{Math.round(segment.weight-segment.planned)}m</em>}</span>)}</div></section>;
  const weekNav = <><div className={styles.weekNav}>{runtime?.onRange && <button className={styles.weekStep} aria-label="Previous day" title="Previous day" onClick={()=>step(-1)}><ChevronLeft size={16}/></button>}<div className={styles.week} aria-label={rangeStart===0 ? "Next seven days" : "Seven days shown"}>{Array.from({length:7},(_,k) => { const i = rangeStart+k; const d = new Date(origin); d.setDate(d.getDate()+i); const n = blocks.filter(b=>b.day===i && !b.external).length; const due = dueOn(i).length; return <button key={i} aria-pressed={day===i} onClick={()=>{setDay(i);setEditor(null);}}><span>{i===0 ? 'Today' : d.toLocaleDateString(undefined,{weekday:'short'})}</span><strong>{d.getDate()}</strong><small>{n ? `${n} ${n===1 ? 'block' : 'blocks'}` : due && i>=0 ? `${due} due` : i<0 ? 'Nothing logged' : 'Open day'}</small></button>; })}</div>{runtime?.onRange && <button className={styles.weekStep} aria-label="Next day" title="Next day" onClick={()=>step(1)}><ChevronRight size={16}/></button>}</div>{rangeStart!==0 && <p className={styles.rangeLabel}><span>{(()=>{const a=new Date(origin);a.setDate(a.getDate()+rangeStart);const b=new Date(origin);b.setDate(b.getDate()+rangeStart+6);return `${a.toLocaleDateString(undefined,{month:'short',day:'numeric'})} – ${b.toLocaleDateString(undefined,{month:'short',day:'numeric'})}`;})()}</span><button className={styles.backToToday} onClick={backToToday}>Back to today</button></p>}</>;
  const planSection = <section className={styles.section} data-tour="plan"><div className={styles.sectionHeading}><h2>{day===0 ? 'Today’s plan' : day<0 ? `${date.toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'})}` : 'Your plan'}</h2><div className={styles.planTools}>{runtime?.onAcceptAll && blocks.some(b=>b.state==='Proposal') && !editing && <button className={styles.acceptAll} onClick={()=>void runtime.onAcceptAll?.()}>Accept all ({blocks.filter(b=>b.state==='Proposal').length})</button>}{editing && <button onClick={()=>openEditor()}>+ Add block</button>}{reading ? <span className={styles.planMenuWrap} data-plan-menu><button type="button" className={styles.planMenuButton} aria-label="Plan options" title="Plan options" aria-haspopup="menu" aria-expanded={planMenu} onClick={()=>setPlanMenu(!planMenu)}><Ellipsis size={17}/></button>{planMenu && <div role="menu" className={styles.planMenu} aria-label="Plan options"><button type="button" role="menuitem" onClick={()=>{setPlanMenu(false);setPlanEditing(true);setEditor(null);}}>Edit plan</button></div>}</span> : <button aria-pressed={editing} onClick={()=>{setPlanEditing(!editing);setEditor(null);}}>{editing ? 'Done editing' : 'Edit plan'}</button>}</div></div>{runtime ? (day===0 && runtime.preview?.()) : <p className={styles.description}>A place for your work, and space between it.</p>}
      <div className={styles.planOnly}><div className={`${styles.agenda}${reading ? ` ${styles.rows}` : ''}`}>
      {reading && day===0 && earlierWords() && <button type="button" className={styles.foldLine} aria-expanded={showEarlier} onClick={toggleEarlier}><ChevronRight size={14} aria-hidden="true"/>{earlierWords()}</button>}
      {reading && day===0 && showEarlier && <div className={styles.earlier}>{earlierAny.map(b=>blockCard(b))}{doneOn(0).map(x=>dueCard(x))}{earlierGroups.flatMap(g=>g.items).map(b=>blockCard(b))}</div>}
      {reading && day===0 ? ghostsOn(0).map(x=>dueCard(x)) : (dueToday.length>0 || ghostsOn(day).length>0 || doneOn(day).length>0) && <div className={styles.unscheduledGroup}>{dueToday.length>0 && <p className={styles.unscheduledLabel}>Due {day===0 ? 'today' : 'this day'}</p>}<div className={styles.single}>{dueToday.map(x=>dueCard(x))}{doneOn(day).length>0 && <p className={styles.dueDoneLine}><Check size={13}/>{doneOn(day).length===1 ? `${doneOn(day)[0].title} is done` : `${doneOn(day).length} due ${day===0 ? 'today' : 'this day'} are done`}<button type="button" className={styles.previewWhy} aria-expanded={showDone} onClick={()=>setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'}</button></p>}{showDone && doneOn(day).map(x=>dueCard(x))}{ghostsOn(day).map(x=>dueCard(x))}</div></div>}
      {laterAny.length>0 && <div className={reading ? undefined : styles.unscheduledGroup}>{!reading && <p className={styles.unscheduledLabel}>Any time today</p>}<div className={styles.single}>{laterAny.map(b=>blockCard(b))}</div></div>}
      {editing && groups.length>0 && groups[0].start>0 && gapBox(0,groups[0].start)}{visible.length===0 && dueToday.length===0 && ghostsOn(day).length===0 && doneOn(day).length===0 && <p className={styles.empty}>{day<0 ? 'Nothing was planned for this day.' : 'Nothing planned yet. Add a block or tell Soma what you need to do.'}</p>}{laterGroups.map((group,index)=>{const previous=laterGroups[index-1];const gap=previous ? group.start-previous.end : 0;return <Fragment key={group.items[0].id}>{reading && freeLine(index,group)}{!reading && gap>=(editing ? 1 : 15) && (editing ? gapBox(previous.end,group.start) : <div className={styles.gap}><span>{formatClock(clockLabel(previous.end),timeFormat)}–{formatClock(clockLabel(group.start),timeFormat)}</span><strong>{gap>=60 ? `${Math.floor(gap/60)}h${gap%60 ? ` ${gap%60}m` : ''}` : `${gap} min`} open</strong><i/></div>)}{group.items.length>1 && reading ? overlapBox(group) : <div className={group.items.length>1 ? styles.concurrent : styles.single} aria-label={group.items.length>1 ? 'Overlapping commitments' : undefined}>{group.items.map(b=>blockCard(b))}</div>}</Fragment>})}{editing && groups.length>0 && groups[groups.length-1].end<1439 && gapBox(groups[groups.length-1].end,1439)}{editing && groups.length===0 && gapBox(9*60,17*60)}{dragging && <div className={styles.dragLabel} style={{ left: dragging.x + 14, top: dragging.y + 10 }} aria-live="polite">{dragging.at === null ? 'Drop on a time' : `Move to ${formatClockRange(`${clockLabel(dragging.at)}–${clockLabel((dragging.at + dragging.minutes) % 1440)}`, timeFormat)}`}</div>}{reading && day===0 && <><LooseEnds items={[...dueEnds(),...(runtime.looseEnds?.(b=>openEditor(b)) ?? [])]} note={runtime.looseNote} leftKey={runtime.looseKey ?? 'soma_loose_left'}/></>}</div></div></section>;
  /** The assignment a block works toward, for its editor: finish it, or open its details. */
  function editorDue() {
    const x = editor?.block && carries(editor.block, -Infinity) ? runtime?.dueFor?.(editor.block) : undefined;
    if (!x || !runtime?.onDueDone) return undefined;
    const blockDate = new Date(origin); blockDate.setDate(blockDate.getDate() + editor!.block!.day);
    return {
      title: x.title, words: dueWords(x.dueAt, blockDate, now, c => formatClock(c, timeFormat)),
      more: [x.posted ? `Your deadline (posted for ${shortDay(x.posted)})` : '', progressWords(x.plan)].filter(Boolean).join(' · '),
      onFinish: () => { runtime.onDueDone!(x.id); setEditor(null); setMessage(`Finished "${x.title}".`); },
      ...(runtime.duePanel ? { onDetails: () => { setEditor(null); setPlanning(null); setDueOpen(x.id); } } : {}),
    };
  }
  /** What the row's hover buttons do, for the block's panel: the way on touch, and where a move is put back. */
  function editorActs() {
    const b = editor?.block;
    if (!runtime || !b || b.external || b.state==='Proposal' || editing) return [];
    const undo = runtime.blockUndo?.(b);
    return [
      ...(b.state!=='Completed' && b.day>=0 ? [{ words: 'Focus now', disabled: runtime.timerActive, onClick: () => { setEditor(null); start(b.id); } }] : []),
      ...(b.state!=='Completed' ? [{ words: 'Mark done', onClick: () => { setEditor(null); void update(b.id,'Completed'); } }] : []),
      ...(undo ? [{ words: 'Put it back', onClick: () => { setEditor(null); void undo().then(()=>setMessage(`Put "${b.title}" back.`)).catch(e=>setMessage(e instanceof Error ? e.message : 'Could not put it back.')); } }] : []),
    ];
  }
  const sidePanel = dueOpen !== null && !editor && !planning && runtime?.duePanel ? <Fragment key={`due-${dueOpen}`}>{runtime.duePanel(dueOpen, ()=>setDueOpen(null))}</Fragment> : planning && !editor && runtime?.planIt ? <PlanIt key={planning.key} target={planning} estimate={runtime.planIt.estimate(planning)} onPlace={async choice=>{const r=await runtime.planIt!.place(planning,choice);if(r.firstDay!==undefined && r.firstDay!==day)setDay(r.firstDay);return r;}} onLog={(date,minutes,start)=>runtime.planIt!.log(planning,date,minutes,start)} onClose={()=>setPlanning(null)}/> : editor ? <PlanEditor due={editorDue()} acts={editorActs()} key={`${editor.block?.id ?? "new"}-${editor.start}-${editor.end}-${editor.day}`} draft={editor} blocks={blocks} live={!!runtime} originDate={runtime ? originDate : undefined} knownSubjects={runtime ? runtime.subjectNames : Array.from(new Set(blocks.filter(b=>!b.external).map(b=>b.subject)))} usedColors={runtime?.usedColors ?? []} logs={editor.block && runtime ? runtime.logsFor(editor.block) : []} onEditSession={runtime?.onEditSession} onDeleteSession={runtime?.onDeleteSession} onAddSession={editor.block && runtime ? (date,minutes,startTime)=>runtime.onAddSession(editor.block!,date,minutes,startTime) : undefined} onSave={saveBlock} onDelete={editor.block && canEdit(editor.block) && runtime?.onDelete ? (task?: boolean)=>removeBlock(editor.block!, task ?? !editor.block!.time) : undefined} onCancel={()=>setEditor(null)}/> : null;
  const chatSection = <section className={styles.chat} aria-label="Ask Soma chat" data-tour="ask"><div className={styles.sectionHeading}><h2>Ask Soma</h2></div><div ref={logRef} className={styles.conversation} role="log" aria-label="Conversation"><div className={styles.somaMessage}><strong>Soma</strong><p>What’s on your mind? Drop your assignments, deadlines, and everything you’re trying to get done here.</p></div>{conversation.map((item,i)=><div key={i} className={item.role==='You' ? styles.userMessage : styles.somaMessage}><strong>{item.role}</strong><p>{item.text}</p></div>)}{streaming && <div className={styles.somaMessage} aria-busy="true"><strong>Soma</strong><p>{streaming}</p></div>}{thinking && !streaming && <div className={styles.somaMessage} aria-busy="true"><strong>Soma</strong><p className={styles.planning}><Shimmer>Planning…</Shimmer></p></div>}</div><form onSubmit={e=>{e.preventDefault();voice.stop();propose();}}><label className={styles.srOnly} htmlFor="thought">What do you need to work on?</label><textarea id="thought" value={draft} onChange={e=>setDraft(e.target.value)} placeholder="I have a lab report, a quiz Friday, and…" maxLength={4000}/><div className={styles.formFooter}><small>{voice.listening ? 'Listening… tap stop when you\'re done' : runtime ? "Proposals need your approval" : "Demo chat · AI not connected"}</small><span className={styles.composerActions}>{voice.supported && <button type="button" className={`${styles.micButton}${voice.listening ? ` ${styles.micOn}` : ''}`} aria-pressed={voice.listening} aria-label={voice.listening ? 'Stop dictation' : 'Dictate'} title={voice.listening ? 'Stop dictation' : 'Dictate'} onClick={()=>voice.listening ? voice.stop() : voice.start(draft)}>{voice.listening ? <Square size={12}/> : <Mic size={14}/>}</button>}<button disabled={!draft.trim() || thinking || paused} type="submit" aria-label="Send to Soma">Send <ArrowUpRight size={14}/></button></span></div>{voice.error && <p role="alert" className={styles.message}>{voice.error}</p>}{runtime && <AiBudgetMeter budget={budget} returnPath="/dashboard"/>}</form><p role="status" className={styles.message}>{message}</p></section>;
  const focusSection = runtime ? runtime.focus : <section className={styles.focus}><div className={styles.sectionHeading}><h2>Focus</h2><label className={styles.toggle}><input type="checkbox" checked={tracking} disabled={active!==null} onChange={e=>setTracking(e.target.checked)}/> Track time</label></div>{tracking ? <><p className={styles.description}>{current ? current.subject : 'One thing at a time.'}</p><h3>{current?.title ?? 'Ready when you are'}</h3><div className={styles.timer}>{String(Math.floor(seconds/60)).padStart(2,'0')}<span>:</span>{String(seconds%60).padStart(2,'0')}</div>{current ? <div className={styles.focusActions}>{stopping ? <><button onClick={()=>finish('Completed')}>Finished</button><button onClick={()=>finish('Partially completed')}>Continue later</button><button onClick={()=>finish('Planned')}>Stopped for now</button></> : <><button onClick={()=>started ? pause() : start(active!)}>{started ? <Pause size={14}/> : <Play size={14}/>} {started ? 'Pause' : 'Resume'}</button><button onClick={()=>{pause();setStopping(true);}}>Stop</button></>}</div> : <p className={styles.description}>Choose Focus on a study block to begin.</p>}<small>Actual work is tracked separately from your plan.</small></> : <p className={styles.description}>Time tracking is off. You can still plan your day and complete your work.</p>}</section>;
  const dueItems = (runtime?.due ?? []).filter(x => !x.ghost && !x.done);
  function renderWidget(id: WidgetId) {
    switch (id) {
      case 'plan': return <div className={styles.planCard}>{progressSection}{weekNav}{planSection}</div>;
      case 'brief': return runtime?.brief?.({ today: dueOn(0), coming: dueItems.filter(x=>x.day>0 && x.day<7), overdue: dueItems.filter(x=>x.day<0 && x.day>=-7), done: doneOn(0).length }) ?? null;
      // The week repeats the plan's blocks: the regression tests read the plan alone (playwright.config.ts), except its own.
      case 'calendar': if (weekOff) return null; return <WeekGlance blocks={blocks} due={dueItems} origin={origin} rangeStart={rangeStart} day={day} now={now} timeFormat={timeFormat} onPick={d=>{setDay(d);setEditor(null);if(!window.matchMedia('(max-width:600px)').matches)document.querySelector('[data-widget=plan]')?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});}} {...(runtime ? { onOpen: (b: Block)=>{setDay(b.day);setPlanning(null);setEditor({block:b,start:b.time.split('–')[0] || '12:00',end:b.time.split('–')[1] || '12:30',day:b.day});}, onAdd: (d: number)=>{setDay(d);setPlanning(null);setEditor({start:'12:00',end:'12:30',day:d});}, onMove: (b: Block, d: number)=>void moveToDay(b, d), canOpen: canEdit } : {})}/>;
      case 'focus': return focusSection;
      case 'ask': return chatSection;
      case 'dump': return runtime?.dump ?? null;
      case 'next': return <UpNext blocks={blocks} now={now} timeFormat={timeFormat} canFocus={tracking && !runtime?.timerActive} onFocus={start}/>;
      case 'due': return <DueSoon items={dueItems} origin={origin} timeFormat={timeFormat} onPlan={runtime?.planIt ? x=>planDue({...x,subjectId:dueItems.find(d=>d.id===x.id)?.subjectId}) : undefined}/>;
      case 'stats': return <StudyWeek days={runtime?.pulseDays ?? []} origin={origin}/>;
      case 'habits': return runtime?.habits ?? null;
      case 'rivalry': return runtime?.rivalry ?? null;
      case 'friends': return runtime?.friends ?? null;
    }
  }
  const savedLayout = runtime?.layout ?? DEFAULT_LAYOUT;
  function startCustomizing() { setDraftLayout(savedLayout); setLayoutError(''); setEditor(null); setPlanning(null); setPlanEditing(false); setCustomizing(true); }
  async function finishCustomizing() {
    if (!runtime?.onLayout || sameLayout(draftLayout, savedLayout)) { setCustomizing(false); return; }
    setSavingLayout(true); setLayoutError('');
    try { await runtime.onLayout(draftLayout); setCustomizing(false); }
    catch { setLayoutError('Couldn’t save your dashboard. Please try again.'); }
    finally { setSavingLayout(false); }
  }
  return <div className={`${styles.page} ${runtime ? styles.live : ""}`} data-time-format={timeFormat} data-theme={runtime ? undefined : "light"}>
    {!runtime && <aside className={styles.sidebar}><a className={styles.brand} href="/dashboard">soma<span>study with intention</span></a><nav aria-label="Preview navigation"><span className={styles.selected}><CalendarDays size={17}/> Dashboard</span><a href="/calendar">Calendar <ArrowUpRight size={15}/></a><a href="/insights">Insights <ArrowUpRight size={15}/></a><a href="/ai">Ask Soma <ArrowUpRight size={15}/></a></nav><p className={styles.sideNote}>A little structure.<br/>Room to focus.</p></aside>}
    <main className={styles.main}>
      {!runtime && <div className={styles.preview}><span>Dashboard preview · Sample data · Resets on refresh</span></div>}
      <header className={styles.header}><div><h1>{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h1></div><div className={styles.headerTools}><time className={styles.clock} dateTime={now.toISOString()}>{formatClockWithSeconds(now, timeFormat)}</time>{runtime?.onLayout && (customizing ? <><button type="button" onClick={()=>setDraftLayout(DEFAULT_LAYOUT)} disabled={savingLayout}>Reset</button><button type="button" onClick={()=>{setCustomizing(false);setLayoutError('');}} disabled={savingLayout}>Cancel</button><button type="button" className={styles.layoutDone} onClick={()=>void finishCustomizing()} disabled={savingLayout}>{savingLayout ? 'Saving…' : 'Done'}</button></> : <><WidgetIdeasButton className={styles.customize}/><button type="button" className={styles.customize} onClick={startCustomizing} data-tour="customize"><LayoutGrid size={14}/> Customize</button></>)}</div></header>{layoutError && <p role="alert" className={styles.layoutError}>{layoutError}</p>}{customizing && <p className={styles.layoutHint}>Drag a widget to any spot, or move it a step with its arrows. Pick a size, or hide what you don’t need. Press Done to save.</p>}{suggesting && <SuggestWidget onClose={()=>setSuggesting(false)}/>}
      {runtime ? <WidgetGrid layout={customizing ? draftLayout : savedLayout} customizing={customizing} onChange={setDraftLayout} render={renderWidget} panel={sidePanel} onSuggest={()=>setSuggesting(true)}/> : <div className={styles.columns}><div className={styles.planColumn}>
      {progressSection}{weekNav}{planSection}
      </div><aside className={styles.right}>{sidePanel ?? chatSection}{focusSection}</aside></div>}
    </main></div>;
}
