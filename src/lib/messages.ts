/**
 * Messages (messages_migration.sql): direct messages between friends, and the
 * chat inside a study room. The database decides who may write to whom.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Person } from './friends';
import { lastSeen, remember } from './lastSeen';
import { nudged } from './rooms';

export const MESSAGE_MAX = 1000;
export type Message = {
  id: number; mine: boolean; text: string; at: string;
  /** Who wrote it, in a room. In a direct conversation it's the other person. */
  username?: string; name?: string;
};
export type Chat = Person & { unread: number; last: { mine: boolean; text: string; at: string } };
export type ChatsHome = { named: boolean; chats: Chat[] };
/** 'closed': the database isn't set up for it yet. */
export type ChatsState = { home: ChatsHome } | 'loading' | 'closed' | 'failed';
export const REASONS = { mean: 'Bullying or threats', sexual: 'Sexual', spam: 'Spam or a scam', other: 'Something else' } as const;
export type Reason = keyof typeof REASONS;
export type Place = 'direct' | 'room';

const LIST_MS = 30_000, LIVE_MS = 10_000, LOOK_MS = 3_000;
const missing = (e: { code?: string }) => e.code === 'PGRST202' || e.code === '42883';
async function client() { return (await import('./supabase')).supabase; }

// One copy of the list for the sidebar and the page, so they agree and ask once.
let owner = '', state: ChatsState = 'loading', busy = false;
const listeners = new Set<() => void>();
const set = (next: ChatsState) => {
  state = next;
  // Who and when, never what was written.
  if (typeof next === 'object') remember(owner, 'chats', { ...next.home, chats: next.home.chats.map(c => ({ ...c, last: { ...c.last, text: '' } })) });
  listeners.forEach(l => l());
};
/** The list as it was last time, until the answer is here. */
const before = (): ChatsState => { const kept = lastSeen<ChatsHome>('chats')?.value; return Array.isArray(kept?.chats) ? { home: kept } : 'loading'; };

export async function loadChats(): Promise<void> {
  if (busy || !owner) return;
  busy = true;
  const asked = owner;
  let next: ChatsState;
  try {
    const { data, error } = await (await client()).rpc('chats_home', undefined, { get: true });
    next = error ? (missing(error) ? 'closed' : 'failed') : Array.isArray((data as ChatsHome | null)?.chats) ? { home: data as ChatsHome } : 'closed';
  } catch { next = 'failed'; }
  busy = false;
  if (asked !== owner) { void loadChats(); return; }
  // A failed refresh keeps what's on the page.
  if (next === 'failed' && typeof state === 'object') return;
  set(next);
}

/** Kept up to date while in view, so a new message shows in the sidebar. `live`: sooner, for the page itself. */
export function useChats(userId: string, live = false): ChatsState {
  const now = useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => owner === userId ? state : 'loading');
  useEffect(() => {
    // Another account, or none: the last one's messages go first.
    if (owner !== userId) { owner = userId; opened.clear(); state = userId ? before() : 'loading'; listeners.forEach(l => l()); }
    if (!userId) return;
    void loadChats();
    const seen = () => { if (document.visibilityState === 'visible') void loadChats(); };
    const timer = window.setInterval(seen, live ? LIVE_MS : LIST_MS);
    document.addEventListener('visibilitychange', seen);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', seen); };
  }, [userId, live]);
  return now;
}
export const unreadIn = (s: ChatsState) => typeof s === 'object' ? s.home.chats.reduce((n, c) => n + c.unread, 0) : 0;

export const WORDS: Record<string, string> = {
  slow: 'That’s a lot of messages. Wait a minute and try again.',
  bad_text: `Messages are up to ${MESSAGE_MAX.toLocaleString('en-US')} characters.`,
  not_friends: 'You can only write to friends.',
  gone: 'This conversation isn’t open anymore.',
};
const FAILED = 'Couldn’t reach Soma. Check your connection.';
type Answer = { result?: string; mark?: string; messages?: Message[]; more?: boolean; can?: boolean; person?: Person & { school: string | null } };

