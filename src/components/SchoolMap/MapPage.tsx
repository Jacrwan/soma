import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { STATES } from '../../data/usTiles';
import { SCHOOL_COLORS } from '../../lib/schoolColors';
import { land, mapSeason, ownersAt, simulate, type MapSeason } from '../../lib/schoolMap';
import { dayLabel, hoursLabel, mySeason, raceNow, useRace, waitingLines, type Race } from '../../lib/schoolRace';
import { schoolName, type Rival } from '../../lib/schoolTeam';
import MapView, { viewsFor, type View } from './MapView';
import { Swap } from '../shared/Motion';
import ui from '../shared/ui.module.css';
import styles from './SchoolMap.module.css';

const many = (n: number, word: string) => `${hoursLabel(n)} ${word}${n === 1 ? '' : 's'}`;

/**
 * The school map (2026-12-29): both schools' land, grown from the same weekly
 * hours the leaderboard shows. The rules are in lib/schoolMap.ts.
 */
export default function MapPage({ userId }: { userId: string }) {
  const [state, retry] = useRace(userId);
  const race = typeof state === 'object' ? state.race : null, season = race && mapSeason(race);
  if (race && season) return <Field race={race} season={season} />;
  return (
    <div className={styles.none}>
      <h1>School map</h1>
      {state === 'failed' ? <p role="alert">Couldn’t load the map. <button type="button" onClick={retry}>Try again</button></p>
        : <p role="status">{state === 'loading' ? 'Loading the map…' : 'The race isn’t open yet. Come back soon.'}</p>}
    </div>
  );
}

function Field({ race, season: latest }: { race: Race; season: MapSeason }) {
  // The race is read again every minute; the map is only worked out again when its hours change.
  const same = JSON.stringify(latest), season = useMemo(() => JSON.parse(same) as MapSeason, [same]);
  const sim = useMemo(() => simulate(season.hours, season.campuses, season.live), [season]);
  const weeks = season.hours[0].length;
  // Null is "now", which stays now when a new week starts.
  const [at, setAt] = useState<number | null>(null), [playing, setPlaying] = useState(false), [view, setView] = useState<View>('follow');
  const week = Math.min(at ?? weeks, weeks);
  const moved = useCallback(() => setView('moved'), []);
  const [rules, setRules] = useState(false), asked = useRef<HTMLButtonElement>(null);
  const close = () => { setRules(false); asked.current?.focus(); };

  useEffect(() => {
    if (!playing) return;
    let t = week >= weeks ? 0 : week, id = 0, last = performance.now();
    const show = () => { if (t >= weeks) { setAt(null); setPlaying(false); } else setAt(t); return t < weeks; };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const tick = window.setInterval(() => { t = Math.floor(t) + 1; show(); }, 1200);
      return () => window.clearInterval(tick);
    }
    // The first frame can be timed before the click, so never backwards.
    const step = (now: number) => { t += Math.max(0, Math.min(100, now - last)) / 2100; last = now; if (show()) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing, weeks]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = Math.floor(week + 1e-6), number = Math.min(weeks, Math.ceil(week - 1e-6)) || 1, counting = season.live && number === weeks;
  // Counted a few times a second while it plays, not on every frame.
  const counted = Math.floor(week * 20 + 1e-6) / 20;
  const held = useMemo(() => {
    const own = ownersAt(sim, counted), map = land(), by = STATES.map(() => [0, 0]);
    for (let i = 0; i < own.length; i++) if (own[i]) by[map[i] - 1][own[i] - 1]++;
    return [0, 1].map(t => ({ tiles: by.reduce((n, b) => n + b[t], 0), ahead: by.filter(b => b[t] > b[1 - t]).length }));
  }, [sim, counted]);
  const hours = season.hours.map(h => Math.round(h.reduce((n, x, w) => n + x * Math.max(0, Math.min(1, week - w)), 0)));
  const name = (i: number) => schoolName(season.schools[i]);

  const { phase } = raceNow(race), waiting = waitingLines(race);
  const heading = phase === 'before' ? `Starts ${dayLabel(race.starts, true)}`
    : !weeks ? (phase === 'on' ? `Week ${race.weeks.length} is on` : race.season)
    : week === 0 ? 'The start'
    : done < number ? `Week ${number}` : counting ? `Week ${number}, so far` : `End of week ${number}`;
  const fighting = done < number && !counting && week % 1 > .72, winner = sim.winner[number - 1], took = sim.taken[number - 1];
  const news = !weeks ? 'Both schools start on campus.'
    : week === 0 ? 'Both schools start on campus.'
    : counting ? 'When the week ends, the school with more hours in it takes border tiles.'
    : done < number && !fighting ? 'Both schools grow with their hours.'
    : winner < 0 ? `Week ${number} was a tie. The border stays where it is.`
    : !took ? <><b>{name(winner)}</b> won week {number}. The two don’t touch yet, so no tiles changed hands.</>
    : fighting ? <><b>{name(winner)}</b> won the week and is taking {many(took, 'border tile')}.</>
    : <><b>{name(winner)}</b> won week {number} and took {many(took, 'border tile')}.</>;
  // The student's own school first, as on the leaderboard.
  const order = race.schools.map(x => season.schools.indexOf(x.school as Rival));

  return (
    <div className={styles.page}>
      <div className={styles.field}>
        <MapView season={season} sim={sim} week={week} view={view} onMoved={moved}
          label={`Map of the United States. ${order.map(i => `${name(i)} holds ${many(held[i].tiles, 'tile')}`).join(', ')}.`} />
        <section className={styles.score} aria-label="Score">
          <h1>{heading}</h1>
          {order.map(i => { const [light, dark] = SCHOOL_COLORS[season.schools[i]].fill; return (
            <p key={season.schools[i]} style={{ '--light': light, '--dark': dark } as CSSProperties}>
              <i aria-hidden="true" /><strong>{name(i)}</strong>{weeks > 0 && <span>{hoursLabel(hours[i])}h</span>}
              <small>{many(held[i].tiles, 'tile')}{week > 0 && `, ahead in ${many(held[i].ahead, 'state')}`}</small>
            </p>
          ); })}
          <p className={styles.news}>{news}</p>
          {waiting.length > 0 && <p className={styles.news}>{waiting.join(' ')}</p>}
          <Mine race={race} />
          <button ref={asked} type="button" className={ui.textBtn} aria-expanded={rules} onClick={() => setRules(!rules)}>How land is won</button>
        </section>
        {rules && <Rules onClose={close} />}
        <div className={`${ui.seg} ${styles.views}`} role="group" aria-label="Show">
          {viewsFor(season.campuses).map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
        </div>
      </div>
      {weeks > 0 && (
        <div className={styles.play}>
          <button type="button" className={styles.go} onClick={() => setPlaying(p => !p)}><Swap on={playing}><Pause size={16} /><Play size={16} /></Swap>{playing ? 'Pause' : 'Play the season'}</button>
          <button type="button" aria-label="Back to the start" title="Back to the start" onClick={() => { setPlaying(false); setAt(0); }}><RotateCcw size={16} aria-hidden="true" /></button>
          <input type="range" min={0} max={weeks} step={.05} value={week} aria-label="Week" aria-valuetext={heading} style={{ '--at': `${week / weeks * 100}%` } as CSSProperties}
            onChange={e => { const v = +e.target.value; setPlaying(false); setAt(v >= weeks ? null : v); }}
            onKeyDown={e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); setPlaying(false); const v = d > 0 ? done + 1 : Math.ceil(week - 1e-6) - 1; setAt(v >= weeks ? null : Math.max(0, v)); }} />
        </div>
      )}
    </div>
  );
}

