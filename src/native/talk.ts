/**
 * Ask Soma for the iPhone app: the same chats, the same assistant and the same
 * Accept as the website's page (src/components/AI/AITab.tsx). The chats are
 * the account's, so one started on a computer carries on here.
 */
import { storage } from '../lib/storage';
import { askSoma, applyAll, applyProposal, dismissProposal } from '../lib/assistant';
import { getProposals, resolutionOf } from '../lib/proposalStore';
import { aiErrorMessage } from '../lib/aiResponse';
import { budgetUsedUp, fetchAiBudget } from '../lib/aiBudget';
import { deepSyncStatus } from '../lib/canvasExtension';
import { getFeed } from '../lib/canvasFeed';
import { formatClockRange } from '../lib/timeFormat';
import { whenLabel, mailtoLink, type CalendarAction } from '../lib/agentActions';
import { hasAIAccess, type SubscriptionStatus } from '../lib/subscription';
import { listDocuments } from '../lib/documents';
import { supabase } from '../lib/supabase';
import { dateAt } from '../components/DashboardV2/liveData';
import type { PlanBlock } from '../components/DashboardV2/PlanEditor';
import type { ChatMessage, ChatSession } from '../types';
import { account, expose, say, tell, today } from './bridge';

let chats: ChatSession[] | null = null, owner = '';
const saves = new Map<string, Promise<void>>();
async function load(fresh = false) {
  const userId = await account();
  if (fresh || !chats || owner !== userId) { chats = await storage.fetchChatSessions(); owner = userId; }
  return userId;
}
const find = (id: string) => { const c = chats?.find(c => c.id === id); if (!c) throw new Error('changed_elsewhere'); return c; };
/** One save of a chat at a time, newest last. */
function keep(c: ChatSession) {
  const copy = structuredClone(c), who = owner;
  const next = (saves.get(c.id) ?? Promise.resolve()).catch(() => {}).then(() => storage.upsertChatSession(copy, who));
  saves.set(c.id, next);
  return next;
}

// ── What the app shows ──────────────────────────────────────────────────────
/** Replies from before Soma's answers were JSON carry their tags along. */
const plain = (s: string) => s.replace(/<(schedule|todos|createDoc|createSlides|soma-action|function_calls|raw|artifact)\b[^>]*>[\s\S]*?<\/[a-zA-Z-]+>/g, '').trim();
function when(p: PlanBlock) {
  const d = dateAt(new Date(), p.day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const change = { remove: `Delete, ${d}`, complete: 'Mark done', reopen: 'Mark not done', unread: 'Mark not read', steps: 'Change steps', habit: p.habitDone ? 'Check off habit' : 'Uncheck habit' } as Record<string, string>;
  return change[p.changeKind ?? ''] ?? `${d}, ${p.time ? formatClockRange(p.time) : 'any time'}`;
}
/** An hour long unless it says otherwise, and all day without a time: as its calendar file would have it. */
function moments(a: CalendarAction) {
  const from = new Date(`${a.date}T${a.start ?? '00:00'}:00`);
  let to = a.start && a.end && a.end > a.start ? new Date(`${a.date}T${a.end}:00`) : new Date(+from + 3_600_000);
  if (!a.start) to = from;
  return { start: from.toISOString(), end: to.toISOString(), allDay: !a.start };
}
function shown(m: ChatMessage) {
  const live = new Map(getProposals(owner).map(p => [p.id, p])), subjects = storage.getSubjects();
  return {
    id: m.id, mine: m.role === 'user', words: plain(m.content), at: m.at ?? null,
    offers: (m.proposals ?? []).map(was => {
      const p = live.get(was.id) ?? was;
      return {
        id: String(p.id), title: p.title, course: p.subject, color: subjects.find(s => s.name === p.subject)?.color ?? null, when: when(p), note: p.note ?? null,
        change: p.changeKind ?? 'add', state: live.has(p.id) ? 'open' : resolutionOf(p.id) ?? m.proposalStatus?.[String(p.id)] ?? 'gone',
      };
    }),
    emails: (m.actions ?? []).flatMap(a => a.kind === 'email' ? [{ to: a.to, subject: a.subject, body: a.body, why: a.why ?? null, link: mailtoLink(a) }] : []),
    events: (m.actions ?? []).flatMap(a => a.kind === 'calendar' ? [{ title: a.title, when: whenLabel(a), details: a.details ?? null, ...moments(a) }] : []),
  };
}
const view = (c: ChatSession) => ({ id: c.id, messages: c.messages.map(shown) });
const titleOf = (c: ChatSession) => c.messages.find(m => m.role === 'user')?.content.replace(/\s+/g, ' ').slice(0, 80) ?? 'New chat';

async function talks() {
  await load(true);
  void listDocuments().catch(() => {});   // so what Soma knows is ready before the first question
  return chats!.filter(c => c.messages.length).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(c => ({ id: c.id, title: titleOf(c), at: c.messages[c.messages.length - 1].at ?? c.createdAt }));
}
async function talk(id: string) { await load(); return view(find(id)); }
async function deleteTalk(id: string) { await load(); await storage.deleteChatSession(id); chats = chats!.filter(c => c.id !== id); return null; }

/** Whether Soma can be asked, how much of the month is used, and what to try first. */
async function talkReady() {
  await account();
  const { data: { session } } = await supabase.auth.getSession();
  const status = await fetch('/api/stripe', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'get-subscription' }), signal: AbortSignal.timeout(10_000) })
    .then(async r => r.ok ? (await r.json())?.status as SubscriptionStatus : 'unavailable').catch(() => 'unavailable');
  const budget = await fetchAiBudget().catch(() => null), day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  // Soma's own account has no plan to pay for (api/stripe.ts getAiBudget).
  const unlimited = !!budget && 'unlimited' in budget;
  const canvas = deepSyncStatus().length > 0 || !!getFeed();
  return {
    access: unlimited ? 'on' : status === 'unavailable' ? 'unknown' : hasAIAccess(status as SubscriptionStatus) ? 'on' : 'off', canvas,
    budget: budget && 'percent' in budget ? { percent: budget.percent, out: budgetUsedUp(budget), trial: budget.trial, until: day(budget.resetsAt) } : null,
    starters: canvas ? ['Plan my week', 'What’s due soon?', 'Help me focus today'] : ['Plan my day', 'What should I study first?'],
  };
}

