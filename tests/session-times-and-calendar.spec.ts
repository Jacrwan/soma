import { setEnd } from './end-time';
import { test, expect, type Page } from '@playwright/test';

/**
 * Recorded study time, and where it shows up.
 *
 * The calendar used to draw study time from `soma_blocks` in localStorage,
 * which only the focus timer ever wrote. A session added by hand never
 * appeared there, and deleting one left the block behind as a ghost. It now
 * draws from timer_sessions, the synced table every path writes.
 *
 * The block editor also showed a session's length but not when it ran, and
 * could only take a length when adding one.
 */

const account={id:'11111111-1111-4111-8111-111111111111',email:'student@example.com',aud:'authenticated',role:'authenticated',created_at:'2025-01-01T00:00:00Z',app_metadata:{},user_metadata:{}};
const day=new Date();
const date=`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
const iso=(time:string)=>new Date(`${date}T${time}:00`).toISOString();

async function setup(page:Page,{todos=[] as Record<string,unknown>[]}={}){
 const state={tables:{
  subjects:[{id:'biology',user_id:account.id,name:'Biology',color:'#66bb6a',archived:false},{id:'physics',user_id:account.id,name:'Physics',color:'#42a5f5',archived:false}],
  todos:[{id:'review',user_id:account.id,text:'Cell review',subject_id:'biology',status:'nothing',date,estimated_minutes:45},...todos],
  todo_sessions:[{id:'review-slot',user_id:account.id,todo_id:'review',date,start_time:iso('09:00'),end_time:iso('09:45')}],
  // One recorded session, with the clock times the timer writes.
  timer_sessions:[
   {id:'real',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('08:00'),end_time:iso('08:25'),duration_seconds:25*60},
  ] as Record<string,unknown>[],
  active_timer:[] as Record<string,unknown>[],
 } as Record<string,Record<string,unknown>[]>};

 // Before the day's blocks: later on, an unfinished one would be planned again.
 await page.clock.setFixedTime(new Date(`${date}T03:00:00`));
 await page.addInitScript(a=>{localStorage.setItem('sb-soma-regression-auth-token',JSON.stringify({access_token:'t',refresh_token:'r',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,user:a}));},account);
 await page.route('https://soma-regression.supabase.co/**',async route=>{
  const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').pop()!;
  if(url.pathname.includes('/auth/v1/'))return route.fulfill({json:account});
  if(table==='settings')return route.fulfill({json:{data:{onboardingCompleted:true,theme:'light'}}});
  if(req.method()==='GET'){
   let rows=state.tables[table]??[];
   for(const key of ['id','todo_id','date']){const f=url.searchParams.get(key);if(f?.startsWith('eq.'))rows=rows.filter(r=>String(r[key])===f.slice(3));}
   return route.fulfill({json:req.headers().accept?.includes('vnd.pgrst.object')?rows[0]??null:rows});
  }
  if(req.method()==='POST'){
   const row=req.postDataJSON();const items=Array.isArray(row)?row:[row];
   for(const item of items){const cur=state.tables[table]??[];state.tables[table]=[...cur.filter(r=>table==='active_timer'?r.user_id!==item.user_id:r.id!==item.id),item];}
  }else if(req.method()==='PATCH'){
   // Every eq filter must match: by id, or by user, course and title (logged time following its task).
   const eqs=[...url.searchParams].filter(([,v])=>v.startsWith('eq.')).map(([k,v])=>[k,v.slice(3)]);const body=req.postDataJSON();
   state.tables[table]=(state.tables[table]??[]).map(r=>eqs.length && eqs.every(([k,v])=>String(r[k])===v)?{...r,...body}:r);
  }else if(req.method()==='DELETE'){
   const id=url.searchParams.get('id')?.slice(3);
   state.tables[table]=id?(state.tables[table]??[]).filter(r=>r.id!==id):[];
  }
  return route.fulfill({json:null});
 });
 await page.route('**/api/stripe',r=>r.fulfill({json:{status:'active'}}));
 await page.route('**/api/google-calendar-events',r=>r.fulfill({json:{events:[],incomplete:false}}));
 await page.route('**/api/google-calendar-connections',r=>r.fulfill({json:{connections:[]}}));
 return state;
}

const openEditor=async(page:Page)=>{
 await page.goto('/dashboard');
 await page.getByRole('button', { name: 'Plan options' }).click(); await page.getByRole('menuitem', { name: 'Edit plan' }).click();
 await page.getByRole('button',{name:'Edit: Cell review',exact:true}).click();
 await expect(page.getByLabel('Past focus sessions')).toBeVisible();
};
const logs=(page:Page)=>page.getByLabel('Past focus sessions');
/** Recorded study time on the week view; the plan's own blocks are drawn beside it. */
const recorded=(page:Page)=>page.locator('[data-source=recorded]');


/** The week view is where study blocks and the all-day row are drawn. */
const openWeek=async(page:Page)=>{
 await page.goto('/calendar');
 await page.getByRole('button',{name:'Week',exact:true}).click();
};

test('a past session shows the clock times it ran, not just its length',async({page})=>{
 await setup(page);
 await openEditor(page);
 await expect(logs(page)).toContainText('25 min');
 // 08:00–08:25, rendered in the account's 12-hour default.
 await expect(logs(page)).toContainText('8:00 AM');
 await expect(logs(page)).toContainText('8:25 AM');
});

test('a session can be added as a start and end time',async({page})=>{
 const state=await setup(page);
 await openEditor(page);

 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel('Start',{exact:true}).fill('14:00');
 await setEnd(page.getByLabel('End',{exact:true}),'15:30');
 await expect(page.getByText('90 minutes.')).toBeVisible();
 await page.getByRole('button',{name:'Add session',exact:true}).click();

 await expect.poll(()=>state.tables.timer_sessions.length).toBe(2);
 const added=state.tables.timer_sessions.find(r=>r.id!=='real')!;
 expect(added.duration_seconds).toBe(90*60);
 expect(new Date(String(added.start_time)).getHours()).toBe(14);
 expect(new Date(String(added.end_time)).getHours()).toBe(15);
});

const ago=(n:number)=>{const d=new Date();d.setDate(d.getDate()-n);return d;};
const dayName=(d:Date)=>d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
const localDay=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

// Reported: a session added at 1 AM for the night before landed on the new day.
test('a session is added on the start date typed, and the end date follows it',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await expect(page.getByLabel('Start date',{exact:true})).toHaveValue(localDay(ago(0)));
 await page.getByLabel('Start date',{exact:true}).fill(localDay(ago(1)));
 await page.getByLabel('Start',{exact:true}).fill('21:18');
 await setEnd(page.getByLabel('End',{exact:true}),'23:35');
 // Same day as the start until the end passes midnight.
 await expect(page.getByLabel('End date',{exact:true})).toHaveValue(localDay(ago(1)));
 await expect(page.getByText(`${dayName(ago(1))} · 137 minutes.`)).toBeVisible();
 await setEnd(page.getByLabel('End',{exact:true}),'00:35');
 await expect(page.getByLabel('End date',{exact:true})).toHaveValue(localDay(ago(0)));
 await expect(page.getByText(/Ends 12:35 AM on .* · 197 minutes\./)).toBeVisible();
 await page.getByRole('button',{name:'Add session',exact:true}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(2);
 const added=state.tables.timer_sessions.find(r=>r.id!=='real')!;
 expect(added.date).toBe(localDay(ago(1)));
 expect(added.duration_seconds).toBe(197*60);
 expect(new Date(String(added.start_time)).getHours()).toBe(21);
});

test('an end date picked by hand allows a long overnight session and follows the start date',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel('Start date',{exact:true}).fill(localDay(ago(3)));
 await page.getByLabel('Start',{exact:true}).fill('15:00');
 await setEnd(page.getByLabel('End',{exact:true}),'14:00');
 // On its own, 3 PM to 2 PM is a typo: the end date stays on the start's day...
 await expect(page.getByLabel('End date',{exact:true})).toHaveValue(localDay(ago(3)));
 await expect(page.getByText(/End time must be later than start time/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Add session',exact:true})).toBeDisabled();
 // ...but with the end date set to the next day it is 23 hours.
 await page.getByLabel('End date',{exact:true}).fill(localDay(ago(2)));
 await expect(page.getByText(/· 1380 minutes\./)).toBeVisible();
 // Moving the start date carries the end date with it.
 await page.getByLabel('Start date',{exact:true}).fill(localDay(ago(5)));
 await expect(page.getByLabel('End date',{exact:true})).toHaveValue(localDay(ago(4)));
 // An end date before the start is refused.
 await page.getByLabel('End date',{exact:true}).fill(localDay(ago(6)));
 await expect(page.getByText(/The end must be after the start/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Add session',exact:true})).toBeDisabled();
 expect(state.tables.timer_sessions).toHaveLength(1);
});

test('adding by length takes a date too',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByLabel('Date',{exact:true}).fill(localDay(ago(5)));
 await page.getByRole('spinbutton',{name:'Minutes',exact:true}).fill('30');
 await expect(page.getByText(`${dayName(ago(5))} · 30 minutes.`)).toBeVisible();
 await page.getByRole('button',{name:'Add session',exact:true}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(2);
 expect(state.tables.timer_sessions.some(r=>r.date===localDay(ago(5)) && r.duration_seconds===30*60)).toBe(true);
});

test('editing a session can move it to another date, keeping or changing its times',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 const row=()=>state.tables.timer_sessions.find(r=>r.id==='real')!;

 // Length: same 8:00 start and 25 minutes, one day earlier.
 await page.getByRole('button',{name:/Edit the 25 minute session/}).click();
 await expect(page.getByLabel(/^Date of the session on/)).toHaveValue(localDay(ago(0)));
 await page.getByLabel(/^Date of the session on/).fill(localDay(ago(1)));
 await expect(page.getByText(`Moves to ${dayName(ago(1))} · 25 minutes.`)).toBeVisible();
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect.poll(()=>row().date).toBe(localDay(ago(1)));
 expect(new Date(String(row().start_time)).getHours()).toBe(8);
 expect(localDay(new Date(String(row().start_time)))).toBe(localDay(ago(1)));
 expect(row().duration_seconds).toBe(25*60);

 // Start and end on another date, past midnight.
 await page.getByRole('button',{name:/Edit the 25 minute session/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await expect(page.getByLabel(/^Start date on/)).toHaveValue(localDay(ago(1)));
 await page.getByLabel(/^Start date on/).fill(localDay(ago(4)));
 await page.getByLabel(/^Start time on/).fill('23:00');
 await setEnd(page.getByLabel(/^End time on/),'00:30');
 await expect(page.getByLabel(/^End date on/)).toHaveValue(localDay(ago(3)));
 await expect(page.getByText(/Ends 12:30 AM on .* · 90 minutes\./)).toBeVisible();
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect.poll(()=>row().date).toBe(localDay(ago(4)));
 expect(new Date(String(row().start_time)).getHours()).toBe(23);
 expect(row().duration_seconds).toBe(90*60);
});

test('an end time before the start is refused rather than saved',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel('Start',{exact:true}).fill('15:00');
 await setEnd(page.getByLabel('End',{exact:true}),'14:00');
 // 3 PM to 2 PM would be 23 hours: a typo, not an overnight session.
 await expect(page.getByText(/End time must be later than start time/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Add session',exact:true})).toBeDisabled();
 expect(state.tables.timer_sessions).toHaveLength(1);
});

test('adding by length still works',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('spinbutton',{name:'Minutes',exact:true}).fill('40');
 await page.getByRole('button',{name:'Add session',exact:true}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(2);
 expect(state.tables.timer_sessions.find(r=>r.id!=='real')!.duration_seconds).toBe(40*60);
});

test('correcting the length moves the end, not just the number',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Edit the 25 minute session/}).click();
 await page.getByRole('spinbutton',{name:/Minutes studied on/}).fill('50');
 await page.getByRole('button',{name:'Save',exact:true}).click();

 await expect.poll(()=>state.tables.timer_sessions[0].duration_seconds).toBe(50*60);
 // The bug: duration alone was written, leaving a session that claimed 50
 // minutes while still ending at 8:25 — so the calendar drew the old span.
 const row=state.tables.timer_sessions[0];
 expect(new Date(String(row.end_time)).getTime()-new Date(String(row.start_time)).getTime()).toBe(50*60*1000);
});

test('typing a new length shows the end time it lands on',async({page})=>{
 await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Edit the 25 minute session/}).click();

 // The session ran 8:00-8:25. The end follows the length as it is typed, so
 // the change is visible before it is saved.
 const row=page.getByLabel('Past focus sessions').getByRole('listitem').filter({hasText:'min'}).first();
 await expect(row).toContainText('8:00 AM – 8:25 AM');
 await page.getByRole('spinbutton',{name:/Minutes studied on/}).fill('50');
 await expect(row).toContainText('8:00 AM – 8:50 AM');
 await page.getByRole('spinbutton',{name:/Minutes studied on/}).fill('90');
 await expect(row).toContainText('8:00 AM – 9:30 AM');
});

test('a session can be corrected by when it ran',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Edit the 25 minute session/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel(/Start time on/).fill('10:00');
 await setEnd(page.getByLabel(/End time on/),'11:15');
 await expect(page.getByText('75 minutes.')).toBeVisible();
 await page.getByRole('button',{name:'Save',exact:true}).click();

 await expect.poll(()=>state.tables.timer_sessions[0].duration_seconds).toBe(75*60);
 const row=state.tables.timer_sessions[0];
 expect(new Date(String(row.start_time)).getHours()).toBe(10);
 expect(new Date(String(row.end_time)).getHours()).toBe(11);
});

test('a correction reaches the calendar',async({page})=>{
 await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Edit the 25 minute session/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel(/Start time on/).fill('10:00');
 await setEnd(page.getByLabel(/End time on/),'11:15');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(logs(page)).toContainText('75 minutes recorded on this task.');

 await openWeek(page);
 const block=recorded(page).first();
 await expect(block).toBeVisible();
 // Moved to 10:00, so it no longer sits where the 8:00 session was drawn.
 const top=await block.evaluate(el=>el.getBoundingClientRect().top);
 const eight=await page.getByText('8 AM').first().evaluate(el=>el.getBoundingClientRect().top);
 expect(top).toBeGreaterThan(eight);
});

// 2026-11-30: a block moved from Personal to Physics kept its logged time
// under Personal, so the calendar and Insights still showed Personal.
test('changing a block\'s course moves its logged time to that course',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByLabel('Subject',{exact:true}).selectOption('Physics');
 await page.getByRole('button',{name:'Save block',exact:true}).click();
 await expect.poll(()=>state.tables.todos.find(t=>t.id==='review')?.subject_id).toBe('physics');
 await expect.poll(()=>state.tables.timer_sessions.find(t=>t.id==='real')).toMatchObject({subject_id:'physics',subject_name:'Physics',task_text:'Cell review'});
});

test('a session added by hand appears on the calendar',async({page})=>{
 await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel('Start',{exact:true}).fill('14:00');
 await setEnd(page.getByLabel('End',{exact:true}),'15:30');
 await page.getByRole('button',{name:'Add session',exact:true}).click();
 await expect(logs(page)).toContainText('115 minutes recorded on this task.');

 // The bug: this never reached the calendar, which only drew timer blocks.
 await openWeek(page);
 await expect(recorded(page).first()).toBeVisible();
});

test('deleting a past session takes it off the calendar too',async({page})=>{
 const state=await setup(page);
 await openWeek(page);
 await expect(recorded(page).first()).toBeVisible();

 await openEditor(page);
 page.once('dialog',d=>void d.accept());
 await page.getByRole('button',{name:/Delete the 25 minute session/}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(0);

 // The ghost: the block stayed drawn after its session was gone.
 await openWeek(page);
 await expect(recorded(page)).toHaveCount(0);
});

/**
 * Resuming a task writes another timer_sessions row but only extends the
 * existing block, so one block covers several sessions. Drawing each session
 * separately turned one afternoon of study into a stack of slivers.
 */
test('a task resumed through the day draws once, not once per session',async({page})=>{
 const state=await setup(page);
 state.tables.timer_sessions=[
  {id:'s1',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('13:00'),end_time:iso('13:30'),duration_seconds:30*60},
  {id:'s2',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('13:40'),end_time:iso('14:10'),duration_seconds:30*60},
  {id:'s3',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('14:20'),end_time:iso('15:00'),duration_seconds:40*60},
 ];
 // The block the timer extended across all three, naming only the first.
 await page.addInitScript(({start,end})=>{
  localStorage.setItem('soma_blocks',JSON.stringify([
   {id:'block-1',subjectId:'biology',task:'Cell review',startTime:start,endTime:end,source:'manual',timerSessionId:'s1'},
  ]));
 },{start:iso('13:00'),end:iso('15:00')});

 await openWeek(page);
 await expect(recorded(page).first()).toBeVisible();
 await expect(recorded(page)).toHaveCount(1);
});

/**
 * The shape a real week actually has: a planned block, and the sessions that
 * were worked inside it. Drawing the block and each session separately is how
 * one afternoon became three crowded slivers.
 */
test('a block and the sessions worked inside it draw as one',async({page})=>{
 const state=await setup(page);
 state.tables.timer_sessions=[
  {id:'s1',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('14:19'),end_time:iso('14:35'),duration_seconds:16*60},
  {id:'s2',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('14:35'),end_time:iso('15:47'),duration_seconds:72*60},
 ];
 // The planned block covering them, carrying no session id of its own.
 await page.addInitScript(({start,end})=>{
  localStorage.setItem('soma_blocks',JSON.stringify([
   {id:'plan-1',subjectId:'biology',task:'Cell review',startTime:start,endTime:end,source:'manual'},
  ]));
 },{start:iso('14:12'),end:iso('16:00')});

 await openWeek(page);
 await expect(recorded(page).first()).toBeVisible();
 await expect(recorded(page)).toHaveCount(1);
});

test('two sittings on the same subject at different times stay separate',async({page})=>{
 const state=await setup(page);
 state.tables.timer_sessions=[
  {id:'afternoon',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Reading',date,start_time:iso('14:00'),end_time:iso('15:00'),duration_seconds:60*60},
  {id:'evening',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Homework',date,start_time:iso('19:47'),end_time:iso('22:00'),duration_seconds:133*60},
 ];
 await openWeek(page);
 await expect(recorded(page)).toHaveCount(2);
});

// Reported: an 11:36 PM–1:06 AM session on one task and a 1:06–1:27 AM session
// on another task in the same course drew as one block named for the first,
// "1h 51m studied", while that task had only 90 minutes recorded.
test('two tasks in the same course never draw as one block',async({page})=>{
 const state=await setup(page);
 state.tables.timer_sessions=[
  {id:'lists',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Linked lists',date,start_time:iso('13:00'),end_time:iso('14:30'),duration_seconds:90*60},
  // Starts as the first ends: the timer's copy of the first block reached it.
  {id:'midterm',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Practice midterm',date,start_time:iso('14:30'),end_time:iso('14:51'),duration_seconds:21*60},
  // Overlapping by a few minutes, as when one timer is started before the last is saved.
  {id:'dicts',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Dictionaries',date,start_time:iso('14:45'),end_time:iso('15:30'),duration_seconds:45*60},
 ];
 await page.addInitScript(({start,end})=>{
  localStorage.setItem('soma_blocks',JSON.stringify([
   {id:'timer-copy',subjectId:'biology',task:'Linked lists',startTime:start,endTime:end,source:'manual',timerSessionId:'lists'},
  ]));
 },{start:iso('13:00'),end:iso('14:30')});

 await openWeek(page);
 await expect(recorded(page)).toHaveCount(3);
 await recorded(page).filter({hasText:'Linked lists'}).click();
 await expect(page.getByText('1h 30m',{exact:true})).toBeVisible();
 await expect(page.getByText('2:30 PM',{exact:false}).first()).toBeVisible();
});

// Reported 2026-10-12: Tue Oct 6 showed the 9:20 PM and 9:31 PM Math sessions
// twice each, side by side, while Past sessions listed them once. The task had
// been renamed since: its sessions carried the new name, the timer's copies in
// this browser the old one, and a copy no longer counted as its own session.
test('a session is drawn once when its task was renamed after the timer recorded it',async({page})=>{
 const state=await setup(page);
 state.tables.timer_sessions=[
  {id:'short',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Math 53 Homework — Chapters 14.3, 14.4',date,start_time:iso('13:20'),end_time:iso('13:31'),duration_seconds:11*60},
  {id:'long',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Math 53 Homework — Chapters 14.3, 14.4',date,start_time:iso('13:31'),end_time:iso('15:21'),duration_seconds:110*60},
  // A different task in the same course is still its own block.
  {id:'other',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Practice midterm',date,start_time:iso('16:00'),end_time:iso('16:40'),duration_seconds:40*60},
 ];
 await page.addInitScript(({a,b,c,d,e})=>{
  localStorage.setItem('soma_blocks',JSON.stringify([
   // The timer's own copies, still under the name the task had that evening.
   {id:'copy-short',subjectId:'biology',task:'Math 53 Homework - Chapters 14.3–14.5',startTime:a,endTime:b,source:'manual',timerSessionId:'short'},
   {id:'copy-long',subjectId:'biology',task:'Math 53 Homework - Chapters 14.3–14.5',startTime:b,endTime:c,source:'manual',timerSessionId:'long'},
   // And one that differs only by a dash and capitals.
   {id:'copy-other',subjectId:'biology',task:'practice  midterm.',startTime:d,endTime:e,source:'manual'},
  ]));
 },{a:iso('13:20'),b:iso('13:31'),c:iso('15:21'),d:iso('16:00'),e:iso('16:40')});
 await openWeek(page);
 // The Math sitting (resumed once, so one stretch) and the midterm: two blocks, not six.
 await expect(recorded(page)).toHaveCount(2);
 await expect(recorded(page).filter({hasText:'14.3–14.5'})).toHaveCount(0);
 await recorded(page).filter({hasText:'14.3, 14.4'}).last().dispatchEvent('click');
 // The same minutes as Past sessions: 11 + 110.
 await expect(page.getByRole('dialog')).toContainText('1:20 PM');
 await expect(page.getByRole('dialog')).toContainText('3:21 PM');
 await expect(page.getByRole('dialog')).toContainText('2h 1m');
});

test('a failed session load leaves the calendar drawn, not emptied',async({page})=>{
 const state=await setup(page);
 await page.addInitScript(({start,end})=>{
  localStorage.setItem('soma_blocks',JSON.stringify([
   {id:'block-1',subjectId:'biology',task:'Cell review',startTime:start,endTime:end,source:'manual',timerSessionId:'real'},
  ]));
 },{start:iso('08:00'),end:iso('08:25')});
 // Suppressing a block because its session is missing must not happen when
 // the sessions simply could not be read.
 state.tables.timer_sessions=[];
 await page.route('https://soma-regression.supabase.co/rest/v1/timer_sessions**',r=>r.fulfill({status:500,json:{message:'unavailable'}}));

 await openWeek(page);
 await expect(recorded(page).first()).toBeVisible();
});

test('a deadline imported from a course site shows in the all-day row',async({page})=>{
 await setup(page,{todos:[
  {id:'lab3',user_id:account.id,text:'Lab 3',subject_id:'biology',status:'nothing',date,due_date:date},
 ]});
 await openWeek(page);
 // The chip itself, and again inside the panel it opens on hover.
 await expect(page.getByText('Lab 3').first()).toBeVisible();
 await expect(page.getByText('Lab 3')).toHaveCount(2);
});

// Reported: deleting a study block on the calendar left it drawn (now
// unclickable) and still listed under Past sessions. Delete only removed the
// calendar's local copy, not the recorded session behind it.
test('deleting study time on the calendar removes the session everywhere',async({page})=>{
 const state=await setup(page);
 // The timer's own local copy of the session, as the real app keeps.
 await page.addInitScript(({start,end})=>{localStorage.setItem('soma_blocks',JSON.stringify([{id:'copy',subjectId:'biology',task:'Cell review',startTime:start,endTime:end,source:'manual',timerSessionId:'real'}]));},{start:iso('08:00'),end:iso('08:25')});
 await openWeek(page);
 await recorded(page).first().click();
 await expect(page.getByRole('dialog')).toContainText('Studied');
 await expect(page.getByRole('dialog')).toContainText('25m');
 page.once('dialog',d=>void d.accept());
 await page.getByRole('button',{name:'Delete',exact:true}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(0);
 await expect(recorded(page)).toHaveCount(0);

 await openEditor(page);
 await expect(logs(page)).toContainText('No study time recorded on this task yet.');
});

test('a block drawn only from recorded sessions can be opened and deleted',async({page})=>{
 const state=await setup(page);
 await openWeek(page);
 await recorded(page).first().click();
 page.once('dialog',d=>void d.accept());
 await page.getByRole('button',{name:'Delete',exact:true}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(0);
});

// Reported: studying 10:36 PM to 1:41 AM showed as a 30-minute stub, nothing
// after midnight, and the details showed another block's times.
test('a session past midnight is drawn on both days, and its details show when it ran',async({page})=>{
 // Set before signing in, so the test session's expiry follows the same clock.
 await page.clock.install({time:new Date(`${date}T12:00:00`)});
 const state=await setup(page);
 const next=new Date(day);next.setDate(next.getDate()+1);
 const nextDate=`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`;
 state.tables.timer_sessions=[{id:'late',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('22:36'),end_time:new Date(`${nextDate}T01:41:00`).toISOString(),duration_seconds:177*60}];
 await openWeek(page);
 const blocks=recorded(page);
 // Sunday 10:36 PM–midnight is about 84 minutes; Monday midnight–1:41 AM about 101.
 const heights=await blocks.evaluateAll(els=>els.map(e=>Math.round(e.getBoundingClientRect().height)));
 if(day.getDay()!==6){
  expect(heights).toHaveLength(2);
  for(const h of heights)expect(h).toBeGreaterThan(60);
 }
 await blocks.first().click();
 await expect(page.getByRole('dialog')).toContainText('10:36 PM');
 await expect(page.getByRole('dialog')).toContainText('1:41 AM');
 await expect(page.getByRole('dialog')).toContainText('2h 57m');
});

// "when i logged time for a study block before the scheduled time and i check
// off on it the block itself like the timed section appears in the calendar
// but obviously the calendar should onl show the times that you logged study
// time right ?" (2026-10-12). The calendar drew a checked-off block at its
// planned time unless a session for that task started on the same day, so
// studying a block early, the day before, left its planned time showing too.
// It now draws recorded time only. This replaces "a finished past block from
// the plan shows on the calendar", on purpose.
test('nothing from the plan is drawn on the calendar: checked off or not, only logged time shows',async({page})=>{
 // Set before signing in, so the test session's expiry follows the same clock.
 await page.clock.install({time:new Date(`${date}T12:00:00`)});
 const state=await setup(page);
 const yesterday=new Date(new Date(`${date}T21:00:00`).getTime()-86_400_000);
 const yday=`${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`;
 state.tables.todos.push(
  // Planned for 10:40 this morning, studied last night instead, then checked off.
  {id:'early',user_id:account.id,text:'Physics Reading: 4.6 - 4.9',subject_id:'biology',status:'done',date},
  // Checked off with no time logged at all.
  {id:'no-log',user_id:account.id,text:'Skim the syllabus',subject_id:'biology',status:'done',date},
  {id:'later',user_id:account.id,text:'Later reading',subject_id:'biology',status:'nothing',date},
 );
 state.tables.todo_sessions.push(
  {id:'s-early',user_id:account.id,todo_id:'early',date,start_time:iso('10:40'),end_time:iso('11:45')},
  {id:'s-no-log',user_id:account.id,todo_id:'no-log',date,start_time:iso('08:00'),end_time:iso('08:30')},
  {id:'s-later',user_id:account.id,todo_id:'later',date,start_time:iso('15:00'),end_time:iso('16:00')},
 );
 state.tables.timer_sessions=[{id:'night-before',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Physics Reading: 4.6 - 4.9',date:yday,start_time:yesterday.toISOString(),end_time:new Date(yesterday.getTime()+50*60_000).toISOString(),duration_seconds:50*60}];
 await openWeek(page);
 // The one stretch that was studied, at the time it was studied. (The week
 // starts on Sunday, so on a Sunday last night is on the previous page.)
 const lastNightShown=day.getDay()!==0;
 await expect(recorded(page)).toHaveCount(lastNightShown ? 1 : 0);
 if(lastNightShown){
  await recorded(page).first().dispatchEvent('click');
  await expect(page.getByRole('dialog')).toContainText('9:00 PM');
  await expect(page.getByRole('dialog')).toContainText('9:50 PM');
  await expect(page.getByRole('dialog')).toContainText('50m');
  await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
 }
 // And no block at 10:40 AM, 8:00 AM or 3:00 PM: none of those were studied.
 await expect(page.locator('[data-source=plan]')).toHaveCount(0);
 const week=page.locator('[data-source=recorded],[data-source=plan]');
 await expect(week.filter({hasText:'Skim the syllabus'})).toHaveCount(0);
 await expect(week.filter({hasText:'Later reading'})).toHaveCount(0);
 await expect(week.filter({hasText:'Cell review'})).toHaveCount(0);
});

test('a finished block with time recorded shows the recorded time, not the plan',async({page})=>{
 // Set before signing in, so the test session's expiry follows the same clock.
 await page.clock.install({time:new Date(`${date}T12:00:00`)});
 const state=await setup(page);
 state.tables.todos[0].status='done';
 // Studied 9:05–9:40 inside the finished 9:00–9:45 Cell review block.
 state.tables.timer_sessions=[{id:'inside',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('09:05'),end_time:iso('09:40'),duration_seconds:35*60}];
 await openWeek(page);
 // What happened (9:05–9:40), the same as Past sessions, not the planned 9:00–9:45.
 await expect(page.locator('[data-source=plan]',{hasText:'Cell review'})).toHaveCount(0);
 await expect(recorded(page)).toHaveCount(1);
 await recorded(page).first().dispatchEvent('click');
 await expect(page.getByRole('dialog')).toContainText('9:05 AM');
 await expect(page.getByRole('dialog')).toContainText('9:40 AM');
});

// Reported: the CS 61A checkpoint was planned 6–8 PM (done) but studied
// 8:37–9:11 PM, and the calendar showed both; Physics HW 4 showed 9:00–10:03
// PM (plan and session blended) while Past sessions said 9:18–10:03.
test('the calendar shows when you actually studied, matching Past sessions',async({page})=>{
 await page.clock.install({time:new Date(`${date}T23:30:00`)});
 const state=await setup(page);
 state.tables.todos.push({id:'cp',user_id:account.id,text:'Project checkpoint',subject_id:'biology',status:'done',date});
 state.tables.todo_sessions.push({id:'s-cp',user_id:account.id,todo_id:'cp',date,start_time:iso('18:00'),end_time:iso('20:00')});
 state.tables.timer_sessions=[{id:'cp-real',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Project checkpoint',date,start_time:iso('20:37'),end_time:iso('21:11'),duration_seconds:34*60}];
 await openWeek(page);
 await expect(page.locator('[data-source=plan]',{hasText:'Project checkpoint'})).toHaveCount(0);
 await expect(recorded(page)).toHaveCount(1);
 await recorded(page).first().dispatchEvent('click');
 await expect(page.getByRole('dialog')).toContainText('8:37 PM');
 await expect(page.getByRole('dialog')).toContainText('9:11 PM');
 await expect(page.getByRole('dialog')).toContainText('34m');
});

// Reported: with a finished 10:30–11:45 PM block, the sessions around it
// (9:51 PM, and 10:36 PM running to 1:41 AM) vanished: recorded time that
// touched the block was hidden entirely. They're now one stretch.
test('sessions around a finished block show at their own times, past midnight too',async({page})=>{
 // After the block ends, so it counts as a finished past session. Set before
 // signing in, so the test session's expiry follows the same clock.
 await page.clock.install({time:new Date(`${date}T23:50:00`)});
 const state=await setup(page);
 const next=new Date(day);next.setDate(next.getDate()+1);
 const nextDate=`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`;
 state.tables.todos.push({id:'read',user_id:account.id,text:'Physics reading: 4.2–4.6',subject_id:'biology',status:'done',date});
 state.tables.todo_sessions.push({id:'s-read',user_id:account.id,todo_id:'read',date,start_time:iso('22:30'),end_time:iso('23:45')});
 state.tables.timer_sessions=[
  {id:'early',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Physics reading: 4.2–4.6',date,start_time:iso('21:51'),end_time:iso('22:36'),duration_seconds:45*60},
  {id:'late',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Physics reading: 4.2–4.6',date,start_time:iso('22:36'),end_time:new Date(`${nextDate}T01:41:00`).toISOString(),duration_seconds:177*60},
 ];
 await openWeek(page);
 if(day.getDay()===6)return;   // the next day is in another week
 // Not the planned 10:30–11:45 block: the two sessions, the late one on both days.
 await expect(page.locator('[data-source=plan]',{hasText:'Physics reading: 4.2–4.6'})).toHaveCount(0);
 await expect(recorded(page)).toHaveCount(3);
 const late=recorded(page).filter({hasText:'Physics reading: 4.2–4.6'}).nth(1);
 await late.dispatchEvent('click');
 await expect(page.getByRole('dialog')).toContainText('10:36 PM');
 await expect(page.getByRole('dialog')).toContainText('1:41 AM');
});

// Reported: adding a session from 11:25 PM to 12:35 AM said "End time must be
// later than start time". An end before the start is the next day.
test('a session can be added past midnight, ending the next day',async({page})=>{
 const state=await setup(page);
 await openEditor(page);
 await page.getByRole('button',{name:/Forgot to start the timer/}).click();
 await page.getByRole('button',{name:'Start and end',exact:true}).click();
 await page.getByLabel('Start',{exact:true}).fill('23:25');
 await setEnd(page.getByLabel('End',{exact:true}),'00:35');
 await expect(page.getByText(/Ends 12:35 AM on .* · 70 minutes\./)).toBeVisible();
 await page.getByRole('button',{name:'Add session',exact:true}).click();
 await expect.poll(()=>state.tables.timer_sessions.length).toBe(2);
 const row=state.tables.timer_sessions.find(r=>r.id!=='real')!;
 expect(row.duration_seconds).toBe(70*60);
 expect(new Date(String(row.end_time)).getTime()-new Date(String(row.start_time)).getTime()).toBe(70*60000);
 expect(new Date(String(row.start_time)).getHours()).toBe(23);
});

// Reported: Past sessions were in no particular order within a day.
test('past sessions are listed newest first by time, and a session past midnight names its end day',async({page})=>{
 const state=await setup(page);
 const next=new Date(day);next.setDate(next.getDate()+1);
 state.tables.timer_sessions=[
  {id:'a',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('14:42'),end_time:iso('15:17'),duration_seconds:35*60},
  {id:'b',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('13:03'),end_time:iso('13:52'),duration_seconds:49*60},
  {id:'c',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('23:25'),end_time:new Date(next.getFullYear(),next.getMonth(),next.getDate(),0,35).toISOString(),duration_seconds:70*60},
  {id:'d',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('15:17'),end_time:iso('15:53'),duration_seconds:36*60},
 ];
 await openEditor(page);
 const rows=await logs(page).locator('li').allInnerTexts();
 const order=rows.map(r=>r.match(/\d+ min/)?.[0]);
 expect(order.slice(0,4)).toEqual(['70 min','36 min','35 min','49 min']);
 const endDay=next.toLocaleDateString(undefined,{month:'short',day:'numeric'});
 expect(rows[0]).toContain(`– ${endDay} 12:35 AM`);
});

// "what happens to the calendar view when you pause the timer?" (2026-10-20).
// Pausing saves one session from Start to Stop that counts only the running
// time. The block was drawn solid, so a dinner break read as studied.
test('a paused stretch is drawn faint inside its session; a corrected session is drawn whole',async({page})=>{
 const state=await setup(page);
 state.tables.timer_sessions=[
  // 1:00 to 3:00, paused 1:40 to 2:20: 80 minutes studied.
  {id:'paused',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Cell review',date,start_time:iso('13:00'),end_time:iso('15:00'),duration_seconds:80*60,pauses:[[40*60,80*60]]},
  // Corrected by hand to 60 minutes since: the pause no longer adds up.
  {id:'edited',user_id:account.id,subject_id:'biology',subject_name:'Biology',task_text:'Essay',date,start_time:iso('17:00'),end_time:iso('19:00'),duration_seconds:60*60,pauses:[[10*60,30*60]]},
 ];
 await openWeek(page);
 const paused=recorded(page).filter({hasText:'Cell review'});
 await expect(paused).toHaveCount(1);
 const fill=await paused.evaluate(el=>getComputedStyle(el).backgroundImage);

 expect(fill).toContain('linear-gradient');
 // Faint from a third of the way down to two thirds.
 expect(fill).toMatch(/33\.3\d*%/);
 expect(fill).toMatch(/66\.6\d*%/);
 expect(await recorded(page).filter({hasText:'Essay'}).evaluate(el=>getComputedStyle(el).backgroundImage)).toBe('none');
 // Still the minutes it ran.
 await paused.dispatchEvent('click');
 await expect(page.getByRole('dialog')).toContainText('1h 20m');
});
