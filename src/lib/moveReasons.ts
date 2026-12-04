import type { Landed, Left } from './taskScheduler';

/**
 * Why a block moved, in plain words (2026-12-02: every scheduler move said
 * "It was missed or no longer fit where it was", two different causes in one).
 * Two facts: why it left its old time, and why it landed on the new one. Both
 * come from what the code actually decided, never from a guess. Kept free of
 * runtime imports so tests load it on its own.
 */

const NL = '\n';
/** Titles are cut so a reason always fits block_moves.reason (300 characters). */
const named = (t: string) => `“${t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t}”`;
const list = (titles: string[]) => {
  const u = [...new Set(titles)].slice(0, 2).map(named);
  return u.length ? u.join(' and ') : '';
};

/** One string in block_moves.reason: the first line is why it left, the second why it landed. */
export const reasonOf = (left: string, landed?: string) => landed ? `${left}${NL}${landed}` : left;
/** Read back; a reason saved before 2026-12-02 is one line. */
export const reasonParts = (reason: string): { left: string; landed?: string } => {
  const [left, landed] = reason.split(NL);
  return landed ? { left, landed } : { left };
};

/** `event`: the calendar events or blocks now on its time. */
export function leftWords(x: Left): string {
  switch (x.code) {
    case 'missed': return 'You hadn’t started it';
    case 'blocked': return x.on?.length ? `${list(x.on)} ${new Set(x.on).size > 1 ? 'are' : 'is'} on that time now` : 'That time isn’t open anymore';
    case 'hours': return 'That time is outside your study hours';
    case 'due': return 'It would have ended after it’s due';
    case 'early': return x.chosen ? 'You set it to start on a later day' : 'It doesn’t need to start that early';
    case 'bumped': return `${named(x.for ?? 'Work due sooner')} needed that time first`;
    case 'order': return 'It comes after an earlier step';
    case 'count': return 'You changed how many sittings it takes';
    case 'joined': return 'It was split into back-to-back pieces';
    case 'less': return 'Less of it is left to do';
    case 'done': return 'The rest of it is already planned or done';
    case 'steps': return 'Its steps changed';
    case 'priority': return 'You made it high priority';
    case 'new': return 'It needed time before it’s due';
  }
}

/** `due` in words ("Thu 11:59 PM"), given only when it ends before then; `day`, the day it went to. */
export function landedWords(x: Landed, due?: string, day?: string): string {
  const inTime = due ? `, before it’s due ${due}` : '';
  switch (x.code) {
    case 'first': return `First open time${inTime}`;
    case 'took': return `Took ${named(x.from ?? 'other work')}’s time${inTime}`;
    case 'open': return `Open time ${day ? `on ${day}` : 'that day'}${inTime}`;
    case 'joined': return 'Now one sitting';
    case 'shorter': return 'Same start, shorter';
  }
}

/**
 * Today's reclaim: what was missed goes to open time left today; later study
 * moves only to make room for it, or to keep a series in order.
 */
export function reclaimReason(b: { id: string; endMin: number; fromTime: boolean }, ctx: { nowMin: number; grace: number; missedTitles: string[]; traded?: string[] }): string {
  const inOrder = ctx.traded?.includes(b.id);
  if (!b.fromTime) return reasonOf('It had no time yet', 'Next open time today');
  if (b.endMin + ctx.grace <= ctx.nowMin) return reasonOf('You hadn’t started it', inOrder ? 'In order with the rest of its series' : 'Next open time today');
  if (inOrder) return reasonOf('Something before it in its series was missed', 'They traded times, so the order holds');
  return reasonOf(ctx.missedTitles.length ? `Made room for ${list(ctx.missedTitles)}` : 'Made room for missed work', 'Next open time today');
}
export const overrunReason = (finished?: string) => reasonOf(finished ? `You finished ${named(finished)} late` : 'You finished the block before it late', 'Next open time today');

/** A move the student accepted: what it was for, read from its card. */
export function acceptedReason(card: { id: string | number; note?: string; fromDay?: string }): { trigger: 'chat' | 'catch-up'; reason: string } {
  const note = card.note ?? '';
  const room = /to make room for "([^"]+)"/.exec(note)?.[1];
  const landed = /(First open time[^·]*|Done before [^·]*|Today is full[^·]*|No room left[^·]*)/.exec(note)?.[1].trim();
  if (String(card.id).startsWith('catchup:')) return { trigger: 'catch-up', reason: note && note !== 'Catch-up' ? reasonOf(note.split(' · ')[0].slice(0, 200)) : reasonOf(card.fromDay ? `It didn’t happen ${card.fromDay}` : 'It didn’t happen when planned', 'You accepted the Catch-Up plan') };
  if (room) return { trigger: 'chat', reason: reasonOf(`Made room for ${named(room)}`, 'You accepted it') };
  if (/rest of its series/.test(note)) return { trigger: 'chat', reason: reasonOf('Back in order with the rest of its series', 'You accepted it') };
  return { trigger: 'chat', reason: reasonOf('You accepted this move from Soma', landed) };
}

export const calendarReason = (events: string[], landed: string) => reasonOf(events.length ? `${list(events)} landed on it` : 'A calendar event landed on it', landed);
export const SERIES_REASON = reasonOf('Back in order with the rest of its series', 'It traded times with another block');
export const HOURS_REASON = reasonOf('You changed your study hours and chose to move it', 'Open time inside your new hours');
export const HANDED_IN_REASON = 'You handed it in, so this time is free';
