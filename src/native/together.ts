/**
 * Everything social for the iPhone app: your school's team, the race and its
 * map, friends, messages, study rooms and your character. Who may see what is
 * decided by the database, as on the website; this only asks and puts the
 * answers in the shape ios/SomaKit/Sources/SomaKit/Together.swift expects.
 */
import { Typo } from '../lib/typo';
import { supabase } from '../lib/supabase';
import { storage } from '../lib/storage';
import * as friendsLib from '../lib/friends';
import { ask as askChat, reportMessage, reportPerson, WORDS as CHAT_WORDS, type Message, type Place, type Reason } from '../lib/messages';
import { dayLabel, gapLine, leftLine, mySeason, myWeek, raceNow, score, waitingLines, hoursLabel, type Race } from '../lib/schoolRace';
import { CAMPUSES, land, mapSeason, rough, simulate, tileOf } from '../lib/schoolMap';
import { GRID, STATES } from '../data/usTiles';
import { SCHOOL_COLORS } from '../lib/schoolColors';
import { joinWithCode, loadCounts, myTeam, schoolName, sendCode, type Rival } from '../lib/schoolTeam';
import { inviteLink, loadReferralStatus } from '../lib/referrals';
import { COLORS, EXTRAS, EYES, FIRST, HATS, KINDS, NATURAL, OUTFITS, SCENES, readSelf, topColor, write } from '../lib/character';
import { declineRoom, inviteTo, joinRoom, leaveRoom, makeRoom, ROOM_SIZE, type RoomsHome } from '../lib/rooms';
import { schoolTop } from '../components/Rooms/top';
import { account, expose, say } from './bridge';

const OFFLINE = 'Couldn’t reach Soma. Check your connection and try again.';
const missing = (e: { code?: string }) => e.code === 'PGRST202' || e.code === '42883';
/** The database's answer, or null when it isn't set up for this yet. */
async function home<T>(fn: string): Promise<T | null> {
  await account();
  const { data, error } = await supabase.rpc(fn, undefined, { get: true });
  if (error) { if (missing(error)) return null; throw say(OFFLINE); }
  return data as T;
}

// ── What's open ─────────────────────────────────────────────────────────────
/** The website's own switches (/open.json, written when it's built), so the race and rooms appear here the day they open there. Soma's owner sees them before that, to try them. */
async function opened() {
  if (import.meta.env.MODE === 'demo') return { race: true, rooms: true };
  try { const o = await (await fetch('/open.json', { cache: 'no-cache', signal: AbortSignal.timeout(8000) })).json() as { race?: unknown; rooms?: unknown }; return { race: o.race === true, rooms: o.rooms === true }; } catch { return null; }
}
let ownerIs: { user: string; yes: boolean } | undefined;
async function isOwner() {
  if (import.meta.env.MODE === 'demo') return false;
  const user = await account();
  if (ownerIs?.user !== user) { const { data, error } = await supabase.rpc('is_soma_owner'); if (error) return false; ownerIs = { user, yes: data === true }; }
  return ownerIs.yes;
}
async function together() {
  const userId = await account(), [shown, team, owner] = await Promise.all([opened(), myTeam(userId), isOwner()]);
  const open = owner ? { race: true, rooms: true } : shown;
  return { open, team: team ? { school: team.school, name: schoolName(team.school), email: team.email ?? null } : null, teamKnown: team !== undefined };
}

