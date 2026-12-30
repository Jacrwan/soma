import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type MouseEvent } from 'react';
import { Crown, Eye, EyeOff, Image, Info, ListTodo, LogOut, MessageSquare, Mic, MicOff, Smartphone, UserRound, Users, Video, VideoOff, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import { FIRST, KINDS, SCENES, readSelf, write, type Self } from '../../lib/character';
import { studyTime, useFriends } from '../../lib/friends';
import type { useCharacter } from '../../lib/useCharacter';
import { useTalk, type Talk as Said } from '../../lib/messages';
import { useLine, useOnPhone, useTalking, type LineState, type MicState } from '../../lib/roomLine';
import { ROOM_SIZE, leaveRoom, lookAgain, seatUp, setScene, useBeat, type Mate, type Room } from '../../lib/rooms';
import { schoolName } from '../../lib/schoolTeam';
import { storage } from '../../lib/storage';
import Avatar, { Scene, view } from '../Character/Avatar';
import { CameraView, useCamera } from '../Character/Camera';
import Choose, { Saving } from '../Character/Choose';
import Faces from '../Character/Faces';
import { cams, usePointerFace, type Doing } from '../Character/pose';
import type { Seat, room as draw } from '../Character/three/view';
import { useDoing } from '../Friends/FriendsPage';
import form from '../Friends/Friends.module.css';
import Talk from '../Messages/Talk';
import ui from '../shared/ui.module.css';
import People from './People';
import Pop from './Pop';
import RealCamera, { useReal } from './RealCamera';
import RoomTimer from './RoomTimer';
import { Edge, SideHead, useSide } from './Side';
import { schoolTop } from './top';
import FocusPick from './FocusPick';
import { useWork, type Row } from './useWork';
import Work from './Work';
import styles from './Rooms.module.css';

export const note = (m: Mate, at: number) => m.away ? 'Away' : m.studying ? `${m.studying.subject || 'Studying'}, ${studyTime(m.studying.seconds + Math.max(0, (Date.now() - at) / 1000))}` : 'Here';

const MIC: Partial<Record<MicState, string>> = {
  asking: 'Your browser is asking to use the microphone.',
  denied: 'The microphone is blocked. Allow it from the icon in the address bar, then try again.',
  none: 'No microphone found on this device.',
  failed: 'The microphone didn’t start. Close other apps that use it, then try again.',
};
const LINE: Partial<Record<LineState, string>> = {
  connecting: 'Connecting you to the others…',
  limit: 'Voice and moving characters are paused for now. Everything else in the room works.',
  moved: 'You’re in this room in another tab too, and voice is on there.',
  failed: 'Couldn’t connect voice. Your network may be blocking it.',
};

const DOING: Record<Doing, string> = { type: 'on your laptop', read: 'reading', write: 'writing', phone: 'on your phone' };

/** The room you're in: everyone at a desk, you at the front. */
export default function RoomView({ userId, room, at, who, top }: { userId: string; room: Room; at: number; who: ReturnType<typeof useCharacter>; top: string }) {
  const { self } = who, stage = useRef<HTMLDivElement>(null), cam = useCamera(true), timer = useTimerContext();
  const [late, setLate] = useState(false), [own, setOwn] = useState(self.scene), { doing, error, run } = useDoing();
  const [may, setMay] = useState(true), line = useLine(room.id, room.people, may, cam.live), talking = useTalking().split(','), phones = useOnPhone().split(','), real = useReal(cam, line), { setCam } = line;
  // The others see a new look once you've stopped trying things on.
  const look = write(self), [worn, setWorn] = useState(look), shown = useRef(worn), { tell } = line;
  useEffect(() => { const t = window.setTimeout(() => setWorn(look), 500); return () => clearTimeout(t); }, [look]);
  useBeat(worn, setLate, line.report, useCallback((voice: boolean, camera: boolean) => { setMay(voice); if (!camera) setCam(null, 'full'); }, [setCam]));
  useEffect(() => { if (shown.current !== worn) { shown.current = worn; void lookAgain().then(tell); } }, [worn, tell]);
  const talk = useTalk(null, line.tell), side = useSide(talk.state !== 'closed'), { unread, says: wrote } = useNews(talk, side.chat);
  const { place, pick, picks, leads } = useLead(room, own, setOwn, doing, run, tell);
  // One thing at a time floats above the bar.
  const [pop, setPop] = useState<{ on: Popped; from: HTMLElement | null; task?: Row } | null>(null), on = pop?.on, work = useWork(userId);
  const show = (what: Popped) => (e: MouseEvent<HTMLElement>) => { const from = e.currentTarget; setPop(p => p?.on === what ? null : { on: what, from }); };
  if (on === 'place' && !picks) setPop(null);
  const [dressing, setDressing] = useState(false), you = on === 'you' && !dressing;
  // The first time ever, what the others see. The account knows; this browser remembers, so it's asked once here.
  useEffect(() => {
    if (storage.getSomaSettings().roomExplained) return;
    let over = false;
    const known = () => storage.setSomaSettings({ ...storage.getSomaSettings(), roomExplained: true });
    void storage.getSettings().then(async s => {
      if (over) return;
      if (!s.roomExplained) { setPop(p => p ?? { on: 'sees', from: null }); await storage.saveSettings({ roomExplained: true }); }
      known();
    }).catch(() => { /* next time */ });
    return () => { over = true; };
  }, []);
  usePointerFace(stage);

  const [seats, setSeats] = useState<(string | null)[]>([]), next = seatUp(seats, room.people.map(p => p.username));
  if (next.join() !== seats.join()) setSeats(next);
  const people = next.map(u => room.people.find(p => p.username === u) ?? null), n = room.people.length + 1;
  // Someone who left can still be reported or blocked while you're here.
  const [met, setMet] = useState<Mate[]>([]), fresh = room.people.filter(p => !met.some(m => m.username === p.username));
  if (fresh.length) setMet([...met, ...fresh]);
  const left = met.filter(m => !room.people.some(p => p.username === m.username));
  const running = timer.activeSession && timer.isRunning && !timer.isPaused;
  const says = MIC[line.mic] ?? LINE[line.state], mic = line.mic === 'on';
  const me: Label = { who: 'me', name: 'You', leads: led(room) && !!room.mine, mic, cam: real.on, talking: talking.includes('me'), phone: phones.includes('me'), note: running ? `${timer.activeSession!.subject.name}, ${studyTime(timer.elapsed)}` : 'Timer off' };

  // Time counts for a subject: a task without one asks for it first.
  const focus = (r: Row) => { const s = storage.getSubjects().find(s => s.id === r.subjectId); if (s) timer.startSession(s, r.text, 0); else setPop({ on: 'focus', from: document.querySelector<HTMLElement>('[data-focus]'), task: r }); };
  const close = () => setPop(null), beside = (flip: () => void) => () => { close(); flip(); }, above = (what: Popped) => ({ from: pop?.on === what ? pop.from : null, onClose: close });

  return (
    <div className={styles.room} data-room style={{ '--side': `${side.width}px` } as CSSProperties}>
      <div className={styles.stage} ref={stage}>
        <Desks place={place} kind={KINDS[self.kind]}
          seats={[{ key: 'me', self, top, who: 'me', cam: real.on }, ...people.map((p, i): Seat | null => p && { key: p.username, self: readSelf(p.character) ?? FIRST, top: schoolTop(p.school), who: p.away ? 'asleep' : i + 1, cam: !!p.cam && !p.away && line.state === 'on' })]}
          labels={[me, ...people.map(p => p && { who: p.username, name: p.name, leads: p.username === room.leader, note: note(p, at), cam: !!p.cam && !p.away && line.state === 'on', says: wrote[p.username], mic: !!p.mic && line.state === 'on', talking: talking.includes(p.username), phone: phones.includes(p.username) })]} />
        <div className={styles.top}>
        <header className={styles.name}>
          <div><h1>{room.name}</h1><p>{room.open ? `Open to everyone at ${schoolName(room.school)}` : 'Only people invited'}. {n} of {ROOM_SIZE} here.</p></div>
          <button type="button" className={ui.icon} data-bar aria-expanded={on === 'sees'} aria-label="What others see" title="What others see" onClick={() => setPop(p => p?.on === 'sees' ? null : { on: 'sees', from: null })}><Info size={16} aria-hidden="true" /></button>
        </header>
        <button type="button" className={styles.leave} disabled={!!doing} onClick={() => void run('leave', leaveRoom)}><LogOut size={16} aria-hidden="true" />Leave</button>
        <div className={styles.notes}>
          {error && <p role="alert">{error}</p>}
          {leads && <p role="status">You lead this room now. You pick the background, and can remove people.</p>}
          {late && <p role="status">Couldn’t reach Soma for a moment. Others may see you as away until it’s back.</p>}
          <p role="status">{says}{(line.state === 'moved' || line.state === 'failed') && <button type="button" className={ui.textBtn} onClick={line.again}>{line.state === 'moved' ? 'Use it here' : 'Try again'}</button>}</p>
          {real.on && <><p>Everyone here sees your real camera.</p><button type="button" className={ui.primary} onClick={real.hide}>Back to my character</button></>}
          {line.tap && <button type="button" className={ui.primary} onClick={line.play}><Volume2 size={16} aria-hidden="true" />Hear the room</button>}
        </div>
        </div>
      </div>
      {(side.chat || side.work) && <aside className={styles.side} aria-label="Beside the room">
        <Edge width={side.width} resize={side.resize} />
        {side.work && <section aria-label="Your tasks"><SideHead title="Tasks" onClose={side.flipWork} /><div className={styles.work}><Work work={work} onFocus={focus} /></div></section>}
        {side.chat && <section aria-label="Chat"><SideHead title="Chat" onClose={side.flipChat} /><Talk talk={talk} place="room" label="Room chat" empty="Nothing here yet. Everyone in the room can read this, also people who join later. It goes away with the room." onBlocked={lookAgain} /></section>}
      </aside>}
      {/* Four and four around Focus, which sits right under your own desk. What you send on the left, the room on the right. */}
      <div className={styles.under}><div className={styles.bar} data-bar role="group" aria-label="Room controls">
        <div className={styles.mine}>
          <Tool icon={mic ? Mic : MicOff} name={mic ? 'Mic on' : 'Mic off'} lit={mic} aria-pressed={mic} disabled={line.state !== 'on' || line.mic === 'asking'} onClick={() => line.setMic(!mic)} />
          <Tool icon={cam.live ? Video : VideoOff} name={cam.live ? 'Camera on' : 'Camera off'} lit={cam.live} aria-pressed={cam.live} disabled={cam.busy} onClick={e => { if (cam.live) cam.off(); else { setDressing(false); setPop({ on: 'you', from: e.currentTarget }); void cam.on(); } }} />
          <Tool icon={line.quiet ? VolumeX : Volume2} name={line.quiet ? 'Sound off' : 'Sound on'} aria-pressed={!line.quiet} disabled={line.state !== 'on'} onClick={() => line.setQuiet(!line.quiet)} />
          <Tool icon={UserRound} name="You" aria-pressed={on === 'you'} onClick={show('you')} />
        </div>
        <RoomTimer onStart={show('focus')} open={on === 'focus'} />
        <div className={styles.shared}>
          <Tool icon={Users} name="People" aria-pressed={on === 'people'} onClick={show('people')} />
          {picks && <Tool icon={Image} name="Background" aria-pressed={on === 'place'} onClick={show('place')} />}
          <Tool icon={ListTodo} name="Tasks" aria-pressed={side.work} onClick={beside(side.flipWork)} />
          {talk.state !== 'closed' && <Tool icon={MessageSquare} name="Chat" aria-pressed={side.chat} aria-label={unread ? `Chat, ${unread} new` : undefined} count={unread} onClick={beside(side.flipChat)} />}
        </div>
      </div></div>
      {on === 'sees' && <Pop label="What others see" up {...above('sees')}><Sees userId={userId} real={real.on} /><button type="button" className={ui.primary} onClick={close}>Got it</button></Pop>}
      {on === 'focus' && !timer.activeSession && <Pop label="Focus" key={pop?.task?.key} {...above('focus')}><FocusPick work={work} task={pop?.task} done={close} /></Pop>}
      {on === 'people' && <Pop label="People" {...above('people')}><People userId={userId} room={room} left={left} note={m => note(m, at)} full={n >= ROOM_SIZE} tell={line.tell} /></Pop>}
      {on === 'place' && picks && <Pop label="Background" {...above('place')}><h2>{led(room) ? 'Background for everyone' : 'Background'}</h2><div className={styles.places} role="group" aria-label="Where the room is">{(Object.keys(SCENES) as Self['scene'][]).map(id => <button key={id} type="button" aria-pressed={place === id} onClick={() => pick(id)}><span><Scene of={id} /></span>{SCENES[id]}</button>)}</div></Pop>}
      {/* The face is read from this picture, so it stays, out of sight, when this is closed. */}
      <Pop label="You" open={on === 'you'} {...above('you')}>
        <section aria-label="Your camera" className={you ? undefined : styles.behind} aria-hidden={!you || undefined}>
          {you && <h2>{real.on ? 'Everyone here sees this' : 'Only you see this'}</h2>}
          <CameraView cam={cam} shown={real.on} />
          {you && (real.asking ? <RealCamera real={real} /> : <><div className={form.buttons}>
            {cam.live || cam.busy
              ? <button type="button" className={ui.btn} onClick={cam.off}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>
              : <button type="button" className={ui.primary} onClick={() => void cam.on()}><Video size={15} aria-hidden="true" />Turn camera on</button>}
            {cam.live && <button type="button" className={ui.btn} onClick={cam.center}>Look straight, then recenter</button>}
            <button type="button" className={ui.btn} onClick={() => setDressing(true)}>Change your character</button>
          </div>
          {cam.live && <RealCamera real={real} />}
          <p className={form.note}>{real.on ? 'Switch back any time. Leaving the room or turning the camera off stops it too.' : 'The room sees when you’re on your phone. The picture never leaves this device.'}</p>
          {cam.live && !real.on && <p role="status" className={form.note}>{cam.doing && <>The room sees you <b>{DOING[cam.doing]}</b>.</>}</p>}</>)}
        </section>
        {on === 'you' && dressing && <Dress who={{ ...who, top: { ...who.top, fill: top } }} done={() => setDressing(false)} />}
        {you && !cam.live && <section aria-label="Expressions"><h2>Or pull a face</h2><Faces skip="talk" /></section>}
      </Pop>
    </div>
  );
}

/** Changing your character without leaving. The big picture is where you see it best. */
function Dress({ who, done }: { who: ReturnType<typeof useCharacter>; done: () => void }) {
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus({ preventScroll: true }), []);
  return (
    <section className={styles.dress} aria-label="Change your character">
      <div><h2 ref={top} tabIndex={-1}>Your character</h2><Saving who={who} /><button type="button" className={ui.primary} onClick={done}>Done</button></div>
      <div>
        <div className={styles.you}><Scene of={who.self.scene} /><Avatar live self={who.self} top={who.top.fill} title={`Your character: ${KINDS[who.self.kind]}`} /></div>
        <Choose who={who} scene={false} />
      </div>
    </section>
  );
}

