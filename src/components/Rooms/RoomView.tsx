import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LogOut, Mic, MicOff, Video, VideoOff, Volume2, VolumeX } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import { FIRST, KINDS, SCENES, readSelf, write, type Self } from '../../lib/character';
import { studyTime, useFriends } from '../../lib/friends';
import type { useCharacter } from '../../lib/useCharacter';
import { useTalk, type Talk as Said } from '../../lib/messages';
import { useLine, useTalking, type LineState, type MicState } from '../../lib/roomLine';
import { ROOM_SIZE, leaveRoom, lookAgain, seatUp, useBeat, type Mate, type Room } from '../../lib/rooms';
import { schoolName } from '../../lib/schoolTeam';
import Avatar, { Scene, view } from '../Character/Avatar';
import { CameraView, useCamera } from '../Character/Camera';
import Choose, { Saving } from '../Character/Choose';
import Faces from '../Character/Faces';
import { cams, usePointerFace } from '../Character/pose';
import type { Seat, room as draw } from '../Character/three/view';
import { useDoing } from '../Friends/FriendsPage';
import form from '../Friends/Friends.module.css';
import Talk from '../Messages/Talk';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import People from './People';
import RealCamera, { useReal } from './RealCamera';
import RoomTimer from './RoomTimer';
import { schoolTop } from './top';
import styles from './Rooms.module.css';

const note = (m: Mate, at: number) => m.away ? 'Away' : m.studying ? `${m.studying.subject || 'Studying'}, ${studyTime(m.studying.seconds + Math.max(0, (Date.now() - at) / 1000))}` : 'Here';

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

/** The room you're in: everyone at a desk, you at the front. */
export default function RoomView({ userId, room, at, who, top }: { userId: string; room: Room; at: number; who: ReturnType<typeof useCharacter>; top: string }) {
  const { self } = who, stage = useRef<HTMLDivElement>(null), cam = useCamera(), timer = useTimerContext();
  const [late, setLate] = useState(false), [place, setPlace] = useState(self.scene), { doing, error, run } = useDoing();
  const [may, setMay] = useState(true), line = useLine(room.id, room.people, may, cam.live), talking = useTalking().split(','), real = useReal(cam, line), { setCam } = line;
  // The others see a new look once you've stopped trying things on.
  const look = write(self), [worn, setWorn] = useState(look), shown = useRef(worn), { tell } = line;
  useEffect(() => { const t = window.setTimeout(() => setWorn(look), 500); return () => clearTimeout(t); }, [look]);
  useBeat(worn, setLate, line.report, useCallback((voice: boolean, camera: boolean) => { setMay(voice); if (!camera) setCam(null, 'full'); }, [setCam]));
  useEffect(() => { if (shown.current !== worn) { shown.current = worn; void lookAgain().then(tell); } }, [worn, tell]);
  // Alone, you want to invite someone; with others here, to hear what they're saying.
  const talk = useTalk(null, line.tell), [tab, setTab] = useState<Tab>(room.people.length ? 'chat' : 'you'), on = talk.state === 'closed' && tab === 'chat' ? 'you' : tab;
  const [dressing, setDressing] = useState(false), you = on === 'you' && !dressing;
  const { unread, says: wrote } = useNews(talk, on === 'chat');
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
  const me: Label = { who: 'me', name: 'You', mic, cam: real.on, talking: talking.includes('me'), note: running ? `${timer.activeSession!.subject.name}, ${studyTime(timer.elapsed)}` : 'Timer off' };

  return (
    <div className={frame.frame}>
      <PageHeader title={room.name} description={`${room.open ? `Open to everyone at ${schoolName(room.school)}` : 'Only people invited'}. ${n} of ${ROOM_SIZE} here.`}>
        <RoomTimer start />
        <button type="button" className={ui.btn} disabled={!!doing} onClick={() => void run('leave', leaveRoom)}><LogOut size={15} aria-hidden="true" />Leave</button>
      </PageHeader>
      {error && <p role="alert" className={form.error}>{error}</p>}
      {late && <p role="status" className={styles.lost}>Couldn’t reach Soma for a moment. Others may see you as away until it’s back.</p>}
      <div className={styles.room}>
        <div className={styles.stage} ref={stage}>
          <Desks place={place} kind={KINDS[self.kind]}
            seats={[{ key: 'me', self, top, who: 'me', cam: real.on }, ...people.map((p, i): Seat | null => p && { key: p.username, self: readSelf(p.character) ?? FIRST, top: schoolTop(p.school), who: p.away ? 'asleep' : i + 1, cam: !!p.cam && !p.away && line.state === 'on' })]}
            labels={[me, ...people.map(p => p && { who: p.username, name: p.name, note: note(p, at), cam: !!p.cam && !p.away && line.state === 'on', says: wrote[p.username], mic: !!p.mic && line.state === 'on', talking: talking.includes(p.username) })]} />
          <div className={`${ui.seg} ${styles.where}`} role="group" aria-label="Where the room is">{(Object.keys(SCENES) as Self['scene'][]).map(id => <button key={id} type="button" aria-pressed={place === id} onClick={() => setPlace(id)}>{SCENES[id]}</button>)}</div>
          <div className={styles.voice}>
            <div>
              <button type="button" className={ui.btn} aria-pressed={mic} disabled={line.state !== 'on' || line.mic === 'asking'} onClick={() => line.setMic(!mic)}>{mic ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}{mic ? 'Mic on' : 'Mic off'}</button>
              <button type="button" className={ui.btn} aria-pressed={cam.live} disabled={cam.busy} onClick={() => { if (cam.live) cam.off(); else { setTab('you'); void cam.on(); } }}>{cam.live ? <Video size={16} aria-hidden="true" /> : <VideoOff size={16} aria-hidden="true" />}{cam.live ? 'Camera on' : 'Camera off'}</button>
              <button type="button" className={ui.btn} aria-pressed={!line.quiet} disabled={line.state !== 'on'} onClick={() => line.setQuiet(!line.quiet)}>{line.quiet ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}{line.quiet ? 'Sound off' : 'Sound on'}</button>
            </div>
            <p role="status">{says}{(line.state === 'moved' || line.state === 'failed') && <button type="button" className={ui.textBtn} onClick={line.again}>{line.state === 'moved' ? 'Use it here' : 'Try again'}</button>}</p>
            {real.on && <><p>Everyone here sees your real camera.</p><button type="button" className={ui.primary} onClick={real.hide}>Back to my character</button></>}
            {line.tap && <button type="button" className={ui.primary} onClick={line.play}><Volume2 size={16} aria-hidden="true" />Hear the room</button>}
          </div>
        </div>
        <aside className={styles.side}>
          <div className={ui.seg} role="group" aria-label="Beside the room">
            {(talk.state === 'closed' ? TABS.slice(1) : TABS).map(([id, name]) => <button key={id} type="button" aria-pressed={on === id} onClick={() => setTab(id)}>{name}{id === 'chat' && unread > 0 && <b aria-label={`, ${unread} new`}>{unread}</b>}</button>)}
          </div>
          {on === 'chat' && <div className={styles.chat}><Talk talk={talk} place="room" label="Room chat" empty="Nothing here yet. Everyone in the room can read this, also people who join later. It goes away with the room." onBlocked={lookAgain} /></div>}
          {/* The face is read from this picture, so it stays, out of sight, while you're in the chat. */}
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
            <p className={form.note}>{real.on ? 'Switch back any time. Leaving the room or turning the camera off stops it too.' : cam.live ? 'The room sees your character do what you do. The picture never leaves this device.' : 'Your character can do what your face does. The picture never leaves this device.'}</p></>)}
          </section>
          {on === 'you' && dressing && <Dress who={{ ...who, top: { ...who.top, fill: top } }} done={() => setDressing(false)} />}
          {you && !cam.live && <section aria-label="Expressions"><h2>Or pull a face</h2><Faces skip="talk" /></section>}
          {on === 'people' && <People userId={userId} room={room} left={left} note={m => note(m, at)} full={n >= ROOM_SIZE} tell={line.tell} />}
        </aside>
      </div>
      <Sees userId={userId} real={real.on} />
    </div>
  );
}

