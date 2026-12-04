import type { Snapshot } from '../components/DashboardV2/liveData';
import type { PlanBlock } from '../components/DashboardV2/PlanEditor';
import type { SomaSettings } from './storage';
import { formatClock } from './timeFormat';
import { clockMinutes as minuteValue, clockOf, rangeOf, spanMinutes, windowOf } from './clockRange';
import { resolvePrefs } from './taskScheduler';
const dateAt=(origin:Date,day:number)=>{const d=new Date(origin);d.setDate(d.getDate()+day);return d;};
const localDate=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
/**
 * How far into the past a proposed start may sit. The prompt hands the model
 * currentTime to the minute and freeTime quantises open slots to 15 minutes, so
 * "start this now" arrives as a time that is already a few seconds or minutes
 * old by the time it is validated. Without this, that request could never be
 * satisfied at all.
 */
const START_GRACE_MS=15*60*1000;
/**
 * A day's study hours as [open, close] minutes from its midnight, or null on a
 * day off: Settings → Hours by day, else the usual study hours. Soma's own
 * placing used only the usual hours, so on 2026-12-04 a Friday that ends at
 * 7 PM got a reading block at 7–8 PM.
 */
export function studyWindowOn(settings:Pick<SomaSettings,'studyWindow'|'schedule'|'chunks'>,date:Date):[number,number]|null {
 return resolvePrefs(settings).windowFor(date.getDay());
}
/** The smallest piece Soma may split work into when it has to, in minutes (default 30). */
export function chunkSizes(settings:SomaSettings):{min:number}{
 return {min:Math.min(240,Math.max(15,Math.round(settings.chunks?.min ?? 30)))};
}
/**
 * Throws when a proposed block cannot be placed. With allowCommitmentOverlap, a
 * read-only calendar event (e.g. a lecture the student says they'll skip) no
 * longer blocks the proposal; its title is returned instead so the card can
 * show the overlap before the student accepts. Overlaps with the student's own
 * study sessions are always refused. With allowPastStart, the start may be in
 * the past: used when the student accepts a proposal, where the time they spent
 * reading it must not invalidate the block they are deliberately confirming.
 * checkStudyHours is off on Accept too: the hours were checked when Soma
 * proposed it, possibly stretched because the student said they'd stay up.
 */
/** The longest block Soma may size on its own; a time the student states may run to the editor's 12 hours. */
export const SOMA_MAX_MINUTES=240, STATED_MAX_MINUTES=720;
export function validateProposal(block:PlanBlock,snapshot:Snapshot,origin:Date,settings:SomaSettings,allowCommitmentOverlap=false,allowPastStart=false,checkStudyHours=true,maxMinutes=SOMA_MAX_MINUTES,allowOwnOverlap=false):string[] {
 if(snapshot.calendarError)throw new Error(snapshot.calendarError);
 const [start,end]=block.time.split('–');
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start??'') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end??''))throw new Error('Soma returned an invalid time. Ask for another proposal.');
 // An end before the start runs past midnight: 23:30–01:00 is 90 minutes.
 const span=spanMinutes(start,end),from=minuteValue(start),to=from+span,date=dateAt(origin,block.day);
 // "From now til 12" at 7 PM is five hours: the student said it, so it goes up to 12 hours.
 if(span<1 || span>maxMinutes)throw new Error(maxMinutes>SOMA_MAX_MINUTES ? 'A study block can run up to 12 hours.' : 'Soma sizes a block at 4 hours at most; give the times yourself for a longer one.');
 if(!allowPastStart && new Date(`${localDate(date)}T${start}:00`).getTime()<Date.now()-START_GRACE_MS)throw new Error('That start time has passed. Ask Soma for a new time.');
 const starts=new Date(`${localDate(date)}T${start}:00`),ends=new Date(starts.getTime()+span*60000);
 // allowOwnOverlap: the student chose "Keep both" on a card that offered to move what's there.
 if(!allowOwnOverlap && snapshot.sessions.some(s=>s.startTime && s.endTime && new Date(s.startTime)<ends && new Date(s.endTime)>starts))throw new Error('That time overlaps a scheduled session. Ask Soma for another time.');
 // Compared across days, so a block running past midnight meets the next morning's.
 const at=block.day*1440,overlapping=snapshot.blocks.filter(b=>{if(!b.time || b.id===block.id)return false;const [f,t]=rangeOf(b.time);return b.day*1440+f<at+to && b.day*1440+t>at+from;});
 const commitments=overlapping.filter(b=>b.external && !b.manual);
 const own=overlapping.filter(b=>!(b.external && !b.manual));
 if(own.length && !allowOwnOverlap)throw new Error(`That time overlaps ${own[0].title}. Ask Soma for another time.`);
 if(commitments.length && !allowCommitmentOverlap)throw new Error(`That time is during ${commitments[0].title} on your calendar. Ask Soma for another time, or say you're skipping it.`);
 // Inside that day's study hours, or in the after-midnight tail of the day before's.
 if(checkStudyHours && !settings.studyWindow.off){
  const today=studyWindowOn(settings,date),before=studyWindowOn(settings,dateAt(origin,block.day-1));
  const inside=(today && from>=today[0] && to<=today[1]) || (before && from+1440>=before[0] && to+1440<=before[1]);
  if(!inside)throw new Error(today ? `That time is outside your study hours${today[0]===windowOf(settings.studyWindow)[0] && today[1]===windowOf(settings.studyWindow)[1] ? '' : ` on ${date.toLocaleDateString('en-US',{weekday:'long'})}`} (${formatClock(clockOf(today[0]))}–${formatClock(clockOf(today[1]))}). Change them in Settings.` : 'That day is off in your study hours. Change them in Settings.');
 }
 return commitments.map(b=>b.title);
}

