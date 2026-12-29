import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, Eye, EyeOff, Plus, Video, VideoOff, X } from 'lucide-react';
import Avatar, { Scene, view } from './Avatar';
import { CameraView, useCamera } from './Camera';
import { Faces } from './Studio';
import { CAST, KINDS, SCENES, type Self } from './character';
import Person from './Person';
import { me, usePointerFace, type Face } from './pose';
import { FRIENDS, LIVE, span } from './fixtures';
import { useLab } from './lab';
import { Frame, StartStop, Title, hms, tone, useGap } from './parts';
import s from './Lab.module.css';
import r from './Rooms.module.css';

const ROOMS = [['rooms-1', 'The long table'], ['rooms-2', 'Mirror'], ['rooms-3', 'Window seats'], ['rooms-4', 'Lights on'], ['rooms-5', 'Real desks']];

/** What the other students see and don't, in two lines, on every room. */
function Sees({ can, cannot }: { can: string; cannot: string }) {
  return (
    <div className={r.sees}>
      <p><Eye size={17} aria-hidden="true" /><span><b>They can see</b> {can}</span></p>
      <p><EyeOff size={17} aria-hidden="true" /><span><b>They can’t see</b> {cannot}</span></p>
    </div>
  );
}
export function Room({ id, title, sees, children, side }: { id: string; title: string; sees: { can: string; cannot: string }; children: ReactNode; side?: ReactNode }) {
  const { search } = useLocation();
  return (
    <Frame page="Rooms" nav="rail">
      <Title side={side}>{title}</Title>
      {children}
      <Sees {...sees} />
      <nav className={r.others} aria-label="Other room ideas">{ROOMS.map(([to, name], i) => <Link key={to} to={`/design-lab/${to}${search}`} aria-current={to === id ? 'page' : undefined}>{i + 1}. {name}</Link>)}</nav>
    </Frame>
  );
}
/** The timer stays with you in every room. */
export function MyTimer() {
  const lab = useLab(), on = lab.subjects.find(x => x.id === lab.running) ?? lab.subjects[0];
  return (
    <div className={r.mine} style={tone(on.color)}>
      <StartStop id={on.id} /><span><b className={s.num}>{hms(lab.seconds)}</b><small><i className={s.dot} />{on.name}</small></span>
      <button className={s.ghost} onClick={lab.finish} disabled={!lab.running}><Check size={15} aria-hidden="true" />Finish</button>
    </div>
  );
}

type Spot = { self: Self; who: number | 'me'; name: string; note: string } | null;
/** One 3D room with everyone in it. Names are real text, put where each person sits. */
function Place({ seats, place, plan, onSit }: { seats: Spot[]; place: Self['scene']; plan: 'hall' | 'table'; onSit?: (i: number) => void }) {
  const lab = useLab(), box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), made = useRef<{ be: (i: number, who: 'me' | 'asleep') => void } | null>(null);
  const cast = JSON.stringify(seats.map(x => x && { self: x.self, who: x.who })), school = lab.home.fill, awake = !!lab.running, now = useRef(awake), mine = seats.findIndex(x => x?.who === 'me'), [flat, setFlat] = useState(false); now.current = awake;
  useEffect(() => {
    let over = false, stop = () => {}; const list = JSON.parse(cast) as ({ self: Self; who: number | 'me' } | null)[];
    void view().then(v => {
      if (over) return; if (!v.able()) { setFlat(true); return; }
      made.current = v.room(canvas.current!, list.map(x => x && { ...x, who: x.who === 'me' && !now.current ? 'asleep' : x.who }), place, school, plan, at => {
        [...box.current!.children].slice(1).forEach((el, i) => Object.assign((el as HTMLElement).style, { left: `${at[i].x * 100}%`, top: `${at[i].y * 100}%`, visibility: 'visible' }));
      });
      stop = (made.current as ReturnType<typeof v.room>).stop;
    });
    return () => { over = true; stop(); made.current = null; };
  }, [cast, school, place, plan]);
  useEffect(() => made.current?.be(mine, awake ? 'me' : 'asleep'), [mine, awake]);
  const others = seats.filter(x => x && x.who !== 'me').length;
  return (
    <div className={r.place3d} ref={box} data-kind={lab.self.kind} data-plan={plan} data-flat={flat || undefined}>
      <canvas ref={canvas} data-of={place} role="img" aria-label={`A study room: your ${KINDS[lab.self.kind].toLowerCase()} and ${others} others`} />
      {seats.map((x, i) => x
        ? <p key={i} data-me={x.who === 'me' || undefined}><b>{x.name}</b><small className={s.num}>{x.note}</small></p>
        : <button key={i} onClick={() => onSit?.(i)} aria-label={`Take seat ${i + 1}`}><Plus size={16} aria-hidden="true" />Sit here</button>)}
      {flat && <p>This room is 3D, and this browser can’t draw 3D. Turn on hardware acceleration in its settings to see it.</p>}
    </div>
  );
}