// ── Friends ─────────────────────────────────────────────────────────────────
const since = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
function people(h: friendsLib.Home) {
  return {
    me: h.me && { username: h.me.username, name: h.me.name, sharing: h.me.sharing, rename: h.me.rename ?? null }, invited: h.invited, unnamed: h.unnamed ?? 0,
    friends: h.friends.map(f => ({ username: f.username, name: f.name, school: f.school, schoolName: f.school && schoolName(f.school), subject: f.studying ? f.studying.subject || 'Studying' : null, since: f.studying ? since(f.studying.seconds) : null })),
    asks: h.asks.map(p => ({ username: p.username, name: p.name, school: p.school, schoolName: p.school && schoolName(p.school) })), sent: h.sent, blocked: h.blocked,
  };
}
async function friends() { const h = await home<friendsLib.Home>('friends_home'); return h && Array.isArray(h.friends) ? people(h) : null; }
const again = async () => (await friends())!;
async function friendAct(action: friendsLib.Action, who: string) { await account(); const done = await friendsLib.act(action, who); return { done, home: await again() }; }
async function friendAsk(username: string) {
  await account();
  const who = username.trim().replace(/^@/, '').toLowerCase(), to = await friendsLib.askFriend(who);
  if (!to) throw new Typo(`Nobody goes by “${who}”. Check the spelling, or send them your invite link.`);
  return { words: to.friends ? `You and ${to.name} are friends now.` : `Request sent to ${to.name}.`, home: await again() };
}
async function friendSave(username: string, name: string, sharing: boolean) { await account(); await friendsLib.saveMe(username.trim().toLowerCase().replace(/^@/, ''), name.trim(), sharing); return again(); }
/** Whose invite link was opened. */
async function friendFrom(code: string) { await account(); const f = await friendsLib.findPerson({ code }); return f && { name: f.person?.name ?? null, username: f.person?.username ?? null, already: f.tie === 'friends' }; }
async function invite() { await account(); const s = await loadReferralStatus(); return { link: inviteLink(s.code), left: Math.max(0, s.needed - s.counted), earned: !!s.waitUntil }; }

// ── Messages ────────────────────────────────────────────────────────────────
type ChatList = { named: boolean; chats: { username: string; name: string; unread: number; last: { mine: boolean; text: string; at: string } }[] };
async function chats() { const h = await home<ChatList>('chats_home'); return h && Array.isArray(h.chats) ? h : null; }
const line = (m: Message) => ({ id: m.id, mine: m.mine, text: m.text, at: m.at, name: m.name ?? null, username: m.username ?? null });
type Answer = Awaited<ReturnType<typeof askChat>>;
function said(a: Answer) {
  const why = CHAT_WORDS[String(a.result)];
  if (why && a.result !== 'gone') throw say(why);
  return { same: a.result === 'same', gone: a.result === 'gone' || a.result === 'closed', mark: a.mark ?? null, messages: a.messages?.map(line) ?? [], more: a.more ?? (a.messages?.length ?? 0) >= 100, can: a.can ?? true, person: a.person ? { username: a.person.username, name: a.person.name, school: a.person.school } : null };
}
/** One conversation: with a friend by username, or the room you're in when `who` is null. `mark` skips the answer when nothing is new. */
async function chat(who: string | null, mark: string | null) { await account(); return said(who === null ? await askChat('room_chat', { p_mark: mark ?? undefined }, true) : await askChat('chat_open', { p_who: who, p_mark: mark ?? undefined })); }
async function chatOlder(who: string, before: number) { await account(); return said(await askChat('chat_open', { p_who: who, p_before: before })); }
/** The same key on a second try, so it can't arrive twice. */
async function chatSay(who: string | null, text: string, key: string) { await account(); return said(who === null ? await askChat('room_say', { p_body: text, p_key: key }) : await askChat('chat_say', { p_who: who, p_body: text, p_key: key })); }
async function chatUnsay(place: Place, id: number) { await account(); await askChat('chat_unsay', { p_place: place, p_id: id }); return null; }
async function chatReport(place: Place, id: number, reason: Reason) { await account(); await reportMessage(place, id, reason); return null; }
async function personReport(who: string, reason: Reason, words: string) { await account(); await reportPerson(who, reason, words); return null; }