/** Whether this room has a leader. Not before room_leader_migration.sql: then everyone picks their own background. */
export const led = (room: Room) => room.leader !== undefined;
const LEADS_MS = 10_000;
/** The background everyone sees, picking it, and hearing that the lead passed to you. */
export function useLead(room: Room, own: Self['scene'], setOwn: (to: Self['scene']) => void, doing: string, run: ReturnType<typeof useDoing>['run'], tell: () => void) {
  const [trying, setTrying] = useState<Self['scene'] | null>(null), want = useRef<Self['scene'] | null>(null);
  const [leads, setLeads] = useState(false), was = useRef(room.mine), mine = !!room.mine;
  useEffect(() => {
    const before = was.current; was.current = mine;
    if (!mine || before !== false) return;
    setLeads(true);
    const t = window.setTimeout(() => setLeads(false), LEADS_MS); return () => { clearTimeout(t); setLeads(false); };
  }, [mine]);
  const shared = room.scene && Object.keys(SCENES).includes(room.scene) ? room.scene as Self['scene'] : null;
  // You see your pick at once. Picking again while it's being saved: the last one counts.
  const pick = (id: Self['scene']) => {
    if (!led(room)) return setOwn(id);
    if (doing && !want.current) return;
    const going = want.current; want.current = id; setTrying(id);
    if (!going) void run('scene', async () => {
      try { for (let sent = ''; sent !== want.current;) await setScene(sent = want.current!); tell(); } finally { want.current = null; setTrying(null); }
    });
  };
  return { place: trying ?? shared ?? own, pick, picks: mine || !led(room), leads: leads && led(room) };
}

