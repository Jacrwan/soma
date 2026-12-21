import { autoOfAssignment } from '../../lib/priorityContext';
import { useCallback, useEffect, useRef, useState } from 'react';
import CatchUp from './CatchUp';
import BrainDump, { type DumpPlanner } from './BrainDump';
import TaskDetail, { type TaskDetailTarget } from '../Tasks/TaskDetail';
import Habits from './Habits';
import WorkloadForecast from '../Forecast/WorkloadForecast';
import { readLayout, withBrief, type DashboardLayout } from '../../lib/dashboardLayout';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { useLocation, useNavigate } from 'react-router-dom';
import DashboardV2, { type DashboardRuntime } from './DashboardV2';
type DueCard = NonNullable<DashboardRuntime['due']>[number];
import { dateAt, deletePlanBlock, doneDueItems, dueItems, localDate, readPlan, savePlanBlock, setTaskStatus, toneOf, utcIso, type Snapshot } from './liveData';
import type { PlanBlock, PlanState } from './PlanEditor';
import { useTimerContext } from '../../contexts/TimerContext';
import PausedFor from '../Timer/PausedFor';
import { storage } from '../../lib/storage';
import { formatClock, formatClockRange } from '../../lib/timeFormat';
import { listDocuments } from '../../lib/documents';
import { askSoma, applyProposal, applyAll, dismissProposal, type ApplyOptions } from '../../lib/assistant';
import { pinBlock, pinKey, pinnedKeys, unpinBlock } from '../../lib/pinnedBlocks';
import { loadDayVersions, loadKept, pushVersion, saveDayVersions, saveKept } from '../../lib/dayVersions';
import type { LooseEnd } from './LooseEnds';
import BeforeThis from './BeforeThis';
import { carriedFrom, carriedTo, carryId, workedBefore } from '../../lib/carryOver';
import DailyBrief from './DailyBrief';
import PlanPreview, { useMoves } from './PlanPreview';
import { canUndo, changesToday, moveOf, noteOf, shortenTo, stuckReason, whenWords } from '../../lib/planPreview';
import { logMoves, setMoveStatus, undoMove, type MoveEntry } from '../../lib/moveLog';
import { overrunReason, reclaimReason } from '../../lib/moveReasons';
import { pullMarks, watchMarks } from '../../lib/userMarks';
import { GRACE_MIN } from '../../lib/dayReclaim';
import { focusEndMinutes, nowMinutes, overrunToday, planToday, reclaimWindowEnd, toVersionBlocks } from '../../lib/reclaimToday';
import { spanMinutes } from '../../lib/clockRange';
import { useProposals, updateProposals, getProposals } from '../../lib/proposalStore';
import { isSittingOf, kindOf, type PlanTarget } from '../../lib/planIt';
import { estimateFor, originalFor } from '../../lib/estimates';
import { formatRange } from '../../lib/estimator';
import { canvasSnapshots, subjectForCourse } from '../../lib/canvasDeepSync';
import { completionIdFor, recordCanvasDone } from '../../lib/canvasCompletion';
import { linksTo } from '../../lib/assignmentIdentity';
import { freeTime } from '../../lib/aiPlanning';
import { clockOf, rangeOf, windowOf } from '../../lib/clockRange';
/** How many days the brain-dump calendar can step through. */
const DUMP_DAYS = 14;
import { dashboardDayFor } from '../../lib/calendarView';
import { coveredBy, finishThrough, rangeLabel, renameLoggedTime, retitle } from '../../lib/courseItems';
import { supabase } from '../../lib/supabase';
import { acceptAhead, clearFutureSittings, declineAhead, firstOpen, loggedOn, setSittingDone, setSittingPinned, tasksFrom, urgencyOf, type AheadOffer, type RescheduleResult } from '../../lib/taskSchedule';
import { claimQuestion, remainingQuestion, replanNow } from '../../lib/replanning';
import { replanningNow } from '../../lib/estimateAccess';
import LeftQuestion from './LeftQuestion';
import { reschedule, rescheduleState, rescheduleTasks, RESCHEDULED, RESCHEDULED_ELSEWHERE } from '../../lib/reschedule';
import { checkMoveAt } from '../../lib/placementRules';
import { dueMoment, effectiveRank, isManaged } from '../../lib/taskScheduler';
import { deadlineOf } from '../../lib/taskDetails';
import { asTodoKind, type Todo } from '../../types';
import { SkeletonBlock, SkeletonPage } from '../UI/Skeleton';
import styles from './DashboardV2.module.css';
/** This tab, for asking "how much is left" in one tab at a time (replanning.ts claimQuestion). */
const TAB_ID = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random());

import { dashboardChatFor, type DashboardChatMemory } from '../../lib/dashboardChatMemory';
import { eventKey, skippedKeys, SKIPS_CHANGED } from '../../lib/skippedEvents';

/** Adds this page load's messages to today's dashboard chat, keeping what earlier page loads (or the AI tab) saved there. */
async function mirrorToChatSession(memory:DashboardChatMemory) {
 if(!memory.display.length)return;
 const mine=memory.display.map((m,i)=>({id:`${memory.loadId}-${i}`,role:m.role,content:m.content,...(m.at ? {at:m.at} : {}),...(m.actions?.length ? {actions:m.actions} : {}),...(m.modelContent ? {modelContent:m.modelContent} : {})}));
 // modelContent: what the model returned for that reply, with the app's result note. Saved so a reply that went wrong can be read later (2026-12-11: "I'll line them up" with nothing scheduled, and no way to see why).
 const saved=await storage.fetchChatSession(memory.id);
 const messages=[...(saved?.messages??[]).filter(m=>!m.id.startsWith(`${memory.loadId}-`)),...mine];
 const firstUser=messages.find(m=>m.role==='user')?.content??'Dashboard chat';
 await storage.upsertChatSession({id:memory.id,date:memory.date,title:saved?.title || firstUser.slice(0,60),messages,createdAt:saved?.createdAt ?? memory.createdAt,...(saved?.subjectKey ? {subjectKey:saved.subjectKey} : {})},memory.userId);
}

/**
 * The dashboard while its plan loads. It mirrors the real layout — progress
 * rail, week strip, agenda, and the right column's chat and focus panels — so
 * the page settles into place rather than snapping from a line of text to a
 * full screen.
 */