// ── The race and its map ────────────────────────────────────────────────────
const triple = (css: string) => css.match(/[\d.]+/g)!.map(Number);
const tint = (school: string) => { const c = SCHOOL_COLORS[school as Rival] ?? { fill: ['oklch(46% .02 265)', 'oklch(60% .02 265)'], ink: ['oklch(43% .02 265)', 'oklch(76% .02 265)'] }; return { fill: c.fill.map(triple), ink: c.ink.map(triple) }; };
async function readRace(): Promise<Race | null> {
  await account();
  const { data, error } = await supabase.rpc('school_race');
  if (error) { if (missing(error)) return null; throw say(OFFLINE); }
  const r = data as Race | null;
  return r && Array.isArray(r.schools) && r.schools.length === 2 && Array.isArray(r.weeks) ? r : null;
}
async function race() {
  const r = await readRace(); if (!r) return null;
  const now = raceNow(r), names = r.schools.map(s => schoolName(s.school));
  const part = (of: 'week' | 'season') => {
    const week = of === 'week' ? now.week : undefined, s = now.phase === 'before' ? null : score(r, week), mine = r.mine ? (of === 'week' ? myWeek(r, week) : mySeason(r)) : 0;
    return {
      heading: now.phase === 'before' ? `Starts ${dayLabel(r.starts, true)}` : !s ? (now.phase === 'on' ? `Week ${now.number} is on` : r.season)
        : now.phase === 'over' ? `${gapLine(r, s, 'won')}` : gapLine(r, s),
      under: now.phase === 'before' ? r.season : now.phase === 'over' ? r.season : week ? `Week ${now.number}, ${leftLine(now.daysLeft).toLowerCase()}` : now.phase === 'break' ? `${r.season}, on break until ${dayLabel(r.next_day!)}` : r.season,
      score: s, minutes: Math.floor(mine / 60), share: s && s[0] ? Math.min(100, mine / 36 / s[0]) : 0,
    };
  };
  const rows = r.weeks.map((w, i) => { const s = score(r, w), d = s ? s[0] - s[1] : 0; return { name: `Week ${i + 1}`, gap: s ? d : null, live: w === now.week, words: !s ? 'No total' : !d ? 'Even' : `${names[d > 0 ? 0 : 1]} +${hoursLabel(Math.abs(d))}h` }; });
  const won = (side: 1 | -1) => rows.filter(x => !x.live && x.gap !== null && Math.sign(x.gap) === side).length;
  const others = (await loadCounts()).filter(c => !r.schools.some(s => s.school === c.school)).slice(0, 6).map(c => ({ name: schoolName(c.school), people: c.people }));
  return {
    phase: now.phase, season: r.season, starts: dayLabel(r.starts), ends: dayLabel(r.ends),
    schools: r.schools.map((s, i) => ({ id: s.school, name: names[i], ...tint(s.school), terms: s.terms.map(t => `${t.name}: ${dayLabel(t.starts)} to ${dayLabel(t.ends)}`) })),
    week: now.phase === 'on' ? part('week') : null, whole: part('season'), waiting: waitingLines(r), weeks: rows, won: [won(1), won(-1)], others,
    /** 'in': their hours count. 'soon': their school isn't in the race yet. 'none': no team. */
    mine: r.mine ? 'in' : r.my_school ? 'soon' : 'none', school: r.my_school ? schoolName(r.my_school) : null, counts: !!r.next_day,
  };
}

const base64 = (a: Uint8Array) => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
/** The whole season as tiles: which state each is in, and every tile taken, in order. The app only draws and plays it. */
async function map() {
  const r = await readRace(), season = r && mapSeason(r); if (!r || !season) return null;
  const sim = simulate(season.hours, season.campuses, season.live), order = r.schools.map(s => season.schools.indexOf(s.school as Rival));
  const places: [string, number, number, number, boolean?][] = [['San Francisco', -122.45, 37.76, 9, true], ['San Jose', -121.88, 37.33, 9], ['Sacramento', -121.49, 38.58, 4], ['Los Angeles', -118.24, 34.05, 2], ['Seattle', -122.33, 47.6, 1.4], ['Denver', -104.99, 39.74, 1.4], ['Chicago', -87.63, 41.88, 1.4], ['Houston', -95.37, 29.76, 1.4], ['New York', -74, 40.71, 1.4], ['Atlanta', -84.39, 33.75, 1.4]];
  const at = (lon: number, lat: number) => tileOf(lon, lat), box = (a: [number, number], b: [number, number]) => { const [x1, y1] = tileOf(...a), [x2, y2] = tileOf(...b); return [(x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1), Math.abs(y2 - y1)]; };
  return {
    width: GRID.width, height: GRID.height, land: base64(land()), grain: base64(Uint8Array.from({ length: GRID.width * GRID.height }, (_, i) => Math.floor(rough(i) * 4))), states: STATES.length,
    cells: base64(new Uint8Array(sim.cell.buffer, sim.cell.byteOffset, sim.cell.byteLength)), owners: base64(sim.owner), start: sim.start, grown: sim.grown, fought: sim.fought, winner: sim.winner, taken: sim.taken,
    schools: season.schools.map(s => ({ id: s, name: schoolName(s), ...tint(s), at: at(...CAMPUSES[s]) })), order, hours: season.hours, live: season.live,
    regions: [{ name: 'Bay Area', box: box([-123.35, 38.55], [-121.2, 36.9]) }, { name: 'California', box: box([-125.6, 42.2], [-113.2, 32.4]) }, { name: 'US', box: [GRID.width / 2, GRID.height / 2, GRID.width * 1.04, GRID.height * 1.06] }],
    places: places.map(([name, lon, lat, zoom, left]) => ({ name, at: at(lon, lat), zoom, left: !!left })),
    starts: raceNow(r).phase === 'before' ? dayLabel(r.starts, true) : null, waiting: waitingLines(r), season: r.season,
    mine: r.mine ? Math.floor(mySeason(r) / 3600) : null, school: r.my_school ? schoolName(r.my_school) : null,
  };
}

