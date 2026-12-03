/// <reference types="node" />
import { createClient } from '@supabase/supabase-js';
import { loadMemoryContext, learnFromMessage } from './_memory';
import { waitUntil } from '@vercel/functions';
import { computeStatus } from './_trial';
import { isConnectedAppToken } from './_delegated';
import { recordUsage, type Usage } from './_usage';
import { budgetStatus, type BudgetStatus } from './_budget';
import { loadConversationNotes, noteFromChat, isConversationId } from './_notes';

export const config = { api: { bodyParser: { sizeLimit: '4.5mb' } } };
// Sonnet thinks before it answers; a whole day's plan can take over a minute.
export const maxDuration = 150;
type Authorization = { ok:true; userId:string; unlimited?:true } | { ok:false; status:number; error:string };

// Shared with Settings and the calendar limit, so they can't disagree about who has access.
export { computeStatus };

// Exported separately so database failures and entitlement decisions can be tested without network access.
export async function authorizeChat(admin:ReturnType<typeof createClient>,token:string,devEmail?:string):Promise<Authorization>{
 try {
  const {data:{user},error}=await admin.auth.getUser(token);
  if(error && (!error.status || error.status>=500))return {ok:false,status:503,error:'auth_service_unavailable'};
  if(error || !user)return {ok:false,status:401,error:'auth_required'};
  if(devEmail && user.email?.toLowerCase()===devEmail.trim().toLowerCase())return {ok:true,userId:user.id,unlimited:true};
  const {data:sub,error:lookupError}=await admin.from('subscriptions').select('*').eq('user_id',user.id).maybeSingle();
  if(lookupError)return {ok:false,status:503,error:'subscription_unavailable'};
  const status=sub ? computeStatus(sub) : 'free';
  if(!['trialing','trial_extended','active'].includes(status))return {ok:false,status:402,error:'subscription_required'};
  return {ok:true,userId:user.id};
 }catch{return {ok:false,status:503,error:'auth_service_unavailable'};}
}
export async function verifyUserAndSubscription(token:string):Promise<Authorization>{
 // The connector checks its own tokens (_mcp.ts); they don't work here.
 if(isConnectedAppToken(token))return {ok:false,status:403,error:'not_for_connected_apps'};
 const url=process.env.VITE_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url || !key)return {ok:false,status:503,error:'server_not_configured'};
 return authorizeChat(createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}}),token,process.env.DEVELOPER_EMAIL);
}

export async function defaultBudget(userId:string):Promise<BudgetStatus|null>{
 const url=process.env.VITE_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url || !key)return null;
 return budgetStatus(createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}}) as never,userId);
}

export function validateChatInput(body:unknown):string|null{
 if(!body || typeof body!=='object')return 'invalid_request';
 const {messages,systemPrompt,context,model,effort,purpose,conversationId,stream}=body as Record<string,unknown>;
 if(systemPrompt!==undefined && typeof systemPrompt!=='string')return 'invalid_system_prompt';
 // Streaming is for Soma's replies, which the student watches arrive.
 if(stream!==undefined && (stream!==true || model!=='sonnet' || purpose!==undefined))return 'invalid_stream';
 if(context!==undefined && typeof context!=='string')return 'invalid_context';
 if(model!==undefined && model!=='sonnet')return 'invalid_model';
 if(effort!==undefined && effort!=='low' && effort!=='medium')return 'invalid_effort';
 // 'triage' sorts a message: Haiku, with no memory and nothing learned.
 // Soma organizes; it doesn't write study material, so there is no other purpose.
 if(purpose!==undefined && purpose!=='triage')return 'invalid_purpose';
 if(purpose!==undefined && model!==undefined)return 'invalid_model';
 if(conversationId!==undefined && !isConversationId(conversationId))return 'invalid_conversation';
 if(!Array.isArray(messages) || !messages.length || messages.length>50)return 'invalid_messages';
 let chars=(typeof systemPrompt==='string' ? systemPrompt.length : 0)+(typeof context==='string' ? context.length : 0);
 for(const msg of messages){
  if(!msg || !['user','assistant'].includes(msg.role))return 'invalid_role';
  if(typeof msg.content==='string'){
   if(!msg.content.trim() || msg.content.length>(msg.role==='assistant' ? 32_000 : 10_000))return 'invalid_message_content';
   chars+=msg.content.length;continue;
  }
  if(!Array.isArray(msg.content) || !msg.content.length || msg.content.length>8)return 'invalid_message_content';
  for(const block of msg.content){
   if(block?.type==='text'){
    if(typeof block.text!=='string' || !block.text.trim() || block.text.length>10_000)return 'invalid_text_block';
    chars+=block.text.length;
   }else if(block?.type==='image' || block?.type==='document'){
    const src=block.source,types=block.type==='image' ? ['image/jpeg','image/png','image/gif','image/webp'] : ['application/pdf'];
    if(msg.role!=='user' || !src || src.type!=='base64' || !types.includes(src.media_type) || typeof src.data!=='string' || !src.data.length || src.data.length>6_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(src.data))return 'invalid_attachment';
   }else return 'unsupported_content_block';
  }
 }
 if(messages[messages.length-1].role!=='user')return 'last_message_must_be_user';
 return chars>600_000 ? 'context_too_long' : null;
}