/** Over the map, and only when asked for. */
function Rules({ onClose }: { onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <section className={styles.rules} aria-label="How land is won" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <button type="button" className={ui.icon} aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      <h2 ref={title} tabIndex={-1}>How land is won</h2>
      <ol>
        <li>Every hour a school studies claims one tile, spreading out from campus. A tile is 5 miles across.</li>
        <li>Each school grows around the other, so it also spreads away from its rival.</li>
        <li>When a week ends, the school with more hours in it takes tiles along the border. A bigger win takes more.</li>
        <li>A boxed-in school wins border tiles back when its rival holds more land than its hours earned.</li>
        <li>The tiles around a campus can never be taken.</li>
      </ol>
      <p>About 280 tiles cover the Bay Area, 6,400 California, and 122,000 the lower 48 states. Alaska and Hawaii aren’t on the map yet.</p>
      <p><Link to="/leaderboard">See the leaderboard</Link> for each week’s hours and what counts.</p>
    </section>
  );
}

function Mine({ race }: { race: Race }) {
  if (!race.mine) return race.my_school ? <p className={styles.news}>{schoolName(race.my_school)} isn’t in the race yet. The schools with the most people get added first.</p>
    : <p className={styles.news}>Join with your school email, and the time you study claims land for your school. <Link to="/team">Join your school’s team</Link></p>;
  const school = schoolName(race.my_school!), hours = Math.floor(mySeason(race) / 3600);
  if (race.today < race.starts) return <p className={styles.news}>You’re on the {school} team. Your hours claim land from {dayLabel(race.starts)}.</p>;
  if (hours) return <p className={styles.news}><b>{many(hours, 'tile')}</b> for {school}, from {many(hours, 'hour')} of yours.</p>;
  return race.next_day ? <p className={styles.news}><Link to="/dashboard">Start the focus timer</Link>. Your first hour claims a tile for {school}.</p> : <p className={styles.news}>No hours from you in {race.season}.</p>;
}