type Popped = 'focus' | 'sees' | 'you' | 'people' | 'place';
/** One button in the bar: its picture, its word under it, and lit while it sends something. */
function Tool({ icon: Icon, name, lit, count = 0, ...rest }: { icon: LucideIcon; name: string; lit?: boolean; count?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={styles.tool} data-lit={lit || undefined} title={name} {...rest}><Icon size={20} strokeWidth={1.75} aria-hidden="true" /><span>{name}</span>{count > 0 && <b aria-hidden="true">{count > 99 ? '99+' : count}</b>}</button>;
}
const SAYS_MS = 8000;

/** How many messages came in while the chat wasn't on screen, and what each person just wrote. */
function useNews({ messages, state }: Said, open: boolean) {
  const newest = messages[messages.length - 1]?.id ?? 0, [read, setRead] = useState<number | null>(null), known = useRef<number | null>(null), [says, setSays] = useState<Record<string, string>>({});
  // What was there when you came in isn't news.
  useEffect(() => { if (state === 'on' && (open || read === null)) setRead(newest); }, [state, open, newest, read]);
  useEffect(() => {
    if (state !== 'on') return;
    const from = known.current; known.current = Math.max(newest, from ?? 0);
    if (from === null) return;
    const fresh = messages.filter(m => m.id > from && !m.mine);
    if (!fresh.length) return;
    const now = Object.fromEntries(fresh.map(m => [m.username!, m.text]));
    setSays(s => ({ ...s, ...now }));
    window.setTimeout(() => setSays(s => Object.fromEntries(Object.entries(s).filter(([who, text]) => now[who] !== text))), SAYS_MS);
  }, [messages, newest, state]);
  return { unread: read === null || open ? 0 : messages.filter(m => m.id > read && !m.mine).length, says };
}

export type Label = { who: string; leads: boolean; cam: boolean; name: string; note: string; says?: string; mic: boolean; talking: boolean; phone: boolean };
/** One 3D room with everyone in it. Names are real text, put under each desk. */
export function Desks({ seats, labels, place, kind }: { seats: (Seat | null)[]; labels: (Label | null)[]; place: Self['scene']; kind: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), [made, setMade] = useState<ReturnType<typeof draw> | null>(null);
  const [spots, setSpots] = useState<{ x: number; y: number }[]>([]), [flat, setFlat] = useState(false), cast = JSON.stringify(seats);
  useEffect(() => {
    let over = false, stop = () => {};
    void view().then(v => {
      if (over) return;
      if (!v.able()) { setFlat(true); return; }
      const r = v.room(canvas.current!, setSpots);
      stop = r.stop; setMade(r);
    }).catch(e => { console.error('[room]', e); if (!over) setFlat(true); });
    return () => { over = true; stop(); };
  }, []);
  useEffect(() => made?.sit(JSON.parse(cast) as (Seat | null)[]), [made, cast]);
  useEffect(() => made?.at(place), [made, place]);
  const others = labels.filter(Boolean).length - 1;
  return (
    <div className={styles.desks} data-flat={flat || undefined}>
      <canvas ref={canvas} data-of={place} role="img" aria-label={`A study room with your ${kind.toLowerCase()} and ${others === 1 ? '1 other person' : `${others} other people`}`} />
      {labels.map((l, i) => l && (spots[i] || flat) && <p key={i} data-me={!i || undefined} data-talking={l.talking || undefined} style={flat ? undefined : { left: `${spots[i].x * 100}%`, top: `${Math.min(.95, spots[i].y) * 100}%` }}>{flat && l.cam && <Picture who={l.who} />}<b>{l.name}{l.leads && <Crown size={13} role="img" aria-label="Leads the room" />}{l.cam && <Video size={13} role="img" aria-label="Real camera on" />}{l.mic && <Mic size={13} role="img" aria-label="Mic on" />}</b><small data-says={l.says ? '' : undefined} data-phone={(!l.says && l.phone) || undefined}>{l.says ?? (l.phone ? <><Smartphone size={13} aria-hidden="true" />{i ? 'On their phone' : 'On your phone'}</> : l.note)}</small></p>)}
      {flat && <p>This browser can’t show the room in 3D. It may help to turn on hardware acceleration in its settings.</p>}
    </div>
  );
}

/** A real camera where the room can't be drawn in 3D. */
function Picture({ who }: { who: string }) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const look = () => { const from = cams.get(who)?.srcObject ?? null; if (el.current && el.current.srcObject !== from) { el.current.srcObject = from; void el.current.play().catch(() => {}); } };
    look(); const t = window.setInterval(look, 500); return () => clearInterval(t);
  }, [who]);
  return <video ref={el} muted playsInline aria-hidden="true" data-me={who === 'me' || undefined} />;
}

function Sees({ userId, real }: { userId: string; real: boolean }) {
  const friends = useFriends(userId), sharing = typeof friends !== 'object' || friends.home.me?.sharing !== false;
  return (
    <div className={styles.sees}>
      <h2>In this room</h2>
      <p><Eye size={17} aria-hidden="true" /><span><b>They can see</b> {real && 'you, through your real camera, and '}your name, username, school and character{sharing ? ', and your subject and time while your timer runs.' : '. Your subject and time are hidden, as you chose in Settings.'}</span></p>
      <p><Smartphone size={17} aria-hidden="true" /><span><b>With your camera on,</b> your character does what you do: your face, and whether you’re on your laptop, a book or your phone. A red exclamation mark shows over your head when you’re on your phone. {!real && 'The picture stays on your device.'}</span></p>
      <p><Mic size={17} aria-hidden="true" /><span><b>They can hear</b> you only while your mic is on. It starts off, and nothing is recorded.</span></p>
      <p><EyeOff size={17} aria-hidden="true" /><span><b>They can’t see</b> {!real && 'your face or your room, '}your tasks, your grades or your email.</span></p>
    </div>
  );
}
