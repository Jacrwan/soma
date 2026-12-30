/**
 * The study room inside the iPhone app: the 3D picture with the names under the
 * desks, the voices, the camera and "still here". It is the website's own room
 * (src/components/Rooms, lib/rooms.ts, lib/roomLine.ts), so both sit in the same
 * one. The bar, the chat and everything else you press are the app's
 * (ios/Soma/Room), which hears what's going on through `tell` and answers
 * through window.room.
 */
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './room.css';
import { FIRST, KINDS, SCENES, readSelf, write, type Self } from '../lib/character';
import { act as friendAct } from '../lib/friends';
import { useLine, useOnPhone, useTalking } from '../lib/roomLine';
import { inviteTo, joinRoom, lookAgain, leadTo, leaveRoom, makeRoom, nudged, removeFrom, seatUp, useBeat, useRooms, type Room } from '../lib/rooms';
import { schoolName } from '../lib/schoolTeam';
import { storage } from '../lib/storage';
import { useCamera } from '../components/Character/Camera';
import { act, type Act } from '../components/Character/pose';
import type { Seat } from '../components/Character/three/view';
import { useReal } from '../components/Rooms/RealCamera';
import { Desks, led, note, useLead } from '../components/Rooms/RoomView';
import { schoolTop } from '../components/Rooms/top';
import { useDoing } from '../components/Friends/FriendsPage';
import { account, expose, tell } from './bridge';

const demo = import.meta.env.MODE === 'demo';
type Told = { look: string; note: string; says: Record<string, string>; eye: boolean };
let told: Told = { look: '', note: 'Timer off', says: {}, eye: false }, heard = () => {};
/** What the app says about things only it knows: the timer, the chat, your new look. */
const hear = (more: Partial<Told>) => { told = { ...told, ...more }; heard(); };
let now: Partial<Record<string, (...a: never[]) => unknown>> = {};
/** Runs what the room on screen can do. Nothing happens when there's no room. */
const press = (name: string) => async (...a: unknown[]) => { await (now[name] as ((...a: unknown[]) => unknown) | undefined)?.(...a); return null; };

