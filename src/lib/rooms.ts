/**
 * Study rooms (study_rooms_migration.sql, room_leader_migration.sql): which rooms are open, who is in
 * yours, and invites. The database decides who may enter and what one student
 * sees of another. Voices and moving faces go through roomLine.ts.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { lastSeen, remember } from './lastSeen';

export const ROOM_SIZE = 6;
export type Mate = {
  username: string; name: string; school: string | null;
  /** As saved on their account: read it with readSelf. */
  character: string;
  /** Their page has gone quiet for over a minute. */
  away: boolean;
  /** Their microphone is on. */
  mic?: boolean;
  /** They show their real camera. */
  cam?: boolean;
  /** Changes when there's something new of theirs to connect to. */
  wire?: string;
  /** While their timer runs and they share it. */
  studying: { subject: string; seconds: number } | null;
};
export type Room = { id: string; name: string; school: string; open: boolean;
  /** You lead it: you pick the background, can remove people, and can hand it over. */
  mine?: boolean;
  /** Who leads it, by username. Null when that's you, or someone you can't see. Not there before room_leader_migration.sql. */
  leader?: string | null;
  /** The background everyone sees. */
  scene?: string | null;
  people: Mate[]; /** Usernames you invited. */ invited: string[] };
export type Listed = { id: string; name: string; count: number; friends: string[]; characters: string[] };
export type Invite = { id: string; name: string; school: string; from: string; count: number };
export type RoomsHome = {
  /** The school whose email they proved. Rooms need one. */
  school: string | null;
  /** Whether they've picked a username and name (friends.ts). */
  named: boolean;
  room: Room | null;
  /** Rooms someone took them out of in the last hour. */
  removed?: string[];
  invites: Invite[];
  rooms: Listed[];
};
/** `lost`: the room they dropped out of without leaving it; `removed` when someone took them out. 'closed': the database isn't set up for it yet. */
export type RoomsState = { home: RoomsHome; at: number; lost: string; removed: boolean } | 'loading' | 'closed' | 'failed';

const POLL_MS = 60_000, BEAT_MS = 15_000;
const isHome = (v: unknown): v is RoomsHome => !!v && typeof v === 'object' && ['invites', 'rooms'].every(k => Array.isArray((v as Record<string, unknown>)[k]));

// One copy for the sidebar and the page, so they agree and ask once.
let owner = '', state: RoomsState = 'loading', changes = 0, busy = false;
const listeners = new Set<() => void>();
const set = (next: RoomsState) => {
  state = next;
  // While you're in a room there's no list to come back to: it opens when Soma has answered.
  if (typeof next === 'object') remember(owner, 'rooms', next.home.room ? undefined : next.home);
  listeners.forEach(l => l());
};
/** The list as it was last time, until the answer is here. */
const before = (): RoomsState => { const kept = lastSeen<RoomsHome>('rooms'); return isHome(kept?.value) ? { home: kept!.value, at: kept!.at, lost: '', removed: false } : 'loading'; };
const got = (home: RoomsHome, left = false) => {
  const was = typeof state === 'object' ? state : null, now = was?.home.room;
  changes++;
  const lost = home.room || left ? '' : now?.name ?? was?.lost ?? '';
  set({ home, at: Date.now(), lost, removed: !!lost && (now ? !!home.removed?.includes(now.id) : !!was?.removed) });
};

async function client() { return (await import('./supabase')).supabase; }

export async function loadRooms(): Promise<void> {
  if (busy || !owner) return;
  busy = true;
  const asked = owner, began = changes;
  let home: RoomsHome | null = null, next: RoomsState = 'closed';
  try {
    const { data, error } = await (await client()).rpc('rooms_home', undefined, { get: true });
    if (error) next = error.code === 'PGRST202' || error.code === '42883' ? 'closed' : 'failed';
    else if (isHome(data)) home = data;
  } catch { next = 'failed'; }
  busy = false;
  if (asked !== owner) { void loadRooms(); return; }
  // Something was changed here meanwhile: this answer may be from before it.
  // A failed refresh keeps what's on the page.
  if (began !== changes || (next === 'failed' && typeof state === 'object')) return;
  if (home) got(home); else set(next);
}

