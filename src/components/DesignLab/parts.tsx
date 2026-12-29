import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CalendarClock, Calendar, ChartColumn, DoorOpen, FileText, Flame, GraduationCap, LayoutDashboard, ListTodo, Map as MapIcon, Pause, Play, Settings, Sparkles, Trophy, Users } from 'lucide-react';
import { BADGES, MINE, SUBJECTS, num, span, total, type Badge, type Friend } from './fixtures';
import { useLab } from './lab';
import Avatar from './Avatar';
import s from './Lab.module.css';
import f from './Frame.module.css';

export const tone = (c: string) => ({ '--c': c }) as CSSProperties;
export const hms = (n: number) => `${n >= 3600 ? `${Math.floor(n / 3600)}:` : ''}${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(Math.floor(n) % 60).padStart(2, '0')}`;

/** The app around a mockup. Pages that aren't mocked up are shown but don't open. */
const PAGES: [string, typeof Users, string?][] = [
  ['Dashboard', LayoutDashboard, 'dashboard-a'], ['Deadlines', CalendarClock], ['Tasks', ListTodo], ['Grades', GraduationCap],
  ['Documents', FileText], ['Calendar', Calendar], ['AI', Sparkles], ['Insights', ChartColumn],
];
const PLAY: [string, typeof Users, string][] = [['Rooms', DoorOpen, 'rooms-1'], ['Leaderboard', Trophy, 'leaderboard'], ['Map', MapIcon, 'map'], ['Friends', Users, 'friends']];

export function Frame({ nav = 'side', page, children }: { nav?: 'side' | 'rail' | 'top'; page: string; children: ReactNode }) {
  const { search } = useLocation();
  const item = ([name, Icon, to]: [string, typeof Users, string?]) => {
    const inside = <><Icon size={17} strokeWidth={1.75} aria-hidden="true" /><span>{name}</span></>;
    const on = name === page;
    return to ? <Link key={name} to={`/design-lab/${to}${search}`} aria-current={on ? 'page' : undefined} title={name} aria-label={name}>{inside}</Link>
      : <span key={name} className={f.off} title={`${name}: unchanged, not part of this mockup`}>{inside}</span>;
  };
  const few = nav !== 'side';
  return (
    <div className={f.frame} data-nav={nav}>
      <nav className={f.nav} aria-label="Soma">
        <div className={f.brand}>s<b>oma</b></div>
        <div className={f.items}>
          {(few ? PAGES.filter(p => ['Dashboard', 'Tasks', 'Calendar', 'AI'].includes(p[0])) : PAGES).map(item)}
          {!few && <p className={f.kind}>Together</p>}
          {PLAY.map(item)}
        </div>
        <div className={f.foot}><Link className={f.self} to={`/design-lab/character${search}`} aria-current={page === 'Your character' ? 'page' : undefined} title="Your character" aria-label="Your character"><i className={s.face}><Avatar /></i><span>Your character</span></Link>{item(['Settings', Settings])}</div>
      </nav>
      <main className={f.main}>{children}</main>
      <nav className={f.tabs} aria-label="Soma, phone">{[PAGES[0], ...PLAY].map(item)}</nav>
    </div>
  );
}

export function Title({ children, side }: { children: ReactNode; side?: ReactNode }) {
  return <header className={f.title}><h1>{children}</h1>{side}</header>;
}

export function Pull({ of = 'week', names = true }: { of?: 'week' | 'season'; names?: boolean }) {
  const lab = useLab();
  const [a, b] = of === 'week' ? [lab.week[lab.home.id], lab.week[lab.away.id]] : [total(lab.home.id), total(lab.away.id)];
  return (
    <div className={s.pull}>
      <div className={s.pullTop}>
        <span>{names && lab.home.name}<b>{num(a)}h</b></span><span>{names && lab.away.name}<b>{num(b)}h</b></span>
      </div>
      <div className={s.pullBar} role="img" aria-label={`${lab.home.name} ${num(a)} hours, ${lab.away.name} ${num(b)} hours`}><i style={{ flexGrow: a }} /><i style={{ flexGrow: b }} /></div>
    </div>
  );
}
/** "Stanford leads by 33 hours. 3 days left." */
export function useGap() {
  const { home, away, week } = useLab();
  const d = Math.round(week[home.id] - week[away.id]);
  return d === 0 ? 'Dead even' : `${d > 0 ? home.name : away.name} leads by ${num(Math.abs(d))} hour${Math.abs(d) === 1 ? '' : 's'}`;
}

