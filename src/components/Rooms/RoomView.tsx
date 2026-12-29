import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Eye, EyeOff, LogOut, UserPlus, Video, VideoOff } from 'lucide-react';
import { useTimerContext } from '../../contexts/TimerContext';
import { FIRST, KINDS, SCENES, readSelf, write, type Self } from '../../lib/character';
import { studyTime, useFriends } from '../../lib/friends';
import { ROOM_SIZE, inviteTo, leaveRoom, seatUp, useBeat, type Mate, type Room } from '../../lib/rooms';
import { schoolName } from '../../lib/schoolTeam';
import { view } from '../Character/Avatar';
import { CameraView, useCamera } from '../Character/Camera';
import { usePointerFace } from '../Character/pose';
import type { Seat, room as draw } from '../Character/three/view';
import FriendRow from '../Friends/FriendRow';
import { useDoing } from '../Friends/FriendsPage';
import form from '../Friends/Friends.module.css';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import RoomTimer from './RoomTimer';
import { schoolTop } from './top';
import styles from './Rooms.module.css';

const line = (m: Mate, at: number) => m.away ? 'Away' : m.studying ? `${m.studying.subject || 'Studying'}, ${studyTime(m.studying.seconds + Math.max(0, (Date.now() - at) / 1000))}` : 'Here';

/** The room you're in: everyone at a desk, you at the front. */
export default function RoomView({ userId, room, at, self, top }: { userId: string; room: Room; at: number; self: Self; top: string }) {
  const navigate = useNavigate(), stage = useRef<HTMLDivElement>(null), cam = useCamera(), timer = useTimerContext();
  const [late, setLate] = useState(false), [place, setPlace] = useState(self.scene), { doing, error, run } = useDoing();
  useBeat(write(self), setLate);
  usePointerFace(stage);

  const [seats, setSeats] = useState<(string | null)[]>([]), next = seatUp(seats, room.people.map(p => p.username));
  if (next.join() !== seats.join()) setSeats(next);
  const people = next.map(u => room.people.find(p => p.username === u) ?? null), n = room.people.length + 1;
  const running = timer.activeSession && timer.isRunning && !timer.isPaused;
  const me: Label = { name: 'You', note: running ? `${timer.activeSession!.subject.name}, ${studyTime(timer.elapsed)}` : 'Timer off' };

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
            seats={[{ key: 'me', self, top, who: 'me' }, ...people.map((p, i): Seat | null => p && { key: p.username, self: readSelf(p.character) ?? FIRST, top: schoolTop(p.school), who: p.away ? 'asleep' : i + 1 })]}
            labels={[me, ...people.map(p => p && { name: p.name, note: line(p, at) })]} />
          <div className={`${form.seg} ${styles.where}`} role="group" aria-label="Where the room is">{(Object.keys(SCENES) as Self['scene'][]).map(id => <button key={id} type="button" aria-pressed={place === id} onClick={() => setPlace(id)}>{SCENES[id]}</button>)}</div>
        </div>
        <aside className={styles.side}>
          <section aria-label="Your camera">
            <h2>Only you see this</h2>
            <CameraView cam={cam} />
            <div className={form.buttons}>
              {cam.live || cam.busy
                ? <button type="button" className={ui.btn} onClick={cam.off}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>
                : <button type="button" className={ui.primary} onClick={() => void cam.on()}><Video size={15} aria-hidden="true" />Turn camera on</button>}
              {cam.live && <button type="button" className={ui.btn} onClick={cam.center}>Look straight, then recenter</button>}
              <button type="button" className={ui.btn} onClick={() => navigate('/character')}>Change your character</button>
            </div>
            <p className={form.note}>{cam.live ? 'Your character follows your face. The picture never leaves this device.' : 'Your character can follow your face. The picture never leaves this device.'}</p>
          </section>
          <Invite userId={userId} room={room} full={n >= ROOM_SIZE} />
        </aside>
      </div>
      <Sees userId={userId} />
    </div>
  );
}

type Label = { name: string; note: string };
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
      {labels.map((l, i) => l && (spots[i] || flat) && <p key={i} data-me={!i || undefined} style={flat ? undefined : { left: `${spots[i].x * 100}%`, top: `${Math.min(.95, spots[i].y) * 100}%` }}><b>{l.name}</b><small>{l.note}</small></p>)}
      {flat && <p>This browser can’t show the room in 3D. It may help to turn on hardware acceleration in its settings.</p>}
    </div>
  );
}

function Invite({ userId, room, full }: { userId: string; room: Room; full: boolean }) {
  const navigate = useNavigate(), state = useFriends(userId), { doing, error, run } = useDoing();
  if (typeof state !== 'object') return null;
  const free = state.home.friends.filter(f => !room.people.some(p => p.username === f.username));
  return (
    <section aria-label="Invite friends">
      <h2>Invite friends</h2>
      {full ? <p className={form.note}>The room is full.</p>
        : free.length ? <ul>{free.map(f => (
          <li key={f.username}><FriendRow person={f} line={f.studying ? 'Studying now' : `@${f.username}`} on={!!f.studying}>
            {room.invited.includes(f.username) ? <span className={form.sent}><Check size={15} aria-hidden="true" />Invited</span>
              : <button type="button" className={ui.btn} disabled={!!doing} onClick={() => void run(f.username, () => inviteTo(f.username))} aria-label={`Invite ${f.name}`}>Invite</button>}
          </FriendRow></li>
        ))}</ul>
        : <><p className={form.note}>{state.home.friends.length ? 'All your friends are here.' : 'Add friends to bring them in, from any school.'}</p>
          <div className={form.buttons}><button type="button" className={ui.btn} onClick={() => navigate('/friends')}><UserPlus size={15} aria-hidden="true" />Add friends</button></div></>}
      {error && <p role="alert" className={form.error}>{error}</p>}
    </section>
  );
}

function Sees({ userId }: { userId: string }) {
  const friends = useFriends(userId), sharing = typeof friends !== 'object' || friends.home.me?.sharing !== false;
  return (
    <div className={styles.sees}>
      <p><Eye size={17} aria-hidden="true" /><span><b>They can see</b> your name, username, school and character{sharing ? ', and your subject and time while your timer runs.' : '. Your subject and time are hidden, as you chose in Friends.'}</span></p>
      <p><EyeOff size={17} aria-hidden="true" /><span><b>They can’t see</b> your face or your room, your tasks, your grades or your email.</span></p>
    </div>
  );
}
