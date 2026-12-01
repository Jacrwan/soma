import {test,expect,type Page} from '@playwright/test';
import { triaged } from './triage';
const user={id:'11111111-1111-4111-8111-111111111111',email:'student@example.com',aud:'authenticated',role:'authenticated',created_at:'2025-01-01T00:00:00Z',app_metadata:{},user_metadata:{}};
const now=new Date();const date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
async function setup(page:Page){
 const state={user:{...user},reply:'' as string|((prompt:string)=>string),prompt:'',failTask:false,deletes:0,rows:{subjects:[{id:'biology',user_id:user.id,name:'Biology',color:'#66bb6a'}],todos:[{id:'original',user_id:user.id,text:'Existing task',status:'done',date,subject_id:'biology'}],todo_sessions:[],timer_sessions:[],chat_sessions:[],documents:[]} as Record<string,Record<string,unknown>[]>};
 await page.addInitScript(user=>localStorage.setItem('sb-soma-regression-auth-token',JSON.stringify({access_token:'test-token',refresh_token:'test-refresh',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,user})),user);
 await page.route('https://soma-regression.supabase.co/**',async route=>{
  const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').pop()!;
  if(url.pathname.includes('/auth/'))return route.fulfill({json:state.user});
  if(table==='settings')return route.fulfill({json:{data:{onboardingCompleted:true,theme:'light'}}});
  if(req.method()==='POST'){
   if(table==='todos' && state.failTask)return route.fulfill({status:500,json:{message:'Task database unavailable'}});
   const body=req.postDataJSON();const rows=Array.isArray(body)?body:[body];for(const row of rows)state.rows[table]=[...(state.rows[table]??[]).filter(r=>r.id!==row.id),row];return route.fulfill({json:null});
  }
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