const SITTING = [{ ...FRIENDS[0], seat: 0 }, { ...FRIENDS[2], seat: 1 }, { ...FRIENDS[1], seat: 5 }, { ...FRIENDS[4], id: 'sam', name: 'Sam', subject: 'Linguistics', minutes: 17, seat: 3 }];
export function RoomTable() {
  const lab = useLab(), [seat, setSeat] = useState(2), cam = useCamera();
  const seats = Array.from({ length: 6 }, (_, i): Spot => {
    if (i === seat) return { self: lab.self, who: 'me', name: 'You', note: lab.running ? hms(lab.seconds) : 'On a break' };
    const x = SITTING.find(p => p.seat === i); return x ? { self: CAST[x.look], who: x.look, name: x.name, note: `${x.subject}, ${span(x.minutes)}` } : null;
  });
  return (
    <Room id="rooms-1" title="The long table" side={<MyTimer />} sees={{ can: 'your character, first name, subject, and how long you’ve been studying.', cannot: 'you. The camera is off unless you turn it on, and then only moves your character. No picture is sent, and there is no microphone.' }}>
      <div className={r.table}><Place seats={seats} place="cafe" plan="table" onSit={setSeat} /></div>
      <div className={r.follow}>
        <CameraView cam={cam} />
        {cam.live || cam.busy
          ? <button className={s.ghost} onClick={cam.off}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>
          : <button className={s.btn} onClick={cam.on}><Video size={15} aria-hidden="true" />Move with my camera</button>}
        <p className={s.quiet}>{cam.live ? 'Only you see this picture. Your character copies your head, eyes and mouth.' : 'Your character is reading on its own. Turn on your camera and it does what you do.'}</p>
      </div>
    </Room>
  );
}