const hits=new Map<string,number[]>();
function rateLimited(userId:string){
 const now=Date.now();
 // This is a per-instance burst guard; provider/account quotas are still required across instances.
 for(const [key,times] of hits)if(!times.length || now-times[times.length-1]>=60_000)hits.delete(key);
 if(hits.size>=10_000 && !hits.has(userId))return true;
 const times=(hits.get(userId)??[]).filter(t=>now-t<60_000);
 if(times.length>=20)return true;
 hits.set(userId,[...times,now]);return false;
}

/**
 * A streamed reply, passed on as it arrives: Anthropic's events in, a simpler
 * stream out, one line per event:
 *   data: {"t":"…"}                      more of the reply's text
 *   data: {"done":true,"stop_reason":…}  finished
 *   data: {"error":"…"}                  failed part-way (same codes as JSON errors)
 * Usage is counted from the stream's own totals, like any other reply, even
 * when it fails part-way.
 */
export async function relayStream(body:ReadableStream<Uint8Array>,res:any,hooks:{record:(model:string,usage:Usage)=>void;done:(text:string)=>void}){
 res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
 res.flushHeaders?.();
 const send=(o:unknown)=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 const reader=body.getReader(),decoder=new TextDecoder();
 let buffer='',text='',model='claude-sonnet-5-5',stop:string|undefined,usage:Usage={},failed='';
 try {
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   buffer+=decoder.decode(value,{stream:true});
   let cut;
   while((cut=buffer.indexOf('\n\n'))>=0){
    const event=buffer.slice(0,cut);buffer=buffer.slice(cut+2);
    const line=event.split('\n').find(l=>l.startsWith('data:'));
    if(!line)continue;
    let e:any;try{e=JSON.parse(line.slice(5).trim());}catch{continue;}
    if(e.type==='message_start'){model=e.message?.model??model;usage={...usage,...(e.message?.usage??{})};}
    else if(e.type==='content_block_delta' && e.delta?.type==='text_delta' && typeof e.delta.text==='string'){text+=e.delta.text;send({t:e.delta.text});}
    else if(e.type==='message_delta'){stop=e.delta?.stop_reason??stop;if(e.usage)usage={...usage,...e.usage};}
    else if(e.type==='error'){failed=e.error?.type==='overloaded_error' ? 'overloaded' : 'upstream_unavailable';}
   }
  }
 }catch(error){
  failed=error instanceof Error && ['TimeoutError','AbortError'].includes(error.name) ? 'request_timeout' : 'upstream_unavailable';
 }
 if(usage.input_tokens!==undefined || usage.output_tokens!==undefined)hooks.record(model,usage);
 if(!failed && stop==='max_tokens')failed='response_incomplete';
 if(!failed && !text.trim())failed='invalid_ai_response';
 if(failed)send({error:failed});
 else{send({done:true,stop_reason:stop});hooks.done(text);}
 res.end();
}

/** Replies a student may have under way at once here: each is checked against the budget before its cost is known. */
const UNDER_WAY_MAX=4;
const underWay=new Map<string,number>();
export function startReply(id:string):boolean{
 const n=underWay.get(id)??0;
 if(n>=UNDER_WAY_MAX)return false;
 underWay.set(id,n+1);
 return true;
}
export function endReply(id:string){
 const n=(underWay.get(id)??1)-1;
 if(n>0)underWay.set(id,n);else underWay.delete(id);
}

