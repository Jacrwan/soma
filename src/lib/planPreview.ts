import type { MoveEntry } from './moveLog';
import { blockKey } from './moveNeeds';
import { reasonParts } from './moveReasons';

/**
 * The preview in the plan's header (2026-12-02, replacing the morning brief,
 * the From yesterday card and the two move notices): what's due, what Soma
 * moved and why, in sentences. Worked out here, with no AI. Kept free of
 * runtime imports so tests load it on its own.
 */

export type PreviewDue = { title: string; dueAt: string };
type Clock = (hhmm: string) => string;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const midnight = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
/** "5:35 PM" today, "Thu 5:35 PM" any other day. */
export const whenWords = (iso: string, now: Date, clock: Clock) => {
  const d = new Date(iso);
  return sameDay(d, now) ? clock(hm(d)) : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${clock(hm(d))}`;
};
export function names(titles: string[]): string {
  const u = [...new Set(titles)];
  if (u.length <= 1) return u[0] ?? '';
  if (u.length <= 3) return `${u.slice(0, -1).join(', ')} and ${u[u.length - 1]}`;
  return `${u.slice(0, 2).join(', ')} and ${u.length - 2} more`;
}
/** Mid-sentence: "You hadn't started it" → "you hadn't started it". Names keep theirs. */
const lower = (s: string) => s.startsWith('You ') || /^(It|Its|That|Less|Made|Back|The|Something) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s;

export function dueSentence(today: PreviewDue[], tomorrow: PreviewDue[], now: Date, clock: Clock, done = 0): string {
  const list = [...today].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const none = done ? (done === 1 ? 'What was due today is done.' : 'Everything due today is done.') : 'Nothing due today.';
  if (!list.length) return tomorrow.length ? `${none} ${names(tomorrow.map(x => x.title))} ${new Set(tomorrow.map(x => x.title)).size > 1 ? 'are' : 'is'} due tomorrow.` : none;
  const late = list.filter(x => new Date(x.dueAt) < now), ahead = list.filter(x => new Date(x.dueAt) >= now);
  const at = (x: PreviewDue) => clock(hm(new Date(x.dueAt)));
  const out: string[] = [];
  if (late.length) out.push(late.length === 1 ? `${late[0].title} was due at ${at(late[0])}.` : `${names(late.map(x => x.title))} were due earlier today.`);
  if (ahead.length > 3) out.push(`${ahead.length} things are due today, starting with ${ahead[0].title} at ${at(ahead[0])}.`);
  else if (ahead.length) {
    const parts = ahead.map((x, i) => `${x.title}${i === 0 ? ' is due' : ''} at ${at(x)}`);
    out.push(`${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.`);
  }
  return out.join(' ');
}

const BY_SOMA = new Set<MoveEntry['trigger']>(['scheduler', 'calendar', 'reclaim', 'overrun']);
/** What Soma changed by itself today: each block once, as it stands now. Moves the student accepted are theirs. */
export function changesToday(moves: MoveEntry[], now: Date): MoveEntry[] {
  const from = midnight(now), seen = new Set<string>(), out: MoveEntry[] = [];
  for (const e of [...moves].sort((a, b) => b.at.localeCompare(a.at))) {
    if (e.status === 'needs-you') continue;
    const key = blockKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.status === 'moved' && BY_SOMA.has(e.trigger) && new Date(e.at) >= from) out.push(e);
  }
  return out;
}

const touches = (e: MoveEntry, now: Date) => [e.from, e.to].some(x => x && sameDay(new Date(x.start), now));
/** Up to two sentences, grouped by cause and naming the blocks; what's on today first. */
export function changeSentences(changes: MoveEntry[], now: Date, clock: Clock): string[] {
  const groups = new Map<string, MoveEntry[]>();
  const kind = (e: MoveEntry) => !e.from ? 'added' : !e.to ? 'off' : 'moved';
  for (const e of [...changes].sort((a, b) => Number(touches(b, now)) - Number(touches(a, now)) || (kind(a) === 'moved' ? 0 : 1) - (kind(b) === 'moved' ? 0 : 1))) {
    const k = `${kind(e)}|${kind(e) === 'added' ? '' : reasonParts(e.reason).left}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const all = [...groups.entries()];
  const lines = all.slice(0, 2).map(([k, list]) => {
    const who = names(list.map(e => e.title)), why = lower(reasonParts(list[0].reason).left);
    if (k.startsWith('added')) return `Added time for ${who}.`;
    if (k.startsWith('off')) return `Took ${who} off the calendar: ${why}.`;
    const one = list.length === 1 ? list[0] : undefined;
    if (one && one.from!.start === one.to!.start) return `${who} is a different length now: ${why}.`;
    return `${who} moved${one ? ` to ${whenWords(one.to!.start, now, clock)}` : ''}: ${why}.`;
  });
  const rest = all.slice(2).reduce((n, [, l]) => n + l.length, 0);
  if (rest) lines.push(`${rest} more ${rest === 1 ? 'change' : 'changes'}.`);
  return lines;
}

/** "2 due · 1 change", the header after the first look. */
export const summaryLine = (due: number, changes: number, done = 0) => [due ? `${due} due` : done ? 'All due work done' : 'Nothing due', changes ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : ''].filter(Boolean).join(' · ');

/** The move that put this block where it is now, for the note on it. */
export const moveOf = (changes: MoveEntry[], sessionId: string, start: Date) =>
  changes.find(e => e.sessionId === sessionId && e.from && e.to && e.from.start !== e.to.start && +new Date(e.to.start) === +start);
export const noteOf = (e: MoveEntry, now: Date, clock: Clock) => `Moved from ${whenWords(e.from!.start, now, clock)} · ${lower(reasonParts(e.reason).left)}`;

/** Where moved blocks were today, in minutes: shown only while the list is open. */
export const oldSpots = (changes: MoveEntry[], now: Date) => changes
  .filter(e => e.from && sameDay(new Date(e.from.start), now) && e.from.start !== e.to?.start)
  .map(e => { const d = new Date(e.from!.start); return { id: e.id, title: e.title, start: d.getHours() * 60 + d.getMinutes() }; })
  .sort((a, b) => a.start - b.start);

/** A move can be put back while its old time is ahead; today's reclaim and overrun, all day. */
export const canUndo = (e: MoveEntry, now: Date) => e.status === 'moved' && !!e.sessionId && !!e.from && !!e.to && e.from.start !== e.to.start
  && (new Date(e.from.end) > now || ((e.trigger === 'reclaim' || e.trigger === 'overrun') && sameDay(new Date(e.from.start), now)));

/** The longest part of [a, z) no event covers, when it's shorter than the block but still worth keeping. */
export function shortenTo(a: number, z: number, events: [number, number][], min: number): [number, number] | null {
  let free: [number, number][] = [[a, z]];
  for (const [x, y] of events) free = free.flatMap(([p, q]): [number, number][] => y <= p || x >= q ? [[p, q]] : [[p, Math.max(p, x)], [Math.min(q, y), q]]);
  const best = free.map(([p, q]): [number, number] => [Math.ceil(p / 5) * 5, q]).sort((m, n) => (n[1] - n[0]) - (m[1] - m[0]))[0];
  return best && best[1] - best[0] >= min && best[1] - best[0] < z - a ? best : null;
}

/** Why a block is stuck, without the how-to: its buttons are right there. */
export const stuckReason = (reason: string) => reason.replace(/ (Move it yourself.*|It’s waiting for you.*)$/, '');

const SEEN = 'soma_preview_seen';
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
/** The first look of the day on this browser shows the sentences in full. */
export const firstLook = (userId: string, now = new Date()) => { try { return localStorage.getItem(`${SEEN}:${userId}`) !== dayKey(now); } catch { return true; } };
export const markLooked = (userId: string, now = new Date()) => { try { localStorage.setItem(`${SEEN}:${userId}`, dayKey(now)); } catch { /* shows in full again */ } };