/** Changing your character without leaving. Your own desk only shows your back, so the face is here. */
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

type Tab = 'chat' | 'you' | 'people';
const TABS: [Tab, string][] = [['chat', 'Chat'], ['you', 'You'], ['people', 'People']];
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

type Label = { who: string; cam: boolean; name: string; note: string; says?: string; mic: boolean; talking: boolean };
/** One 3D room with everyone in it. Names are real text, put under each desk. */
function Desks({ seats, labels, place, kind }: { seats: (Seat | null)[]; labels: (Label | null)[]; place: Self['scene']; kind: string }) {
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
      {labels.map((l, i) => l && (spots[i] || flat) && <p key={i} data-me={!i || undefined} data-talking={l.talking || undefined} style={flat ? undefined : { left: `${spots[i].x * 100}%`, top: `${Math.min(.95, spots[i].y) * 100}%` }}>{flat && l.cam && <Picture who={l.who} />}<b>{l.name}{l.cam && <Video size={13} role="img" aria-label="Real camera on" />}{l.mic && <Mic size={13} role="img" aria-label="Mic on" />}</b><small data-says={l.says ? '' : undefined}>{l.says ?? l.note}</small></p>)}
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
      <p><Eye size={17} aria-hidden="true" /><span><b>They can see</b> {real && 'you, through your real camera, and '}your name, username, school and character{sharing ? ', how it moves while your camera is on, and your subject and time while your timer runs.' : ', and how it moves while your camera is on. Your subject and time are hidden, as you chose in Friends.'}</span></p>
      <p><Mic size={17} aria-hidden="true" /><span><b>They can hear</b> you only while your mic is on. It starts off, and nothing is recorded.</span></p>
      <p><EyeOff size={17} aria-hidden="true" /><span><b>They can’t see</b> {!real && 'your face or your room, '}your tasks, your grades or your email.</span></p>
    </div>
  );
}