function DashboardSkeleton() {
  return (
    <div className={`${styles.page} ${styles.live}`}>
      <main className={styles.main}>
        <SkeletonPage label="Loading your plan…">
          <header className={styles.header}>
            <div>
              <SkeletonBlock width={128} height={10}/>
              <div style={{height:10}}/>
              <SkeletonBlock width={270} height={25}/>
            </div>
            <SkeletonBlock width={94} height={14}/>
          </header>

          <div className={styles.columns}>
            <div className={styles.planColumn}>
              <section className={styles.progress}>
                <SkeletonBlock width={240} height={12}/>
                <div className={styles.rail} style={{gap:5}}>
                  {[3,2,2,1].map((flex,i)=>(
                    <span key={i} style={{flexGrow:flex}}><SkeletonBlock height={8} borderRadius={3}/></span>
                  ))}
                </div>
                <div style={{display:'flex',gap:14,marginTop:12,flexWrap:'wrap'}}>
                  {[96,108,84].map((w,i)=><SkeletonBlock key={i} width={w} height={11}/>)}
                </div>
              </section>

              <div className={styles.week}>
                {Array.from({length:7},(_,i)=>(
                  <div key={i} style={{display:'flex',flexDirection:'column',gap:6,padding:'12px 3px',alignItems:'center'}}>
                    <SkeletonBlock width={26} height={10}/>
                    <SkeletonBlock width={20} height={18}/>
                    <SkeletonBlock width={38} height={9}/>
                  </div>
                ))}
              </div>

              <section className={styles.section}>
                <SkeletonBlock width={132} height={17}/>
                <div style={{height:18}}/>
                <div className={styles.agenda}>
                  {[0,1,2,3].map(i=>(
                    <div key={i} className={`${styles.block} ${styles.neutral}`}>
                      <div className={styles.blockTime}>
                        <SkeletonBlock width={66} height={11}/>
                        <div style={{height:7}}/>
                        <SkeletonBlock width={42} height={10}/>
                      </div>
                      <div className={styles.blockBody}>
                        <SkeletonBlock width={72} height={10}/>
                        <div style={{height:6}}/>
                        <SkeletonBlock width={`${[64,78,52,70][i]}%`} height={13}/>
                        <div style={{height:6}}/>
                        <SkeletonBlock width={58} height={10}/>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <aside className={styles.right}>
              <section className={styles.chat}>
                <SkeletonBlock width={90} height={17}/>
                <div style={{height:16}}/>
                {[86,64,78].map((w,i)=>(
                  <div key={i} style={{marginBottom:10}}><SkeletonBlock width={`${w}%`} height={34} borderRadius={9}/></div>
                ))}
              </section>
              <section className={styles.focus}>
                <SkeletonBlock width={62} height={17}/>
                <div style={{height:14}}/>
                <SkeletonBlock width={112} height={11}/>
                <div style={{height:8}}/>
                <SkeletonBlock width={160} height={14}/>
                <div style={{height:20}}/>
                <SkeletonBlock width={148} height={44}/>
              </section>
            </aside>
          </div>
        </SkeletonPage>
      </main>
    </div>
  );
}

export default function LiveDashboard({userId}:{userId:string}) {
 // The page can stay open past midnight. "Today" has to move with the clock:
 // left on yesterday, Soma read last night's plan as tonight's.
 const [origin,setOrigin]=useState(()=>dateAt(new Date(),0));
 const today=useCallback(()=>{const now=dateAt(new Date(),0);setOrigin(o=>+o===+now ? o : now);return now;},[]);
 useEffect(()=>{const id=window.setInterval(today,60_000);window.addEventListener('focus',today);document.addEventListener('visibilitychange',today);return()=>{window.clearInterval(id);window.removeEventListener('focus',today);document.removeEventListener('visibilitychange',today);};},[today]);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const snapshotRef=useRef<Snapshot|null>(null);snapshotRef.current=snapshot;
 // The widgets: this browser's copy at once, then the account's (another device may have changed them).
 const [layout,setLayout]=useState<DashboardLayout>(()=>{const s=storage.getSomaSettings();return withBrief(readLayout(s.dashboardLayout),s.dashboardBrief);});
 useEffect(()=>{let gone=false;storage.getSettings().then(s=>{if(!gone && s.dashboardLayout!==undefined)setLayout(withBrief(readLayout(s.dashboardLayout),s.dashboardBrief));}).catch(()=>{});return()=>{gone=true;};},[userId]);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 // Shared with the AI page, so a proposal made there shows up here too.
 const proposals=useProposals(userId);
 // What the reclaim last moved, kept on today's plan until dismissed or undone.
 const {moves:changed,needs}=useMoves(userId);
 // What the task scheduler last moved, and how many tasks don't fit before they're due.
 // Work that doesn't fit before it's due, by name.
 const [atRisk,setAtRisk]=useState<string[]>([]);
 const [ahead,setAhead]=useState<AheadOffer|null>(null);
 // Task details open (Tasks/TaskDetail.tsx), and the brain dump waiting to hear whether it was saved.
 const [detail,setDetail]=useState<TaskDetailTarget|null>(null);
 const detailDone=useRef<((saved:boolean)=>void)|null>(null);
 const reclaimLock=useRef(false);
 const editingPlan=useRef(false);
 const onEditingChange=useCallback((editing:boolean)=>{editingPlan.current=editing;},[]);
 // Blocks whose move didn't stick today: left alone after that, or every
 // reload would save the same move again (and the chat would wait forever).
 const stuck=useRef<{date:string;ids:Set<string>}>({date:'',ids:new Set()});
 const runRef=useRef<() => void>(() => {});
 // A day clicked on the calendar ("YYYY-MM-DD") opens on that day.
 const location=useLocation(),navigate=useNavigate();
 const [picked]=useState(()=>{const day=(location.state as {day?:string}|null)?.day;if(!day)return null;const [y,m,d]=day.split('-').map(Number);return dashboardDayFor(new Date(y,m-1,d),new Date());});
 // Plan it, asked for on Deadlines: opens with the dashboard.
 const [planFromDeadlines]=useState(()=>(location.state as {planIt?:PlanTarget}|null)?.planIt ?? null);
 // Spent once: a reload or coming back later opens on today again.
 useEffect(()=>{if(picked || planFromDeadlines)navigate(location.pathname,{replace:true,state:null});},[]);// eslint-disable-line react-hooks/exhaustive-deps
 // Which week is on screen, in days from today: 0 is this week, -7 last week.
 const [rangeStart,setRangeStart]=useState(()=>picked?.rangeStart??0);
 // What the Canvas extension synced, kept current as syncs land and subjects load.
 const [due,setDue]=useState(()=>dueItems(origin));
 // Read again with each plan load too: the course match needs the courses, which may arrive after the first read.
 useEffect(()=>{setDue(dueItems(origin,snapshot?.todos,snapshot?.dismissed));setDoneDue(doneDueItems(origin,snapshot?.todos));},[origin,snapshot?.subjects,snapshot?.todos,snapshot?.dismissed]); // eslint-disable-line react-hooks/exhaustive-deps
 // Canvas work checked off here: kept on its day, checked (2026-11-15), not removed.
 const [doneDue,setDoneDue]=useState(()=>doneDueItems(origin));
 useEffect(()=>{const refresh=()=>{setDue(dueItems(origin,snapshotRef.current?.todos,snapshotRef.current?.dismissed));setDoneDue(doneDueItems(origin,snapshotRef.current?.todos));};refresh();const events=[CANVAS_CHANGED,'soma_subjects_changed'];for(const e of events)window.addEventListener(e,refresh);return()=>{for(const e of events)window.removeEventListener(e,refresh);};},[origin]);
 const rangeRef=useRef(0);rangeRef.current=rangeStart;
 const timer=useTimerContext();
 const generation=useRef(0),mounted=useRef(true),writing=useRef(false);
 const memory=dashboardChatFor(userId);
 // Classes the student told Soma they're skipping say so on the plan.
 const [,skipsChanged]=useState(0);
 useEffect(()=>{const bump=()=>skipsChanged(n=>n+1);window.addEventListener(SKIPS_CHANGED,bump);return()=>window.removeEventListener(SKIPS_CHANGED,bump);},[]);
 const conversation=useRef(memory.history);
 const reload=useCallback(async()=>{const gen=++generation.current;const data=await readPlan(userId,origin,rangeRef.current,7);if(mounted.current && gen===generation.current)setSnapshot(data);return data;},[userId,origin]);
 useEffect(()=>{void reload().catch(e=>setError(e.message));},[rangeStart,reload]);
 /**
  * The task scheduler (lib/taskSchedule.ts), through the reschedule queue
  * (lib/reschedule.ts): on load, after any change to the plan, and when a
  * sitting is missed. It waits while a save or the editor is open, and runs
  * again after. What any scheduler run moved shows above today's plan, the
  * ones a course-site recheck or another page asked for too.
  */
 const reclaimSkipped=useRef(false);
 const scheduleTimer=useRef<number|undefined>(undefined),asking=useRef(false),askedPending=useRef(false);
 const runSchedule=useCallback((delay=1500,reason='plan')=>{
  window.clearTimeout(scheduleTimer.current);
  const go=async()=>{
   // Not while a message to Soma is under way: it runs once the reply is in.
   if(asking.current){askedPending.current=true;return;}
   // Not while a save or the editor is open: a little later.
   if(writing.current || reclaimLock.current || editingPlan.current){runSchedule(5000,reason);return;}
   // The result comes back through RESCHEDULED (showResult below).
   try{await rescheduleTasks(userId,reason);}
   catch(e){setError(e instanceof Error ? e.message : 'Could not schedule your tasks.');}
  };
  // Right away when asked to (the first run, on load), else after a pause so a burst of changes runs once.
  if(delay<=0)void go();else scheduleTimer.current=window.setTimeout(()=>void go(),delay);
 },[userId]);
 const showResult=useCallback((result:RescheduleResult)=>{
   setAtRisk(result.atRiskTitles ?? []);
   if(result.ahead)setAhead(result.ahead);
   const changed=!!(result.moved.length || result.created || result.removed);
   if(changed)void reload().catch(()=>{});
   // A reclaim check that came while this ran was skipped (2026-11-19: the run
   // now always reads the plan, for calendar changes). It runs now, or, when
   // this run changed the plan, once the plan is read again: on the old one
   // it saw a moved sitting as still missed and ran this again, which cleared the note.
   if(reclaimSkipped.current){reclaimSkipped.current=false;if(!changed)runRef.current();}
 },[reload]);
 useEffect(()=>{
  runSchedule(0,'load');
  // A change someone already rescheduled for (the course-site recheck) needs no second run.
  const later=(e:Event)=>{if(!(e as CustomEvent<{rescheduled?:boolean}|null>).detail?.rescheduled)runSchedule(1500,e.type);};
  const events=['soma_todos_changed','soma_timer_stopped',CANVAS_CHANGED,'soma_subjects_changed'];
  for(const e of events)window.addEventListener(e,later);
  const done=(e:Event)=>{const d=(e as CustomEvent<{kind:string;result:unknown}>).detail;if(d?.kind==='scheduler' && d.result && mounted.current)showResult(d.result as RescheduleResult);};
  // Another tab moved blocks: show its plan; that tab already scheduled.
  const elsewhere=(e:Event)=>{if((e as CustomEvent<{userId:string}>).detail?.userId===userId && !writing.current)void reload().catch(()=>{});};
  window.addEventListener(RESCHEDULED,done);window.addEventListener(RESCHEDULED_ELSEWHERE,elsewhere);
  return()=>{window.clearTimeout(scheduleTimer.current);for(const e of events)window.removeEventListener(e,later);window.removeEventListener(RESCHEDULED,done);window.removeEventListener(RESCHEDULED_ELSEWHERE,elsewhere);};
 },[runSchedule,showResult,reload,userId]);
 // Google Calendar changed (read again on focus, after a change made there):
 // schedule again, so a block an event moved onto moves off it (2026-11-19).
 const calendarSeen=useRef<string|null>(null);
 const calendarNow=!snapshot || snapshot.calendarError ? null : snapshot.blocks.filter(b=>b.external && !b.manual).map(b=>`${b.id}=${b.time}`).sort().join('|');
 useEffect(()=>{
  if(calendarNow===null)return;
  if(calendarSeen.current!==null && calendarSeen.current!==calendarNow)runSchedule(1500,'calendar');
  calendarSeen.current=calendarNow;
 },[calendarNow,runSchedule]);
 // A sitting that just ended without Focus or a check is missed: schedule again.
 const missedSeen=useRef(new Set<string>());
 // Warm the documents cache so Ask Soma can answer from uploaded files even if
 // the user never opens the Documents page this session.
 useEffect(()=>{void listDocuments().catch(()=>{});},[]);
 useEffect(()=>{const tick=()=>runRef.current();const id=window.setInterval(tick,60_000);return()=>window.clearInterval(id);},[userId,origin]);
 useEffect(()=>{if(snapshot)runRef.current();},[snapshot]);
 // Stage 4C: a Focus session ended. Pro plans again now, from what was just
 // logged (the queue coalesces it with anything else waiting); Free catches
 // it on the next existing trigger. Never on a tick.
 useEffect(()=>{const onStop=()=>{if(replanNow('focus-end',replanningNow()))runSchedule(1500,'focus-end');};window.addEventListener('soma_timer_stopped',onStop);return()=>window.removeEventListener('soma_timer_stopped',onStop);},[runSchedule]);
 useEffect(()=>{watchMarks();void pullMarks(userId).then(()=>runRef.current());},[userId]);
 useEffect(()=>{mounted.current=true;void reload().catch(e=>setError(e.message));const refresh=()=>{if(!writing.current)void reload().catch(e=>setError(e.message));};window.addEventListener('focus',refresh);window.addEventListener('soma_timer_stopped',refresh);
 // Recorded time added, corrected or deleted anywhere (e.g. the Calendar) shows here too.
 window.addEventListener('soma_insights_changed',refresh);
 return()=>{mounted.current=false;window.removeEventListener('focus',refresh);window.removeEventListener('soma_timer_stopped',refresh);window.removeEventListener('soma_insights_changed',refresh);};},[reload]);
 async function save(block:PlanBlock,proposal=false,together?:ApplyOptions){
  if(writing.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;setBusy(true);setError('');
  try {
   if(proposal){
    await applyProposal(userId,origin,block,together);
    try{await reload();}catch{throw new Error('Your change saved, but refreshing failed. Refresh the page before making another change.');}
    return;
   }
   const fresh=await readPlan(userId,origin,rangeRef.current,7);
   if(snapshot?.blocks.some(b=>b.id===block.id) && !fresh.blocks.some(b=>b.id===block.id))throw new Error('This block changed elsewhere. Refresh and try again.');
   const todoId=await savePlanBlock(userId,origin,block,fresh);
   // A time set by hand is the student's: Soma won't move it to make room.
   const was=fresh.blocks.find(b=>b.id===block.id);
   if(block.time && (!was || was.time!==block.time || was.day!==block.day)){
    pinBlock(userId,pinKey(todoId,localDate(dateAt(origin,block.day)),block.time.split('–')[0]));
    // A sitting moved by hand is pinned on every device; until the migration, this browser's pin holds it.
    if(was?.sessionId)await setSittingPinned(userId,was.sessionId,true).catch(()=>undefined);
   }
   try{await reload();}catch{throw new Error('Your change saved, but refreshing failed. Refresh the page before making another change.');}
  }catch(e){setError(e instanceof Error ? e.message : 'Could not save. Please retry.');throw e;}
  finally{writing.current=false;setBusy(false);}
 }
 /**
  * The block the running timer is on: its task, that day. With several
  * sittings of one task that day, the one the session started in, else the
  * nearest (2026-11-17: "Paused" showed on Quiz 12's 3 PM sitting while the
  * timer was on the 1 PM one).
  */
 function timedBlock(list:Snapshot['blocks']){
  const s=timer.activeSession;if(!s)return undefined;
  const at=new Date(s.sessionStartTimeISO),day=localDate(at),m=at.getHours()*60+at.getMinutes();
  const mine=list.filter(b=>!b.external && b.subjectId===s.subject.id && b.title===s.task && localDate(dateAt(origin,b.day))===day);
  const gap=(b:Snapshot['blocks'][number])=>{if(!b.time)return 1e6;const [x,y]=rangeOf(b.time);return m<x ? x-m : m>=y ? m-y+1 : 0;};
  return [...mine].sort((p,q)=>gap(p)-gap(q))[0];
 }
 function focusId(){
  if(!timer.activeSession || !snapshot)return null;
  const match=timedBlock(snapshot.blocks);
  return match?.id ?? null;
 }
 const reclaimOpts=()=>{const date=localDate(origin);if(stuck.current.date!==date)stuck.current={date,ids:new Set()};for(const id of loadKept(userId,date))stuck.current.ids.add(id);return {activeId:focusId(),pins:pinnedKeys(userId,snapshot?.sessions),date,stuck:stuck.current.ids};};
 async function applyMoves(fresh:Snapshot,result:{moved:{id:string;to:string}[];blocks:{id:string;time:string}[];traded?:string[]},reason:'reclaim'|'overrun',completedId?:string|number):Promise<boolean>{
  if(fresh.calendarError)throw new Error('Calendar could not be fully loaded. Retry before moving study blocks.');
  const moves:{id:string;todoId?:string;title:string;from:string;to:string}[]=[],movedAt=nowMinutes();
  // Every move passes the placement rules (placementRules.ts) first. One that
  // doesn't is not made and goes to What changed as "needs you". If its old
  // time is still ahead, another block may have been given it, so nothing in
  // this batch moves.
  const dueOf=(todoId?:string)=>{const t=todoId ? fresh.todos.find(x=>x.id===todoId) : undefined,d=t && deadlineOf(t);return d ? Math.round((+dueMoment(d)-+dateAt(origin,0))/60000) : undefined;};
  const refused=result.moved.flatMap(move=>{
   const live=fresh.blocks.find(b=>String(b.id)===move.id),next=result.blocks.find(b=>b.id===move.id);
   if(!live || !next?.time || (completedId!=null && String(live.id)===String(completedId)))return [];
   const [a,z]=rangeOf(next.time),why=checkMoveAt({start:a,end:z,dueAbs:dueOf(live.todoId),...(live.time ? {wasMinutes:spanMinutes(...live.time.split('–') as [string,string])} : {})},nowMinutes());
   return why ? [{live,why}] : [];
  });
  if(refused.length){
   const isoAt=(t:string,end=false)=>{const [a,z]=rangeOf(t);const d=new Date(origin);d.setHours(0,end ? z : a,0,0);return d.toISOString();};
   void logMoves(userId,refused.map(({live,why})=>({title:live.title,todoId:live.todoId,sessionId:live.sessionId,from:live.time ? {start:isoAt(live.time),end:isoAt(live.time,true)} : null,to:null,trigger:reason,status:'needs-you' as const,reason:`Soma wanted to move it but didn’t: ${why}. Move it yourself if it needs to change.`})));
   if(refused.some(({live})=>live.time && rangeOf(live.time)[0]>=nowMinutes()))return false;
  }
  const refusedIds=new Set(refused.map(r=>String(r.live.id)));
  for(const move of result.moved){
   const live=fresh.blocks.find(b=>String(b.id)===move.id);
   const next=result.blocks.find(b=>b.id===move.id);
   if(!live || !next || refusedIds.has(String(live.id)))continue;
   moves.push({id:String(live.id),todoId:live.todoId,title:live.title,from:live.time,to:next.time});
   const minutes=next.time ? spanMinutes(...next.time.split('–') as [string,string]) : 0;
   const completing=completedId!=null && String(live.id)===String(completedId);
   await savePlanBlock(userId,origin,{...live,time:next.time,minutes,state:completing ? 'Completed' : live.state},fresh);
  }
  const after=await readPlan(userId,origin,rangeRef.current,7);
  const date=localDate(origin);
  for(const move of result.moved){
   const now=after.blocks.find(b=>String(b.id)===move.id);
   if(now && now.time!==move.to)reclaimOpts().stuck.add(move.id);
  }
  const list=pushVersion(loadDayVersions(userId,date),{at:new Date().toISOString(),reason,blocks:toVersionBlocks(after.blocks)});
  saveDayVersions(userId,date,list);
  
  // What changed (moveLog.ts): kept past a reload, on every device.
  const iso=(t:string,end=false)=>{if(!t)return '';const [a,z]=rangeOf(t);const d=new Date(origin);d.setHours(0,end ? z : a,0,0);return d.toISOString();};
  const late=completedId!=null ? fresh.blocks.find(b=>String(b.id)===String(completedId))?.title : undefined;
  const missedTitles=moves.filter(m=>m.from && rangeOf(m.from)[1]+GRACE_MIN<=movedAt).map(m=>m.title);
  // The finished block only ends later: it didn't move.
  void logMoves(userId,moves.filter(m=>m.to && !(completedId!=null && m.id===String(completedId))).map(m=>({title:m.title,todoId:m.todoId,sessionId:fresh.blocks.find(b=>String(b.id)===m.id)?.sessionId,from:m.from ? {start:iso(m.from),end:iso(m.from,true)} : null,to:{start:iso(m.to),end:iso(m.to,true)},trigger:reason,status:'moved' as const,reason:reason==='overrun' ? overrunReason(late) : reclaimReason({id:m.id,endMin:m.from ? rangeOf(m.from)[1] : 0,fromTime:!!m.from},{nowMin:movedAt,grace:GRACE_MIN,missedTitles,traded:result.traded})})));
  return true;
 }
 /**
  * Undo one move (the list of changes). Ahead of its old time it goes back
  * there, pinned (moveLog.ts). A block today's reclaim or an overrun moved goes
  * back even once that time has passed, and stays there for the day.
  */
 async function undoChange(e:MoveEntry){
  if(!canUndo(e,new Date()) || !e.from)throw new Error('Its old time has already passed.');
  if(writing.current || reclaimLock.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;setBusy(true);setError('');
  try{
   if(+new Date(e.from.end)>Date.now())await undoMove(userId,e);
   else{
    const fresh=await readPlan(userId,origin,rangeRef.current,7);
    const live=fresh.blocks.find(b=>b.day===0 && b.sessionId===e.sessionId);
    if(!live)throw new Error('That block isn’t on today’s plan anymore.');
    const hm=(iso:string)=>{const d=new Date(iso);return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
    const time=`${hm(e.from.start)}–${hm(e.from.end)}`;
    await savePlanBlock(userId,origin,{...live,time,minutes:spanMinutes(...time.split('–') as [string,string])},fresh);
    await setMoveStatus(userId,e.id,'undone');
   }
   // Today's reclaim leaves it where the student put it.
   const date=localDate(origin),kept=loadKept(userId,date);
   kept.add(e.sessionId!);saveKept(userId,date,kept);
   reclaimOpts().stuck.add(e.sessionId!);
   const after=await readPlan(userId,origin,rangeRef.current,7);
   const list=pushVersion(loadDayVersions(userId,date),{at:new Date().toISOString(),reason:'undo',blocks:toVersionBlocks(after.blocks)});
   saveDayVersions(userId,date,list);
   await reload();
  }finally{writing.current=false;setBusy(false);}
 }
 async function runReclaim(){
  // While a scheduler run is on or waiting, the plan on screen is about to change: check after it (showResult).
  const queue=rescheduleState();
  if(queue.running==='scheduler' || queue.waiting.includes('scheduler')){reclaimSkipped.current=true;return;}
  if(!snapshot || writing.current || reclaimLock.current || editingPlan.current)return;
  const date=localDate(origin);
  const snap=toVersionBlocks(snapshot.blocks.filter(b=>b.day===0));
  if(snap.length && !loadDayVersions(userId,date).length){
   const list=pushVersion([],{at:new Date().toISOString(),reason:'original',blocks:snap});
   saveDayVersions(userId,date,list);
   
  }
  // Checked on the plan already on screen: the plan (five database reads and
  // a calendar fetch) is read again only when something needs to move. It
  // used to be read every minute in every open tab, moves or not.
  const windowEnd=reclaimWindowEnd(storage.getSomaSettings());
  // A scheduled task's sittings are moved by the task scheduler, not here.
  const held=(bs:Snapshot['blocks'])=>bs.filter(b=>b.day===0).map(b=>b.sitting ? {...b,external:true} : b);
  // Missed by the clock now, not by `ended`: that flag is set when the plan is
  // read, so with the dashboard left open a sitting's end never flipped it and
  // the scheduler never heard about the miss (2026-11-15: blocks not started
  // on time stopped moving once most blocks became scheduled sittings).
  const minute=nowMinutes();
  // Not one being focused on right now: its time isn't saved until the timer stops (2026-11-17).
  const focusing=(b:Snapshot['blocks'][number])=>!!timer.activeSession && b.subjectId===timer.activeSession.subject.id && b.title===timer.activeSession.task;
  const missed=snapshot.blocks.filter(b=>!b.external && b.sessionId && b.day===0 && !!b.time && b.state==='Planned' && !(b.focusedSeconds??0) && !focusing(b) && rangeOf(b.time)[1]+(b.sitting ? 0 : GRACE_MIN)<=minute).map(b=>String(b.id));
  if(missed.some(id=>!missedSeen.current.has(id))){for(const id of missed)missedSeen.current.add(id);runSchedule(0,'missed');}
  // Started and not checked off, its time just over: what's left is planned again (carryOver.ts).
  const unfinished=snapshot.blocks.filter(b=>b.sessionId && b.day===0 && !!b.time && b.state!=='Completed' && (b.focusedSeconds??0)>0 && !focusing(b) && rangeOf(b.time)[1]<=minute && !carriedTo(snapshot.sessions.find(s=>s.id===b.sessionId) ?? {id:'',todoId:''},snapshot.sessions)).map(b=>`rest:${b.id}`);
  if(unfinished.some(id=>!missedSeen.current.has(id))){for(const id of unfinished)missedSeen.current.add(id);runSchedule(0,'unfinished');}
  if(!planToday(held(snapshot.blocks),nowMinutes(),windowEnd,reclaimOpts(),snapshot.items).moved.length)return;
  // The moves themselves run in the reschedule queue, on the plan as read when their turn comes.
  await reschedule({kind:'reclaim',userId,reason:'missed-today',run:async()=>{
   let fresh:Snapshot;
   try{fresh=await readPlan(userId,origin,rangeRef.current,7);}catch{return;}
   if(fresh.calendarError || !mounted.current)return;
   const result=planToday(held(fresh.blocks),nowMinutes(),windowEnd,reclaimOpts(),fresh.items);
   if(result.held || !result.moved.length || editingPlan.current || writing.current)return;
   reclaimLock.current=true;writing.current=true;setBusy(true);setError('');
   try{await applyMoves(fresh,result,'reclaim');await reload();}
   catch(e){setError(e instanceof Error ? e.message : 'Could not update today’s plan.');}
   finally{reclaimLock.current=false;writing.current=false;setBusy(false);}
  }}).catch(()=>{});
 }
 async function change(id:string|number,state:PlanState,opts?:{deleteLoggedTime?:boolean}){
  const proposal=proposals.find(b=>b.id===id);
  if(proposal){await save({...proposal,state,...opts},true);return;}
  const block=snapshot?.blocks.find(b=>b.id===id);
  if(!block)throw new Error('Refresh to load this block.');
  if(!block.todoId){await save({...block,state});return;}
  if(writing.current||reclaimLock.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;setBusy(true);setError('');
  try{
   const fresh=await readPlan(userId,origin,rangeRef.current,7);
   const todo=fresh.todos.find(t=>t.id===block.todoId);
   if(!todo)throw new Error('This task no longer exists. Refresh your plan.');
   // One sitting of a scheduled task: checked off on its own; the task is done when nothing is left.
   const liveSitting=fresh.blocks.find(b=>String(b.id)===String(block.id));
   if(liveSitting?.sitting && liveSitting.sessionId){
    await setSittingDone(userId,fresh,todo,liveSitting.sessionId,state==='Completed');
    await storage.fetchAllTodos();await reload();runSchedule(300);
    return;
   }
   // Ran long only if Focus ran past the end: the block then ends when Focus
   // did. A late checkmark with no Focus just marks it done. The moves run in
   // the reschedule queue, on the plan as read when their turn comes.
   const activeNow=String(focusId())===String(block.id);
   const ranLong=state==='Completed' && await reschedule({kind:'overrun',userId,reason:'check-off',run:async()=>{
    const now=await readPlan(userId,origin,rangeRef.current,7);
    const live=now.blocks.find(b=>String(b.id)===String(block.id));
    const focusEnd=live ? focusEndMinutes(live,now.history,localDate(origin),activeNow) : null;
    const overrun=!now.calendarError ? overrunToday(now.blocks.filter(b=>b.day===0).map(b=>b.sitting ? {...b,external:true} : b),block.id,focusEnd,reclaimWindowEnd(storage.getSomaSettings()),reclaimOpts()) : null;
    if(!overrun?.moved.length)return false;
    return applyMoves(now,overrun,'overrun',block.id);
   }});
   if(!ranLong)await setTaskStatus(userId,fresh,todo,state==='Completed' ? 'done' : state==='Partially completed' ? 'in_progress' : 'nothing');
   await storage.fetchAllTodos();await reload();
   // What carries on from it comes off the plan, or goes back on (carryOver.ts).
   if(block.sessionId && fresh.sessions.filter(s=>s.todoId===todo.id).length>1)runSchedule(300);
  }
  catch(e){setError(e instanceof Error ? e.message : 'Could not save completion.');throw e;}finally{writing.current=false;setBusy(false);}
 }
 /** Read part of a block: its sections through `itemId` are done and the block
  *  is renamed to what was actually read; the rest goes back to open. */
 /** Delete in Edit plan: the block goes, and any suggestion Soma made about it. */
 async function remove(id:string|number,opts?:{task?:boolean}){
  if(writing.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;setBusy(true);setError('');
  try{
   const fresh=await readPlan(userId,origin,rangeRef.current,7);
   const target=fresh.blocks.find(b=>b.id===id);
   if(!target)throw new Error('This block changed elsewhere. Refresh and try again.');
   await deletePlanBlock(target,fresh.sessions,false,!!opts?.task);
   updateProposals(userId,items=>items.filter(p=>p.replaces!==id));
   await reload();
  }catch(e){setError(e instanceof Error ? e.message : 'Could not delete the block.');throw e;}
  finally{writing.current=false;setBusy(false);}
 }
 async function stoppedAt(id:string|number,itemId:string){
  const block=snapshot?.blocks.find(b=>b.id===id);
  if(!block?.todoId)throw new Error('Refresh to load this block.');
  if(writing.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;setBusy(true);setError('');
  try{
   const fresh=await readPlan(userId,origin,rangeRef.current,7);
   const todo=fresh.todos.find(t=>t.id===block.todoId);
   if(!todo)throw new Error('This task no longer exists. Refresh your plan.');
   const covered=coveredBy(fresh.items,todo.id);
   const {done}=await finishThrough(userId,fresh.items,todo.id,itemId);
   const text=retitle(todo.text,rangeLabel(covered),rangeLabel(done));
   if(todo.subjectId)await renameLoggedTime(userId,todo.subjectId,todo.text,text);
   await storage.saveTodo({...todo,text,status:'done'});
   await storage.fetchAllTodos();await reload();
  }catch(e){setError(e instanceof Error ? e.message : 'Could not save your progress.');throw e;}
  finally{writing.current=false;setBusy(false);}
 }
 async function propose(text:string,day:number,onReply?:(soFar:string)=>void){
  // A background move of today's plan takes a moment: wait for it rather
  // than turn the message away.
  for(let waited=0;reclaimLock.current && waited<10_000;waited+=200)await new Promise(r=>setTimeout(r,200));
  if(writing.current)throw new Error('Please wait for your plan to finish saving.');
  // Asked just after midnight, before the page has rolled over: Soma still
  // answers for today, and the day on screen keeps its date.
  const now=dateAt(new Date(),0),shift=Math.round((+now-+origin)/86_400_000);
  asking.current=true;
  let result:Awaited<ReturnType<typeof askSoma>>;
  try{result=await askSoma({userId,origin:now,text,history:conversation.current,selectedDay:Math.max(0,day-shift),activeBlockId:active?.id,conversationId:memory.id,onReply});}
  finally{asking.current=false;if(askedPending.current){askedPending.current=false;runSchedule();}}
  conversation.current=result.history;
  memory.history=result.history;
  const [asked,answered]=result.history.slice(-2);
  memory.display.push({role:'user',content:text,at:asked?.at},{role:'assistant',content:result.display,at:answered?.at,...(result.actions?.length ? {actions:result.actions} : {}),...(result.history[result.history.length-1]?.role==='assistant' ? {modelContent:result.history[result.history.length-1].content.slice(0,20000)} : {})});
  await mirrorToChatSession(memory).catch(()=>setError('Your reply is available here, but chat history could not be saved. Keep this page open.'));
  // Proposals live in this week; bring it back on screen if another is showing.
  if(result.proposedCount && rangeRef.current!==0)setRangeStart(0);
  // Drafts and events show as cards on the AI page, where this chat is kept too.
  const ready=result.actions?.length ? `\n\n${result.actions.map(a=>a.kind==='email' ? `Drafted email: "${a.subject}"` : `Calendar event: ${a.title}`).join('\n')}\nOpen the AI page to send or add ${result.actions.length===1 ? 'it' : 'them'}.` : '';
  return {reply:result.display+ready,day:result.showDay===undefined ? undefined : result.showDay+shift};
 }
 runRef.current=()=>{void runReclaim();};
 if(!snapshot)return error
  ? <div className={styles.loading}><p role="alert">{error}</p><button onClick={()=>{setError('');void reload().catch(e=>setError(e.message));}}>Retry dashboard</button></div>
  : <DashboardSkeleton/>;
 const active=timedBlock(snapshot.blocks);
 const weekdayName=(d:number)=>dateAt(origin,d).toLocaleDateString('en-US',{weekday:'long'});
 const pendingChange=new Map(proposals.filter(p=>p.replaces!==undefined).map(p=>[p.replaces,p]));
 const skipped=skippedKeys(userId);
 const blocks=snapshot.blocks.map(b=>{
  if(b.external && !b.manual && skipped.has(eventKey(b.id,localDate(dateAt(origin,b.day)))))return {...b,note:'Skipping'};
  const withTime=b.id===active?.id ? {...b,actualSeconds:(b.actualSeconds??0)+timer.elapsed} : b;
  const c=pendingChange.get(b.id);
  const retimed=c && (c.time!==b.time || c.day!==b.day);
  return c ? {...withTime,note:c.changeKind==='remove' ? 'Soma suggests deleting this' : c.changeKind==='complete' ? 'Soma suggests marking this done' : c.changeKind==='reopen' ? 'Soma suggests marking this not done' : c.changeKind==='progress' ? `Soma suggests: ${c.note}` : [c.title!==b.title ? `Soma suggests renaming this to "${c.title}"` : '',retimed ? `${c.title!==b.title ? 'and' : 'Soma suggests'} moving this to ${formatClockRange(c.time)}${c.day!==b.day ? ` ${weekdayName(c.day)}` : ''}` : ''].filter(Boolean).join(' ')} : withTime;
 });
 /** Catch-Up's plan or the yesterday card's: added as Soma's suggestions and accepted together, as Accept all does. */
 async function applyBatch(batch:PlanBlock[]){
  // In the reschedule queue (lib/reschedule.ts): after anything already
  // moving, and checked against the plan as it is then. A move that would
  // end after its work is due isn't made: it stays a card to accept or not
  // (placementRules.ts), and What changed says why.
  return reschedule({kind:'catch-up',userId,reason:'catch-up',run:async()=>{
   updateProposals(userId,items=>[...items,...batch]);
   const fresh=await readPlan(userId,origin,0,7);
   const start=+dateAt(origin,0),nowAbs=Math.round((Date.now()-start)/60000);
   const held:{block:PlanBlock;why:string}[]=[];
   const ok=batch.filter(b=>{
    if(b.replaces===undefined || b.changeKind!=='move' || !b.time)return true;
    const live=fresh.blocks.find(x=>x.id===b.replaces),t=live?.todoId ? fresh.todos.find(x=>x.id===live.todoId) : undefined,d=t && deadlineOf(t);
    if(!d)return true;
    const [a,z]=rangeOf(b.time),why=checkMoveAt({start:b.day*1440+a,end:b.day*1440+z,dueAbs:Math.round((+dueMoment(d)-start)/60000)},nowAbs);
    if(why)held.push({block:b,why});
    return !why;
   });
   if(held.length)void logMoves(userId,held.map(({block,why})=>({title:block.title,todoId:fresh.blocks.find(x=>x.id===block.replaces)?.todoId,to:null,trigger:'catch-up' as const,status:'needs-you' as const,reason:`Catch-Up wanted to move it but didn’t: ${why}. It’s waiting for you to accept or dismiss.`})));
   const failed=await applyAll(userId,origin,ok.map(b=>b.id),(b,o)=>save(b,true,o));
   return [...failed,...held.map(({block,why})=>({title:block.title,reason:why}))];
  }});
 }
 /**
  * The brain dump's +: the line goes on the plan in the first open time this
  * week that fits, as a block the student made, with no AI. Its course is
  * guessed from the words ("math pset" → MATH 221), else Personal; its length
  * is Plan it's estimate for work it can name (homework, reading…), else 30 min.
  * With no open time it goes on today's list without one.
  */
 /**
  * The brain dump's + (BrainDump.tsx): no AI. The course is guessed from the
  * words; the length from the student's past work of that kind in the course
  * (Plan it's estimate), else 30 minutes; the open times are the gaps in this
  * week's plan and calendar inside their study hours, as Plan it finds them,
  * shown with what's already on each day so the student can see the calendar.
  * The student confirms or changes each before it's added.
  */
 async function planDump(text:string):Promise<DumpPlanner>{
  if(!snapshot)throw new Error('Your plan is still loading.');
  const words=text.toLowerCase(), live=snapshot.subjects.filter(s=>!s.archived), history=snapshot.history;
  const guess=live.find(s=>words.includes(s.name.toLowerCase())) ?? live.find(s=>{const w=s.name.split(/\s+/)[0].toLowerCase();return w.length>=3 && /^[a-z]+$/.test(w) && new RegExp(`\\b${w}\\b`).test(words);});
  // Suggestions already waiting count as taken, as Plan it counts them.
  const plan=await readPlan(userId,origin,0,DUMP_DAYS);
  const waiting=getProposals(userId).filter(p=>p.time && p.replaces===undefined);
  const taken={...plan,blocks:[...plan.blocks,...waiting as unknown as Snapshot['blocks']]}, settings=storage.getSomaSettings(), at=new Date();
  const dayName=(day:number)=>day===0 ? 'Today' : day===1 ? 'Tomorrow' : dateAt(origin,day).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
  return {
   courses:live.map(s=>({id:s.id,name:s.name})),
   guess:guess?.id ?? null,
   estimate:courseId=>{
    const s=live.find(x=>x.id===courseId);
    // No course, or no kind of coursework in the words ("email prof"): a starting length for the block, not an estimate.
    if(!s || !kindOf(text))return {minutes:30,basis:'a starting length',starting:true};
    const e=estimateFor({title:text,subjectId:s.id,subjectName:s.name},{history,todos:snapshot.todos},canvasSnapshots());
    const basis=`work like this takes ${formatRange(e)}: ${e.explanation}`;
    return e.planningMinutes>120 ? {minutes:120,basis:`${basis}; one sitting is up to 2 hours`} : {minutes:e.planningMinutes,basis};
   },
   // The coming days as a calendar: what's already on each, and its open study
   // time. Both are a guide; the student can put it anywhere (2026-11-16).
   days:()=>freeTime(taken,origin,settings,at,DUMP_DAYS,5).map((d,day)=>({day,name:dayName(day),
     busy:taken.blocks.filter(b=>b.day===day && b.time && b.changeKind!=='remove').map(b=>{const [start,end]=rangeOf(b.time);return {title:b.title,start,end,external:!!b.external,suggested:b.state==='Proposal'};}).sort((a,b)=>a.start-b.start),
     free:d.free.map(f=>rangeOf(f))})),
   now:at.getHours()*60+at.getMinutes(),
   window:settings.studyWindow.off ? null : windowOf(settings.studyWindow),
   clock:minutes=>formatClock(clockOf(minutes)),
   add:async({courseId,minutes,slot})=>{
    const s=live.find(x=>x.id===courseId);
    const time=slot ? `${clockOf(slot.start)}–${clockOf((slot.start+minutes)%1440)}` : '';
    await save({id:Date.now(),title:text,subject:s?.name ?? 'Personal',time,minutes:slot ? minutes : 0,color:s ? toneOf(s.color) : 'blue',state:'Planned',day:slot?.day ?? 0,manual:true,...(slot ? {} : {estimatedMinutes:minutes})});
    return slot ? `for ${dayName(slot.day).replace(/^Today/,'today').replace(/^Tomorrow/,'tomorrow')}, ${formatClockRange(time)}` : 'to today’s list, with no set time';
   },
  };
 }
 /** Customize's Done: saved with the rest of the settings (merged, never replacing them), then kept in this browser's copy. */
 async function saveLayout(next:DashboardLayout){
  await storage.saveSettings({dashboardLayout:next,dashboardBrief:true});
  storage.setSomaSettings({...storage.getSomaSettings(),dashboardLayout:next,dashboardBrief:true});
  setLayout(next);
 }
 async function acceptAll(){
  const total=proposals.length;
  const failed=await applyAll(userId,origin,undefined,(b,o)=>save(b,true,o));
  // Say which change and why, not just a count, and not "the rest" when there were none.
  if(failed.length)setError(`${failed.length===total ? 'Nothing was saved:' : 'The rest were saved, but not'} ${failed.map(f=>`"${f.title}" (${f.reason.replace(/\.$/,'')})`).join(', ')}.`);
  else setError('');
 }
 // A course-site task Soma schedules shows on its due day too: its sittings sit
 // earlier, and without this the day it's due would look empty (2026-11-15).
 /** Days from today to the day a moment falls on. */
 const dueDay=(at:Date)=>{const midnight=new Date(at);midnight.setHours(0,0,0,0);return Math.round((midnight.getTime()-dateAt(origin,0).getTime())/86_400_000);};
 const taskDues=(()=>{
  const autoImported=storage.getSomaSettings().schedule?.autoImported ?? true,today=localDate(new Date()),start=dateAt(origin,0).getTime();
  return snapshot.todos.flatMap((t):DueCard[]=>{
   // `!= null`: a row with no Canvas link has assignment_id null, not undefined
   // (2026-11-15: every course-site task was skipped here, so Lab 10 never showed on its due day).
   // A finished one stays on its day, checked, as long as it was one Soma scheduled or imported.
   const finished=t.status==='done';
   if(t.assignmentId!=null || !t.dueDate || (finished ? !(t.kind || t.autoSchedule) : !isManaged(t,autoImported,today)))return [];
   const sittings=snapshot.sessions.filter(sn=>sn.todoId===t.id && sn.startTime);
   const at=dueMoment(deadlineOf(t)!),midnight=new Date(at);midnight.setHours(0,0,0,0);
   // With no session at all it already shows as an untimed block on its own date; skip only that case.
   if(!snapshot.sessions.some(sn=>sn.todoId===t.id) && t.date===localDate(midnight))return [];
   const day=Math.round((midnight.getTime()-start)/86_400_000);
   const subject=snapshot.subjects.find(sb=>sb.id===t.subjectId);
   if(day<0 || subject?.archived)return [];
   const seconds=snapshot.history.filter(h=>h.subject_id===t.subjectId && h.task_text===t.text).reduce((n,h)=>n+(h.duration_seconds||0),0);
   if(finished)return [{id:t.id,day,subject:subject?.name??'Personal',subjectId:t.subjectId,color:toneOf(subject?.color),title:t.text,dueAt:at.toISOString(),task:true as const,done:true as const}];
   const card={id:t.id,day,subject:subject?.name??'Personal',subjectId:t.subjectId,color:toneOf(subject?.color),title:t.text,dueAt:at.toISOString(),task:true as const,todoId:t.id,plan:{total:sittings.length,done:sittings.filter(sn=>sn.doneAt).length,minutes:Math.round(seconds/60)}};
   // Moved to the student's own deadline: a faint card stays where it was posted.
   const posted=dueMoment(t.dueDate),postedDay=dueDay(posted);
   if(!t.myDue || postedDay===day)return [t.myDue ? {...card,posted:posted.toISOString()} : card];
   return [{...card,posted:posted.toISOString()},...(postedDay>=0 ? [{...card,day:postedDay,dueAt:posted.toISOString(),ghost:true as const,mine:at.toISOString()}] : [])];
  });
 })();
 const dueCards:DueCard[]=[...taskDues,...due.flatMap((raw):DueCard[]=>{
  // Shown under the course its task is filed in, with that course's colour, like its sittings.
  const filed=snapshot.todos.find(t=>t.assignmentId===raw.id && t.status!=='done');
  const course=filed?.subjectId ? snapshot.subjects.find(sb=>sb.id===filed.subjectId) : undefined;
  const x=course ? {...raw,subject:course.name,subjectId:course.id,color:toneOf(course.color)} : raw;
  // Plan it's sittings for this assignment, and the time logged on them (or on the assignment itself).
  // Older Plan it sittings (tasks named after it); a task linked to the assignment itself isn't one (Stage 4E D3: its done record).
  const mine=snapshot.todos.filter(t=>t.subjectId===x.subjectId && t.assignmentId!==x.id && isSittingOf(t.text,x.title));
  const seconds=snapshot.history.filter(h=>h.subject_id===x.subjectId && isSittingOf(h.task_text??'',x.title)).reduce((n,h)=>n+(h.duration_seconds||0),0);
  // A scheduled task's sittings are its sessions; older Plan it sittings were tasks named "· 1 of 3".
  const task=snapshot.todos.find(t=>t.assignmentId===x.id && t.status!=='done');
  const sittings=task ? snapshot.sessions.filter(sn=>sn.todoId===task.id && sn.startTime) : [];
  const own0={...x,...(task ? {todoId:task.id} : {})};
  const card=sittings.length
   ? {...own0,plan:{total:sittings.length,done:sittings.filter(sn=>sn.doneAt).length,minutes:Math.round(seconds/60)}}
   : {...own0,plan:{total:mine.length,done:mine.filter(t=>t.status==='done').length,minutes:Math.round(seconds/60)}};
  if(!task?.myDue)return [card];
  // The student's own deadline: the card moves to that day, and a faint one stays on the posted day.
  const own=dueMoment(task.myDue),ownDay=dueDay(own);
  const moved={...card,day:ownDay,dueAt:own.toISOString(),posted:x.dueAt};
  return ownDay===x.day ? [moved] : [moved,{...card,ghost:true as const,mine:own.toISOString()}];
 }),...doneDue.map((raw):DueCard=>{
  const filed=snapshot.todos.find(t=>t.assignmentId===raw.id);
  const course=filed?.subjectId ? snapshot.subjects.find(sb=>sb.id===filed.subjectId) : undefined;
  const own=filed?.myDue ? dueMoment(filed.myDue) : null;
  return {...raw,...(course ? {subject:course.name,subjectId:course.id,color:toneOf(course.color)} : {}),...(own ? {day:dueDay(own),dueAt:own.toISOString()} : {}),done:true as const};
 })];
 /** The due work a block is time for: by its task, else by name in its course (older Plan it sittings). */
 const dueFor=(b:PlanBlock)=>{const live=b as Snapshot['blocks'][number];return live.external ? undefined : dueCards.find(x=>!x.ghost && !x.done && ((!!live.todoId && x.todoId===live.todoId) || (!!live.subjectId && x.subjectId===live.subjectId && isSittingOf(live.title,x.title))));};
 const alsoDone=snapshot.todos.filter(t=>t.status==='done' && t.assignmentId==null && !!t.dueDate && localDate(dueMoment(deadlineOf(t)!))===localDate(origin) && !dueCards.some(x=>x.id===t.id)).length;
 // Due today with no time set and no session: an Any time block, which has no due item of its own.
 const alsoDue=snapshot.blocks.filter(b=>b.day===0 && !b.time && !b.external && b.state!=='Completed' && !dueFor(b)).flatMap(b=>{const t=snapshot.todos.find(x=>x.id===b.todoId),d=t && deadlineOf(t);return d && localDate(dueMoment(d))===localDate(origin) ? [{id:String(b.id),title:b.title,subject:b.subject,dueAt:dueMoment(d).toISOString()}] : [];});
 // Tasks past due in the last week (Canvas's own come with the due cards).
 const taskOverdue=snapshot.todos.flatMap(t=>{if(t.status==='done' || t.assignmentId!=null || !t.dueDate)return [];const at=dueMoment(deadlineOf(t)!),away=Math.round((new Date(at.getFullYear(),at.getMonth(),at.getDate()).getTime()-dateAt(origin,0).getTime())/86_400_000);const sb=snapshot.subjects.find(x=>x.id===t.subjectId);return away<0 && away>=-7 && !sb?.archived ? [{id:t.id,title:t.text,subject:sb?.name??'Personal',dueAt:at.toISOString()}] : [];});
 /** Plan it's estimate for a due assignment (shared estimator); its own task, if any, never counts. */
 const planItEstimate=(target:PlanTarget)=>{const assignmentId=target.key.startsWith('canvas-') ? Number(target.key.slice(7)) : undefined;const todo=snapshot.todos.find(t=>assignmentId ? t.assignmentId===assignmentId : t.subjectId===target.subjectId && t.text===target.title);return estimateFor({taskId:todo?.id,title:target.title,subjectId:target.subjectId,subjectName:target.subject,assignmentId,canvasHost:todo?.canvasHost},snapshot,canvasSnapshots());};
 const guessLength=(text:string,subjectId?:string)=>{const sb=snapshot.subjects.find(x=>x.id===subjectId);return sb ? estimateFor({title:text,subjectId:sb.id,subjectName:sb.name},snapshot,canvasSnapshots()).planningMinutes : 60;};
 const pulseDays=Array.from({length:7},(_,i)=>snapshot.history.filter(h=>h.date===localDate(dateAt(origin,i-6))).reduce((n,h)=>n+Math.max(0,h.duration_seconds||0),0));
 const todayChanges=changesToday(changed,new Date());
 // Moved on from something not checked off: asked once, in the Focus card.
 const askedKey=`soma_focus_asked:${userId}`,asked=(()=>{try{return JSON.parse(localStorage.getItem(askedKey) ?? '[]') as string[];}catch{return [];}})();
 const answerId=(id:string)=>{try{localStorage.setItem(askedKey,JSON.stringify([...asked,id].slice(-50)));}catch{ /* asked again next time */ }};
 const before0=workedBefore({sessions:snapshot.sessions,todos:snapshot.todos,logs:snapshot.history,live:timer.activeSession ? {subjectId:timer.activeSession.subject.id,task:timer.activeSession.task} : null,since:+dateAt(origin,-1),now:Date.now()});
 const before=before0 && !asked.includes(before0.session.id) ? before0 : null;
 async function answerBefore(done:boolean,minutes?:number){
  if(!before0)return;
  if(writing.current||reclaimLock.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;
  try{
   const fresh=await readPlan(userId,origin,rangeRef.current,7);
   const todo=fresh.todos.find(t=>t.id===before0.todo.id);
   if(!todo)throw new Error('That task is gone. Refresh your plan.');
   if(done){
    // A step's block checks off that step; the task is done once every step is (2026-12-10).
    if(before0.session.stepId || isManaged(todo,storage.getSomaSettings().schedule?.autoImported ?? true,localDate(origin)))await setSittingDone(userId,fresh,todo,before0.session.id,true);
    else await setTaskStatus(userId,fresh,todo,'done');
   }else if(minutes){
    // How much more, said: the block that carries on takes that length, where it fits.
    const next=fresh.sessions.find(x=>x.id===carryId(before0.session.id) && x.todoId===todo.id);
    if(next && !next.doneAt){
     const at=firstOpen(userId,{...fresh,blocks:fresh.blocks.filter(b=>b.sessionId!==next.id)},origin,minutes);
     if(!at)throw new Error(`No open time for ${minutes} min in the next week.`);
     const {error}=await supabase.from('todo_sessions').update({date:localDate(at.start),start_time:at.start.toISOString(),end_time:at.end.toISOString()}).eq('id',next.id).eq('user_id',userId);
     if(error)throw new Error(error.message);
    }
   }
   answerId(before0.session.id);
   await storage.fetchAllTodos();await reload();
  }finally{writing.current=false;}
  runSchedule(300);
 }
 // How much is left (Stage 4C): asked once after Focus when an open task's
 // estimate ran out (replanning.ts remainingQuestion), one tab at a time.
 const deferredHere=storage.deferredHere(userId);
 const ask0=timer.activeSession ? null : remainingQuestion(tasksFrom(snapshot,userId).map(t=>{const d=deadlineOf(t.todo);return {id:t.todo.id,text:t.todo.text,status:t.todo.status,...(d ? {due:+dueMoment(d)} : {}),effort:t.effort,deferred:t.todo.remainingDeferred ?? deferredHere[t.todo.id]};}),{liveText:null,beforeTaskId:before?.todo.id ?? null});
 const ask=ask0 && claimQuestion(localStorage,userId,ask0.key,TAB_ID,Date.now()) ? ask0 : null;
 async function answerLeft(kind:'done'|'left'|'later',minutes?:number){
  if(!ask)return;
  if(writing.current||reclaimLock.current)throw new Error('Please wait for the current save to finish.');
  writing.current=true;
  try{
   const fresh=await readPlan(userId,origin,rangeRef.current,7);
   const todo=fresh.todos.find(t=>t.id===ask.id);
   if(!todo)throw new Error('That task is gone. Refresh your plan.');
   // Done: the usual finish (sittings ahead come off). Logged time and the original estimate stay.
   if(kind==='done'){await setTaskStatus(userId,fresh,todo,'done');await clearFutureSittings(userId,fresh.sessions.filter(sn=>sn.todoId===todo.id));}
   // An amount: what's left from now, apart from the estimate and the length.
   else if(kind==='left')await storage.setRemaining(todo.id,minutes!,ask.effort.progress);
   // Later: nothing changes but the question, which waits until something does.
   else await storage.deferRemaining(todo.id,ask.key);
   await storage.fetchAllTodos();await reload();
  }finally{writing.current=false;}
  if(kind!=='later')runSchedule(300,'remaining');
 }
 const liveMove=(b:PlanBlock)=>b.time ? moveOf(todayChanges,String(b.id),(()=>{const d=dateAt(origin,b.day);d.setHours(0,rangeOf(b.time)[0],0,0);return d;})()) : undefined;
 /** Today's next study block, on now or still to come: what the Focus card offers when it's idle. */
 const minuteNow=new Date().getHours()*60+new Date().getMinutes();
 const upNext=snapshot.blocks.filter(b=>b.day===0 && !b.external && b.time && b.state!=='Completed' && b.state!=='Proposal' && (([s,e])=>(e<s ? e+1440 : e)>minuteNow)(rangeOf(b.time))).sort((x,y)=>rangeOf(x.time)[0]-rangeOf(y.time)[0])[0];
 const focusOn=(b:PlanBlock)=>{const live=snapshot.blocks.find(x=>x.id===b.id),subject=snapshot.subjects.find(s=>s.id===live?.subjectId);if(subject)timer.startSession(subject,b.title,0);else setError('Choose a subject with Edit plan before starting focus.');};
 return <CatchUp key={localDate(origin)} onTasks={()=>navigate('/tasks')} userId={userId} origin={origin} onApply={applyBatch}>{slots=><><div className={styles.liveNotice} aria-live="polite">{error && <p role="alert">{error} <button disabled={busy} onClick={()=>{setError('');void reload().catch(e=>setError(e.message));}}>Refresh plan</button></p>}{snapshot.calendarError && <p role="alert">{snapshot.calendarError}</p>}{busy && <span>Saving your plan…</span>}</div><DashboardV2 key={localDate(origin)} runtime={{onEditingChange,initialConversation:memory.ui,onConversationChange:items=>{memory.ui=items;},blocks:[...blocks,...proposals],activeId:active?.id??null,timerActive:!!timer.activeSession,onSave:b=>save(b,b.state==='Proposal'),onState:change,onDismiss:id=>dismissProposal(userId,id),onStoppedAt:stoppedAt,onDelete:remove,onAcceptAll:acceptAll,looseNote:slots.note,
 preview:()=><PlanPreview moves={changed} atRisk={atRisk} onTasks={()=>navigate('/tasks')}/>,
 brief:d=><DailyBrief today={[...d.today,...alsoDue]} coming={d.coming} overdue={[...d.overdue,...taskOverdue]} done={d.done+alsoDone} worked={slots.worked}/>,
 blockNote:b=>{
  // A block that carries on from another, and the one it carries on from.
  const session=snapshot.sessions.find(x=>x.id===String(b.id)),clockAt=(iso:string)=>{const d=new Date(iso);return whenWords(d.toISOString(),new Date(),formatClock);};
  const from=session && carriedFrom(session,snapshot.sessions),to=session && carriedTo(session,snapshot.sessions);
  if(b.state!=='Completed' && from?.startTime)return `The rest of ${clockAt(from.startTime)}`;
  if(b.state!=='Completed' && to?.startTime && !to.doneAt)return `The rest is at ${clockAt(to.startTime)}`;
  const e=liveMove(b);return e && b.state==='Planned' && !(b.focusedSeconds??0) ? noteOf(e,new Date(),formatClock) : undefined;},
 placedByYou:b=>{const session=snapshot.sessions.find(x=>x.id===String(b.id));return !b.external && !!session && (!!session.pinned || pinnedKeys(userId).has(pinKey(session.todoId,session.date,b.time.split('–')[0])));},
 onPin:async(b,pin)=>{
  const session=snapshot.sessions.find(x=>x.id===String(b.id));if(!session)return;
  const key=pinKey(session.todoId,session.date,b.time.split('–')[0]);
  if(pin)pinBlock(userId,key);else unpinBlock(userId,key);
  // Until the pinned column exists, this browser's pin (and the account's marks) hold it.
  await setSittingPinned(userId,session.id,pin).catch(()=>undefined);
  await reload();
 },
 dueRank:x=>{const t=snapshot.todos.find(y=>y.id===x.id || y.assignmentId===x.id);return effectiveRank(t ? {...t,dueDate:x.dueAt} : {text:x.title,dueDate:x.dueAt,auto:autoOfAssignment(x.id,x.subjectId)});},
 blockUndo:b=>{const e=liveMove(b);return e && canUndo(e,new Date()) ? ()=>undoChange(e) : undefined;},
 looseKey:`soma_loose_left:${userId}:${localDate(origin)}`,
 looseEnds:edit=>{
  const stuck=[...needs].sort((a,b)=>(a.from?.start ?? '').localeCompare(b.from?.start ?? '')).map((e):LooseEnd=>{
   const b=e.sessionId ? snapshot.blocks.find(x=>x.sessionId===e.sessionId) : undefined;
   const [a,z]=b?.time ? rangeOf(b.time) : [0,0];
   const cut=b?.time ? shortenTo(a,z,snapshot.blocks.filter(x=>x.external && !x.manual && x.day===b.day && x.time && !skipped.has(eventKey(x.id,localDate(dateAt(origin,x.day))))).map(x=>rangeOf(x.time) as [number,number]),Math.max(15,storage.getSomaSettings().chunks?.min ?? 30)) : null;
   return {key:`stuck-${e.id}`,rank:urgencyOf(snapshot.todos.find(t=>t.id===e.todoId)),text:<><strong>{e.title}</strong>{e.from ? ` · ${whenWords(e.from.start,new Date(),formatClock)}` : ''}. {stuckReason(e.reason)}</>,suggest:b && cut ? {words:`Shorten to ${cut[1]-cut[0]} min`,onClick:()=>void (async()=>{try{await save({...b,time:`${clockOf(cut[0])}–${clockOf(cut[1]%1440)}`,minutes:cut[1]-cut[0]},false);await setMoveStatus(userId,e.id,'undone');}catch(err){setError(err instanceof Error ? err.message : 'Could not shorten it.');}})()} : b ? {words:'Change time',onClick:()=>edit(b)} : {words:'Open tasks',onClick:()=>navigate('/tasks')},onLeave:()=>void setMoveStatus(userId,e.id,'undone')};
  });
  const offer=ahead,clock=(d:Date)=>formatClock(`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`);
  const span=offer ? offer.opened>=60 ? `${Math.floor(offer.opened/60)}h${offer.opened%60 ? ` ${offer.opened%60}m` : ''}` : `${offer.opened} min` : '';
  // Time opened up: Soma never fills it by itself (2026-11-15).
  const getAhead:LooseEnd[]=offer ? [{key:'ahead',rank:Infinity,text:<>{span} opened up today. {offer.from ? <>Get ahead on <strong>{offer.title}</strong>? Its {offer.from.toLocaleDateString(undefined,{weekday:'short'})} {clock(offer.from)} sitting would move to {clock(offer.start)} today.</> : <><strong>{offer.title}</strong> doesn’t fit before it’s due. Put {Math.round((+offer.end-+offer.start)/60000)} min on it at {clock(offer.start)} today?</>}</>,suggest:{words:offer.from ? 'Move it to today' : 'Add it today',disabled:busy,onClick:()=>{setAhead(null);void (async()=>{try{await acceptAhead(userId,offer);await reload();runSchedule(300);}catch(e){setError(e instanceof Error ? e.message : 'Could not move it.');}})();}},onLeave:()=>{declineAhead(userId);setAhead(null);}}] : [];
  return [...stuck,...slots.ends,...getAhead];
 },
 rangeStart,initialDay:picked?.day,onRange:setRangeStart,onPropose:propose,dump:<BrainDump userId={userId} onPlan={planDump} onMakeTask={(text,courseId)=>new Promise<boolean>(resolve=>{detailDone.current=resolve;setDetail({seed:{title:text,...(courseId ? {subjectId:courseId} : {})}});})}/>,habits:<Habits/>,forecast:<WorkloadForecast userId={userId} variant="widget"/>,layout,onLayout:saveLayout,due:dueCards,dueFor,initialPlan:planFromDeadlines ?? undefined,planIt:{
  estimate:(target)=>{const e=planItEstimate(target);return {minutes:e.planningMinutes,range:formatRange(e),explanation:e.explanation};},
  place:async(target,choice)=>{
   const subject=snapshot.subjects.find(s=>s.id===target.subjectId);
   if(!subject)throw new Error('Add this course as a subject before planning it.');
   // Schedule it: the assignment becomes (or already is) a task Soma schedules, with this length.
   const todos=await storage.fetchAllTodos();
   const assignmentId=target.key.startsWith('canvas-') ? Number(target.key.slice(7)) : undefined;
   let existing=todos.find(t=>t.status!=='done' && (assignmentId ? t.assignmentId===assignmentId : t.subjectId===subject.id && t.text===target.title && !!t.dueDate));
   // Deleted earlier (Stage 4E D4): planning it again brings that task back, with its Focus time and first estimate.
   const gone=!existing && assignmentId ? storage.getDismissedTodos().find(t=>t.assignmentId===assignmentId && t.status!=='done') : undefined;
   if(gone){await storage.restoreTodo(gone.id);existing=storage.getTodos().find(t=>t.id===gone.id);}
   const todo=existing ? {...existing,estimatedMinutes:choice.minutes,dueDate:existing.dueDate ?? target.due,autoSchedule:true}
    : {id:crypto.randomUUID(),text:target.title,status:'nothing' as const,subjectId:subject.id,dueDate:target.due,estimatedMinutes:choice.minutes,autoSchedule:true,date:localDate(origin),kind:asTodoKind(kindOf(target.title)) ?? 'homework',...(assignmentId ? {assignmentId} : {})};
   await storage.saveTodo(todo);
   // Its first estimate, kept once (the length chosen here is the student's own, kept as estimatedMinutes).
   if(!existing?.originalEstimate && !loggedOn(todo,snapshot.history))void storage.recordOriginalEstimate(todo.id,originalFor(planItEstimate(target))).catch(()=>{});
   // Older Plan it suggestions for this assignment are replaced by the task's own sittings.
   updateProposals(userId,items=>items.filter(p=>!(p.note?.startsWith('Plan it') && isSittingOf(p.title,target.title))));
   const result=await rescheduleTasks(userId,'plan-it');
   const fresh=await reload();
   const placed=fresh.sessions.filter(sn=>sn.todoId===todo.id && sn.startTime && sn.endTime && !sn.doneAt && +new Date(sn.endTime)>Date.now()).sort((a,b)=>+new Date(a.startTime!)-+new Date(b.startTime!)).map(sn=>{const a=new Date(sn.startTime!),z=new Date(sn.endTime!);const hm=(d:Date)=>`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;return {title:todo.text,date:localDate(a),time:`${hm(a)}–${hm(z)}`};});
   const firstDay=placed.length ? Math.round((new Date(`${placed[0].date}T12:00:00`).getTime()-dateAt(origin,0).getTime())/86_400_000) : undefined;
   return {placed,short:result.atRisk[todo.id] ?? 0,finishBy:result.finishBy[todo.id],firstDay:firstDay!==undefined && firstDay<7 ? firstDay : undefined,error:result.skipped};
  },
  log:async(target,date,minutes,start)=>{
   const subject=snapshot.subjects.find(s=>s.id===target.subjectId);
   if(!subject)throw new Error('Add this course as a subject before logging time on it.');
   const at=/^([01]\d|2[0-3]):[0-5]\d$/.test(start??'') ? start! : '12:00';
   const from=new Date(`${date}T${at}:00`);
   writing.current=true;
   try{
    await storage.saveTimerSession({id:crypto.randomUUID(),subjectId:subject.id,task:target.title,startTime:from.toISOString(),endTime:new Date(from.getTime()+minutes*60000).toISOString(),durationSeconds:minutes*60},subject.name);
    await reload();
   }finally{writing.current=false;}
  },
 },onFocusDue:id=>{const x=[...taskDues,...due].find(d=>d.id===id);const subject=snapshot.subjects.find(s=>s.id===x?.subjectId);if(x&&subject)timer.startSession(subject,x.title,0);else setError('Add this course as a subject before starting focus on it.');},onKeepBoth:async id=>{
  // "Keep both": the student's block goes in, and what was in its way stays put.
  const card=proposals.find(p=>p.id===id);if(!card)return;
  // What it would have moved is kept by choice: pinned, so the scheduler leaves it too.
  for(const bump of card.bumps ?? []){
   const move=proposals.find(p=>p.id===bump),kept=move?.replaces!==undefined ? snapshot.blocks.find(b=>b.id===move.replaces) : undefined;
   if(kept?.todoId && kept.time)pinBlock(userId,pinKey(kept.todoId,localDate(dateAt(origin,kept.day)),kept.time.split('–')[0]));
   dismissProposal(userId,bump);
  }
  await save({...card,bumps:undefined,keepBoth:true,note:card.note?.replace(/(^|\s·\s)Moves [^·]* to make room/,'').replace(/^\s·\s/,'') || undefined},true);
 },duePanel:(id,close)=>{
  // A checked-off one opens too: its own task, done (2026-11-17).
  const linked=typeof id==='string' ? snapshot.todos.find(t=>t.id===id) : snapshot.todos.find(t=>t.assignmentId===id && t.status!=='done') ?? snapshot.todos.find(t=>t.assignmentId===id);
  const x=due.find(d=>d.id===id);
  const target:TaskDetailTarget|null=linked ? {todo:linked} : x ? {seed:{title:x.title,subjectId:x.subjectId,dueDate:x.dueAt,assignmentId:x.id}} : null;
  if(!target)return null;
  return <TaskDetail variant="panel" userId={userId} target={target} subjects={snapshot.subjects.filter(sb=>!sb.archived)} sessions={snapshot.sessions} guess={guessLength} onClose={saved=>{close();if(saved)void reload().catch(()=>{});}}/>;
 },onDueDone:id=>{
  // The check toggles: done keeps the card on its day, checked; again reopens it and Soma places it again.
  const finish=async(todo:Todo,done:boolean)=>{
   await setTaskStatus(userId,snapshot,todo,done ? 'done' : 'nothing');
   if(done)await clearFutureSittings(userId,snapshot.sessions.filter(sn=>sn.todoId===todo.id));
  };
  void (async()=>{
   try{
    if(typeof id==='string'){
     const todo=snapshot.todos.find(t=>t.id===id);if(!todo)return;
     await finish(todo,todo.status!=='done');
    }else{
     const marks={...storage.getAssignmentStatus()},done=marks[id]!=='done';
     if(done)marks[id]='done';else delete marks[id];
     storage.setAssignmentStatus(marks);
     // On the account too (Stage 4E D3): a task the student has is checked off; with none, Soma keeps a done record for it.
     const work=storage.getCachedAssignments().find(a=>a.id===id);
     const linked=work ? snapshot.todos.find(t=>linksTo(t,work)) : snapshot.todos.find(t=>t.assignmentId===id);
     if(linked && linked.id!==(work ? await completionIdFor(userId,work) : '') && (linked.status==='done')!==done)await finish(linked,done);
     else if(work)await recordCanvasDone(storage,userId,work,subjectForCourse(snapshot.subjects,work.courseId,work.courseName)?.id,done,snapshot.todos,localDate(origin));
     setDue(dueItems(origin));setDoneDue(doneDueItems(origin));window.dispatchEvent(new Event(CANVAS_CHANGED));
    }
    await storage.fetchAllTodos();await reload();runSchedule(300);
   }catch(e){setError(e instanceof Error ? e.message : 'Could not save that.');}
  })();
 },onFocus:b=>{const live=snapshot.blocks.find(x=>x.id===b.id);const subject=snapshot.subjects.find(s=>s.id===live?.subjectId);if(subject)timer.startSession(subject,b.title,0);else setError('Choose a subject with Edit plan before starting focus.');},pulseSeconds:pulseDays.reduce((a,b)=>a+b,0),pulseDays,subjectNames:snapshot.subjects.filter(s=>!s.archived).map(s=>s.name),usedColors:snapshot.subjects.map(s=>s.color),onEditSession:async(sessionId,minutes,startTime,date)=>{
 const row=snapshot.history.find(h=>h.id===sessionId);
 if(!row)throw new Error('That session is no longer there. Refresh and try again.');
 // Keep where it started unless the correction moved it, then let the length
 // decide the end, so start, end and duration always agree.
 const was=row.start_time ? new Date(utcIso(row.start_time)) : new Date(`${row.date}T12:00:00`);
 const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
 // A new day keeps the clock time unless a new one was typed.
 const day=date??row.date;
 const start=clock.test(startTime??'')
  ? new Date(`${day}T${startTime}:00`)
  : date ? (()=>{const [y,m,d]=date.split('-').map(Number);const moved=new Date(was);moved.setFullYear(y,m-1,d);return moved;})()
  : was;
 writing.current=true;
 try{
  await storage.updateTimerSession(sessionId,{startTime:start.toISOString(),endTime:new Date(start.getTime()+minutes*60000).toISOString(),durationSeconds:minutes*60});
  await reload();
 }finally{writing.current=false;}
},onDeleteSession:async(sessionId)=>{writing.current=true;try{await storage.deleteTimerSession(sessionId);await reload();}finally{writing.current=false;}},onAddSession:async(target,date,minutes,startTime)=>{
 const live=snapshot.blocks.find(x=>x.id===target.id);
 if(!live?.subjectId)throw new Error('Give this task a subject before adding study time.');
 const subject=snapshot.subjects.find(sn=>sn.id===live.subjectId);
 // A clock time the student typed wins. Otherwise sit the entry at the block's
 // planned start so it lands in the right part of Peak study hours; noon is the
 // fallback for an unscheduled task.
 const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
 const [planned]=live.time ? live.time.split('\u2013') : [];
 const at=clock.test(startTime??'') ? startTime! : clock.test(planned??'') ? planned : '12:00';
 const start=new Date(`${date}T${at}:00`);
 writing.current=true;
 try{
  await storage.saveTimerSession({id:crypto.randomUUID(),subjectId:live.subjectId,task:live.title,startTime:start.toISOString(),endTime:new Date(start.getTime()+minutes*60000).toISOString(),durationSeconds:minutes*60},subject?.name??live.subject);
  await reload();
 }finally{writing.current=false;}
},logsFor:(b)=>{const live=snapshot.blocks.find(x=>x.id===b.id);if(!live)return [];return snapshot.history.filter(h=>h.subject_id===live.subjectId && h.task_text===live.title && (h.duration_seconds||0)>0).map(h=>({id:h.id,date:h.date,minutes:Math.round((h.duration_seconds||0)/60),start:h.start_time?utcIso(h.start_time):undefined,end:h.end_time?utcIso(h.end_time):undefined}))
 // Newest first by when each session started; the date alone left same-day sessions in any order.
 .sort((a,c)=>new Date(c.start??`${c.date}T12:00:00`).getTime()-new Date(a.start??`${a.date}T12:00:00`).getTime());},focus:<section className={styles.focus} aria-label="Focus timer"><h2>Focus</h2>{before && <BeforeThis key={before.session.id} before={before} onDone={()=>answerBefore(true)} onMore={minutes=>answerBefore(false,minutes)}/>}{!before && ask && <LeftQuestion key={ask.key+ask.id} title={ask.text} did={Math.round(ask.effort.progress)} planned={Math.round(ask.effort.total)} onDone={()=>answerLeft('done')} onLeft={m=>answerLeft('left',m)} onLater={()=>answerLeft('later')}/>}{timer.activeSession && <p className={styles.description}>{timer.activeSession.subject.name}</p>}<h3>{timer.activeSession?.task??'Ready when you are'}</h3>{(timer.activeSession || !upNext) && <div className={styles.timer}>{String(Math.floor(timer.elapsed/60)).padStart(2,'0')}<span>:</span>{String(timer.elapsed%60).padStart(2,'0')}{timer.pausedSince!==null && <PausedFor since={timer.pausedSince} className={styles.pausedFor}/>}</div>}{timer.activeSession ? <div className={styles.focusActions}><button disabled={timer.saving || timer.savePending} onClick={()=>timer.isPaused ? timer.resumeSession() : timer.pauseSession()}>{timer.isPaused ? 'Resume' : 'Pause'}</button><button disabled={timer.saving} onClick={()=>void timer.stopSession()}>{timer.saving ? 'Saving…' : 'Stop & save'}</button></div> : upNext ? <div className={styles.focusNext}><span><b>{upNext.step ?? upNext.title}</b><small>{upNext.subject} · {rangeOf(upNext.time)[0]<=minuteNow ? 'Now' : formatClock(upNext.time.split('–')[0])}</small></span><button type="button" onClick={()=>focusOn(upNext)}>Start focus</button></div> : <p className={styles.description}>Choose Focus on a study block or a due assignment to begin.</p>}{timer.error && <p role="alert">{timer.error}</p>}<small>Actual work is tracked separately from your plan. Complete the task when it is finished.</small></section>}}/>{detail && <TaskDetail userId={userId} target={detail} subjects={snapshot.subjects.filter(sb=>!sb.archived)} sessions={snapshot.sessions}
  guess={guessLength}
  onClose={saved=>{setDetail(null);detailDone.current?.(saved);detailDone.current=null;if(saved)void reload().catch(()=>{});}}/>}</>}</CatchUp>;
}