export function StartStop({ id, label }: { id: string; label?: string }) {
  const { running, start, pause } = useLab(), on = running === id;
  const name = SUBJECTS.find(x => x.id === id)?.name;
  return (
    <button className={`${f.play} ${label ? f.playWide : ''}`} data-on={on || undefined} onClick={() => on ? pause() : start(id)} aria-label={`${on ? 'Pause' : 'Start'} ${name}`}>
      {on ? <Pause size={16} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={16} fill="currentColor" strokeWidth={0} aria-hidden="true" />}{label && (on ? 'Pause' : label)}
    </button>
  );
}

export function StreakRow() {
  return (
    <div className={s.streak}>
      <Flame size={22} strokeWidth={1.75} aria-hidden="true" />
      <span><b className={s.num}>{MINE.streak} days</b> <span className={s.quiet}>best {MINE.best}</span></span>
      <span className={s.days} role="img" aria-label="Studied every day this week so far">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <i key={i} data-off={i > 3 || undefined} data-today={i === 3 || undefined}>{d}</i>)}</span>
    </div>
  );
}

const MARKS: Record<string, string> = {
  first: 'M24 12v12l8 5', ten: 'M24 11c6 6 9 10 9 15a9 9 0 0 1-18 0c0-3 2-5 4-7 0 3 1 4 3 5 1-5 0-8 2-13z',
  swing: 'M13 20h20l-5-5M35 28H15l5 5', border: 'M14 14h9v9h-9zM25 14h9v9h-9zM14 25h9v9h-9z', hundred: 'M14 30l7-8 5 5 9-12',
};
export function BadgeMark({ badge, size = 52 }: { badge: Badge; size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <path d="M24 2l19 11v22L24 46 5 35V13z" fill={badge.got ? 'var(--spark)' : 'none'} stroke={badge.got ? 'none' : 'var(--text-muted)'} strokeWidth="1.5" strokeDasharray={badge.got ? undefined : '3 3'} strokeLinejoin="round" />
      <path d={MARKS[badge.id]} fill="none" stroke={badge.got ? 'oklch(22% .03 60)' : 'var(--text-muted)'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function Badges({ n = BADGES.length }: { n?: number }) {
  return <ul className={s.badges}>{BADGES.slice(-n).map(b => <li key={b.id} data-off={!b.got || undefined} title={b.how}><BadgeMark badge={b} />{b.name}</li>)}</ul>;
}

export function FriendRow({ friend, children }: { friend: Friend; children?: ReactNode }) {
  return (
    <div className={s.friend}>
      <span className={s.face}><Avatar who={friend.look} away={!friend.subject} /></span>
      <span>{friend.name}<small>{friend.subject ? `${friend.subject}, ${span(friend.minutes)}` : 'Not studying'}</small></span>
      {children}
    </div>
  );
}

const PIECES = Array.from({ length: 56 }, (_, i) => ({ x: (i * 37 + 11) % 100, t: 1.7 + (i * 13 % 10) / 8, d: (i * 7 % 10) / 28, dx: (i * 29 % 160) - 80, r: 240 + i * 47 % 540, k: i % 3 }));
/** Finishing a session: what it added, and paper in the school's colors. */
export function Cheer() {
  const { cheer } = useLab();
  const [shown, setShown] = useState(0);
  useEffect(() => { if (!cheer.n) return; setShown(cheer.n); const t = setTimeout(() => setShown(0), 3500); return () => clearTimeout(t); }, [cheer]);
  return (
    <>
      <span className={s.sr} role="status">{shown ? cheer.text : ''}</span>
      {shown > 0 && <div key={shown} aria-hidden="true">
        <div className={s.confetti}>{PIECES.map((p, i) => <i key={i} style={{ '--x': `${p.x}%`, '--t': `${p.t}s`, '--d': `${p.d}s`, '--dx': `${p.dx}px`, '--r': `${p.r}deg`, '--k': ['var(--home)', 'var(--spark)', 'var(--home-ink)'][p.k] } as CSSProperties} />)}</div>
        <div className={s.toast}>{cheer.text}</div>
      </div>}
    </>
  );
}