// ── Your school's team ──────────────────────────────────────────────────────
async function teamCode(email: string) { await account(); return sendCode(email.trim()); }
async function teamJoin(email: string, code: string) { await account(); await joinWithCode(email, code); return together(); }
async function teamCounts() { return (await loadCounts()).slice(0, 5).map(c => ({ name: schoolName(c.school), people: c.people })); }

// ── Your character ──────────────────────────────────────────────────────────
const css = (l: number, c: number, h: number) => `oklch(${l}% ${c} ${h})`;
const list = (of: Record<string, string>) => Object.entries(of).map(([id, name]) => ({ id, name }));
async function character() {
  await account();
  const told = await storage.getSettings(), self = readSelf(told.character) ?? FIRST, top = topColor(told);
  return {
    look: write(self), chosen: !!readSelf(told.character), top: top.fill, topName: top.name,
    kinds: (Object.keys(KINDS) as (keyof typeof KINDS)[]).map(id => ({ id, name: KINDS[id], color: NATURAL[id].color, eyes: NATURAL[id].eyes })),
    eyes: list(EYES), hats: list(HATS), extras: list(EXTRAS), outfits: list(OUTFITS), scenes: list(SCENES),
    colors: Object.entries(COLORS).map(([id, [name, l, c, h]]) => ({ id, name, css: css(l, c, h) })),
  };
}
async function dress(look: string) {
  await account();
  if (!readSelf(look)) throw new Error('bad_character');
  storage.setSomaSettings({ ...storage.getSomaSettings(), character: look });
  await storage.saveSettings({ character: look });
  return null;
}

// ── Study rooms ─────────────────────────────────────────────────────────────
const me = () => write(readSelf(storage.getSomaSettings().character) ?? FIRST);
async function rooms() {
  const h = await home<RoomsHome>('rooms_home'); if (!h || !Array.isArray(h.rooms)) return null;
  return {
    school: h.school, schoolName: h.school && schoolName(h.school), top: schoolTop(h.school), named: h.named, size: ROOM_SIZE,
    room: h.room && { id: h.room.id, name: h.room.name }, removed: h.removed ?? [],
    invites: h.invites.map(i => ({ id: i.id, name: i.name, from: i.from, count: i.count, school: i.school === h.school ? null : schoolName(i.school) })),
    rooms: h.rooms.map(r => ({ id: r.id, name: r.name, count: r.count, friends: r.friends, characters: r.characters.map(c => write(readSelf(c) ?? FIRST)) })),
  };
}
async function roomMake(name: string, open: boolean) { await account(); await makeRoom(name, open, me()); return rooms(); }
async function roomJoin(id: string) { await account(); await joinRoom(id, me()); return rooms(); }
async function roomLeave() { await account(); await leaveRoom(); return rooms(); }
async function roomDecline(id: string) { await account(); await declineRoom(id); return rooms(); }
async function roomInvite(username: string) { await account(); await inviteTo(username); return null; }

expose({
  together, friends, friendAct, friendAsk, friendSave, friendFrom, invite, chats, chat, chatOlder, chatSay, chatUnsay, chatReport, personReport, race, map, teamCode, teamJoin, teamCounts,
  character, dress, rooms, roomMake, roomJoin, roomLeave, roomDecline, roomInvite,
});
