import { useState } from 'react';
import { nextUnusedColor } from '../../lib/subjectColors';
import { formatClock, useTimeFormat } from '../../lib/timeFormat';
import type { SubjectColor } from '../../types';
import styles from './DashboardV2.module.css';
import { rangeOf, spanMinutes } from '../../lib/clockRange';
import EndTimePicker, { endAfterMove } from './EndTimePicker';
import { addDaysTo, daysBetween, sessionSpan } from '../../lib/sessionSpan';
export type PlanState = 'Planned' | 'Completed' | 'Partially completed' | 'Missed' | 'Proposal';
export type PlanBlock = { id:string | number; title:string; /** A step's sitting: the step's name (shown as the heading, the task's name under it). */ step?:string; subject:string; time:string; minutes:number; color:string; state:PlanState; day:number; actualSeconds?:number; external?:boolean; manual?:boolean; subjectColor?:SubjectColor; /** Shown on a proposal card, e.g. which calendar event it overlaps. */ note?:string; /** A suggested change to an existing block rather than a new one. */ replaces?:string|number; changeKind?:'move'|'remove'|'update'|'complete'|'reopen'|'progress'|'unread'|'habit'|'steps'; /** On a 'steps' card: the task (none for a new one), its steps as they'd be, and as they were; a due date when it needs one. */ stepsFor?:string; steps?:import('../../lib/taskDetails').TaskStep[]; stepsWere?:string; stepsDue?:string; /** On a 'habit' card: which habit, which day (YYYY-MM-DD), and checked or unchecked. */ habitId?:string; habitDay?:string; habitDone?:boolean; /** Total study time recorded against this task, shown before a delete is accepted. */ loggedMinutes?:number; /** Set on a delete proposal when the student also wants the recorded time gone. */ deleteLoggedTime?:boolean; /** How long Soma expects an unscheduled task to take, from the student's own history. Saved as the task's estimate. */ estimatedMinutes?:number; /** The course sections this block covers, in order, from the reading list. */ covers?:{id:string;label:string;done?:boolean}[]; /** Its time has passed. */ ended?:boolean; /** On a proposal: the reading-list items it will cover once accepted; on a 'progress' one, the items it marks read. */ coverIds?:string[]; /** On a 'progress' proposal: the last section read. */ through?:string; /** On a proposal: more sessions of the same task, when it was split across gaps. */ extra?:{day:number;time:string}[]; /** On a proposal: work already done, saved as finished with its time recorded. */ done?:boolean; /** On a change: the block's day and time when Soma suggested it. */ base?:{day:number;time:string}; /** On a proposal: the student chose this time, so Soma won't move it to make room later. */ pinned?:boolean; /** On a proposal: Soma's moves of other blocks that make room for it, applied with it. */ bumps?:(string|number)[]; /** On a proposal: other cards that move blocks out of where this goes; applied first on Accept. */ needs?:(string|number)[]; /** On a proposal: the student chose "Keep both": it goes in over their own blocks, which stay put. */ keepBoth?:boolean; /** On a move of a block the student placed: it waits for its own Accept, not Accept all. */ confirm?:boolean; /** On a 'remove': delete the task itself, not only take this block off the calendar. */ deleteTask?:boolean; /** On a proposal: it must end by this local moment (YYYY-MM-DDTHH:mm), a deadline the student named; placing it again keeps to it. */ finishBy?:string; /** On a proposal: another block of this task (its id), not a new task; the task's started block stays put (2026-12-11). */ sittingOf?:string; /** With sittingOf: that started block, running when Soma suggested this, ends at this minute, counted from the start of its day (past 1440 runs into the next). */ cuts?:{sessionId:string;at:number;day:number} } & {
  /** Saved exam-item priority, resolved from the coverage list on load. */
  priority?: number;
  /** Focus seconds matched to this task, before subject-wide credit is distributed. */
  focusedSeconds?: number;
  /** Exact day the student explicitly requested, set by the app rather than the model. */
  requestedDate?: string;
  /** Accepting keeps it on this day (a day the student named); it may still move within the day. */
  dayLocked?: boolean;
  /** The exam whose checklist produced this suggestion; titles are not unique. */
  examPlanId?: string;
};
export type EditorDraft = { block?:PlanBlock; start:string; end:string; day:number };
const colors:Record<string,string>={Biology:'green',Mathematics:'blue',Literature:'purple',Personal:'blue'};
const NEW_COURSE='__new_course__';
export const minuteValue = (s:string) => {const [h,m]=s.split(':').map(Number);return h*60+m;};
/** Evaluated per render: a module-level constant would go stale past midnight. */
const todayLocal=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
/** "Thu, Oct 8": said back before saving, so a session never lands on the wrong day unseen. */
const dayName=(date:string)=>new Date(`${date}T12:00:00`).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
/** "Oct 9". */
const shortDay=(date:string)=>new Date(`${date}T12:00:00`).toLocaleDateString(undefined,{month:'short',day:'numeric'});