export async function ask(fn: string, args: Record<string, unknown>, get = false): Promise<Answer> {
  let out: { data: unknown; error: { code?: string } | null };
  try { out = await (await client()).rpc(fn, args, { get }); } catch { throw new Error(FAILED); }
  if (out.error && missing(out.error)) return { result: 'closed' };
  if (out.error || !out.data || typeof out.data !== 'object') throw new Error(FAILED);
  return out.data as Answer;
}

/**
 * What the page has, brought up to date with the newest part of the
 * conversation. Older messages it already showed stay above it.
 */
export function join(had: Message[], newest: Message[], more: boolean): Message[] {
  return more && newest.length ? [...had.filter(m => m.id < newest[0].id), ...newest] : newest;
}

/** On its way, or not sent (`why`). */
export type Unsent = { key: string; text: string; why: string };
export type Talk = {
  /** 'gone': no conversation with them, or you left the room. */
  state: 'loading' | 'on' | 'closed' | 'gone' | 'failed';
  messages: Message[]; unsent: Unsent[];
  person: Answer['person'] | null;
  /** Whether you can write here. */
  can: boolean;
  /** There are older messages than the ones shown. */
  more: boolean;
  say: (text: string) => void; retry: (key: string) => void; drop: (key: string) => void;
  unsay: (id: number) => Promise<void>; older: () => Promise<void>; look: () => void;
};

type Shown = Pick<Talk, 'state' | 'messages' | 'person' | 'can' | 'more'>;
/** Conversations opened since the page loaded, so going back to one shows it at once. Only in memory, like every message. */
const opened = new Map<string, Shown>();

/** One conversation, while it's on screen: with a friend by username, or null for the room you're in. */
export function useTalk(who: string | null, onSaid?: () => void): Talk {
  const [now, setNow] = useState<Shown>(() => (who && opened.get(who)) || { state: 'loading', messages: [], person: null, can: true, more: false });
  const [unsent, setUnsent] = useState<Unsent[]>([]);
  // One request at a time, so an answer never undoes a newer one.
  const line = useRef<Promise<unknown>>(Promise.resolve()), waiting = useRef(0), mark = useRef<string | undefined>(undefined), live = useRef(true);
  const said = useRef(onSaid); said.current = onSaid;
  const next = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    waiting.current++;
    const p = line.current.then(job).finally(() => { waiting.current--; });
    line.current = p.catch(() => {});
    return p;
  }, []);

  useEffect(() => { if (who) { if (now.state === 'on') opened.set(who, now); else opened.delete(who); } }, [who, now]);

  const got = useCallback((a: Answer) => {
    if (!live.current || a.result === 'same') return;
    if (a.result === 'closed' || a.result === 'gone') { mark.current = undefined; setNow(n => ({ ...n, state: a.result as 'closed' | 'gone', messages: [] })); return; }
    if (!a.messages) return;
    mark.current = a.mark;
    // A room answers with its newest 100 and never has older ones to ask for.
    const more = a.more ?? a.messages.length >= 100, list = a.messages;
    setNow(n => {
      const kept = join(n.messages, list, more), longer = kept.length > list.length;
      return { state: 'on', messages: kept, person: a.person ?? null, can: a.can ?? true, more: who !== null && (longer ? n.more : more) };
    });
  }, [who]);

  const look = useCallback(() => {
    if (waiting.current) return;
    void next(() => who === null ? ask('room_chat', { p_mark: mark.current }, true) : ask('chat_open', { p_who: who, p_mark: mark.current }))
      .then(a => { got(a); if (who !== null && a.result === 'done') void loadChats(); /* it's read now */ })
      .catch(() => { if (live.current) setNow(n => n.state === 'loading' ? { ...n, state: 'failed' } : n); });
  }, [who, next, got]);

  useEffect(() => {
    live.current = true; look();
    const seen = () => { if (document.visibilityState === 'visible') look(); };
    const timer = window.setInterval(seen, LOOK_MS);
    document.addEventListener('visibilitychange', seen);
    if (who === null) nudged.add(look);
    return () => { live.current = false; nudged.delete(look); window.clearInterval(timer); document.removeEventListener('visibilitychange', seen); };
  }, [look, who]);

  const send = useCallback((m: Unsent) => {
    void next(() => who === null ? ask('room_say', { p_body: m.text, p_key: m.key }) : ask('chat_say', { p_who: who, p_body: m.text, p_key: m.key })).then(a => {
      const why = WORDS[String(a.result)] ?? (a.result === 'done' ? '' : FAILED);
      if (why) throw new Error(why);
      got(a); setUnsent(u => u.filter(x => x.key !== m.key));
      said.current?.(); if (who !== null) void loadChats();
    }).catch((e: Error) => setUnsent(u => u.map(x => x.key === m.key ? { ...x, why: e.message } : x)));
  }, [who, next, got]);

  return {
    ...now, unsent, look,
    say: text => { const m = { key: crypto.randomUUID(), text: text.trim(), why: '' }; if (!m.text) return; setUnsent(u => [...u, m]); send(m); },
    // The same key, so if it did arrive the first time it isn't there twice.
    retry: key => { const m = unsent.find(x => x.key === key); if (!m) return; setUnsent(u => u.map(x => x.key === key ? { ...x, why: '' } : x)); send(m); },
    drop: key => setUnsent(u => u.filter(x => x.key !== key)),
    unsay: async id => {
      await next(() => ask('chat_unsay', { p_place: who === null ? 'room' : 'direct', p_id: id }));
      setNow(n => ({ ...n, messages: n.messages.filter(m => m.id !== id) }));
      look(); said.current?.();
    },
    older: async () => {
      if (who === null || !now.messages.length) return;
      const a = await next(() => ask('chat_open', { p_who: who, p_before: now.messages[0].id }));
      if (live.current && a.messages) setNow(n => ({ ...n, messages: [...a.messages!.filter(m => m.id < (n.messages[0]?.id ?? 0)), ...n.messages], more: !!a.more }));
    },
  };
}