function RoomPage({ room, at }: { room: Room; at: number }) {
  const [said, setSaid] = useState(told), stage = useRef<HTMLDivElement>(null), cam = useCamera(true), self = readSelf(said.look) ?? FIRST, look = write(self);
  useEffect(() => { heard = () => setSaid(told); heard(); return () => { heard = () => {}; }; }, []);
  const [late, setLate] = useState(false), [may, setMay] = useState(true), [own, setOwn] = useState<Self['scene']>(self.scene), { doing, error, run, setError } = useDoing();
  const real1 = useLine(room.id, room.people, may, cam.live), [fake, setFake] = useState(false), line = demo ? { ...real1, state: 'on' as const, mic: fake ? 'on' as const : 'off' as const, setMic: setFake } : real1;
  const talking = useTalking(), phones = useOnPhone(), real = useReal(cam, line), { setCam, tell: nudge } = line;
  useBeat(look, setLate, line.report, useCallback((voice: boolean, camera: boolean) => { setMay(voice); if (!camera) setCam(null, 'full'); }, [setCam]));
  const shown = useRef(look);
  useEffect(() => { if (shown.current !== look) { shown.current = look; void lookAgain().then(nudge); } }, [look, nudge]);
  const { place, pick, leads } = useLead(room, own, setOwn, doing, run, nudge);
  // The room's chat, which the app reads, looks when the others' pages say there's something new.
  useEffect(() => { const look = () => tell('nudge'); nudged.add(look); return () => { nudged.delete(look); }; }, []);

  const [seats, setSeats] = useState<(string | null)[]>([]), next = seatUp(seats, room.people.map(p => p.username));
  if (next.join() !== seats.join()) setSeats(next);
  const people = next.map(u => room.people.find(p => p.username === u) ?? null), here = talking.split(','), on = phones.split(','), live = line.state === 'on';

  // Everything the app shows around the picture.
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick(n => n + 1), 30_000); return () => clearInterval(t); }, []);
  const news = JSON.stringify({
    id: room.id, name: room.name, open: room.open, school: schoolName(room.school), mine: !!room.mine, led: led(room), leader: room.leader ?? null, invited: room.invited, place, leads, late, error: error || null,
    people: room.people.map(p => ({ username: p.username, name: p.name, school: p.school, schoolName: p.school && schoolName(p.school), character: write(readSelf(p.character) ?? FIRST), note: note(p, at), away: p.away, studying: !!p.studying, mic: !!p.mic && live, cam: !!p.cam && live, talking: here.includes(p.username), phone: on.includes(p.username) })),
    line: line.state, mic: line.mic, quiet: line.quiet, tap: line.tap, camera: cam.status, doing: cam.doing, talking: here.includes('me'), phone: on.includes('me'),
    real: real.on ? 'on' : real.state === 'on' ? 'starting' : real.state, may: real.able,
  });
  useEffect(() => { tell('room', JSON.parse(news)); }, [news]);

  useEffect(() => {
    now = {
      mic: (to: boolean) => line.setMic(to), quiet: (to: boolean) => line.setQuiet(to), hear: line.play, again: line.again,
      camera: (to: boolean) => { if (to) void cam.on(); else cam.off(); }, center: cam.center, real: (to: boolean) => { if (to) real.show(); else real.hide(); },
      face: (a: Act) => act(a), place: (to: string) => { if (to in SCENES) pick(to as Self['scene']); }, nudge, calm: () => setError(''),
      // Everyone's page looks again at once, the removed or blocked person's too.
      remove: async (who: string) => { await removeFrom(who); nudge(); await lookAgain(); }, lead: async (who: string) => { await leadTo(who); nudge(); await lookAgain(); },
      block: async (who: string) => { await friendAct('block', who); nudge(); await lookAgain(); }, invite: async (who: string) => { await inviteTo(who); },
    };
  });

  const me = { who: 'me', name: 'You', leads: false, mic: line.mic === 'on', cam: real.on, talking: here.includes('me'), phone: on.includes('me'), note: said.note };
  return (
    <div ref={stage} style={{ position: 'absolute', inset: 0 }}>
      <Desks place={place} kind={KINDS[self.kind]}
        seats={[{ key: 'me', self, top: schoolTop(room.school), who: 'me', cam: real.on }, ...people.map((p, i): Seat | null => p && { key: p.username, self: readSelf(p.character) ?? FIRST, top: schoolTop(p.school), who: p.away ? 'asleep' : i + 1, cam: !!p.cam && !p.away && live })]}
        labels={[me, ...people.map(p => p && { who: p.username, name: p.name, leads: p.username === room.leader, note: note(p, at), cam: !!p.cam && !p.away && live, says: said.says[p.username], mic: !!p.mic && live, talking: here.includes(p.username), phone: on.includes(p.username) })]} />
      <div className="eye" data-hidden={!(said.eye && cam.live) || undefined} aria-hidden="true"><video ref={cam.video} muted playsInline /><canvas ref={cam.dots} hidden={real.on} /></div>
    </div>
  );
}

/** Tells the app when the room is over: left, dropped or removed. */
function Page({ userId }: { userId: string }) {
  const state = useRooms(userId), room = typeof state === 'object' ? state.home.room : null, was = useRef(false);
  useEffect(() => {
    if (room) { was.current = true; return; }
    if (typeof state !== 'object' || !was.current) return;
    was.current = false; tell('over', { lost: state.lost, removed: state.removed });
  }, [state, room]);
  return room && typeof state === 'object' ? <RoomPage key={room.id} room={room} at={state.at} /> : null;
}

/** `room` only matters to the made-up student, whose rooms this page doesn't share with the rest of the app. */
async function start(first: Partial<Told>, room: { id: string; name: string; open: boolean }) {
  if (demo) await import('./demo');
  const userId = await account(); storage.claimLocalCache(userId); hear(first);
  createRoot(document.getElementById('root')!).render(<StrictMode><Page userId={userId} /></StrictMode>);
  if (demo) { await new Promise(r => setTimeout(r, 50)); await (room.id === 'mine' ? makeRoom(room.name, room.open, told.look) : joinRoom(room.id, told.look)); }
  return null;
}
expose({ start, hear: (more: Partial<Told>) => { hear(more); return null; }, leave: async () => { await leaveRoom(); return null; }, ...Object.fromEntries(['mic', 'quiet', 'hear_', 'again', 'camera', 'center', 'real', 'face', 'place', 'nudge', 'calm', 'remove', 'lead', 'block', 'invite'].map(n => [n, press(n === 'hear_' ? 'hear' : n)])) });
