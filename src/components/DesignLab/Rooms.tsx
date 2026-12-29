import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, Eye, EyeOff, Plus, Video, VideoOff, X } from 'lucide-react';
import Avatar from './Avatar';
import { FRIENDS, LIVE, span } from './fixtures';
import { useLab } from './lab';
import { Frame, StartStop, Title, hms, tone, useGap } from './parts';
import s from './Lab.module.css';
import r from './Rooms.module.css';

const ROOMS = [['rooms-1', 'The long table'], ['rooms-2', 'Mirror'], ['rooms-3', 'Window seats'], ['rooms-4', 'Lights on']];

/** What the other students see and don't, in two lines, on every room. */
function Sees({ can, cannot }: { can: string; cannot: string }) {
  return (
    <div className={r.sees}>
      <p><Eye size={17} aria-hidden="true" /><span><b>They can see</b> {can}</span></p>
      <p><EyeOff size={17} aria-hidden="true" /><span><b>They can’t see</b> {cannot}</span></p>
    </div>
  );
}
function Room({ id, title, sees, children, side }: { id: string; title: string; sees: { can: string; cannot: string }; children: ReactNode; side?: ReactNode }) {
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
function MyTimer() {
  const lab = useLab(), on = lab.subjects.find(x => x.id === lab.running) ?? lab.subjects[0];
  return (
    <div className={r.mine} style={tone(on.color)}>
      <StartStop id={on.id} /><span><b className={s.num}>{hms(lab.seconds)}</b><small><i className={s.dot} />{on.name}</small></span>
      <button className={s.ghost} onClick={lab.finish} disabled={!lab.running}><Check size={15} aria-hidden="true" />Finish</button>
    </div>
  );
}

const SITTING = [
  { ...FRIENDS[0], seat: 1 }, { ...FRIENDS[2], seat: 2 }, { ...FRIENDS[1], seat: 5 }, { ...FRIENDS[3], seat: 7 },
  { ...FRIENDS[4], id: 'sam', name: 'Sam', subject: 'Linguistics', minutes: 17, seat: 4 },
];
export function RoomTable() {
  const lab = useLab(), [seat, setSeat] = useState(6);
  return (
    <Room id="rooms-1" title="The long table" side={<MyTimer />} sees={{ can: 'your avatar, first name, subject, and how long you’ve been studying.', cannot: 'you. This room has no camera or microphone, and never asks for one.' }}>
      <div className={r.table}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map(i => {
          const who = SITTING.find(x => x.seat === i), me = seat === i;
          return (
            <div key={i} className={r.seat} data-row={i < 4 ? 'far' : 'near'} style={{ '--col': i % 4 + 1 } as CSSProperties}>
              {me || who ? <>
                <div className={r.person} data-me={me || undefined}><Avatar who={me ? 0 : who!.look} tilt={.8} turn={i % 2 ? .3 : -.3} away={me && !lab.running} /></div>
                <p><b>{me ? 'You' : who!.name}</b><small className={s.num}>{me ? (lab.running ? hms(lab.seconds) : 'On a break') : `${who!.subject}, ${span(who!.minutes)}`}</small></p>
              </> : <button onClick={() => setSeat(i)} aria-label={`Take seat ${i + 1}`}><Plus size={18} aria-hidden="true" /><span>Sit here</span></button>}
            </div>
          );
        })}
        <div className={r.wood} aria-hidden="true"><i /><i /><i /><i /></div>
      </div>
    </Room>
  );
}