export function createChatHandler(deps:{authorize?:(token:string)=>Promise<Authorization>;request?:typeof fetch;apiKey?:()=>string|undefined;limited?:(id:string)=>boolean;memory?:(userId:string,query:string)=>Promise<string>;learn?:(userId:string,message:string,assistantContext:string,apiKey:string)=>Promise<void>;defer?:(task:Promise<unknown>)=>void;record?:(userId:string,kind:'reply'|'triage',model:string,usage:Usage)=>Promise<void>;budget?:(userId:string)=>Promise<BudgetStatus|null>;notes?:(userId:string,query:string,conversationId?:string)=>Promise<string>;noteChat?:(userId:string,conversationId:string,message:string,reply:string,apiKey:string)=>Promise<void>}={}){
 return async function handler(req:any,res:any){
  const origin=req.headers.origin;
  if(origin==='https://somastudy.app' || (process.env.NODE_ENV!=='production' && origin==='http://localhost:5173'))res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
  if(req.method==='OPTIONS')return res.status(204).end();
  if(req.method!=='POST')return res.status(405).json({error:'method_not_allowed'});
  const header=req.headers.authorization;
  const token=typeof header==='string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if(!token)return res.status(401).json({error:'auth_required'});
  const invalid=validateChatInput(req.body);
  if(invalid)return res.status(400).json({error:invalid});
  let started='';
  try {
   const auth=await (deps.authorize??verifyUserAndSubscription)(token);
   if(!auth.ok)return res.status(auth.status).json({error:auth.error});
   if((deps.limited??rateLimited)(auth.userId)){res.setHeader('Retry-After','60');return res.status(429).json({error:'rate_limit'});}
   if(!startReply(auth.userId)){res.setHeader('Retry-After','10');return res.status(429).json({error:'rate_limit'});}
   started=auth.userId;
   // Each plan includes a monthly AI budget; past it, Soma pauses until the
   // reset or a top-up. The owner's account (DEVELOPER_EMAIL) has no limit.
   if(!auth.unlimited){
    const budget=await (deps.budget??defaultBudget)(auth.userId);
    if(budget && budget.used>=budget.available)return res.status(402).json({error:'ai_budget_used',resetsAt:budget.resetsAt,trial:budget.trial});
   }
   const key=(deps.apiKey??(()=>process.env.ANTHROPIC_API_KEY))();
   if(!key)return res.status(503).json({error:'server_not_configured'});
   const {messages,systemPrompt,context,model,effort,purpose,conversationId,stream}=req.body;
   // The first pass that sorts a message (and answers small talk) needs no
   // memory, and learning from the message is left to the reply proper.
   const triage=purpose==='triage';
   const lastContent=messages[messages.length-1].content;
   const query=typeof lastContent==='string' ? lastContent : lastContent.filter((b:any)=>b.type==='text').map((b:any)=>b.text).join(' ');
   const savedMemory=triage ? '' : await (deps.memory??loadMemoryContext)(auth.userId,query);
   // Notes from earlier chats, only when they match what is being asked.
   const notes=triage ? '' : await (deps.notes??loadConversationNotes)(auth.userId,query,conversationId);
   // Prompt caching is a prefix match. systemPrompt (instructions, documents)
   // stays the same between messages, and so do the earlier turns of the chat;
   // the live plan (context) and memory (ranked per request) change every call.
   // They used to sit in the system prompt, ahead of the chat, so the chat was
   // re-billed in full every message. Now they ride on the newest message, after
   // a cache breakpoint on the turn before it, and the whole chat is read from
   // cache at a tenth of the price.
   const system=systemPrompt ? [{type:'text' as const,text:systemPrompt,cache_control:{type:'ephemeral' as const}}] : [];
   const live=[context,savedMemory,notes].filter((x):x is string=>typeof x==='string' && !!x.trim()).join('\n\n');
   const blocks=(content:unknown)=>typeof content==='string' ? [{type:'text',text:content}] : content as Record<string,unknown>[];
   const sent=messages.map((m:{role:string;content:unknown},i:number)=>{
    if(i===messages.length-1)return live ? {role:m.role,content:[{type:'text',text:live},...blocks(m.content)]} : m;
    if(i===messages.length-2){const b=blocks(m.content);return {role:m.role,content:b.map((x,j)=>j===b.length-1 ? {...x,cache_control:{type:'ephemeral'}} : x)};}
    return m;
   });
   // Soma's replies use Sonnet 5.5. Do not send `thinking`: on 5.5,
   // `between_tools` left the stream open until the 150s timeout (preview
   // stalled; production, which never sent it, was fine). `disabled` is a 400.
   // Adaptive thinking (omit the field) + low effort is what production uses.
   // A declined request falls back rather than failing (beta).
   const sonnet=model==='sonnet';
   const response=await (deps.request??fetch)('https://api.anthropic.com/v1/messages',{
    method:'POST',signal:AbortSignal.timeout(140_000),headers:{'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json',...(sonnet ? {'anthropic-beta':'server-side-fallback-2026-07-01'} : {})},
    body:JSON.stringify({model:sonnet ? 'claude-sonnet-5-5' : 'claude-haiku-4-5-20251001',max_tokens:sonnet ? 16000 : 8192,...(sonnet ? {output_config:{effort:effort==='low' ? 'low' : 'medium'},fallbacks:'default'} : {}),...(system.length ? {system} : {}),messages:sent,...(stream===true ? {stream:true} : {})}),
   });
   if(response.status===429)return res.status(429).json({error:'rate_limit'});
   if(response.status===529)return res.status(529).json({error:'overloaded'});
   const afterReply=(text:string)=>{
    // Learn from what the student said, after the reply is on its way. A failure
    // here must never affect the conversation, so it is detached and swallowed.
    const previous=messages.length>1 ? messages[messages.length-2] : null;
    const assistantContext=previous?.role==='assistant' ? (typeof previous.content==='string' ? previous.content : previous.content.filter((b:any)=>b.type==='text').map((b:any)=>b.text).join(' ')) : '';
    if(!triage)(deps.defer??waitUntil)((deps.learn??learnFromMessage)(auth.userId,query,assistantContext,key).catch(()=>{}));
    // This conversation's note, updated with what was just said.
    if(!triage && isConversationId(conversationId))(deps.defer??waitUntil)((deps.noteChat??noteFromChat)(auth.userId,conversationId,query,text,key).catch(()=>{}));
   };
   if(stream===true && response.ok && response.body)return await relayStream(response.body,res,{
    record:(model:string,usage:Usage)=>(deps.defer??waitUntil)((deps.record??recordUsage)(auth.userId,'reply',model,usage).catch(()=>{})),
    done:afterReply,
   });
   const data=await response.json().catch(()=>null) as {error?:{message?:string};content?:{type:string;text?:string}[];stop_reason?:string;model?:string;usage?:Usage}|null;
   if(!response.ok){
    if(response.status===400 && /too long|token|context/i.test(data?.error?.message??''))return res.status(400).json({error:'context_too_long'});
    console.error(JSON.stringify({endpoint:'/api/chat',event:'upstream_error',status:response.status}));
    return res.status(502).json({error:'upstream_unavailable'});
   }
   // Every billed reply is counted, including ones that fail below.
   if(data?.usage)(deps.defer??waitUntil)((deps.record??recordUsage)(auth.userId,triage ? 'triage' : 'reply',data.model ?? (sonnet ? 'claude-sonnet-5-5' : 'claude-haiku-4-5'),data.usage).catch(()=>{}));
   if(data?.stop_reason==='max_tokens')return res.status(502).json({error:'response_incomplete'});
   const text=data?.content?.filter(b=>b.type==='text' && typeof b.text==='string').map(b=>b.text).join('\n');
   if(!text?.trim())return res.status(502).json({error:'invalid_ai_response'});
   afterReply(text);
   return res.status(200).json({content:[{type:'text',text}],stop_reason:data?.stop_reason});
  }catch(error){
   const timedOut=error instanceof Error && ['TimeoutError','AbortError'].includes(error.name);
   return res.status(timedOut ? 504 : 503).json({error:timedOut ? 'request_timeout' : 'service_unavailable'});
  }finally{
   if(started)endReply(started);
  }
 };
}
export default createChatHandler();