/**
 * Open time the student could study in, per day, from now onward: the study
 * window minus calendar events and planned blocks. Given to the model so it
 * picks real slots instead of guessing — it was proposing start times that had
 * already passed.
 */
export function freeTime(snapshot:Snapshot,origin:Date,settings:SomaSettings,now=new Date(),days=7,minMinutes=15):{date:string;free:string[]}[] {
 // Minutes counted from the first day's midnight, so study hours and blocks
 // that run past midnight carry on into the next day instead of being cut off.
 const base=new Date(origin);base.setHours(0,0,0,0);
 const nowAt=Math.ceil((now.getTime()-base.getTime())/60000/15)*15;
 const busy=snapshot.blocks.filter(b=>b.time).map(b=>{const [f,t]=rangeOf(b.time);return [b.day*1440+f,b.day*1440+t] as [number,number];}).sort((a,b)=>a[0]-b[0]);
 const out=Array.from({length:days},(_,day)=>({date:localDate(dateAt(base,day)),free:[] as string[]}));
 // With study hours off, time runs on through midnight: one window for the
 // whole stretch, so open time across 12 AM stays one slot.
 const windows:[number,number][]=settings.studyWindow.off ? [[0,days*1440]]
  // Each day's own hours (Hours by day); yesterday's may still be running after midnight.
  : Array.from({length:days+1},(_,i)=>i-1).flatMap((day):[number,number][]=>{const w=studyWindowOn(settings,dateAt(base,day));return w && (day>=0 || w[1]>1440) ? [[day*1440+w[0],day*1440+w[1]]] : [];});
 // A slot stays under a day long: "00:45–00:45" would read as no time at all.
 const add=(a:number,z:number)=>{for(let from=a;z-from>=minMinutes;){const to=Math.min(z,from+1435);const slot=out[Math.floor(from/1440)];if(slot)slot.free.push(`${clockOf(from)}–${clockOf(to)}`);from=to;}};
 for(const [start,end] of windows){
  let cursor=Math.max(start,nowAt);
  // Classes end at :59; free time starts at the next round five minutes.
  for(const [a,z] of busy){if(z<=cursor)continue;if(a>=end)break;add(cursor,Math.min(a,end));cursor=Math.max(cursor,Math.ceil(z/5)*5);}
  if(cursor<end)add(cursor,end);
 }
 return out;
}
