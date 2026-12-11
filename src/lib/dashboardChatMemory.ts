import type { AgentAction } from './agentActions';
type Turn={role:'user'|'assistant';content:string;at?:string};
/** `display` is what the AI page shows; a reply's drafts and events ride with it. */
export type DashboardChatMemory={userId:string;id:string;loadId:string;date:string;createdAt:string;history:Turn[];display:(Turn & {actions?:AgentAction[];modelContent?:string})[];ui:{role:string;text:string}[]};
const localDate=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
/**
 * The dashboard keeps one chat per day in the AI tab, not one per page load:
 * every page load that day adds its messages to the same chat (and the same
 * conversation note). The model still starts fresh on each page load.
 * New chats the student starts in the AI tab stay separate.
 */
export const dashboardChatId=(userId:string,date:string)=>`dashboard-${userId}-${date}`;
let current:DashboardChatMemory|undefined;
export function dashboardChatFor(userId:string,now=new Date()):DashboardChatMemory{
 if(current?.userId!==userId){const date=localDate(now);current={userId,id:dashboardChatId(userId,date),loadId:crypto.randomUUID(),date,createdAt:now.toISOString(),history:[],display:[],ui:[]};}
 return current;
}