/** Kept up to date once a minute while in view, so an invite shows up. */
export function useRooms(userId: string): RoomsState {
  const now = useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => owner === userId ? state : 'loading');
  useEffect(() => {
    // Another account, or none: the last one's rooms go first.
    if (owner !== userId) { owner = userId; changes++; state = userId ? before() : 'loading'; listeners.forEach(l => l()); }
    if (!userId) return;
    void loadRooms();
    const seen = () => { if (document.visibilityState === 'visible') void loadRooms(); };
    const timer = window.setInterval(seen, POLL_MS);
    document.addEventListener('visibilitychange', seen);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', seen); };
  }, [userId]);
  return now;
}

const WORDS: Record<string, string> = {
  slow: 'That’s a lot of tries. Wait a bit and try again.',
  no_school: 'Join your school’s team first, so we know which rooms to show.',
  no_username: 'Pick a username first.',
  bad_name: 'Use a name of up to 40 letters, without links or symbols like @.',
  bad_character: 'Your character didn’t load. Refresh the page and try again.',
  closed: 'That room isn’t open anymore. Try another one.',
  full: `That room is full. Rooms hold ${ROOM_SIZE} people.`,
  not_friends: 'You can only invite your friends.',
  not_yours: 'Someone else leads this room now, so only they can do that.',
  left: 'They just left the room.',
  bad_scene: 'That background didn’t load. Refresh the page and try again.',
};
const FAILED = 'Couldn’t reach Soma. Check your connection and try again.';

async function ask(fn: string, args: Record<string, unknown>, left = false): Promise<Record<string, unknown>> {
  let out: { data: unknown; error: unknown };
  const mine = owner;
  try { out = await (await client()).rpc(fn, args); } catch { throw new Error(FAILED); }
  if (out.error || !out.data || typeof out.data !== 'object') throw new Error(FAILED);
  const data = out.data as Record<string, unknown>;
  if (mine === owner && isHome(data.home)) got(data.home, left);
  const words = WORDS[String(data.result)];
  if (words) throw new Error(words);
  return data;
}

export const makeRoom = (name: string, open: boolean, character: string) => ask('room_make', { p_name: name, p_open: open, p_character: character });
export const joinRoom = (id: string, character: string) => ask('room_join', { p_room: id, p_character: character });
export const leaveRoom = () => ask('room_act', { p_action: 'leave' }, true);
export const inviteTo = (username: string) => ask('room_act', { p_action: 'invite', p_who: username });
/** For the leader. They can't come back unless you invite them. */
export const removeFrom = (username: string) => ask('room_act', { p_action: 'remove', p_who: username });
/** For the leader: the background everyone sees, and who leads next. */
export const setScene = (scene: string) => ask('room_act', { p_action: 'scene', p_who: scene });
export const leadTo = (username: string) => ask('room_act', { p_action: 'lead', p_who: username });
export const declineRoom = (id: string) => ask('room_act', { p_action: 'decline', p_who: id });

/** What a connected page adds to "still here": is the mic on, the real camera, and how much has it received since it last said. */
export type Report = { mic: boolean; cam: boolean; bytes: number };
let again = async () => {};
let last: Promise<unknown> = Promise.resolve();
/**
 * One check-in after the other, each saying how things are when it goes. Two at
 * once can overtake each other, and then "mic off" from a moment ago is the last
 * thing Soma hears. One that hangs holds up the next for three seconds at most.
 */
