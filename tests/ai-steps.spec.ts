import {test,expect,type Page} from '@playwright/test';
import { triaged } from './triage';
import { readSteps, stepsLine, stepsNote } from '../src/lib/taskSteps';
const user={id:'11111111-1111-4111-8111-111111111111',email:'student@example.com',aud:'authenticated',role:'authenticated',created_at:'2025-01-01T00:00:00Z',app_metadata:{},user_metadata:{}};
const now=new Date();const date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
/** A task's steps, changed by telling Soma (2026-12-03): one card, saved on Accept only. */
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


const S=(title:string,minutes=30,done=false)=>({id:title.toLowerCase(),title,minutes,...(done?{done:true}:{})});
const read=(raw:unknown,cur=[S('Outline',45),S('Draft',90)])=>{let n=0;return readSteps(raw,cur,()=>`new${++n}`) as {steps:ReturnType<typeof S>[];error?:string};};

test('the list as it should be: steps keep who they are by name, or by what they were called',()=>{
 expect(read([{title:'draft'},{title:'Outline',minutes:60},{title:'Edit',minutes:20}]).steps).toEqual([{id:'draft',title:'draft',minutes:90},{id:'outline',title:'Outline',minutes:60},{id:'new1',title:'Edit',minutes:20}]);
 expect(read([{title:'Plan',was:'Outline'},{title:'Draft',done:true}]).steps).toEqual([{id:'outline',title:'Plan',minutes:45},{id:'draft',title:'Draft',minutes:90,done:true}]);
 expect(read([{title:'Draft',done:false}],[S('Draft',90,true)]).steps).toEqual([{id:'draft',title:'Draft',minutes:90}]);
 expect(read([]).steps).toEqual([]);
 expect(read([{title:'New',minutes:9999},{title:'Tiny',minutes:1}]).steps.map(s=>s.minutes)).toEqual([480,5]);
});
test('a list that can’t be used says why, and nothing is guessed',()=>{
 expect(read('x').error).toContain('weren’t a list');
 expect(read([{minutes:3}]).error).toContain('no name');
 expect(read([{title:'A'},{title:'a '}]).error).toContain('two steps');
 expect(read(Array.from({length:13},(_,i)=>({title:`s${i}`}))).error).toContain('up to 12');
});
test('the card says what changes, in words',()=>{
 const cur=[S('Outline',45),S('Draft',90)];
 expect(stepsNote(cur,[])).toBe('Clears its 2 steps. The task stays.');
 expect(stepsNote([],cur)).toBe('2 steps: Outline (45 min), Draft (90 min)');
 expect(stepsNote(cur,cur)).toBe('');
 expect(stepsNote(cur,read([{title:'Draft'},{title:'Plan',was:'Outline',minutes:30},{title:'Edit',minutes:20}]).steps)).toBe('Adds Edit (20 min) · Renames Outline to Plan · Plan: 45 to 30 min · New order: Draft, Plan, Edit');
 expect(stepsNote(cur,[{...cur[0],done:true},cur[1]])).toBe('Checks off Outline');
 expect(stepsNote(cur,[cur[0]])).toBe('Removes Draft');
 expect(stepsLine([S('Outline',45,true),S('Draft',90)])).toBe('1 Outline 45m done; 2 Draft 90m');
});

