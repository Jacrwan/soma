/**
 * Friends, messages, rooms and a race for the iPhone app's made-up student, so
 * every screen can be tried and tested without an account. Nobody here is real.
 * Only in the demo build of the core (src/native/core.ts).
 */
import { withPeople } from '../demo/client';

type Person = { username: string; name: string; school: string | null };
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const day = (n: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const B = 'berkeley.edu', S = 'stanford.edu';
const began = Date.now();

const me = { username: 'maya.c', name: 'Maya', sharing: true, rename: undefined as string | undefined };
let named = true, team: string | null = B;
const mates: (Person & { subject: string | null; started: number })[] = [
  { username: 'jordan.k', name: 'Jordan', school: B, subject: 'Organic Chemistry', started: began - 47 * 60_000 },
  { username: 'priya', name: 'Priya', school: B, subject: 'Physics II', started: began - 12 * 60_000 },
  { username: 'theo_w', name: 'Theo', school: S, subject: null, started: 0 },
  { username: 'sam.ortiz', name: 'Sam', school: B, subject: null, started: 0 },
];
let asks: Person[] = [{ username: 'lena.b', name: 'Lena', school: B }], sent: Person[] = [{ username: 'marcus7', name: 'Marcus', school: null }], blocked: Person[] = [];
const friendsHome = () => ({
  me: named ? me : null, invited: [], unnamed: 1, asks, sent, blocked,
  friends: mates.map(m => ({ username: m.username, name: m.name, school: m.school, studying: m.subject ? { subject: m.subject, seconds: Math.round((Date.now() - m.started) / 1000) } : null })),
});

type Said = { id: number; mine: boolean; text: string; at: string; username?: string; name?: string };
let next = 100;
const talks: Record<string, Said[]> = {
  'jordan.k': [
    { id: 1, mine: false, text: 'are you doing the orgo problem set tonight?', at: ago(1510) }, { id: 2, mine: true, text: 'yeah after dinner. 8ish?', at: ago(1504) },
    { id: 3, mine: false, text: 'perfect, I’ll open a room', at: ago(1502) }, { id: 4, mine: false, text: 'ok question 7 is actually impossible', at: ago(26) }, { id: 5, mine: false, text: 'come sit with us, Priya’s here too', at: ago(4) },
  ],
  priya: [{ id: 6, mine: true, text: 'thank you for the lab notes!!', at: ago(320) }, { id: 7, mine: false, text: 'of course. good luck tomorrow', at: ago(311) }],
  theo_w: [{ id: 8, mine: false, text: 'we’re winning this week btw', at: ago(2900) }, { id: 9, mine: true, text: 'it’s only Wednesday', at: ago(2895) }],
};
const unread: Record<string, number> = { 'jordan.k': 2 };
const roomSaid: Said[] = [{ id: 20, mine: false, username: 'jordan.k', name: 'Jordan', text: 'first break at 40 past?', at: ago(18) }, { id: 21, mine: true, username: me.username, name: me.name, text: 'works for me', at: ago(17) }, { id: 22, mine: false, username: 'priya', name: 'Priya', text: 'someone explain gauss’s law like I’m five', at: ago(6) }];
const seen = (list: Said[], person?: Person) => ({ result: 'done', mark: String(list[list.length - 1]?.id ?? 0), messages: list.slice(-100), more: false, can: true, person });

const LOOKS: Record<string, string> = { 'jordan.k': 'cat.gray.green.beanie.none.puffer.coral.library', priya: 'bunny.cream.brown.none.glasses.knit.violet.cafe', 'sam.ortiz': 'duck.yellow.brown.grad.none.overalls.sky.library', dev: 'robot.sky.blue.headphones.none.hoodie.ink.night', 'lena.b': 'axolotl.pink.brown.sprout.none.stripes.mint.library' };
let mine: { id: string; name: string; open: boolean; scene: string; leads: boolean; people: string[]; invited: string[] } | null = null;
const listed = [{ id: 'r1', name: 'Orgo midterm', people: ['jordan.k', 'priya'], open: true }, { id: 'r2', name: 'CS 61B quiet room', people: ['dev', 'lena.b', 'sam.ortiz'], open: true }];
let invites = [{ id: 'r1', name: 'Orgo midterm', school: B, from: 'Jordan', count: 2 }];
const mate = (u: string) => { const m = mates.find(x => x.username === u); return { username: u, name: m?.name ?? (u === 'dev' ? 'Dev' : 'Lena'), school: B, character: LOOKS[u], away: false, mic: u === 'jordan.k', cam: false, wire: undefined, studying: m?.subject ? { subject: m.subject, seconds: Math.round((Date.now() - m.started) / 1000) } : u === 'dev' ? { subject: 'CS 61B', seconds: Math.round((Date.now() - began) / 1000) + 1980 } : null }; };
const roomsHome = () => ({
  school: team, named, removed: [], invites: mine ? [] : invites,
  room: mine && { id: mine.id, name: mine.name, school: B, open: mine.open, mine: mine.leads, leader: mine.leads ? null : mine.people[0] ?? null, scene: mine.scene, people: mine.people.map(mate), invited: mine.invited },
  rooms: listed.map(r => ({ id: r.id, name: r.name, count: r.people.length, friends: r.people.filter(p => mates.some(m => m.username === p)).map(p => mate(p).name), characters: r.people.map(p => LOOKS[p]) })),
});

/** Six weeks in, Berkeley a little ahead, and the week still open. */
const WEEKS: [number, number][] = [[212, 240], [318, 291], [402, 388], [377, 431], [455, 402], [188, 171]];
function race() {
  const monday = -((new Date().getDay() + 6) % 7), first = monday - 7 * (WEEKS.length - 1), of = (i: number) => WEEKS.reduce((n, w) => n + w[i], 0);
  const terms = [{ name: 'Fall', starts: day(first), ends: day(first + 90) }], ours = [B, S].map((school, i) => ({ school, need: 0, hours: of(i), terms }));
  return {
    today: day(0), season: 'The fall season', starts: day(first), ends: day(first + 90), next_day: day(0), my_school: team, schools: ours,
    weeks: WEEKS.map((w, i) => ({ week: day(first + i * 7), ends: day(first + i * 7 + 6), hours: { [B]: w[0], [S]: w[1] } })),
    mine: team ? Object.fromEntries(WEEKS.map((_, i) => [day(first + i * 7), (6 + i * 1.3) * 3600])) : null,
  };
}

withPeople((name, a) => {
  const who = String(a.p_who ?? '');
  switch (name) {
    case 'friends_home': return friendsHome();
    case 'friend_save': Object.assign(me, { username: a.p_username, name: a.p_name, sharing: a.p_sharing }); named = true; return { result: 'done', home: friendsHome() };
    case 'friend_find': return { result: 'found', person: { username: 'nia', name: 'Nia' }, tie: null };
    case 'friend_act': {
      const known: Person | undefined = [...asks, ...sent, ...mates, ...blocked].find(p => p.username === who) ?? (who === 'nobody' ? undefined : { username: who, name: who[0]?.toUpperCase() + who.slice(1), school: null });
      if (!known) return { result: 'nobody' };
      asks = asks.filter(p => p.username !== who); if (a.p_action !== 'ask') sent = sent.filter(p => p.username !== who); blocked = blocked.filter(p => p.username !== who);
      if (a.p_action === 'accept') mates.push({ ...known, subject: null, started: 0 });
      if (a.p_action === 'ask' && !sent.some(p => p.username === who)) sent = [...sent, known];
      if (a.p_action === 'remove' || a.p_action === 'block') { const i = mates.findIndex(m => m.username === who); if (i >= 0) mates.splice(i, 1); }
      if (a.p_action === 'block') blocked = [...blocked, known];
      return { result: 'done', home: friendsHome() };
    }
    case 'chats_home': return { named, chats: mates.filter(m => talks[m.username]).map(m => { const l = talks[m.username], x = l[l.length - 1]; return { username: m.username, name: m.name, unread: unread[m.username] ?? 0, last: { mine: x.mine, text: x.text, at: x.at } }; }).sort((x, y) => y.last.at.localeCompare(x.last.at)) };
    case 'chat_open': { const m = mates.find(x => x.username === who); if (!m) return { result: 'gone' }; unread[who] = 0; const l = talks[who] ??= []; return a.p_mark === String(l[l.length - 1]?.id ?? 0) ? { result: 'same' } : seen(l, { username: m.username, name: m.name, school: m.school }); }
    case 'chat_say': { const l = talks[who] ??= [], m = mates.find(x => x.username === who)!; l.push({ id: ++next, mine: true, text: String(a.p_body), at: ago(0) }); return seen(l, { username: m.username, name: m.name, school: m.school }); }
    case 'room_chat': return a.p_mark === String(roomSaid[roomSaid.length - 1].id) ? { result: 'same' } : seen(roomSaid);
    case 'room_say': roomSaid.push({ id: ++next, mine: true, username: me.username, name: me.name, text: String(a.p_body), at: ago(0) }); return seen(roomSaid);
    case 'chat_unsay': for (const l of [...Object.values(talks), roomSaid]) { const i = l.findIndex(m => m.id === a.p_id); if (i >= 0) l.splice(i, 1); } return { result: 'done' };
    case 'school_race': return race();
    case 'rooms_home': return roomsHome();
    case 'room_make': mine = { id: 'mine', name: String(a.p_name), open: a.p_open === true, scene: 'library', leads: true, people: [], invited: [] }; return { result: 'done', home: roomsHome() };
    case 'room_join': { const r = listed.find(x => x.id === a.p_room); if (!r) return { result: 'closed' }; mine = { id: r.id, name: r.name, open: true, scene: 'library', leads: false, people: r.people, invited: [] }; invites = []; return { result: 'done', home: roomsHome() }; }
    case 'room_beat': return { result: 'done', room: roomsHome().room, voice: true, camera: true, removed: [] };
    case 'room_act':
      if (a.p_action === 'leave') mine = null;
      if (a.p_action === 'decline') invites = invites.filter(i => i.id !== who);
      if (mine && a.p_action === 'invite') mine.invited = [...mine.invited, who];
      if (mine && a.p_action === 'remove') mine.people = mine.people.filter(p => p !== who);
      if (mine && a.p_action === 'scene') mine.scene = who;
      if (mine && a.p_action === 'lead') mine.leads = false;
      return { result: 'done', home: roomsHome() };
    default: return undefined;
  }
});

// What the server would answer about teams and invites.
const real = window.fetch;
window.fetch = async (input, init) => {
  const body = (() => { try { return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>; } catch { return {}; } })(), json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  switch (body.action) {
    case 'team-code': return json({ email: body.email });
    case 'team-join': if (body.code !== '123456') return json({ error: 'That code isn’t right. Check the email and try again.' }, 400); team = B; return json({ school: B });
    case 'team-counts': return json({ schools: [{ school: B, people: 214 }, { school: S, people: 198 }, { school: 'ucla.edu', people: 41 }] });
    case 'referral-status': return json({ code: 'mayademo', counted: 2, needed: 5, waitUntil: null, windowDays: 60, totalFriends: 2, rewards: [] });
    case 'support-send': return json({ ok: true });
    case 'get-ai-budget': return json({ used: 38, available: 100, percent: 38, resetsAt: new Date(Date.now() + 12 * 86_400_000).toISOString(), trial: false, topups: 0 });
    default: return real(input, init);
  }
};

void import('../lib/supabase').then(({ supabase }) => supabase.from('school_waitlist').insert({ user_id: '00000000-0000-4000-8000-00000000d3e0', school: B, email: 'maya@berkeley.edu', joined_at: ago(9000) }));

// Habits kept this week and two things on their mind, so neither part of Today is empty.
void Promise.all([import('../lib/supabase'), import('../lib/habits'), import('../lib/habitsStore')]).then(async ([{ supabase }, { weekDays }, { saveHabits }]) => {
  const { data: { user } } = await supabase.auth.getUser(), week = weekDays(), days = week.filter(d => d <= day(0));
  if (!user) return;
  await saveHabits({ items: [{ id: 'gym', title: 'Gym', perWeek: 3 }, { id: 'sleep', title: 'In bed by midnight', perWeek: 5 }], done: { gym: days.slice(0, 1), sleep: days.slice(0, 2) } });
  await supabase.from('brain_dump_items').insert([{ id: crypto.randomUUID(), user_id: user.id, text: 'Email Prof. Alvarez about the lab makeup', created_at: ago(400) }, { id: crypto.randomUUID(), user_id: user.id, text: 'Buy blue books for the midterm', created_at: ago(90) }]);
});