/** Sends Soma a copy of someone's message. Whoever wrote it isn't told. */
export const reportMessage = (place: Place, id: number, reason: Reason) => report({ place, id, reason }, 'That message isn’t there anymore.');
/** Someone in your room, or who just left it. */
export const reportPerson = (who: string, reason: Reason, said: string) => report({ place: 'person', who, reason, said }, 'Couldn’t find that person anymore. Write to us from the chat bubble instead.');
async function report(what: object, gone: string): Promise<void> {
  const { data } = await (await client()).auth.getSession(), token = data.session?.access_token;
  if (!token) throw new Error('Please sign in again.');
  let res: Response;
  try {
    res = await fetch('/api/stripe', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'support-send', report: what }),
    });
  } catch { throw new Error(FAILED); }
  if (res.status === 429) throw new Error('That’s a lot of reports at once. Wait a minute and try again.');
  if (res.status === 404) throw new Error(gone);
  if (!res.ok) throw new Error('Couldn’t send the report. Please try again.');
}

/** Splits a message into words and web links. Only http(s) links, shown in full, so nobody can hide where one goes. */
export function linked(text: string): { text: string; href?: string }[] {
  return text.split(/(https?:\/\/[^\s<>"]+)/i).flatMap((part, i) => {
    if (i % 2 === 0) return part ? [{ text: part }] : [];
    const tail = part.match(/[.,;:!?'’”)\]]*$/)![0], url = tail.startsWith(')') && part.includes('(') ? part.slice(0, part.length - tail.length + 1) : part.slice(0, part.length - tail.length);
    try { new URL(url); } catch { return [{ text: part }]; }
    return [{ text: url, href: url }, ...(part.length > url.length ? [{ text: part.slice(url.length) }] : [])];
  });
}