const inTurn = (beat: () => Promise<void>): Promise<void> => { const before = last, mine = Promise.race([before, new Promise(r => window.setTimeout(r, 3000))]).then(beat); last = mine.catch(() => {}); return mine; };
/** Someone said something changed: look now, not at the next check-in. Done once Soma has heard from this page and answered. */
export const lookAgain = (): Promise<void> => { nudged.forEach(look => look()); return again(); };
/** Whether Soma still has them in this room. */
export const inRoom = (id: string) => typeof state === 'object' && state.home.room?.id === id;
/** Who else looks then: the room's chat (messages.ts). */
export const nudged = new Set<() => void>();

/**
 * While a room is on screen: says you're still there and brings back who else is.
 * `onLate` hears whether that's getting through, `onVoice` whether voice may still
 * be used this month, and real cameras. `report` is null while this page isn't connected.
 */
export function useBeat(character: string, onLate: (late: boolean) => void, report: () => Report | null, onVoice: (may: boolean, camera: boolean) => void) {
  // A new look is sent by whoever asks next (lookAgain), without starting over.
  useEffect(() => { worn = character; }, [character]);
  useEffect(() => {
    let live = true, missed = 0;
    const beat = () => inTurn(async () => {
      if (!live) return;
      const began = changes, said = report();
      try {
        const { room, voice, camera, removed } = await ask('room_beat', { p_character: worn, p_mic: said?.mic ?? null, p_bytes: said?.bytes ?? 0, p_cam: said?.cam ?? null });
        missed = 0;
        if (live) onVoice(voice === true, camera === true);
        if (live && began === changes && typeof state === 'object') got({ ...state.home, room: (room as Room | null) ?? null, removed: Array.isArray(removed) ? removed as string[] : [] });
      } catch { missed++; }
      if (!live) return;
      onLate(missed > 1);
      // Two minutes without the count reaching Soma: don't go on using data nobody is counting.
      if (missed > 8) onVoice(false, false);
    });
    void beat();
    again = beat;
    const timer = window.setInterval(() => void beat(), BEAT_MS);
    const seen = () => { if (document.visibilityState === 'visible') void beat(); };
    document.addEventListener('visibilitychange', seen);
    return () => { live = false; again = async () => {}; window.clearInterval(timer); document.removeEventListener('visibilitychange', seen); };
  }, [onLate, report, onVoice]);
}

const HOLD_MS = 2 * 60_000;
let worn = '';
/**
 * They went to another page without leaving the room: goes on saying "still
 * here" for two minutes, so coming back is immediate (roomLine.ts). `said` hears
 * when Soma knows their mic and camera are off, `over` when it ends: the time is
 * up, they're not in the room anymore, or voice may not be used.
 */
export function keepSeat(room: string, report: () => Report | null, said: () => void, over: () => void): () => void {
  let live = true;
  const stop = () => { live = false; window.clearInterval(timer); window.clearTimeout(end); listeners.delete(look); };
  const gone = () => { if (live) { stop(); over(); } }, look = () => { if (!inRoom(room)) gone(); };
  const beat = () => inTurn(async () => {
    if (!live) return;
    const now = report();
    try {
      const { room: here, voice } = await ask('room_beat', { p_character: worn, p_mic: false, p_bytes: now?.bytes ?? 0, p_cam: false });
      if (voice !== true || (here as Room | null)?.id !== room) gone();
    } catch { /* The next one tries again, and it's over in two minutes anyway. */ }
  });
  const timer = window.setInterval(() => void beat(), BEAT_MS), end = window.setTimeout(gone, HOLD_MS);
  listeners.add(look);
  void beat().then(() => { if (live) said(); });
  return stop;
}

/** Keeps each person at the same desk while others come and go. Desk 0 is yours. */
export function seatUp(before: (string | null)[], here: string[]): (string | null)[] {
  const next = Array.from({ length: ROOM_SIZE - 1 }, (_, i) => here.includes(before[i] ?? '') ? before[i] : null);
  for (const who of here) if (!next.includes(who)) { const free = next.indexOf(null); if (free >= 0) next[free] = who; }
  return next;
}
