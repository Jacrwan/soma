/**
 * Friends (friends_migration.sql): usernames, requests, and who is studying
 * now. The database decides what one student may see of another; a friend's
 * tasks, email and account id never reach the browser.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { lastSeen, remember } from './lastSeen';

export type Person = { username: string; name: string };
export type Friend = Person & {
  /** Their school team, if they joined one. */
  school: string | null;
  /** While their timer runs and they share it. */
  studying: { subject: string; seconds: number } | null;
};
export type Home = {
  /** Null until the student picks a username. Nobody sees anything about them before that. */
  /** `rename`: when the username may change next, or 'plan' without Premium. Missing before username_changes_migration.sql. */
  me: (Person & { sharing: boolean; rename?: string }) | null;
  /** Names of friends already made by invite link, while there's no username yet. */
  invited: string[];
  friends: Friend[];
  asks: (Person & { school: string | null })[];
  sent: Person[];
  /** Friends by invite link who haven't picked a username. */
  unnamed: number;
  blocked: Person[];
};
/** 'closed': the database isn't set up for it yet. */
export type FriendsState = { home: Home; at: number } | 'loading' | 'closed' | 'failed';
export type Tie = 'friends' | 'sent' | 'asks' | null;
export type Found = { person: Person | null; tie: Tie };
export type Action = 'ask' | 'accept' | 'ignore' | 'remove' | 'block' | 'unblock' | 'join';

const POLL_MS = 60_000;
const isHome = (v: unknown): v is Home => !!v && typeof v === 'object' && ['friends', 'asks', 'sent', 'blocked', 'invited'].every(k => Array.isArray((v as Record<string, unknown>)[k]));

// One copy for the sidebar, the page and the widget, so they agree and ask once.
let owner = '', state: FriendsState = 'loading', changes = 0, busy = false;
const listeners = new Set<() => void>();
const set = (next: FriendsState) => {
  state = next;
  if (typeof next === 'object') remember(owner, 'friends', next.home);
  listeners.forEach(l => l());
};
/** The page as it was last time, until the answer is here. Who was studying a while ago isn't news. */
function before(): FriendsState {
  const kept = lastSeen<Home>('friends');
  if (!kept || !isHome(kept.value)) return 'loading';
  const fresh = Date.now() - kept.at < 2 * POLL_MS;
  return { at: kept.at, home: fresh ? kept.value : { ...kept.value, friends: kept.value.friends.map(f => ({ ...f, studying: null })) } };
}
const got = (home: Home) => { changes++; set({ home, at: Date.now() }); };

async function client() { return (await import('./supabase')).supabase; }

export async function loadFriends(): Promise<void> {
  if (busy || !owner) return;
  busy = true;
  const asked = owner, began = changes;
  let next: FriendsState;
  try {
    const { data, error } = await (await client()).rpc('friends_home', undefined, { get: true });
    next = error ? (error.code === 'PGRST202' || error.code === '42883' ? 'closed' : 'failed') : isHome(data) ? { home: data, at: Date.now() } : 'closed';
  } catch { next = 'failed'; }
  busy = false;
  if (asked !== owner) { void loadFriends(); return; }
  // Something was changed here meanwhile: this answer may be from before it.
  // A failed refresh keeps what's on the page.
  if (began !== changes || (next === 'failed' && typeof state === 'object')) return;
  set(next);
}

/** `live`: also once a minute while in view, for the page and the widget. */
export function useFriends(userId: string, live = false): FriendsState {
  const now = useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => owner === userId ? state : 'loading');
  useEffect(() => {
    // Another account, or none: the last one's friends go first.
    if (owner !== userId) { owner = userId; changes++; state = userId ? before() : 'loading'; listeners.forEach(l => l()); if (userId) void loadFriends(); }
    else if (userId && (live || typeof state !== 'object')) void loadFriends();
    if (!userId) return;
    const seen = () => { if (document.visibilityState === 'visible') void loadFriends(); };
    const timer = live ? window.setInterval(seen, POLL_MS) : undefined;
    document.addEventListener('visibilitychange', seen);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', seen); };
  }, [userId, live]);
  return now;
}

const WORDS: Record<string, string> = {
  slow: 'That’s a lot of tries. Wait a bit and try again.',
  bad_username: 'Usernames are 3 to 20 letters, numbers, dots or underscores, and start with a letter.',
  not_available: 'That username isn’t available. Try another.',
  bad_name: 'Use a name of up to 30 letters, without links or symbols.',
  self: 'That’s you.',
  gone: 'That request isn’t there anymore.',
  full: 'One of you already has 200 friends, which is the most Soma allows.',
  too_many: 'You have 50 requests waiting. Take some back first.',
  no_username: 'Pick a username first.',
  plan: 'Changing your username is part of Soma Premium.',
  not_yet: 'You can change your username once every 3 months.',
};
const FAILED = 'Couldn’t reach Soma. Check your connection and try again.';

