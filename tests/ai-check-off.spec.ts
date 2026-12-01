import {test,expect,type Page} from '@playwright/test';
import { triaged } from './triage';
const user={id:'11111111-1111-4111-8111-111111111111',email:'student@example.com',aud:'authenticated',role:'authenticated',created_at:'2025-01-01T00:00:00Z',app_metadata:{},user_metadata:{}};
const now=new Date();const date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
async function setup(page:Page){
 const state={settings:{onboardingCompleted:true,theme:'light'} as Record<string,unknown>,user:{...user},reply:'' as string|((prompt:string)=>string),prompt:'',failTask:false,deletes:0,rows:{subjects:[{id:'biology',user_id:user.id,name:'Biology',color:'#66bb6a'}],todos:[{id:'original',user_id:user.id,text:'Existing task',status:'done',date,subject_id:'biology'}],todo_sessions:[],timer_sessions:[],chat_sessions:[],documents:[]} as Record<string,Record<string,unknown>[]>};
 await page.addInitScript(user=>localStorage.setItem('sb-soma-regression-auth-token',JSON.stringify({access_token:'test-token',refresh_token:'test-refresh',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,user})),user);
 await page.route('https://soma-regression.supabase.co/**',async route=>{
  const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').pop()!;
  if(url.pathname.includes('/auth/'))return route.fulfill({json:state.user});
  if(table==='settings'){if(req.method()==='POST'){Object.assign(state.settings,req.postDataJSON().data);return route.fulfill({json:null});}return route.fulfill({json:{data:state.settings}});}
  if(req.method()==='POST'){
   if(table==='todos' && state.failTask)return route.fulfill({status:500,json:{message:'Task database unavailable'}});
   const body=req.postDataJSON();const rows=Array.isArray(body)?body:[body];for(const row of rows)state.rows[table]=[...(state.rows[table]??[]).filter(r=>r.id!==row.id),row];return route.fulfill({json:null});
  }
  if(req.method()==='PATCH'){const ids=(url.searchParams.get('id')??'').replace(/^in\.\(|\)$/g,'').split(',');const body=req.postDataJSON();for(const r of state.rows[table]??[])if(ids.includes(String(r.id)))Object.assign(r,body);return route.fulfill({json:null});}
  if(req.method()==='DELETE'){state.deletes++;const id=url.searchParams.get('id')?.slice(3);const removed=(state.rows[table]??[]).filter(r=>r.id===id);state.rows[table]=(state.rows[table]??[]).filter(r=>r.id!==id);return route.fulfill({json:removed});}
  let rows=state.rows[table]??[];for(const key of ['user_id','id','todo_id','date']){const value=url.searchParams.get(key);if(value?.startsWith('eq.'))rows=rows.filter(r=>r[key]===value.slice(3));}
  return route.fulfill({json:req.headers().accept?.includes('vnd.pgrst.object') ? rows[0]??null : rows});
 });
 await page.route('**/api/stripe',route=>route.fulfill({json:{status:'active'}}));
 await page.route('**/api/google-calendar-events',route=>route.fulfill({json:{events:[],incomplete:false}}));
 await page.route('**/api/chat',route=>{ if (triaged(route)) return;state.prompt=(b=>`${b.systemPrompt}\n${b.context??""}`)(route.request().postDataJSON());return route.fulfill({json:{content:[{type:'text',text:typeof state.reply==='function' ? state.reply(state.prompt) : state.reply}],stop_reason:'end_turn'}});});
 return state;
}
async function ask(page:Page,text='Make a task list'){await page.getByPlaceholder('Message Soma…').fill(text);await page.getByRole('button',{name:'Send',exact:true}).click();}

const y=new Date(now);y.setDate(y.getDate()-1);const yesterday=`${y.getFullYear()}-${String(y.getMonth()+1).padStart(2,'0')}-${String(y.getDate()).padStart(2,'0')}`;

// Asked for on 2026-11-30: "make the ai be able to check off uncheck stuff",
// so the student can tell Soma anything they'd do with a tap.
test('Soma can uncheck a task that was checked off, on Accept only',async({page})=>{
 const state=await setup(page);state.reply=JSON.stringify({reply:'Unchecked it.',changes:[{action:'reopen',id:'original'}]});
 await page.goto('/ai');await ask(page,'uncheck my existing task, I did not finish it');
 await expect(page.getByRole('button',{name:'Accept: Existing task'})).toBeVisible();
 await expect(page.getByText('Mark not done')).toBeVisible();
 expect(state.rows.todos[0].status).toBe('done');
 await page.getByRole('button',{name:'Accept: Existing task'}).click();
 await expect.poll(()=>state.rows.todos[0].status).toBe('nothing');
});

