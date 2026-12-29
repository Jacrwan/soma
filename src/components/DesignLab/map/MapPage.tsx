import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { SEASON, num } from '../fixtures';
import { useLab } from '../lab';
import { Frame, tone } from '../parts';
import { PROPOSED, land, ownersAt, simulate } from './engine';
import { GRID, STATES } from './usTiles';
import MapView, { TEAMS, type View } from './MapView';
import s from '../Lab.module.css';
import m from './Map.module.css';

const WEEKS = SEASON.berkeley.length;
const CASES = {
  close: ['Close season', (h: number) => h], uneven: ['Berkeley doubles Stanford', (h: number, team: number) => team ? h * .5 : h],
  comeback: ['Stanford comes back', (h: number, team: number, w: number) => team ? h * (w < 7 ? .45 : 1.9) : h],
} as const;
type Case = keyof typeof CASES;
const VIEWS: [View, string][] = [['follow', 'Follow'], ['bay', 'Bay Area'], ['california', 'California'], ['us', 'US']];

export default function MapPage() {
  const { mode } = useLab();
  const [week, setWeek] = useState(6), [playing, setPlaying] = useState(false), [view, setView] = useState<View>('follow'), [free, setFree] = useState(0);
  const [kind, setKind] = useState<Case>('close'), [border, setBorder] = useState(PROPOSED.border), [zoom, setZoom] = useState(PROPOSED.zoom);
  const hours = useMemo(() => TEAMS.map((t, i) => SEASON[t.id].map((h, w) => Math.round(CASES[kind][1](h, i, w)))), [kind]);
  const sim = useMemo(() => simulate(hours, TEAMS.map(t => t.campus), { border, zoom }), [hours, border, zoom]);

  useEffect(() => {
    if (!playing) return;
    const jump = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let id = 0, last = performance.now(), t = week >= WEEKS ? 0 : week;
    if (jump) { const i = setInterval(() => { t = Math.min(WEEKS, Math.floor(t) + 1); setWeek(t); if (t >= WEEKS) setPlaying(false); }, 1200); return () => clearInterval(i); }
    const step = (now: number) => { t = Math.min(WEEKS, t + Math.min(100, now - last) / 2100); last = now; setWeek(t); if (t >= WEEKS) setPlaying(false); else id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = Math.floor(week + 1e-6), now = Math.min(WEEKS, Math.ceil(week)) || 1;
  const facts = useMemo(() => {
    const own = ownersAt(sim, done), map = land(), by = STATES.map(() => [0, 0]), size = [0, 0];
    for (let i = 0; i < own.length; i++) if (own[i]) { size[own[i] - 1]++; by[map[i] - 1][own[i] - 1]++; }
    return { size, led: [0, 1].map(t => by.filter(b => b[t] > b[1 - t]).length) };
  }, [sim, done]);
  const sum = hours.map(h => h.reduce((a, b, w) => a + b * Math.max(0, Math.min(1, week - w)), 0));
  const fight = week % 1 > .72, win = sim.winner[now - 1];

  return (
    <Frame page="Map" nav="rail">
      <div className={m.page}>
        <div className={m.field}>
          <MapView key={free} sim={sim} week={week} view={view} />
          <div className={m.score}>
            <h1>{done === now ? 'End of week' : 'Week'} {now} of {WEEKS}</h1>
            {TEAMS.map((t, i) => <p key={t.id} style={tone(t.ink[mode === 'dark' ? 1 : 0])}><i className={s.dot} /><strong>{t.name}</strong><span className={s.num}>{num(sum[i])}h</span><small className={s.num}>{(facts.size[i] / GRID.land * 100).toFixed(facts.size[i] / GRID.land < .01 ? 2 : 0)}% of the map, ahead in {facts.led[i]} state{facts.led[i] === 1 ? '' : 's'}</small></p>)}
            <p className={m.news} aria-live="off">{fight && win >= 0 ? <><b>{TEAMS[win].name}</b> won the week and is taking {num(sim.taken[now - 1])} border tiles</> : done ? <>Week {done}: {sim.winner[done - 1] < 0 ? 'a tie' : <><b>{TEAMS[sim.winner[done - 1]].name}</b> took {num(sim.taken[done - 1])} border tiles</>}</> : 'Both schools start on campus'}</p>
          </div>
          <div className={`${s.seg} ${m.views}`} role="group" aria-label="Zoom">{VIEWS.map(([id, name]) => <button key={id} aria-pressed={view === id} onClick={() => { setView(id); setFree(n => n + 1); }}>{name}</button>)}</div>
        </div>
        <div className={m.play}>
          <button className={s.btn} onClick={() => { if (!playing && week >= WEEKS) setWeek(0); setPlaying(p => !p); }}>{playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{playing ? 'Pause' : 'Play the season'}</button>
          <button className={s.ghost} onClick={() => { setPlaying(false); setWeek(0); }} aria-label="Back to the start"><RotateCcw size={16} aria-hidden="true" /></button>
          <input type="range" min={0} max={WEEKS} step={0.05} value={week} aria-label="Week" aria-valuetext={`Week ${now}`} onChange={e => { setPlaying(false); setWeek(+e.target.value); }} />
        </div>
        <section className={m.rules}>
          <div>
            <h2>Proposed rules</h2>
            <p className={s.quiet}>A proposal, not decided. Change anything here and the season replays with it.</p>
            <ol>
              <li>Territory grows with the season’s total hours, outward from campus.</li>
              <li>It goes around the other school, so each one also spreads away from its rival.</li>
              <li>Whoever studies more in a week takes border tiles, more for a bigger win.</li>
              <li>A boxed-in school fights for border tiles when its rival holds more than its hours earned.</li>
              <li>The tiles around a campus can’t be taken.</li>
            </ol>
          </div>
          <div className={m.knobs}>
            <label>Season<select value={kind} onChange={e => setKind(e.target.value as Case)}>{Object.entries(CASES).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <label>Border fights<select value={border} onChange={e => setBorder(+e.target.value)}><option value={0}>Off</option><option value={1}>Proposed</option><option value={2.5}>Fierce</option></select></label>
            <label>Reaching the coasts<select value={zoom} onChange={e => setZoom(+e.target.value)}><option value={1.3}>Early</option><option value={1.9}>Proposed</option><option value={2.8}>Late</option></select></label>
            <p className={s.quiet}>Made-up hours. One tile is 8 km. Alaska and Hawaii aren’t drawn yet.</p>
          </div>
        </section>
      </div>
    </Frame>
  );
}