const WORDS: Record<string, string> = {
  ai_budget_used: 'You’ve used your Soma for now. The line under the box says when it resets.',
  subscription_required: 'Asking Soma needs an active plan or trial.',
};
/** Sends a message and answers with the chat as it is then. The reply arrives in pieces as "reply" news before that. */
async function sendTalk(id: string | null, text: string) {
  const userId = await load(), now = new Date();
  let c = id ? find(id) : undefined;
  if (!c) {
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    c = { id: crypto.randomUUID(), date: day, title: now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), messages: [], createdAt: now.toISOString(), subjectKey: 'general' };
    chats = [c, ...chats!];
  }
  const history = c.messages.map(m => ({ role: m.role, content: m.modelContent ?? plain(m.content), ...(m.at ? { at: m.at } : {}) })).filter(m => m.content.trim());
  c.messages = [...c.messages, { id: crypto.randomUUID(), role: 'user', content: text, at: now.toISOString() }];
  const chat = c;
  tell('talk', view(chat));
  void keep(chat).catch(() => {});
  try {
    const r = await askSoma({ userId, origin: today(), text, history, conversationId: chat.id, onReply: words => tell('reply', { chat: chat.id, words }) });
    await storage.assertUser(userId);
    const made = getProposals(userId).filter(p => r.proposedIds.includes(p.id)), last = r.history[r.history.length - 1];
    chat.messages = [...chat.messages, { id: crypto.randomUUID(), role: 'assistant', content: r.display, modelContent: last.content, at: last.at, ...(made.length ? { proposals: made } : {}), ...(r.actions?.length ? { actions: r.actions } : {}) }];
  } catch (e) {
    chat.messages = [...chat.messages, { id: crypto.randomUUID(), role: 'assistant', content: WORDS[e instanceof Error ? e.message : ''] ?? aiErrorMessage(e), at: new Date().toISOString() }];
  }
  await keep(chat).catch(() => { throw say('Soma answered, but this chat could not be saved. Check your connection.'); });
  return view(chat);
}

/** Accept or dismiss what a reply offered. `ids` null means all of it that's still open. */
async function answerOffer(id: string, message: string, ids: string[] | null, accept: boolean) {
  const userId = await load(), c = find(id), m = c.messages.find(x => x.id === message);
  if (!m) throw new Error('changed_elsewhere');
  const open = getProposals(userId).filter(p => m.proposals?.some(x => x.id === p.id) && (!ids || ids.includes(String(p.id))));
  let problem: string | null = null;
  if (!accept) for (const p of open) dismissProposal(userId, p.id);
  else if (open.length === 1) {
    try { await applyProposal(userId, today(), { ...open[0], state: 'Planned' }); } catch (e) { problem = `${open[0].title}: ${aiErrorMessage(e)}`; }
  } else if (open.length) {
    const failed = await applyAll(userId, today(), open.map(p => p.id));
    if (failed.length) problem = `${failed.length === open.length ? 'Nothing was saved:' : 'The rest were saved, but not'} ${failed.map(f => `“${f.title}” (${f.reason.replace(/\.$/, '')})`).join(', ')}.`;
  }
  const status = { ...m.proposalStatus };
  for (const p of m.proposals ?? []) { const how = resolutionOf(p.id); if (how) status[String(p.id)] = how; }
  m.proposalStatus = status;
  void keep(c).catch(() => {});
  return { chat: view(c), problem };
}

expose({ talks, talk, deleteTalk, talkReady, sendTalk, answerOffer });