const PLACES = Object.entries(SCENES) as [Self['scene'], string][];
/** The few numbers your own device makes out of the picture, read a few times a second. */
function Sent({ on }: { on: boolean }) {
  const [f, setF] = useState<Face>(me.face);
  useEffect(() => { const t = setInterval(() => setF({ ...me.face }), 120); return () => clearInterval(t); }, []);
  const pct = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`;
  const look = (x: Face) => { const [n, v] = ([['Smile', x.smile], ['Sad', x.sad], ['Surprised', x.wow], ['Angry', x.mad]] as const).reduce((a, b) => b[1] > a[1] ? b : a); return v > .25 ? `${n} ${pct(v)}` : 'Resting'; };
  return <dl className={s.num}>{([['Head turn', `${Math.round(f.turn * 45)}°`], ['Head nod', `${Math.round(f.nod * 24)}°`], ['Eyes open', pct((f.left + f.right) / 2)], ['Mouth open', pct(f.mouth)], ['Expression', look(f)], ['Picture', 'never']] as const).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{on || k === 'Picture' ? v : 'nothing'}</dd></Fragment>)}</dl>;
}
const AROUND = [FRIENDS[0], FRIENDS[3], FRIENDS[1], FRIENDS[2]];
export function RoomMirror() {
  const lab = useLab(), stage = useRef<HTMLDivElement>(null), { search } = useLocation(), cam = useCamera(), [place, setPlace] = useState<Self['scene']>(lab.self.scene);
  usePointerFace(stage);
  return (
    <Room id="rooms-2" title="Mirror" side={<MyTimer />} sees={{ can: 'your character, moving the way you do: turning, blinking, talking, yawning.', cannot: 'your face, your room or any picture. Your device reads the camera and would send only the numbers in the panel.' }}>
      <div className={r.mirror}>
        <div className={r.arc} ref={stage}>
          <Place plan="hall" place={place} seats={[{ self: lab.self, who: 'me', name: 'You', note: lab.running ? 'Studying' : 'On a break' }, ...AROUND.map((x): Spot => ({ self: CAST[x.look], who: x.look, name: x.name, note: `${x.subject}, ${span(x.minutes)}` }))]} />
          <div className={`${s.seg} ${r.place}`} role="group" aria-label="Where the room is">{PLACES.map(([id, name]) => <button key={id} aria-pressed={place === id} onClick={() => setPlace(id)}>{name}</button>)}</div>
        </div>
        <aside className={r.private}>
          <h2>Only you see this</h2>
          <CameraView cam={cam} />
          {cam.live || cam.busy
            ? <button className={s.ghost} onClick={cam.off}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>
            : <button className={s.btn} onClick={cam.on}><Video size={15} aria-hidden="true" />Turn camera on</button>}
          {cam.live && <button className={s.ghost} onClick={cam.center}>Look straight, then recenter</button>}
          <h3>What a room would get</h3>
          <Sent on={cam.live} />
          <Link className={s.ghost} to={`/design-lab/character${search}`}>Change your character</Link>
          {!cam.live && <><h3>Or pull a face</h3><Faces /></>}
          <p className={s.quiet}>{cam.live ? 'This is your real camera, read on this device. In this mockup nothing is sent at all.' : 'Until your camera is on, your pointer turns your head.'}</p>
        </aside>
      </div>
    </Room>
  );
}

type Shows = 'off' | 'self' | 'blur' | 'clear';
function Pane({ who, shows }: { who: number; shows: Shows }) {
  const lab = useLab();
  if (shows === 'off') return <div className={r.vid}><Avatar who={who} away /></div>;
  if (shows === 'self') return <div className={r.vid}><Scene of={who === 0 ? lab.self.scene : CAST[who].scene} /><Avatar who={who} live /></div>;
  if (shows === 'clear') return <div className={r.vid}><span className={r.stands}><Video size={24} aria-hidden="true" />Their real video</span></div>;
  const wall = ['#c7b299', '#8fa3ad', '#b9a7a0', '#a7b096', '#a9a2b8'][who % 5];
  return (
    <div className={r.vid} data-shows={shows}>
      <div style={{ background: `linear-gradient(100deg, ${wall}, color-mix(in oklch, ${wall} 70%, #2a2a2a))` }}><i className={r.lamp} /><i className={r.shelf} /><Person who={who} tilt={.7} turn={.2} /></div>
    </div>
  );
}
export function RoomWindows() {
  const lab = useLab(), [mine, choose] = useState<Shows>('off'), cam = useCamera(), wall = useRef<HTMLDivElement>(null);
  usePointerFace(wall);
  const setMine = (to: Shows) => { choose(to); if (to === 'off') cam.off(); else if (!cam.live && !cam.busy) void cam.on(); };
  const others: { f: typeof FRIENDS[0]; shows: Shows; note: string }[] = [
    { f: FRIENDS[0], shows: 'clear', note: 'Clear: you’re friends' }, { f: FRIENDS[3], shows: 'self', note: 'As a character' },
    { f: FRIENDS[2], shows: 'self', note: 'As a character' }, { f: FRIENDS[1], shows: 'blur', note: 'Blurred' },
  ];
  const says = { off: 'Your camera is off. Your character naps in your window.', self: 'Your character does what you do. The picture stays on your device.', blur: 'Everyone sees a blur. It’s blurred before it leaves your device.', clear: 'Friends see you. Everyone else sees your character.' }[mine];
  const notes = { off: 'Camera off', self: 'As your character', blur: 'Blurred', clear: 'Clear for friends' };
  return (
    <Room id="rooms-3" title="Window seats" side={<MyTimer />} sees={{ can: 'only what you pick: a napping character, your live character, a blur, or clear video if you’re friends.', cannot: 'clear video unless you’re friends and you turned it on. Nothing is recorded, and there is no sound.' }}>
      <div className={r.wall} ref={wall}>
        <ul>{[others[0], others[1], null, others[2], others[3]].map((o, i) => o
          ? <li key={o.f.id} data-i={i}><Pane who={o.f.look} shows={o.shows} /><p><b>{o.f.name}</b>, {o.f.subject}<small>{o.note}</small></p></li>
          : <li key="me" data-me><div className={r.vid} data-shows={mine}>{mine === 'off' ? <Avatar away /> : mine === 'self' ? <><Scene of={lab.self.scene} /><Avatar live /></> : null}<div className={r.real} hidden={mine === 'off' || mine === 'self'}><CameraView cam={cam} /></div></div><p><b>You</b><small>{notes[mine]}</small></p></li>)}</ul>
        <section className={r.me}>
          <div>
            <div className={s.seg} role="group" aria-label="What others see of you">{([['off', 'Off'], ['self', 'Character'], ['blur', 'Blurred'], ['clear', 'Clear']] as const).map(([id, name]) => <button key={id} aria-pressed={mine === id} onClick={() => setMine(id)}>{name}</button>)}</div>
            <p role="status">{says}</p>{mine === 'self' && !cam.live && <p className={s.quiet}>{cam.busy ? 'Waiting for your camera.' : 'Your camera isn’t on, so your pointer turns the head.'}</p>}
            {mine !== 'off' && <button className={s.ghost} onClick={() => setMine('off')}><X size={15} aria-hidden="true" />Hide me now</button>}
          </div>
        </section>
      </div>
      <p className={s.sr}>{lab.running ? 'Timer running' : ''}</p>
    </Room>
  );
}

const TOPICS = ['Math', 'Chemistry', 'Economics', 'History', 'Computer science', 'Biology', 'Physics', 'Writing'];
const lit = (i: number, seed: number) => ((i * 7919 + seed * 104729) % 97) / 97;
function Building({ side, share, mine, onLook }: { side: 'home' | 'away'; share: number; mine?: boolean; onLook: (t: string) => void }) {
  const lab = useLab(), school = side === 'home' ? lab.home : lab.away;
  const cols = 12, rows = 9;
  return (
    <figure className={r.building} data-side={side}>
      <div className={r.roof} data-side={side} aria-hidden="true" />
      <div className={r.windowsGrid} role="img" aria-label={`${LIVE[school.id]} people studying at ${school.name}`}>
        {Array.from({ length: cols * rows }, (_, i) => {
          const me = mine && i === 53, on = me ? !!lab.running : lit(i, side === 'home' ? 3 : 8) < share;
          return <i key={i} data-on={on || undefined} data-me={me || undefined} style={{ '--b': .72 + lit(i, 5) * .28, '--dl': `${-lit(i, 2) * 14}s` } as CSSProperties}
            onPointerEnter={() => onLook(me ? 'This one is you' : on ? `Someone at ${school.name} is studying ${TOPICS[i % TOPICS.length].toLowerCase()}` : 'Nobody here right now')} />;
        })}
      </div>
      <figcaption><b>{school.name}</b><span className={s.num}>{LIVE[school.id]} studying</span></figcaption>
    </figure>
  );
}
export function RoomLights() {
  const lab = useLab(), gap = useGap(), [look, setLook] = useState('');
  return (
    <Room id="rooms-4" title="Lights on" side={<MyTimer />} sees={{ can: 'one more lit window at your school, and its subject if they point at it.', cannot: 'who you are. No name, avatar, camera or time.' }}>
      <div className={r.night}>
        <Building side="home" share={.68} mine onLook={setLook} />
        <Building side="away" share={.63} onLook={setLook} />
        <p role="status">{look || (lab.running ? 'Your window is lit' : 'Start your timer to light your window')}<small>{gap}. The mockup draws a sample of the windows.</small></p>
      </div>
    </Room>
  );
}