test('"uncheck" from the model is read as reopen',async({page})=>{
 const state=await setup(page);state.reply=JSON.stringify({reply:'Unchecked it.',changes:[{action:'uncheck',id:'original'}]});
 await page.goto('/ai');await ask(page,'uncheck it');
 await page.getByRole('button',{name:'Accept: Existing task'}).click();
 await expect.poll(()=>state.rows.todos[0].status).toBe('nothing');
});

test('unchecking something not checked off proposes nothing',async({page})=>{
 const state=await setup(page);state.rows.todos[0].status='nothing';state.reply=JSON.stringify({reply:'Unchecked it.',changes:[{action:'reopen',id:'original'}]});
 await page.goto('/ai');await ask(page,'uncheck it');
 await expect(page.getByText('Unchecked it.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Accept: Existing task'})).toHaveCount(0);
 expect(state.rows.todos[0].status).toBe('nothing');
});

test("yesterday's checked-off work carries an id, so it can be unchecked",async({page})=>{
 const state=await setup(page);
 state.rows.todos=[{id:'essay',user_id:user.id,text:'Yesterday essay',status:'done',date:yesterday,subject_id:'biology'}];
 state.rows.todo_sessions=[{id:'s1',user_id:user.id,todo_id:'essay',date:yesterday,start_time:new Date(`${yesterday}T10:00:00`).toISOString(),end_time:new Date(`${yesterday}T11:00:00`).toISOString()}];
 state.reply=prompt=>{const id=/(b[0-9a-z]{6}) 10:00–11:00 Yesterday essay/.exec(prompt)?.[1];return JSON.stringify({reply:'Unchecked it.',changes:id ? [{action:'reopen',id}] : []});};
 await page.goto('/ai');await ask(page,"uncheck yesterday's essay");
 await expect(page.getByRole('button',{name:'Accept: Yesterday essay'})).toBeVisible();
 await page.getByRole('button',{name:'Accept: Yesterday essay'}).click();
 await expect.poll(()=>state.rows.todos[0].status).toBe('nothing');
});

test('the prompt tells Soma to check off what the student says is finished, and how to uncheck',async({page})=>{
 const state=await setup(page);state.reply=JSON.stringify({reply:'Hi.'});
 await page.goto('/ai');await ask(page,'hi');
 await expect(page.getByText('Hi.',{exact:true})).toBeVisible();
 expect(state.prompt).toContain('send "complete" in that same reply');
 expect(state.prompt).toContain('{"action":"reopen","id":"id from plan"}');
});

// Habits too (owner, 2026-11-30: "yes, habits next"). A card to accept, like every Soma change.
const habitsWith=(done:string[])=>({items:[{id:'gym',title:'Gym',perWeek:6}],done:{gym:done}});
const gymDone=(state:{settings:Record<string,unknown>})=>(state.settings.habits as {done:Record<string,string[]>}|undefined)?.done.gym;

test('Soma checks off a habit the student says they did, on Accept only',async({page})=>{
 const state=await setup(page);state.settings.habits=habitsWith([]);
 state.reply=JSON.stringify({reply:'Nice, checking off the gym.',habitChecks:[{habit:'gym',done:true}]});
 await page.goto('/ai');await ask(page,'went to the gym');
 await expect(page.getByRole('button',{name:'Accept: Gym'})).toBeVisible();
 expect(gymDone(state)).toEqual([]);
 await page.getByRole('button',{name:'Accept: Gym'}).click();
 await expect.poll(()=>gymDone(state)).toEqual([date]);
 expect(state.settings.theme).toBe('light');
});

test('Soma unchecks a habit',async({page})=>{
 const state=await setup(page);state.settings.habits=habitsWith([date]);
 state.reply=JSON.stringify({reply:'Unchecked the gym.',habitChecks:[{habit:'Gym',done:false}]});
 await page.goto('/ai');await ask(page,'uncheck the gym, I skipped it');
 await page.getByRole('button',{name:'Accept: Gym'}).click();
 await expect.poll(()=>gymDone(state)).toEqual([]);
});