const plus=(n:number)=>{const d=new Date(now);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const essay=(x={})=>({id:'essay',user_id:user.id,text:'Essay 2',status:'nothing',date,subject_id:'biology',due_date:plus(4),kind:'homework',auto_schedule:true,steps:[S('Outline',45),S('Draft',90)],...x});
async function card(page:Page,state:Awaited<ReturnType<typeof setup>>,taskSteps:unknown[],text='change the steps of essay 2'){
 state.reply=JSON.stringify({reply:'Here you go.',taskSteps});
 await page.goto('/ai');await ask(page,text);
}
const saved=(state:Awaited<ReturnType<typeof setup>>,id='essay')=>(state.rows.todos.find(t=>t.id===id) as unknown as {steps:{title:string;minutes:number;done?:boolean}[]|null;status:string;estimated_minutes?:number});

test('Soma sees a task’s steps, and changes them on Accept only',async({page})=>{
 const state=await setup(page);state.rows.todos=[essay()];
 await card(page,state,[{id:'essay',steps:[{title:'Outline',minutes:30,done:true},{title:'Draft'},{title:'Proofread',minutes:20}]}]);
 await expect(page.getByText('Change steps')).toBeVisible();
 await expect(page.getByText(/Adds Proofread \(20 min\).*Outline: 45 to 30 min.*Checks off Outline/)).toBeVisible();
 expect(state.prompt).toContain('1 Outline 45m; 2 Draft 90m');
 expect(state.prompt).toContain('"taskSteps":[{"id":"task or block id"');
 expect(saved(state).steps).toHaveLength(2);
 await page.getByRole('button',{name:'Accept: Essay 2'}).click();
 await expect.poll(()=>saved(state).steps?.map(s=>[s.title,s.minutes,!!s.done])).toEqual([['Outline',30,true],['Draft',90,false],['Proofread',20,false]]);
 expect(saved(state)).toMatchObject({status:'in_progress',estimated_minutes:140});
});
test('clearing the steps keeps the task; every step done finishes it',async({page})=>{
 const state=await setup(page);state.rows.todos=[essay()];
 await card(page,state,[{id:'essay',steps:[]}],'clear the steps on essay 2');
 await expect(page.getByText('Clears its 2 steps. The task stays.')).toBeVisible();
 await page.getByRole('button',{name:'Accept: Essay 2'}).click();
 await expect.poll(()=>saved(state).steps ?? null).toBeNull();
 expect(saved(state).status).toBe('nothing');
 state.rows.todos=[essay()];
 await card(page,state,[{id:'essay',steps:[{title:'Outline',done:true},{title:'Draft',done:true}]}],'I finished both steps of essay 2');
 await page.getByRole('button',{name:'Accept: Essay 2'}).click();
 await expect.poll(()=>saved(state).status).toBe('done');
});
test('new work can be made in steps; without a due date Soma asks first',async({page})=>{
 const state=await setup(page);
 await card(page,state,[{title:'Lab report 3',subject:'Biology',steps:[{title:'Data',minutes:40},{title:'Write up',minutes:60}]}],'split lab report 3 into data and write up');
 await expect(page.getByText(/When is Lab report 3 due/)).toBeVisible();
 await expect(page.getByRole('button',{name:/^Accept/})).toHaveCount(0);
 await card(page,state,[{title:'Lab report 3',subject:'Biology',due:plus(3),steps:[{title:'Data',minutes:40},{title:'Write up',minutes:60}]}],'it is due in three days');
 await page.getByRole('button',{name:'Accept: Lab report 3'}).click();
 await expect.poll(()=>state.rows.todos.some(t=>t.text==='Lab report 3')).toBe(true);
 const made=state.rows.todos.find(t=>t.text==='Lab report 3') as unknown as Record<string,unknown>;
 expect(made).toMatchObject({due_date:plus(3),subject_id:'biology',auto_schedule:true,estimated_minutes:100});
 expect((made.steps as {title:string}[]).map(s=>s.title)).toEqual(['Data','Write up']);
});
test('steps changed since the card was made: refused, nothing overwritten',async({page})=>{
 const state=await setup(page);state.rows.todos=[essay()];
 await card(page,state,[{id:'essay',steps:[]}]);
 await expect(page.getByRole('button',{name:'Accept: Essay 2'})).toBeVisible();
 (state.rows.todos[0] as unknown as {steps:unknown}).steps=[S('Outline',45),S('Draft',90),S('Edit',20)];
 await page.getByRole('button',{name:'Accept: Essay 2'}).click();
 await expect(page.getByText(/have changed since Soma suggested this/).first()).toBeVisible();
 expect(saved(state).steps).toHaveLength(3);
});
test('"I finished the outline" checks off that step, not the whole essay',async({page})=>{
 const state=await setup(page);state.rows.todos=[essay()];
 state.reply=JSON.stringify({reply:'Nice.',changes:[{action:'complete',id:'essay'}]});
 await page.goto('/ai');await ask(page,'I finished the outline for essay 2');
 await expect(page.getByText('Checks off Outline')).toBeVisible();
 await page.getByRole('button',{name:'Accept: Essay 2'}).click();
 await expect.poll(()=>saved(state).steps?.map(s=>!!s.done)).toEqual([true,false]);
 expect(saved(state).status).toBe('in_progress');
});
