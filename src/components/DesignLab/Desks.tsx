import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Video, VideoOff } from 'lucide-react';
import { CAST, SCENES, type Self } from './character';
import { SAYS } from './Camera';
import { FRIENDS } from './fixtures';
import { useLab } from './lab';
import { MyTimer, Room } from './Rooms';
import type { Found, Shot } from './three/desk';
import type { Plan, Spot } from './three/seats';
import type { Status } from './three/tracker';
import s from './Lab.module.css';
import r from './Rooms.module.css';

const PLANS: [Plan, string][] = [['table', 'One table'], ['blur', 'Blurred'], ['own', 'Own room']];
const FOUND: Record<Found, string> = {
  face: 'Head covered. Following your face.', body: 'Head covered. You’re looking down, so it’s following your ears and shoulders.', held: 'Lost your head for a moment. The picture is paused.',
  hidden: 'Can’t find your head, so everyone gets a blur. Sit so your head and shoulders show.', desk: 'No head in the picture. Showing your desk.',
};
const ASLEEP = [FRIENDS[0], FRIENDS[2], FRIENDS[3]];

/** Real video of people studying, wearing their character's head. */
export function RoomDesks() {
  const lab = useLab(), { search } = useLocation(), canvas = useRef<HTMLCanvasElement>(null), video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false), [status, setStatus] = useState<Status | 'off'>('off'), [found, setFound] = useState<Found | null>(null), [plan, setPlan] = useState<Plan>('table'), [place, setPlace] = useState<Self['scene']>('library');
  const [desk, setDesk] = useState(68), [deskOnly, setDeskOnly] = useState(false), [spots, setSpots] = useState<Spot[]>([]), [flat, setFlat] = useState(false), now = useRef({ desk, deskOnly }); now.current = { desk, deskOnly };
  const shots = useRef<((i: number) => Shot | null) | null>(null), dressed = JSON.stringify(lab.self), school = lab.home.fill;

  // The camera. Frames go from the video straight to the part that hides your head, and nowhere else.
  useEffect(() => {
    if (!on) return; let over = false, stop = () => {}; const el = video.current!; setStatus('asking');
    void (async () => {
      const [t, d] = await Promise.all([import('./three/tracker'), import('./three/desk')]); if (over) return;
      const got = await t.open(el, 1280, 720); if (typeof got === 'string') { if (!over) { setStatus(got); setOn(false); } return; }
      const end = () => { got.getTracks().forEach(x => x.stop()); el.srcObject = null; }; stop = end; if (over) return end(); setStatus('loading');
      const see = await d.eyes(); const close = () => { see.face.close(); see.body.close(); see.cut.close(); }; if (over) { close(); return; }
      const you = d.sitter(see), past = d.memory(9); let frame = 0, last = -1, told: Found | null = null; shots.current = i => i ? past.ago(i * 2600) : you.shot;
      const look = () => { frame = requestAnimationFrame(look); if (el.currentTime === last || el.readyState < 2) return; last = el.currentTime; const f = you.take(el, performance.now(), now.current.deskOnly); past.keep(you.shot, performance.now()); if (f !== told) { told = f; setFound(f); } };
      stop = () => { cancelAnimationFrame(frame); end(); close(); past.clear(); shots.current = null; }; setStatus('on'); look();
    })().catch(e => { console.error('The camera room could not start', e); if (!over) { stop(); setStatus('failed'); setOn(false); } });
    return () => { over = true; stop(); setFound(null); };
  }, [on]);

  useEffect(() => {
    let over = false, stop = () => {};
    void Promise.all([import('./three/view'), import('./three/seats')]).then(([v, t]) => {
      if (over) return; if (!v.able()) { setFlat(true); return; }
      const wears = [JSON.parse(dressed) as Self, ...ASLEEP.map(f => CAST[f.look])].map(x => v.headgear(x, school)), order = [1, 0, 2, 3];
      const end = t.seats(canvas.current!, order.map(i => ({ shot: () => shots.current?.(i) ?? null, wears: wears[i], desk: () => now.current.desk / 100, flip: i % 2 === 1 })), plan, place, setSpots);
      stop = () => { end(); wears.forEach(w => w.dispose()); };
    });
    return () => { over = true; stop(); };
  }, [dressed, school, plan, place]);

  const live = status === 'on', busy = status === 'asking' || status === 'loading';
  return (
    <Room id="rooms-5" title="Real desks" side={<MyTimer />} sees={{ can: 'your hands, your book, what you’re wearing, and your character’s head where yours is.', cannot: `your face${plan === 'own' ? '. They do see the room behind you' : plan === 'blur' ? ', or your room clearly' : ' or the room behind you'}. Your head is hidden on this device before a frame is used.` }}>
      <div className={r.mirror}>
        <div className={r.arc}>
          <div className={r.place3d} data-flat={flat || undefined}>
            <canvas ref={canvas} data-of={place} role="img" aria-label={live ? 'You and three stand-ins studying, each with a character’s head' : 'An empty study table'} />
            {spots.map((at, i) => { const me = i === 1, f = ASLEEP[i ? i - 1 : 0]; return <p key={i} data-me={me || undefined} style={{ left: at.x, top: at.y, visibility: 'visible' }}><b>{me ? 'You' : f.name}</b>{live && !me && <small>Stand-in</small>}</p>; })}
            {flat && <p>This room is 3D, and this browser can’t draw 3D. Turn on hardware acceleration in its settings to see it.</p>}
          </div>
          {!live && !flat && <div className={r.invite}><h2>{busy ? SAYS[status] : 'Sit down with your real desk'}</h2>{!busy && <><p>Tilt your screen so your head, hands and book are in the picture.</p><button className={s.btn} onClick={() => setOn(true)}><Video size={16} aria-hidden="true" />Turn camera on</button>{status !== 'off' && <p role="alert">{SAYS[status]}</p>}</>}</div>}
        </div>
        <aside className={r.private}>
          <h2>Only you see this</h2>
          <video ref={video} className={r.raw} hidden={!live} muted playsInline aria-label="Your camera before your head is covered, seen only by you" />
          {live && <p role="status" className={r.found} data-found={found ?? undefined}>{found ? FOUND[found] : ''}</p>}
          {(live || busy) && <button className={s.ghost} onClick={() => { setOn(false); setStatus('off'); }}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>}
          <div className={r.where}><h3>What’s behind people</h3><div className={s.seg} role="group" aria-label="What’s behind people">{PLANS.map(([id, name]) => <button key={id} aria-pressed={plan === id} onClick={() => setPlan(id)}>{name}</button>)}</div></div>
          <label className={r.slide}>Where your desk starts<input type="range" min={40} max={92} value={desk} onChange={e => setDesk(+e.target.value)} /><small>Slide until your book sits on the table.</small></label>
          <label className={r.tick}><input type="checkbox" checked={deskOnly} onChange={e => setDeskOnly(e.target.checked)} /><span>My head isn’t in the picture<small>For a camera pointed at your desk. A face that does show up is still covered.</small></span></label>
          {plan === 'table' && <div className={r.where}><h3>Shared room</h3><div className={s.seg} role="group" aria-label="Where the table is">{(Object.entries(SCENES) as [Self['scene'], string][]).map(([id, name]) => <button key={id} aria-pressed={place === id} onClick={() => setPlace(id)}>{name.split(' ')[0]}</button>)}</div></div>}
          <Link className={s.ghost} to={`/design-lab/character${search}`}>Change your character</Link>
          <p className={s.quiet}>The other seats are you, a few seconds ago, so you can see a full table. Nothing leaves this device.</p>
        </aside>
      </div>
    </Room>
  );
}