/**
 * When a session ran, typed the way Google Calendar takes an event: a start
 * date and time, and an end date and time. The end date follows the start (the
 * next day when the end time is past midnight) until the student picks one.
 */
function SessionWhen({labels,startDate,startTime,endDate,endTime,disabled,onStartDate,onStartTime,onEndDate,onEndTime,onEscape}:{
 labels:{startDate:string;start:string;endDate:string;end:string};
 startDate:string;startTime:string;endDate:string;endTime:string;disabled?:boolean;
 onStartDate:(v:string)=>void;onStartTime:(v:string)=>void;onEndDate:(v:string)=>void;onEndTime:(v:string)=>void;onEscape:()=>void;
}) {
 const esc=(e:{key:string;preventDefault:()=>void})=>{if(e.key==='Escape'){e.preventDefault();onEscape();}};
 return <div className={styles.sessionWhen}>
  <span>Start</span>
  <input type="date" aria-label={labels.startDate} max={todayLocal()} value={startDate} disabled={disabled} onChange={e=>onStartDate(e.target.value)} onKeyDown={esc}/>
  <input type="time" aria-label={labels.start} autoFocus value={startTime} disabled={disabled} onChange={e=>onStartTime(e.target.value)} onKeyDown={esc}/>
  <span>End</span>
  <input type="date" aria-label={labels.endDate} min={startDate} value={endDate} disabled={disabled} onChange={e=>onEndDate(e.target.value)} onKeyDown={esc}/>
  <input type="time" aria-label={labels.end} value={endTime} disabled={disabled} onChange={e=>onEndTime(e.target.value)} onKeyDown={esc}/>
 </div>;
}
const clockOf=(iso:string)=>{const d=new Date(iso);return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
/** "9:05 AM – 9:50 AM", or nothing when the row never recorded its clock times. */
/** A session that ran past midnight names the day it ended: "11:25 PM – Sep 30 12:35 AM". */
const sessionRange=(log:{start?:string;end?:string},format:'12h'|'24h')=>{
 if(!log.start || !log.end)return '';
 const nextDay=new Date(log.end).toDateString()!==new Date(log.start).toDateString();
 const endDay=nextDay ? `${new Date(log.end).toLocaleDateString(undefined,{month:'short',day:'numeric'})} ` : '';
 return `${formatClock(clockOf(log.start),format)} – ${endDay}${formatClock(clockOf(log.end),format)}`;
};
/** Where a session of `minutes` starting at `start` ends. Editing the length
 *  keeps the start and moves the end, so this is what will be saved. */
const endAfter=(start:string,minutes:number,format:'12h'|'24h')=>{
 const end=new Date(new Date(start).getTime()+minutes*60000);
 return `${formatClock(clockOf(start),format)} – ${formatClock(clockOf(end.toISOString()),format)}`;
};
/** `start`/`end` are ISO instants when the session recorded them; older rows
 *  and some imports have only a duration, so both are optional. */
export type FocusLog = { id:string; date:string; minutes:number; start?:string; end?:string };
export default function PlanEditor({due,acts,draft,blocks,onSave,onDelete,onCancel,live=false,originDate,knownSubjects=[],usedColors=[],logs=[],onEditSession,onDeleteSession,onAddSession}:{/** What can be done with the block right now. */ acts?:{words:string;onClick:()=>void;disabled?:boolean}[];/** The assignment this block works toward. */ due?:{title:string;words:string;more:string;onFinish:()=>void;onDetails?:()=>void};live?:boolean;/** The date of day 0 (YYYY-MM-DD). With it, the block's date can be chosen. */originDate?:string;draft:EditorDraft;blocks:PlanBlock[];knownSubjects?:string[];usedColors?:SubjectColor[];logs?:FocusLog[];onSave:(block:PlanBlock)=>void | Promise<void>;onDelete?:(task?:boolean)=>Promise<void>;onCancel:()=>void;onEditSession?:(sessionId:string,minutes:number,startTime?:string,date?:string)=>Promise<void>;onDeleteSession?:(sessionId:string)=>Promise<void>;onAddSession?:(date:string,minutes:number,startTime?:string)=>Promise<void>}) {
 const timeFormat=useTimeFormat();
 const [title,setTitle]=useState(draft.block?.title ?? '');
 const [subject,setSubject]=useState(draft.block?.external ? 'Personal' : draft.block?.subject ?? 'Personal');
 const [type,setType]=useState(draft.block?.external ? 'commitment' : 'study');
 const [start,setStart]=useState(draft.start);
 const [end,setEnd]=useState(draft.end);
 const [state,setState]=useState<PlanState>(draft.block?.state ?? 'Planned');
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const [scheduled,setScheduled]=useState(!draft.block || !!draft.block.time);
 // The day the block is on, and the end's day when the student picked one
 // (days after the start; null follows the start). The same two dates a past
 // session is typed with: a block could only be planned on the day on screen.
 const [startDate,setStartDate]=useState(()=>originDate ? addDaysTo(originDate,draft.day) : '');
 const [endOffset,setEndOffset]=useState<number|null>(null);
 const [newCourse,setNewCourse]=useState('');
 const [creatingCourse,setCreatingCourse]=useState(false);
 // Which past session is open for correction, and the value being typed into it.
 const [editingLog,setEditingLog]=useState<string|null>(null);
 const [logMinutes,setLogMinutes]=useState('');
 // A session can be corrected the way it is remembered: how long it ran, or
 // when it ran.
 const [logMode,setLogMode]=useState<'minutes'|'range'>('minutes');
 const [logStart,setLogStart]=useState('');
 // The day a session is corrected to, and the end's day when the student
 // picked one (days after the start; null follows the start).
 const [logDate,setLogDate]=useState('');
 const [logEndOffset,setLogEndOffset]=useState<number|null>(null);
 const [logEnd,setLogEnd]=useState('');
 // An end time before the start is the next day (11:25 PM to 12:35 AM is 70
 // minutes), up to 12 hours: 3 PM to 2 PM is a typo, not a 23-hour session.
 const logSpan=sessionSpan(logDate,logStart,logEnd,logEndOffset);
 const logRangeMinutes=logSpan.minutes;
 const logLength=logMode==='range' ? logRangeMinutes : Math.round(Number(logMinutes));
 const logValid=logLength>=1 && logLength<=1440 &&
  (logMode==='range' ? !!logStart && !!logEnd : logMinutes.trim()!=='');
 const [logBusy,setLogBusy]=useState<string|null>(null);
 const [logError,setLogError]=useState('');
 const canEditLogs=!!onEditSession && !!onDeleteSession;
 // Adding a session covers the case the timer was never started at all.
 const [adding,setAdding]=useState(false);
 const [addDate,setAddDate]=useState(todayLocal);
 const [addEndOffset,setAddEndOffset]=useState<number|null>(null);
 const [addMinutes,setAddMinutes]=useState('');
 // Some sessions are remembered as "about 45 minutes", others as "2 till 3".
 const [addMode,setAddMode]=useState<'minutes'|'range'>('minutes');
 const [addStart,setAddStart]=useState('');
 const [addEnd,setAddEnd]=useState('');
 const addSpan=sessionSpan(addDate,addStart,addEnd,addEndOffset);
 const rangeMinutes=addSpan.minutes;
 const addLength=addMode==='range' ? rangeMinutes : Math.round(Number(addMinutes));
 const addValid=!!addDate && addLength>=1 && addLength<=1440 &&
  (addMode==='range' ? !!addStart && !!addEnd : addMinutes.trim()!=='');
 const runLog=async(id:string,fn:()=>Promise<void>)=>{
  setLogBusy(id);setLogError('');
  try{await fn();if(id!=='add')setEditingLog(null);}
  catch(err){setLogError(err instanceof Error ? err.message : 'Could not update that session.');}
  finally{setLogBusy(null);}
 };
 // The course a block already belongs to must stay selectable even when it has
 // been archived, otherwise opening the editor would silently reassign the task.
 const courseOptions=Array.from(new Set([
  ...(draft.block && !draft.block.external ? [draft.block.subject] : []),
  ...knownSubjects,
  'Personal',
 ].filter(Boolean)));
 const chosenSubject=creatingCourse ? newCourse.trim() : subject;
 const isNewSubject=type==='study' && !!chosenSubject && !courseOptions.some(n=>n.toLowerCase()===chosenSubject.toLowerCase());
 const hasTime=!live || scheduled || type==='commitment';
 // An end before the start runs past midnight (11:30 PM–1:00 AM).
 const span=start && end ? spanMinutes(start,end) : 0;
 const endsNextDay=!!span && minuteValue(end)<minuteValue(start);
 const dated=!!originDate && hasTime;
 // The day chosen, counted from day 0 like every block's day.
 const chosenDay=dated && startDate ? daysBetween(originDate,startDate) : draft.day;
 // A block ends on its own day, or the next when it runs past midnight; the end date shows which.
 const impliedEnd=startDate ? addDaysTo(startDate,endsNextDay ? 1 : 0) : '';
 const endDate=startDate && endOffset!==null ? addDaysTo(startDate,endOffset) : impliedEnd;
 const collisions=blocks.filter(b=>{if(b.id===draft.block?.id || !b.time || !span)return false;const [f,t]=rangeOf(b.time);const from=minuteValue(start)+chosenDay*1440;return b.day*1440+f<from+span && b.day*1440+t>from;});
 return <section className={styles.editor} aria-label="Block editor"><div className={styles.sectionHeading}><h2>{draft.block ? 'Edit block' : 'Add a block'}</h2><button onClick={onCancel} aria-label="Close block editor">Close</button></div><p className={styles.description}>{live ? (originDate ? 'Title, subject, and completion apply to the task and all of its scheduled sessions. The date and times apply only to this block.' : 'Title, subject, and completion apply to the task and all of its scheduled sessions. Times apply only to this block.') : 'Changes update your plan and subject progress.'}</p><form onSubmit={async e=>{e.preventDefault();if(saving)return;if(!title.trim() || !chosenSubject){setError(creatingCourse && !newCourse.trim() ? 'Name the new course.' : 'Enter a title and subject.');return;}if(hasTime && (!start || !end || !span || (endsNextDay && span>720))){setError(endsNextDay ? 'End time must be later than start time. A block past midnight can run up to 12 hours.' : 'End time must be later than start time.');return;}if(dated && !startDate){setError('Pick the date this block is on.');return;}if(dated && endDate!==impliedEnd){setError(endDate<impliedEnd ? 'The end is before the start. Check the end date.' : 'A block ends on the day it starts, or the next day when it runs past midnight. Check the end date.');return;}setSaving(true);setError('');try {await onSave({...draft.block,id:draft.block?.id ?? Date.now(),title:title.trim(),subject:type==='commitment' ? 'Personal commitment' : chosenSubject,time:hasTime ? `${start}–${end}` : '',minutes:hasTime ? span : 0,color:type==='commitment' ? 'neutral' : colors[chosenSubject] ?? 'blue',subjectColor:isNewSubject ? nextUnusedColor(usedColors.map(color=>({color}))) : undefined,state:type==='commitment' ? 'Planned' : state,day:chosenDay,external:type==='commitment',manual:true});}catch(err){setError(err instanceof Error ? err.message : 'Could not save. Please try again.');}finally{setSaving(false);}}}>
 {!!acts?.length && <div className={styles.editorActs}>{acts.map(a=><button key={a.words} type="button" disabled={a.disabled} onClick={a.onClick}>{a.words}</button>)}</div>}
 {due && <div className={styles.editorDue} role="group" aria-label={`Assignment: ${due.title}`}><p><strong>{due.words}</strong>{due.more && <span>{due.more}</span>}</p><div><button type="button" onClick={due.onFinish}>Finish assignment</button>{due.onDetails && <button type="button" onClick={due.onDetails}>Details</button>}</div><small>Checks off the whole assignment in Soma. It doesn’t hand anything in.</small></div>}
 <label>Title<input autoFocus required maxLength={150} value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <div className={styles.editorFields}><label>Type<select aria-label="Type" value={type} onChange={e=>setType(e.target.value)}><option value="study">Study session</option><option value="commitment">Personal commitment</option></select></label><label>Subject<select aria-label="Subject" disabled={type==='commitment'} value={creatingCourse ? NEW_COURSE : subject} onChange={e=>{if(e.target.value===NEW_COURSE){setCreatingCourse(true);}else{setCreatingCourse(false);setSubject(e.target.value);}}}>{courseOptions.map(s=><option key={s} value={s}>{s}</option>)}<option value={NEW_COURSE}>+ New course…</option></select></label></div>
 {creatingCourse && <><label>New course name<input aria-label="New course name" autoFocus maxLength={80} value={newCourse} onChange={e=>setNewCourse(e.target.value)} placeholder="e.g. World History"/></label><p className={styles.editorNote}>Pick its colour in Settings → Courses.</p></>}
 {live && type==='study' && <label><span><input type="checkbox" checked={scheduled} onChange={e=>setScheduled(e.target.checked)}/> Schedule a time</span></label>}
 {dated && <div className={styles.editorFields}><label>Starts on<input type="date" required value={startDate} onChange={e=>setStartDate(e.target.value)}/></label><label>Start time<input type="time" required value={start} onChange={e=>{setEnd(endAfterMove(start,end,e.target.value));setStart(e.target.value);}}/></label></div>}
 {dated && <div className={styles.editorFields}><label>Ends on<input type="date" required min={startDate} value={endDate} onChange={e=>setEndOffset(e.target.value && startDate ? daysBetween(startDate,e.target.value) : null)}/></label><label>End time<EndTimePicker label="End time" start={start} end={end} onChange={setEnd}/></label></div>}
 {hasTime && !dated && <div className={styles.editorFields}><label>Start time<input type="time" required value={start} onChange={e=>{setEnd(endAfterMove(start,end,e.target.value));setStart(e.target.value);}}/></label><label>End time<EndTimePicker label="End time" start={start} end={end} onChange={setEnd}/></label></div>}
 {hasTime && endsNextDay && span<=720 && <p className={styles.editorNote}>Runs past midnight: ends {formatClock(end,timeFormat)} the next day ({Math.floor(span/60) ? `${Math.floor(span/60)} h ` : ''}{span%60 ? `${span%60} min` : ''}).</p>}
 {type==='study' && <label>Status<select aria-label="Status" value={state} onChange={e=>setState(e.target.value as PlanState)}><option value="Planned">Incomplete</option><option value="Completed">Completed</option><option value="Partially completed">Partially completed</option>{!live && <option value="Missed">Missed</option>}{state==='Proposal' && <option value="Proposal">Proposal</option>}</select></label>}
 {/* The same minutes as Past sessions below, not the subject's other time shared into this block. */}
 {draft.block?.actualSeconds ? <p className={styles.editorNote}>{logs.length ? logs.reduce((n,l)=>n+l.minutes,0) : Math.round(draft.block.actualSeconds/60)} minutes worked will be kept. Marking incomplete removes completion credit, not actual study time.</p> : null}
 {hasTime && collisions.length>0 && <p className={styles.overlapNotice}>Overlaps {collisions.map(b=>b.title).join(', ')}. You can save it alongside these blocks.</p>}
 {(logs.length>0 || (live && !!onAddSession)) && <section className={styles.focusLog} aria-label="Past focus sessions"><h3>Past sessions</h3><ul>{logs.slice(0,6).map(l=>{
  const day=new Date(`${l.date}T00:00:00`).toLocaleDateString(undefined,{month:'short',day:'numeric'});
  const busy=logBusy===l.id;
  if(canEditLogs && editingLog===l.id) return <li key={l.id} className={styles.logEditingBox}>
   <div className={styles.logEditingHead}><span>{day}</span>
    <div className={styles.logAddMode} role="group" aria-label="How to correct the session">
     <button type="button" aria-pressed={logMode==='minutes'} onClick={()=>setLogMode('minutes')}>Length</button>
     <button type="button" aria-pressed={logMode==='range'} onClick={()=>setLogMode('range')}>Start and end</button>
    </div>
   </div>
   {logMode==='minutes'
    ? <div className={styles.logEditing}>
      <input className={styles.logDate} type="date" max={todayLocal()} aria-label={`Date of the session on ${day}`} value={logDate} disabled={busy} onChange={e=>setLogDate(e.target.value)}/>
      <input className={styles.logInput} type="number" min={0} max={1440} step={1} autoFocus aria-label={`Minutes studied on ${day}`} value={logMinutes} disabled={busy}
       onChange={e=>setLogMinutes(e.target.value)}
       onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();setEditingLog(null);}}}/>
      <span className={styles.logUnit}>min</span>
      {l.start && logLength>=1 && logLength<=1440 &&
       <span className={styles.logRange} aria-live="polite">{endAfter(l.start,logLength,timeFormat)}</span>}
     </div>
    : <SessionWhen labels={{startDate:`Start date on ${day}`,start:`Start time on ${day}`,endDate:`End date on ${day}`,end:`End time on ${day}`}}
       startDate={logDate} startTime={logStart} endDate={logSpan.endDate} endTime={logEnd} disabled={busy}
       onStartDate={setLogDate}
       onStartTime={v=>{setLogEnd(endAfterMove(logStart,logEnd,v));setLogStart(v);}}
       onEndDate={v=>setLogEndOffset(v ? daysBetween(logDate,v) : null)}
       onEndTime={setLogEnd}
       onEscape={()=>setEditingLog(null)}/>}
   {logMode==='range' && logSpan.problem && <p className={styles.editorNote}>{logSpan.problem}</p>}
   {logMode==='minutes' && logDate && logDate!==l.date && logLength>=1 && <p className={styles.editorNote}>Moves to {dayName(logDate)} · {logLength} minutes.</p>}
   {logMode==='range' && logRangeMinutes>0 && <p className={styles.editorNote}>{dayName(logDate)} · {logSpan.endDate!==logDate ? `Ends ${formatClock(logEnd,timeFormat)} on ${shortDay(logSpan.endDate)} · ` : ''}{logRangeMinutes} minutes.</p>}
   <div className={styles.logAddButtons}>
    <button type="button" disabled={busy || !logValid} onClick={()=>{
     const moved=!!logDate && logDate!==l.date;
     if(logMode==='minutes' && logLength===l.minutes && !moved){setEditingLog(null);return;}
     void runLog(l.id,()=>onEditSession!(l.id,logLength,logMode==='range' ? logStart : undefined,moved ? logDate : undefined));
    }}>{busy ? 'Saving…' : 'Save'}</button>
    <button type="button" disabled={busy} aria-label={`Cancel editing the session on ${day}`} onClick={()=>setEditingLog(null)}>Cancel</button>
   </div>
  </li>;
  const range=sessionRange(l,timeFormat);
  return <li key={l.id}>
   <span>{day}</span>
   {range && <span className={styles.logRange}>{range}</span>}
   <strong>{l.minutes} min</strong>
   {canEditLogs && <span className={styles.logActions}>
    <button type="button" disabled={busy} aria-label={`Edit the ${l.minutes} minute session on ${day}`} onClick={()=>{
     setLogError('');setLogMinutes(String(l.minutes));
     setLogStart(l.start ? clockOf(l.start) : '');setLogEnd(l.end ? clockOf(l.end) : '');
     setLogDate(l.date);setLogEndOffset(null);setLogMode('minutes');setEditingLog(l.id);
    }}>Edit</button>
    <button type="button" disabled={busy} aria-label={`Delete the ${l.minutes} minute session on ${day}`} onClick={()=>{
     if(!window.confirm(`Delete the ${l.minutes}-minute session from ${day}? This removes the study time for good.`))return;
     void runLog(l.id,()=>onDeleteSession!(l.id));
    }}>{busy ? '…' : 'Delete'}</button>
   </span>}
  </li>;
 })}</ul>{logError && <p role="alert" className={styles.editorNote}>{logError}</p>}{logs.length>6 && <small>{logs.length-6} earlier {logs.length-6===1 ? 'session' : 'sessions'} not shown.</small>}{logs.length>0 && <><small>{logs.reduce((n,l)=>n+l.minutes,0)} minutes recorded on this task.</small>{canEditLogs && <small>Slept with the timer running? Correct the minutes or delete the session.</small>}</>}{logs.length===0 && <small>No study time recorded on this task yet.</small>}{onAddSession && (adding ? <div className={styles.logAdd}>
  <div className={styles.logAddMode} role="group" aria-label="How to enter the session">
   <button type="button" aria-pressed={addMode==='minutes'} onClick={()=>setAddMode('minutes')}>Length</button>
   <button type="button" aria-pressed={addMode==='range'} onClick={()=>setAddMode('range')}>Start and end</button>
  </div>
  {addMode==='minutes'
   ? <><div className={styles.logAddLength}>
      <label>Date<input type="date" max={todayLocal()} value={addDate} onChange={e=>setAddDate(e.target.value)}/></label>
      <label>Minutes<input type="number" min={1} max={1440} step={1} autoFocus value={addMinutes} placeholder="45" onChange={e=>setAddMinutes(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();setAdding(false);}}}/></label>
     </div>
     {addValid && <p className={styles.editorNote}>{dayName(addDate)} · {addLength} minutes.</p>}</>
   : <>
     <SessionWhen labels={{startDate:'Start date',start:'Start',endDate:'End date',end:'End'}}
      startDate={addDate} startTime={addStart} endDate={addSpan.endDate} endTime={addEnd}
      onStartDate={setAddDate}
      onStartTime={v=>{setAddEnd(endAfterMove(addStart,addEnd,v));setAddStart(v);}}
      onEndDate={v=>setAddEndOffset(v ? daysBetween(addDate,v) : null)}
      onEndTime={setAddEnd}
      onEscape={()=>setAdding(false)}/>
     {addSpan.problem && <p className={styles.editorNote}>{addSpan.problem}</p>}
     {rangeMinutes>0 && <p className={styles.editorNote}>{dayName(addDate)} · {addSpan.endDate!==addDate ? `Ends ${formatClock(addEnd,timeFormat)} on ${shortDay(addSpan.endDate)} · ` : ''}{rangeMinutes} minutes.</p>}
    </>}
  <div className={styles.logAddButtons}>
   <button type="button" disabled={logBusy==='add' || !addValid} onClick={()=>void runLog('add',async()=>{
    await onAddSession(addDate,addLength,addMode==='range' ? addStart : undefined);
    setAdding(false);setAddMinutes('');setAddStart('');setAddEnd('');
   })}>{logBusy==='add' ? 'Adding…' : 'Add session'}</button>
   <button type="button" disabled={logBusy==='add'} aria-label="Cancel adding a session" onClick={()=>setAdding(false)}>Cancel</button>
  </div>
 </div> : <button type="button" className={styles.logAddOpen} onClick={()=>{setLogError('');setAdding(true);setAddDate(todayLocal());setAddEndOffset(null);setAddMinutes('');setAddStart('');setAddEnd('');}}>Forgot to start the timer? Add a session</button>)}</section>}
 {error && <p role="alert">{error}</p>}
 <div className={styles.editorButtons}>{onDelete && draft.block?.time && !draft.block.external && <button type="button" className={styles.editorDelete} disabled={saving} onClick={()=>void onDelete(false)}>Remove time</button>}{onDelete && <button type="button" className={styles.editorDelete} disabled={saving} onClick={()=>void onDelete(true)}>{draft.block?.external ? 'Delete block' : 'Delete task'}</button>}<button type="button" onClick={onCancel}>Cancel</button><button disabled={saving} type="submit">{saving ? "Saving…" : "Save block"}</button></div>
 </form></section>;
}