const POINTS = [[50, 14], [34, 24], [66, 24], [29, 45], [71, 45], [35, 66], [65, 66], [50, 78], [42, 42], [58, 42], [50, 53], [44, 63], [56, 63]];
export function RoomMirror() {
  const lab = useLab(), stage = useRef<HTMLDivElement>(null);
  const [cam, setCam] = useState(true), [head, setHead] = useState({ turn: .15, tilt: .2 }), [blink, setBlink] = useState(false);
  // Stands in for a camera: the head follows the pointer, and drifts when there isn't one.
  useEffect(() => {
    if (!cam) return;
    let held = 0;
    const move = (e: PointerEvent) => {
      const b = stage.current?.getBoundingClientRect(); if (!b) return;
      held = Date.now();
      const lim = (n: number) => Math.max(-1, Math.min(1, n));
      setHead({ turn: lim((e.clientX - b.left - b.width / 2) / (b.width / 2)), tilt: lim((e.clientY - b.top - b.height / 2) / (b.height / 2)) });
    };
    window.addEventListener('pointermove', move);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const drift = setInterval(() => { if (!still && Date.now() - held > 2500) { const t = Date.now() / 1400; setHead({ turn: Math.sin(t) * .5, tilt: .35 + Math.sin(t * .7) * .3 }); } }, 120);
    const wink = setInterval(() => { setBlink(true); setTimeout(() => setBlink(false), 140); }, 3600);
    return () => { window.removeEventListener('pointermove', move); clearInterval(drift); clearInterval(wink); };
  }, [cam]);
  const others = [FRIENDS[0], FRIENDS[3], FRIENDS[1]];
  return (
    <Room id="rooms-2" title="Mirror" side={<MyTimer />} sees={{ can: 'an avatar that turns, nods and blinks when you do, and whether you’re at your desk.', cannot: 'your face, your room or any picture. The camera is read on your device; only head angle and blinks are sent.' }}>
      <div className={r.mirror} ref={stage}>
        <div className={r.arc}>
          {others.map((x, i) => <figure key={x.id} data-i={i}><Avatar who={x.look} turn={[.35, 0, -.4][i]} tilt={[.6, .9, .4][i]} /><figcaption><b>{x.name}</b><small>{x.subject}, {span(x.minutes)}</small></figcaption></figure>)}
          <figure data-me><Avatar who={0} turn={cam ? head.turn : 0} tilt={cam ? head.tilt : .6} blink={blink} away={!lab.running} /><figcaption><b>You</b><small>{lab.running ? 'Studying' : 'On a break'}</small></figcaption></figure>
        </div>
        <aside className={r.private}>
          <h2>Only you see this</h2>
          <div className={r.cam} data-off={!cam || undefined}>
            {cam ? <svg viewBox="0 0 100 92" aria-label="Pretend camera view with tracking points" role="img">
              <rect width="100" height="92" fill="#6d7480" /><path d="M8 100c0-24 18-32 42-32s42 8 42 32z" fill="#434954" />
              <g transform={`translate(${head.turn * 5} ${head.tilt * 4})`}><ellipse cx="50" cy="45" rx="21" ry="29" fill="#9aa1ab" />{POINTS.map(([x, y], i) => <circle key={i} cx={x + head.turn * (i > 7 ? 4 : 1)} cy={y + head.tilt * (i > 7 ? 3 : 1)} r="1.5" fill="#d8ff5e" />)}</g>
            </svg> : <span><VideoOff size={22} aria-hidden="true" />Camera off</span>}
          </div>
          <button className={s.ghost} onClick={() => setCam(c => !c)}>{cam ? <VideoOff size={15} aria-hidden="true" /> : <Video size={15} aria-hidden="true" />}{cam ? 'Turn camera off' : 'Turn camera on'}</button>
          <h3>What’s sent</h3>
          <dl className={s.num}><dt>Head turn</dt><dd>{cam ? `${Math.round(head.turn * 30)}°` : 'nothing'}</dd><dt>Head tilt</dt><dd>{cam ? `${Math.round(head.tilt * 20)}°` : 'nothing'}</dd><dt>Eyes</dt><dd>{cam ? (blink ? 'closed' : 'open') : 'nothing'}</dd><dt>Picture</dt><dd>never</dd></dl>
          <p className={s.quiet}>In this mockup the camera is pretend: move your pointer.</p>
        </aside>
      </div>
    </Room>
  );
}

type Shows = 'off' | 'blur' | 'clear';
function Video1({ who, shows, tilt = .5 }: { who: number; shows: Shows; tilt?: number }) {
  const wall = ['#c7b299', '#8fa3ad', '#b9a7a0', '#a7b096', '#a9a2b8'][who % 5];
  if (shows === 'off') return <div className={r.vid}><Avatar who={who} tilt={tilt} /></div>;
  return (
    <div className={r.vid} data-shows={shows}>
      <div style={{ background: `linear-gradient(100deg, ${wall}, color-mix(in oklch, ${wall} 70%, #2a2a2a))` }}><i className={r.lamp} /><i className={r.shelf} /><Avatar who={who} tilt={tilt} turn={.2} /></div>
    </div>
  );
}
export function RoomWindows() {
  const lab = useLab(), [mine, setMine] = useState<Shows>('off');
  const others: { f: typeof FRIENDS[0]; shows: Shows; note: string }[] = [
    { f: FRIENDS[0], shows: 'clear', note: 'Clear: you’re friends' }, { f: FRIENDS[3], shows: 'blur', note: 'Blurred' },
    { f: FRIENDS[2], shows: 'off', note: 'Camera off' }, { f: FRIENDS[1], shows: 'blur', note: 'Blurred' },
  ];
  const says = { off: 'Your camera is off. Everyone sees your avatar.', blur: 'Everyone sees a blur. It’s blurred before it leaves your device.', clear: 'Friends see you. Everyone else still sees the blur.' }[mine];
  return (
    <Room id="rooms-3" title="Window seats" side={<MyTimer />} sees={{ can: 'your avatar until you choose more: then a blur, or clear video if you’re friends.', cannot: 'clear video unless you’re friends and you turned it on. Nothing is recorded, and there is no sound.' }}>
      <div className={r.wall}>
        <ul>{[others[0], others[1], null, others[2], others[3]].map((o, i) => o
          ? <li key={o.f.id} data-i={i}><Video1 who={o.f.look} shows={o.shows} tilt={.7} /><p><b>{o.f.name}</b>, {o.f.subject}<small>{o.note}</small></p></li>
          : <li key="me" data-me><Video1 who={0} shows={mine} /><p><b>You</b><small>{{ off: 'Camera off', blur: 'Blurred', clear: 'Clear for friends' }[mine]}</small></p></li>)}</ul>
        <section className={r.me}>
          <div>
            <div className={s.seg} role="group" aria-label="What others see of you">{([['off', 'Off'], ['blur', 'Blurred'], ['clear', 'Clear for friends']] as const).map(([id, name]) => <button key={id} aria-pressed={mine === id} onClick={() => setMine(id)}>{name}</button>)}</div>
            <p role="status">{says}</p>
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
