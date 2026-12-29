import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Moon, Sun } from 'lucide-react';
import { LabProvider, Look, useLab, type Look as LookId } from './lab';
import { ALL, GROUPS } from './options';
import { SCHOOLS, type SchoolId } from './schools';
import Studio from './Studio';
import { CAST, write } from './character';
import { DashboardA, DashboardB, DashboardC, DashboardD } from './Dashboards';
import { RoomDesks } from './Desks';
import { RoomLights, RoomMirror, RoomTable, RoomWindows } from './Rooms';
import { Friends, Leaderboard } from './Compete';
import { Cheer } from './parts';
import MapPage from './map/MapPage';
import s from './Lab.module.css';
import c from './Compete.module.css';

/**
 * /design-lab: the Phase 1 mockups of the school-vs-school redesign. Made-up
 * data only. Like /dashboard-v2, nothing here may import storage or make a
 * backend request, and it isn't in production builds (vite.config.ts).
 */
const PAGES: Record<string, ComponentType> = {
  'dashboard-a': DashboardA, 'dashboard-b': DashboardB, 'dashboard-c': DashboardC, 'dashboard-d': DashboardD,
  'rooms-1': RoomTable, 'rooms-2': RoomMirror, 'rooms-3': RoomWindows, 'rooms-4': RoomLights, 'rooms-5': RoomDesks,
  character: Studio, map: MapPage, leaderboard: Leaderboard, friends: Friends,
  'theme-a': DashboardA, 'theme-b': DashboardA, 'theme-c': DashboardA, 'theme-d': DashboardA, themes: Themes,
};
const LOOKS: [LookId, string][] = [['a', 'Soma blue'], ['b', 'Your school'], ['c', 'Highlighter'], ['d', 'Evergreen']];

function Themes() {
  const { search } = useLocation(), box = useRef<HTMLDivElement>(null), [wide, setWide] = useState(0);
  useEffect(() => { const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width)); ro.observe(box.current!); return () => ro.disconnect(); }, []);
  const phone = wide < 700, w = phone ? 390 : 1240, each = phone ? wide : (wide - 28) / 2;
  return (
    <div className={c.themes}>
      <h1>One dashboard, four themes</h1>
      <div className={c.themeGrid} ref={box}>{LOOKS.map(([id, name]) => (
        <section key={id}>
          <h2><Link to={`/design-lab/theme-${id}${search}`}>Theme {id.toUpperCase()}: {name}</Link></h2>
          {wide > 0 && <div className={c.shot} style={{ '--w': w, '--h': phone ? 640 : 820, '--k': each / w } as CSSProperties} inert aria-hidden="true"><div><Look look={id}><DashboardA /></Look></div></div>}
        </section>
      ))}</div>
    </div>
  );
}

function Index() {
  const { search } = useLocation();
  return (
    <main className={s.index}>
      <h1>Design lab</h1>
      <p>Mockups for school vs school. Everything here is made up and nothing is saved. Open any option, then use the bar at the top to change its theme, light or dark, and the student’s school.</p>
      {GROUPS.map(g => (
        <section key={g.name} className={s.group}>
          <h2>{g.name}</h2>
          <ul>{g.options.map(o => <li key={o.id}><Link to={`/design-lab/${o.id}${search}`}><b>{o.pick.split(' ')[1] ?? ''}</b><span><strong>{o.label}</strong><span>{o.differs}</span></span><ChevronRight size={18} aria-hidden="true" /></Link></li>)}</ul>
        </section>
      ))}
      <p className={s.answer}>Answer in one line, for example<b>Dashboard B, Character as is, Rooms 2 and 4, Map as is, Leaderboard as is, Friends as is, Theme B</b></p>
    </main>
  );
}

function Lab() {
  const lab = useLab(), { pathname } = useLocation(), go = useNavigate();
  const id = pathname.replace(/^\/design-lab\/?/, '').replace(/\/$/, ''), Page = PAGES[id], option = ALL.find(o => o.id === id), n = ALL.findIndex(o => o.id === id);
  const fixed = /^theme-([a-d])$/.exec(id)?.[1] as LookId | undefined, look = id === 'themes' ? 'a' : fixed ?? lab.look;
  const search = `?${new URLSearchParams({ theme: look, mode: lab.mode, school: lab.home.id, ...(lab.self === CAST[0] ? {} : { me: write(lab.self) }) })}`;
  // The address holds the choices, so a link shows what you were looking at.
  useEffect(() => { go({ pathname, search }, { replace: true }); }, [search, pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = `${option?.label ?? 'Design lab'} | Soma design lab`; window.scrollTo(0, 0); }, [option]);
  const near = (d: number) => `/design-lab/${ALL[(n + d + ALL.length) % ALL.length].id}${search}`;
  const pick = (v: LookId) => { lab.set({ look: v }); if (fixed) go(`/design-lab/theme-${v}`); };
  return (
    <Look look={look} className={s.lab}>
      <div className={s.bar} role="toolbar" aria-label="Design lab">
        {Page ? <Link className={s.back} to={`/design-lab${search}`}><ArrowLeft size={15} aria-hidden="true" />All options</Link> : <b>Soma design lab</b>}
        <span className={s.barName}>{option && <><b>{option.pick}</b> {option.label}</>}</span>
        <div className={s.barSet}>
          {Page && <><Link className={s.barBtn} data-icon to={near(-1)} aria-label="Previous option"><ChevronLeft size={16} aria-hidden="true" /></Link><Link className={s.barBtn} data-icon to={near(1)} aria-label="Next option"><ChevronRight size={16} aria-hidden="true" /></Link></>}
          <select aria-label="Theme" value={look} onChange={e => pick(e.target.value as LookId)}>{LOOKS.map(([v, name]) => <option key={v} value={v}>{v.toUpperCase()}: {name}</option>)}</select>
          <select aria-label="Student’s school" value={lab.home.id} onChange={e => lab.set({ school: e.target.value as SchoolId })}>{Object.values(SCHOOLS).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <button className={s.barBtn} data-icon onClick={() => lab.set({ mode: lab.mode === 'dark' ? 'light' : 'dark' })} aria-label={lab.mode === 'dark' ? 'Light' : 'Dark'}>{lab.mode === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}</button>
        </div>
      </div>
      <div className={s.stage}>{Page ? <Page key={id} /> : <Index />}</div>
      <Cheer />
    </Look>
  );
}

export default function DesignLab() { return <LabProvider><Lab /></LabProvider>; }
