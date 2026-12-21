import { withAuto } from '../../lib/priorityContext';
import { detailsFromRow, deadlineOf } from '../../lib/taskDetails';
import { supabase } from '../../lib/supabase';
import { storage } from '../../lib/storage';
import { fetchCalendar } from '../../lib/googleCalendarConnections';
import type { Subject, Todo, TodoSession, GoogleCalendarEvent } from '../../types';
import { asTodoKind } from '../../types';
import type { PlanBlock } from './PlanEditor';
import { loadCourseItems, coveredBy, markDone, renameLoggedTime, moveLoggedTime, type CourseItem } from '../../lib/courseItems';
import { rangeOf, spanMinutes } from '../../lib/clockRange';
import { sameWork, subjectForCourse } from '../../lib/canvasDeepSync';
import { isManaged, dueMoment } from '../../lib/taskScheduler';
import { dismissedInSoma, doneInSoma } from '../../lib/canvasCompletion';
import { linksTo } from '../../lib/assignmentIdentity';
import { carriedFrom, carriedTo, loggedPerBlock } from '../../lib/carryOver';

/** `sitting`: one sitting of a task Soma schedules (lib/taskScheduler.ts); checked off on its own. */
export type LiveBlock = PlanBlock & { todoId?: string; sessionId?: string; subjectId?: string; legacyId?: string; sitting?: boolean };
export type History = { id:string; subject_id:string; task_text:string; duration_seconds:number; date:string; start_time?:string; end_time?:string; todo_id?:string|null; canvas_host?:string|null; canvas_course_id?:number|null; canvas_assignment_id?:number|null };
export type Snapshot = { blocks:LiveBlock[]; subjects:Subject[]; todos:Todo[]; sessions:TodoSession[]; history:History[]; calendarError:string; /** Connected calendar accounts with calendars selected (0: none; null/undefined: unknown). */ calendarConnected?:number|null; items:CourseItem[]; /** Canvas-linked tasks the student deleted (Stage 4E D4): only to know the assignment is handled. */ dismissed?:Todo[] };
export const localDate = (date:Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
export function dateAt(origin:Date,day:number) { const d=new Date(origin);d.setHours(0,0,0,0);d.setDate(d.getDate()+day);return d; }
const timeLabel = (d:Date) => `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
/** Supabase returns timestamptz without a zone suffix often enough that
 *  parsing it raw would read as local time and shift the clock. */
export const utcIso = (s:string) => /Z$|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`;
const utc = utcIso;
const commitmentSubject = 'Personal commitments';
/** Due on that local day (its own deadline first). */
const dueOn = (t:Todo,date:string) => {const d=deadlineOf(t);return !!d && localDate(dueMoment(d))===date;};
async function rows(table:string,userId:string) {
 const all:Record<string,unknown>[]=[];
 for(let offset=0;;offset+=1000){const {data,error}=await supabase.from(table).select('*').eq('user_id',userId).order('id').range(offset,offset+999);if(error)throw new Error(`Could not load ${table.replace(/_/g,' ')}. Please retry.`);all.push(...(data??[]));if(!data || data.length<1000)return all;}
}
function todoRow(r:Record<string,unknown>):Todo {return {id:String(r.id),text:String(r.text??''),status:r.status as Todo['status'],subjectId:r.subject_id as string|undefined,date:String(r.date??''),estimatedMinutes:r.estimated_minutes as number|undefined,dueDate:r.due_date as string|undefined,kind:asTodoKind(r.kind),assignmentId:(r.assignment_id as number|null)??undefined,notes:r.notes as string|undefined,order:r.order as number|undefined,rank:(r.rank as number|null)??undefined,autoSchedule:(r.auto_schedule as boolean|null)??undefined,...(r.canvas_host ? {canvasHost:String(r.canvas_host)} : {}),...(typeof r.canvas_course_id==='number' ? {canvasCourseId:r.canvas_course_id} : {}),...detailsFromRow(r)};}
/** The plan for `days` days starting `startDay` days from origin (negative = the past). */
const TONES:Record<string,string>={'#ef5350':'red','#42a5f5':'blue','#66bb6a':'green','#ab47bc':'purple','#ffa726':'orange','#26c6da':'cyan','#ec407a':'pink','#8d6e63':'brown'};
/** A subject's colour as the dashboard's tone name. */
export const toneOf = (hex?:string) => TONES[hex??'']??'blue';

/** Synced Canvas work not yet handed in, by day from `origin`, for the week strip and the subject bar. */
export type DueItem = { id:number; day:number; subject:string; subjectId?:string; color:string; title:string; dueAt:string };
/** Canvas work the student checked off themselves: it stays on its day, checked, and can be unchecked. */
export function doneDueItems(origin:Date,todos:Todo[]=storage.getTodos()):DueItem[] {
 const subjects=storage.getSubjects(),marked=storage.getAssignmentStatus(),start=dateAt(origin,0).getTime();
 return storage.getCachedAssignments().flatMap(a=>{
  // Checked off in Soma: here, or (Stage 4E D3) on the account, from any device.
  if(!a.dueAt || a.submittedAt || !doneInSoma({...a,status:'not_started'},todos,marked)) return [];
  const due=new Date(a.dueAt); due.setHours(0,0,0,0);
  const subject=subjectForCourse(subjects,a.courseId,a.courseName);
  if(subject?.archived) return [];
  return [{id:a.id,day:Math.round((due.getTime()-start)/86_400_000),subject:subject?.name ?? a.courseName,subjectId:subject?.id,color:toneOf(subject?.color),title:a.name,dueAt:a.dueAt}];
 });
}
export function dueItems(origin:Date,todos:Todo[]=storage.getTodos(),dismissed:Todo[]=storage.getDismissedTodos()):DueItem[] {
 const subjects=storage.getSubjects();
 const marked=storage.getAssignmentStatus();
 const start=dateAt(origin,0).getTime();
 return storage.getCachedAssignments().flatMap(a=>{
  if(!a.dueAt || doneInSoma(a,todos,marked) || dismissedInSoma(a,dismissed)) return [];
  const due=new Date(a.dueAt); due.setHours(0,0,0,0);
  const day=Math.round((due.getTime()-start)/86_400_000);
  const subject=subjectForCourse(subjects,a.courseId,a.courseName);
  if(subject?.archived) return [];
  return [{id:a.id,day,subject:subject?.name ?? a.courseName,subjectId:subject?.id,color:toneOf(subject?.color),title:a.name,dueAt:a.dueAt}];
 });
}

export async function readPlan(userId:string,origin:Date,startDay=0,days=7):Promise<Snapshot> {
 const calendar=fetchCalendar(dateAt(origin,startDay).toISOString(),dateAt(origin,startDay+days).toISOString(),true).then(r=>({events:r.events,connected:r.connected,error:''})).catch(()=>({events:[] as GoogleCalendarEvent[],connected:null as number|null,error:'Calendar could not be fully loaded. Reconnect or retry before accepting AI schedules.'}));
 const [subjectRows,todoRows,sessionRows,historyRows,google,items]=await Promise.all([rows('subjects',userId),rows('todos',userId),rows('todo_sessions',userId),rows('timer_sessions',userId),calendar,loadCourseItems(userId)]);
 const subjects=subjectRows.map(r=>({id:String(r.id),name:String(r.name),color:r.color as Subject['color'],archived:!!r.archived,totalTimeToday:0}));
 // A Canvas-linked task the student deleted (Stage 4E D4) is kept only so nothing adds it back: never drawn or planned.
 const rawTodos=todoRows.filter(r=>!r.dismissed_at).map(todoRow);
 const dismissed=todoRows.filter(r=>!!r.dismissed_at).map(r=>({...todoRow(r),dismissedAt:String(r.dismissed_at)}));
 const sessions:TodoSession[]=sessionRows.map(r=>({id:String(r.id),todoId:String(r.todo_id),date:String(r.date),startTime:r.start_time ? utc(String(r.start_time)) : undefined,endTime:r.end_time ? utc(String(r.end_time)) : undefined,...(r.done_at ? {doneAt:utc(String(r.done_at))} : {}),...(r.pinned ? {pinned:true} : {}),...(typeof r.step_id==='string' && r.step_id ? {stepId:r.step_id} : {})}));
 const history=historyRows as unknown as History[];
 const todos=withAuto(rawTodos,sessions,history);
 const canvasWork=storage.getCachedAssignments();
 const blocks:LiveBlock[]=[];
 const color=(subjectId?:string)=>toneOf(subjects.find(s=>s.id===subjectId)?.color);
 // A scheduled task's sittings are checked off one at a time, not with the task.
 const autoImported=storage.getSomaSettings().schedule?.autoImported ?? true, today=localDate(new Date());
 for(let day=startDay;day<startDay+days;day++){
  const date=localDate(dateAt(origin,day));
  const scheduled=sessions.filter(s=>s.date===date);
  const add=(todo:Todo,session?:TodoSession)=>{
   const subject=subjects.find(s=>s.id===todo.subjectId);
   const start=session?.startTime ? new Date(session.startTime) : null;
   const end=session?.endTime ? new Date(session.endTime) : null;
   const minutes=start && end ? Math.max(0,Math.round((end.getTime()-start.getTime())/60000)) : 0;
   const external=subject?.name===commitmentSubject;
   const sitting=!!session && (isManaged(todo,autoImported,today) || !!session.stepId);
   blocks.push({id:session?.id??todo.id,todoId:todo.id,sessionId:session?.id,subjectId:todo.subjectId,title:todo.text,subject:external ? 'Personal commitment' : subject?.name??'Personal',time:start && end ? `${timeLabel(start)}–${localDate(end)!==date && end.getTime()-start.getTime()>=86400000 ? '23:59' : timeLabel(end)}` : '',minutes,color:external ? 'neutral' : color(todo.subjectId),state:todo.status==='done' || (sitting && session?.doneAt) ? 'Completed' : todo.status==='in_progress' && !sitting ? 'Partially completed' : 'Planned',day,external,manual:external,...(sitting ? {sitting:true} : {}),...(sitting && session?.stepId && todo.steps?.some(x=>x.id===session.stepId) ? {step:todo.steps.find(x=>x.id===session.stepId)!.title} : {})});
  };
  for(const session of scheduled){const todo=todos.find(t=>t.id===session.todoId);if(todo)add(todo,session);}
  // Canvas work checked off with no sittings is shown by its due card (doneDueItems), not a second card (Stage 4E D3).
  // A task with no time is on Tasks, not on a day: it shows here only on the day
 // it is due (owner, 2026-12-05). Its stored date is just the day it was made
 // or taken off the clock, so "keep the rest only in tasks" used to put them
 // under Any time today anyway.
 for(const todo of todos.filter(t=>t.date===date && !sessions.some(s=>s.todoId===t.id) && dueOn(t,date) && !(t.status==='done' && t.assignmentId!=null && canvasWork.some(a=>linksTo(t,a)))))add(todo);
  for(const event of google.events){
   const start=new Date(event.start.dateTime??`${event.start.date}T00:00:00`);const end=new Date(event.end.dateTime??`${event.end.date}T00:00:00`);
   const dayStart=dateAt(origin,day),dayEnd=dateAt(origin,day+1);
   if(start>=dayEnd || end<=dayStart)continue;
   const from=start<dayStart ? '00:00' : timeLabel(start),to=end>=dayEnd ? '23:59' : timeLabel(end);
   blocks.push({id:`google:${event.source?.connectionId}:${event.source?.calendarId}:${event.id}:${day}`,title:event.summary??'Calendar commitment',subject:'Google Calendar · Read-only',time:`${from}–${to}`,minutes:Math.round((Math.min(+end,+dayEnd)-Math.max(+start,+dayStart))/60000),color:'neutral',state:'Planned',day,external:true});
  }
 }
 // Keep legacy Day View plans visible without counting timer-generated history as plans.
 for(const legacy of storage.getTimeBlocks().filter(b=>!b.timerSessionId)){
  const start=new Date(legacy.startTime),end=new Date(legacy.endTime);
  const day=Array.from({length:days},(_,i)=>startDay+i).find(i=>localDate(dateAt(origin,i))===localDate(start));
  if(day===undefined || blocks.some(b=>b.title===legacy.task && b.subjectId===legacy.subjectId && b.day===day))continue;
  blocks.push({id:`legacy:${legacy.id}`,legacyId:legacy.id,subjectId:legacy.subjectId,title:legacy.task||'Study session',subject:subjects.find(s=>s.id===legacy.subjectId)?.name??'Personal',time:`${timeLabel(start)}–${timeLabel(end)}`,minutes:Math.max(0,Math.round((+end-+start)/60000)),color:color(legacy.subjectId),state:'Planned',day});
 }
 // Old history has no task ID. Divide a title/subject/day bucket once across its blocks.
 for(const block of blocks.filter(b=>!b.external)){
  const peers=blocks.filter(b=>!b.external && b.day===block.day && b.title===block.title && b.subjectId===block.subjectId);
  const total=history.filter(h=>h.date===localDate(dateAt(origin,block.day)) && h.subject_id===block.subjectId && h.task_text===block.title).reduce((n,h)=>n+Math.max(0,h.duration_seconds||0),0);
  const weight=peers.reduce((n,b)=>n+b.minutes,0);
  // Keep task-matched Focus separate: subject-wide display credit below is
  // not evidence that this particular block was started.
  block.focusedSeconds=block.actualSeconds=total*(weight ? block.minutes/weight : 1/peers.length);
 }
 // A block and the one carrying on from it: each shows its own time, or the new one would read as started.
 for(const block of blocks){
  const session=block.sessionId ? sessions.find(s=>s.id===block.sessionId) : undefined, todo=session && todos.find(t=>t.id===session.todoId);
  if(!session || !todo || !(carriedTo(session,sessions) || carriedFrom(session,sessions)))continue;
  block.focusedSeconds=block.actualSeconds=Math.round((loggedPerBlock(todo,sessions,history,todos).get(session.id) ?? 0)*60);
 }
 // Preserve subject-level time when a task was renamed or history has no task text.
 for(let day=startDay;day<startDay+days;day++)for(const subject of subjects){
  const peers=blocks.filter(b=>!b.external && b.day===day && b.subjectId===subject.id);
  const unmatched=history.filter(h=>h.date===localDate(dateAt(origin,day)) && h.subject_id===subject.id && !peers.some(b=>b.title===h.task_text)).reduce((n,h)=>n+Math.max(0,h.duration_seconds||0),0);
  const weight=peers.reduce((n,b)=>n+b.minutes,0);
  for(const block of peers)block.actualSeconds=(block.actualSeconds??0)+unmatched*(weight ? block.minutes/weight : 1/peers.length);
 }
 // Which reading-list sections each block covers, and whether its time is up —
 // an ended block that was never checked off gets asked how far it got.
 // A deleted task leaves its sections open, not planned under nothing.
 for(const item of items)if(item.todoId && !todos.some(t=>t.id===item.todoId))delete item.todoId;
 const now=Date.now();
 for(const block of blocks){
  if(block.external || !block.todoId)continue;
  const covered=coveredBy(items,block.todoId);
  if(covered.length)block.covers=covered.map(i=>({id:i.id,label:i.label,...(i.doneAt ? {done:true} : {})}));
  const examItems=covered.filter(i=>i.examId && !i.doneAt);
  if(examItems.length)block.examPlanId=examItems[0].examId;
  if(examItems.length)block.priority=Math.max(...examItems.map(i=>i.priority??3));
  const endsAt=block.time ? dateAt(origin,block.day).getTime()+rangeOf(block.time)[1]*60000 : dateAt(origin,block.day+1).getTime();
  if(endsAt<=now)block.ended=true;
 }
 return {blocks,subjects,todos,sessions,history,calendarError:google.error,calendarConnected:google.connected,items,dismissed};
}
/**
 * Open tasks with no block in the plan (what Soma sees as "tasks"), as blocks
 * with no time. Soma schedules, renames, finishes or deletes one by its id,
 * and accepting gives that task its time: it used to make a second task with
 * the same name and leave the first one waiting forever.
 */
export function taskBlocks(snapshot:Pick<Snapshot,'blocks'|'todos'|'subjects'>):LiveBlock[] {
 const planned=new Set(snapshot.blocks.map(b=>b.todoId).filter(Boolean));
 // Each block is its own work since 2026-11-30: a same-named copy that is still open is still to do.
 return snapshot.todos.filter(t=>t.status!=='done' && !planned.has(t.id)).map(t=>({id:t.id,todoId:t.id,subjectId:t.subjectId,title:t.text,subject:snapshot.subjects.find(s=>s.id===t.subjectId)?.name??'Personal',time:'',minutes:0,color:'blue',state:t.status==='in_progress' ? 'Partially completed' : 'Planned',day:0}));
}
/**
 * Set one task's status: its reading-list sections and any Canvas assignment
 * it belongs to follow. Same-named blocks in the course used to follow too
 * (2026-10-04); the owner reversed that on 2026-11-30: checking off one
 * "Lecture review" must not check off the others.
 */
export async function setTaskStatus(userId:string,snapshot:Pick<Snapshot,'todos'|'subjects'|'items'>,todo:Todo,status:Todo['status'],save=true) {
 const group=[todo];
 if(save)await storage.saveTodo({...todo,status});
 // Checking a block off is what marks its sections read; unchecking takes that back.
 const covered=group.flatMap(t=>coveredBy(snapshot.items,t.id));
 if(status==='done')await markDone(userId,covered.filter(i=>!i.doneAt).map(i=>i.id));
 else{const was=new Set(group.filter(t=>t.status==='done').map(t=>t.id));await markDone(userId,covered.filter(i=>i.doneAt && i.todoId && was.has(i.todoId)).map(i=>i.id),false);}
 // A task made from a Canvas assignment carries its status there too, as Day View does, so Deadlines agrees.
 const changed=new Set(group.map(t=>t.id));
 for(const assignmentId of new Set(group.map(t=>t.assignmentId).filter((a):a is number=>a!==undefined))){
  const linked=snapshot.todos.filter(t=>t.assignmentId===assignmentId).map(t=>changed.has(t.id) ? status : t.status);
  storage.setAssignmentStatus({...storage.getAssignmentStatus(),[String(assignmentId)]:linked.every(x=>x==='done') ? 'done' : linked.some(x=>x==='done' || x==='in_progress') ? 'in_progress' : 'not_started'});
 }
 return group.length-1;
}
/**
 * Take one block off the plan: what accepting Soma's "remove" does, and the
 * Delete button in Edit plan. A task scheduled several times loses only this
 * block; its last block takes the task with it. Recorded study time stays
 * unless `deleteLoggedTime` says otherwise.
 */
/**
 * Takes a block off the plan. Since 2026-11-21 the work stays: only the
 * block's time goes, and the task waits on the Tasks list ("No time yet").
 * Removing the last block used to delete the task, so work taken off the
 * calendar was gone for good. `deleteTask` deletes the task itself, with all
 * its blocks; a block with no time has nothing to take off, so it does too.
 */
export async function deletePlanBlock(target:LiveBlock,sessions:TodoSession[],deleteLoggedTime=false,deleteTask=false) {
 if(target.legacyId){storage.setTimeBlocks(storage.getTimeBlocks().filter(b=>b.id!==target.legacyId));window.dispatchEvent(new Event('soma_todos_changed'));return;}
 if(!target.todoId || (target.external && !target.manual))throw new Error('This block can’t be deleted here.');
 const siblings=sessions.filter(sn=>sn.todoId===target.todoId);
 // Personal commitments typed in by hand are blocks, not work: they still go.
 if(target.sessionId && !deleteTask && !target.external)await storage.deleteTodoSession(target.sessionId);
 else if(target.sessionId && siblings.some(sn=>sn.id!==target.sessionId) && !deleteTask)await storage.deleteTodoSession(target.sessionId);
 else{
  if(deleteLoggedTime && target.subjectId)await storage.deleteTimerSessionsByTask(target.title,target.subjectId);
  // Sessions first: if one fails the task survives and the delete can be retried.
  for(const sn of siblings)await storage.deleteTodoSession(sn.id);
  await storage.deleteTodo(target.todoId);
 }
 await storage.fetchAllTodos();
 window.dispatchEvent(new Event('soma_todos_changed'));
}
async function checkedWrite(table:string,payload:Record<string,unknown>) {const {error}=await supabase.from(table).upsert(payload);if(error)throw new Error(error.message);}
export async function savePlanBlock(userId:string,origin:Date,block:PlanBlock,snapshot:Snapshot) {
 const original=snapshot.blocks.find(b=>b.id===block.id);
 if(original?.external && !original.manual)throw new Error('Google Calendar commitments are read-only.');
 let subject=snapshot.subjects.find(s=>s.name.toLowerCase()===(block.external ? commitmentSubject : block.subject).toLowerCase());
 if(!subject){subject={id:crypto.randomUUID(),name:block.external ? commitmentSubject : block.subject,color:block.subjectColor ?? '#42a5f5',totalTimeToday:0};await checkedWrite('subjects',{id:subject.id,user_id:userId,name:subject.name,color:subject.color,archived:false});}
 const previous=snapshot.todos.find(t=>t.id===original?.todoId);
 // A block moved to another date takes its task's day with it when it is the
 // task's only block. Otherwise the task kept the old day, and came back on
 // it the moment its time was taken off.
 const movedDay=!!original && !!block.time && original.day!==block.day && snapshot.sessions.filter(sn=>sn.todoId===previous?.id).length<=1;
 // A block's title is its task's. Renaming one of a task's several blocks
 // ("HW 6" at 1:40 and 3:00, the 3:00 one spent on practice quizzes) used to
 // rename every block of it: the block becomes its own task instead. It is
 // other work, so it leaves the task's Canvas assignment, sections and notes behind.
 // A deadline is the same: study time given another name ("Review: past
 // midterm 3 missed problems" in a homework's slot, from Soma or the editor)
 // is its own task, and the deadline keeps its name and stays on Deadlines
 // as itself. Renaming it to the same work ("Homework 7: Gleam") or without
 // a time still renames the deadline.
 const session=snapshot.sessions.find(s=>s.id===original?.sessionId);
 const renamed=!!previous && previous.text!==block.title;
 const offDeadline=renamed && !!previous!.dueDate && !!block.time && !sameWork(previous!.text,block.title);
 const split=renamed && (offDeadline || (!!session && snapshot.sessions.some(sn=>sn.todoId===previous!.id && sn.id!==session.id)));
 const kept=split ? (offDeadline ? {} : {kind:previous!.kind}) : previous;
 const todo:Todo={...kept,id:split ? crypto.randomUUID() : previous?.id??crypto.randomUUID(),text:block.title,subjectId:subject.id,status:block.state==='Completed' ? 'done' : block.state==='Partially completed' ? 'in_progress' : 'nothing',date:movedDay || split ? localDate(dateAt(origin,block.day)) : previous?.date??localDate(dateAt(origin,block.day)),estimatedMinutes:split ? block.minutes || undefined : previous?.estimatedMinutes??(block.estimatedMinutes || block.minutes)};
 await storage.saveTodo(todo);
 // Checked off (or unchecked) in the editor: its sections and Canvas assignment follow.
 if(previous && !split && previous.status!==todo.status)await setTaskStatus(userId,snapshot,previous,todo.status,false);
 // Logged time is found by title. A rename used to leave it under the old one:
 // the dashboard still spread it over the day's blocks, but Insights lost it
 // from the task. Not when another task shares the old title; that time is theirs too.
 if(previous && !split && previous.text!==todo.text && previous.subjectId && previous.subjectId===todo.subjectId && !snapshot.todos.some(t=>t.id!==previous.id && t.text===previous.text && t.subjectId===previous.subjectId))await renameLoggedTime(userId,previous.subjectId,previous.text,todo.text);
 // Moved to another course: its logged time goes too, or the calendar and Insights keep it under the old one.
 else if(previous && !split && previous.subjectId && previous.subjectId!==todo.subjectId && !snapshot.todos.some(t=>t.id!==previous.id && t.text===previous.text && t.subjectId===previous.subjectId))await moveLoggedTime(userId,previous.subjectId,previous.text,subject.id,subject.name,todo.text);
 try {
  if(!block.time && original?.sessionId){const {error}=await supabase.from('todo_sessions').delete().eq('id',original.sessionId).eq('user_id',userId);if(error)throw new Error(error.message);}
  if(block.time){const [start,end]=block.time.split('–');const date=localDate(dateAt(origin,block.day));const existing=snapshot.sessions.find(s=>s.id===original?.sessionId);/* Same time on another day is a move: only the same day and time keeps what's stored. */const unchanged=existing && original?.time===block.time && original?.day===block.day;await checkedWrite('todo_sessions',{id:original?.sessionId??crypto.randomUUID(),user_id:userId,todo_id:todo.id,date:unchanged ? existing.date : date,start_time:unchanged ? existing.startTime : new Date(`${date}T${start}:00`).toISOString(),end_time:unchanged ? existing.endTime : new Date(new Date(`${date}T${start}:00`).getTime()+spanMinutes(start,end)*60000).toISOString()});}
 }catch(error){
  if(!previous || split){const {error:cleanup}=await supabase.from('todos').delete().eq('id',todo.id).eq('user_id',userId);if(cleanup)throw new Error(split ? 'The new name saved, but the block did not move to it. Refresh before trying again.' : 'The task saved, but its time did not. Open Day View to schedule it before trying again.');}
  else throw new Error('Task details saved, but the time change failed. Your previous schedule remains. Please retry.');
  throw error;
 }
 // Only the time recorded during this block goes with it: the timer sittings
 // under the old title that overlap where the block was. The rest stays with
 // the task's other blocks.
 if(split && session && previous!.subjectId===todo.subjectId){
  const [from,to]=[+new Date(session.startTime??0),+new Date(session.endTime??0)];
  const during=snapshot.history.filter(h=>h.subject_id===todo.subjectId && h.task_text===previous!.text && h.start_time && h.end_time && +new Date(utc(h.start_time))<to && +new Date(utc(h.end_time))>from);
  for(const h of during){const {error}=await supabase.from('timer_sessions').update({task_text:todo.text}).eq('id',h.id).eq('user_id',userId);if(error)throw new Error(`The block was renamed, but its recorded study time is still under "${previous!.text}".`);}
  if(during.length)window.dispatchEvent(new Event('soma_insights_changed'));
 }
 if(original?.legacyId)storage.setTimeBlocks(storage.getTimeBlocks().filter(b=>b.id!==original.legacyId));
 await Promise.all([storage.fetchAllTodos(),storage.loadSubjects()]);
 window.dispatchEvent(new Event('soma_todos_changed'));
 return todo.id;
}