async function ask(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  let out: { data: unknown; error: unknown };
  try { out = await (await client()).rpc(fn, args); } catch { throw new Error(FAILED); }
  if (out.error || !out.data || typeof out.data !== 'object') throw new Error(FAILED);
  const data = out.data as Record<string, unknown>;
  if (isHome(data.home)) got(data.home);
  const words = WORDS[String(data.result)];
  if (words) throw new Error(words);
  return data;
}

export const saveMe = (username: string, name: string, sharing: boolean) =>
  ask('friend_save', { p_username: username, p_name: name, p_sharing: sharing });

/** Null: nobody by that username or link. */
export async function findPerson(by: { username: string } | { code: string }): Promise<Found | null> {
  const out = await ask('friend_find', 'code' in by ? { p_code: by.code } : { p_username: by.username });
  return out.result === 'found' ? { person: (out.person as Person | null) ?? null, tie: (out.tie as Tie) ?? null } : null;
}

/** True when it's done; false when it became a request instead (a link from someone who removed them). */
export async function act(action: Action, who: string): Promise<boolean> {
  const out = await ask('friend_act', { p_action: action, p_who: who });
  if (out.result === 'nobody') throw new Error('They aren’t on Soma anymore.');
  return out.result !== 'asked';
}

/** Asks someone to be friends, by their whole username. Null: nobody by that name. `friends`: they had asked too, so it's done. */
export async function askFriend(username: string): Promise<{ name: string; friends: boolean } | null> {
  const out = await ask('friend_act', { p_action: 'ask', p_who: username });
  if (out.result === 'nobody' || !isHome(out.home)) return null;
  const by = (p: Person) => p.username === username, friend = out.home.friends.find(by);
  return { name: (friend ?? out.home.sent.find(by))?.name ?? `@${username}`, friends: !!friend };
}

export const nowSeconds = (f: Friend, at: number) => (f.studying?.seconds ?? 0) + Math.max(0, (Date.now() - at) / 1000);
export const studyTime = (seconds: number) => {
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60);
  return m < 1 ? 'just started' : h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
};
export const studyLine = (f: Friend, at: number) => f.studying ? `${f.studying.subject || 'Studying'}, ${studyTime(nowSeconds(f, at))}` : 'Not studying';

// A friend's invite link, opened by someone who already has an account: kept
// for this tab until they add the friend or say no (referrals.ts).
const LINK_KEY = 'soma_friend_link';
export const keepLink = (code: string) => { try { sessionStorage.setItem(LINK_KEY, code); } catch { /* private mode */ } };
export const keptLink = () => { try { return sessionStorage.getItem(LINK_KEY); } catch { return null; } };
export const dropLink = () => { try { sessionStorage.removeItem(LINK_KEY); } catch { /* private mode */ } };

// ── Contacts ────────────────────────────────────────────────────────────────
// Only Chrome on Android lets a page ask for contacts. Whoever is picked stays
// on the phone: each gets a text or an email with the link, sent by the student.
export type Contact = { name: string; href: string; how: 'Text' | 'Email' };
type Picked = { name?: string[]; tel?: string[]; email?: string[] };
type Picker = { select(props: string[], options: { multiple: boolean }): Promise<Picked[]> };
const picker = () => 'ContactsManager' in window ? (navigator as { contacts?: Picker }).contacts : undefined;
export const canPickContacts = () => typeof picker()?.select === 'function';
export function contactOf(c: Picked, link: string): Contact | null {
  const tel = c.tel?.find(Boolean)?.replace(/[^\d+]/g, ''), email = c.email?.find(Boolean)?.trim();
  const text = encodeURIComponent(`Study with me on Soma: ${link}`);
  const name = c.name?.find(Boolean) ?? tel ?? email ?? '';
  if (tel) return { name, how: 'Text', href: `sms:${tel}?body=${text}` };
  return email ? { name, how: 'Email', href: `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Study with me on Soma')}&body=${text}` } : null;
}
export async function pickContacts(link: string): Promise<Contact[]> {
  const picked = await picker()!.select(['name', 'tel', 'email'], { multiple: true });
  return picked.map(c => contactOf(c, link)).filter(c => c !== null);
}