test('a habit that is not on the list, or a future day, gets no card',async({page})=>{
 const state=await setup(page);state.settings.habits=habitsWith([]);
 const t=new Date(now);t.setDate(t.getDate()+1);const tomorrow=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
 state.reply=JSON.stringify({reply:'Done.',habitChecks:[{habit:'Swimming',done:true},{habit:'Gym',done:true,date:tomorrow}]});
 await page.goto('/ai');await ask(page,'check off swimming and tomorrow’s gym');
 await expect(page.getByText('Done.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/^Accept: /})).toHaveCount(0);
 expect(gymDone(state)).toEqual([]);
});

test('the prompt tells Soma how to check habits',async({page})=>{
 const state=await setup(page);state.settings.habits=habitsWith([]);state.reply=JSON.stringify({reply:'Hi.'});
 await page.goto('/ai');await ask(page,'hi');
 await expect(page.getByText('Hi.',{exact:true})).toBeVisible();
 expect(state.prompt).toContain('"habitChecks":[{"habit":"exact habit name","done":true,"date":"YYYY-MM-DD"}]');
 expect(state.prompt).not.toContain('They check habits off themselves');
});

// 60 days back and ahead (owner, 2026-11-30: "it should see insights and logged
// time and everything 60 days back and forth").
const dayOff=(n:number)=>{const d=new Date(now);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const idIn=(prompt:string,title:string)=>new RegExp(`(b[0-9a-z]{6}) [^"]*${title}`).exec(prompt)?.[1];

test('work checked off three weeks ago can be unchecked',async({page})=>{
 const state=await setup(page);const d=dayOff(-20);
 state.rows.todos=[{id:'old',user_id:user.id,text:'Old lab report',status:'done',date:d,subject_id:'biology'}];
 state.reply=prompt=>{const id=idIn(prompt,'Old lab report');return JSON.stringify({reply:'Unchecked it.',changes:id ? [{action:'reopen',id}] : []});};
 await page.goto('/ai');await ask(page,'uncheck the old lab report');
 await page.getByRole('button',{name:'Accept: Old lab report'}).click();
 await expect.poll(()=>state.rows.todos[0].status).toBe('nothing');
});

test('Soma sees work planned 8 to 60 days ahead and can check it off',async({page})=>{
 const state=await setup(page);const d=dayOff(25);
 state.rows.todos=[{id:'later',user_id:user.id,text:'Final project draft',status:'nothing',date:d,subject_id:'biology'}];
 state.rows.todo_sessions=[{id:'s9',user_id:user.id,todo_id:'later',date:d,start_time:new Date(`${d}T14:00:00`).toISOString(),end_time:new Date(`${d}T16:00:00`).toISOString()}];
 state.reply=prompt=>{const id=idIn(prompt,'Final project draft');return JSON.stringify({reply:'Checked off.',changes:id ? [{action:'complete',id}] : []});};
 await page.goto('/ai');await ask(page,'I already finished the final project draft');
 await expect(page.getByRole('button',{name:'Accept: Final project draft'})).toBeVisible();
 expect(state.prompt).toMatch(/"ahead":\{"[^"]+":\["b[0-9a-z]{6} 14:00–16:00 Final project draft · Biology"\]/);
 await page.getByRole('button',{name:'Accept: Final project draft'}).click();
 await expect.poll(()=>state.rows.todos[0].status).toBe('done');
});

test('Soma sees Focus time by week, as on Insights',async({page})=>{
 const state=await setup(page);
 state.rows.timer_sessions=[{id:'f1',user_id:user.id,subject_id:'biology',task_text:'Existing task',date,start_time:new Date(`${date}T09:00:00`).toISOString(),end_time:new Date(`${date}T09:45:00`).toISOString(),duration_seconds:2700}];
 state.reply=JSON.stringify({reply:'Hi.'});
 await page.goto('/ai');await ask(page,'how much did I study this week');
 await expect(page.getByText('Hi.',{exact:true})).toBeVisible();
 expect(state.prompt).toMatch(/"week of [^"]+ \(this week\)":"total 45m · Biology 45m"/);
 expect(state.prompt).toContain('studyWeeks (Focus time by week');
});

test('Soma can take reading sections back off',async({page})=>{
 const state=await setup(page);
 state.rows.course_items=['4.1','4.2','4.3'].map((label,position)=>({id:`c${position}`,user_id:user.id,subject_id:'biology',label,position,done_at:label==='4.3' ? null : new Date(now).toISOString(),todo_id:null}));
 state.reply=prompt=>{const id=/(i\d+) 4\.2/.exec(prompt)?.[1];return JSON.stringify({reply:'Took 4.2 back off.',changes:id ? [{action:'unread',from:id,through:id}] : []});};
 await page.goto('/ai');await ask(page,'I did not actually read 4.2');
 await expect(page.getByRole('button',{name:'Accept: Biology: not read 4.2'})).toBeVisible();
 expect(state.rows.course_items[1].done_at).not.toBeNull();
 await page.getByRole('button',{name:'Accept: Biology: not read 4.2'}).click();
 await expect.poll(()=>state.rows.course_items[1].done_at).toBeNull();
 expect(state.rows.course_items[0].done_at).not.toBeNull();
});
