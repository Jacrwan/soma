import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { dayLabel, gapLine, hoursLabel, leftLine, mySeason, myWeek, raceColors, raceNow, score, timeLabel, useRace, waitingLines, type Race } from '../../lib/schoolRace';
import { loadCounts, schoolName, type SchoolCount } from '../../lib/schoolTeam';
import { Roll } from '../shared/Motion';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import Pull from './Pull';
import ui from '../shared/ui.module.css';
import Loading from '../shared/Waiting';
import styles from './Leaderboard.module.css';

/**
 * The leaderboard (2026-12-29): two schools' study hours this week and this
 * season, what the student added, and every week so far. The numbers and
 * their rules come from school_race_migration.sql.
 */
export default function LeaderboardPage({ userId }: { userId: string }) {
  const [state, retry] = useRace(userId);
  const [picked, setPicked] = useState<'week' | 'season' | null>(null);
  const race = typeof state === 'object' ? state.race : null;
  const on = race && raceNow(race).phase === 'on';
  // Before, between and after weeks there is only the season to show.
  const of = on ? picked ?? 'week' : 'season';
  return (
    <div className={frame.frame}>
      <PageHeader title="Leaderboard" description="Every hour on Soma’s timer counts for your school.">
        {on && <div className={ui.seg} role="group" aria-label="Show">
          {([['week', 'This week'], ['season', 'Season']] as const).map(([id, name]) => <button key={id} type="button" aria-pressed={of === id} onClick={() => setPicked(id)}>{name}</button>)}
        </div>}
      </PageHeader>
      {race ? <Board race={race} of={of} />
        : state === 'failed' ? <p role="alert" className={styles.note}>Couldn’t load the leaderboard. <button type="button" className={styles.link} onClick={retry}>Try again</button></p>
        : state === 'loading' ? <Loading label="Loading the leaderboard…" rows={2} /> : <p role="status" className={styles.note}>The race isn’t open yet. Come back soon.</p>}
    </div>
  );
}

function Board({ race, of }: { race: Race; of: 'week' | 'season' }) {
  const now = raceNow(race), week = of === 'week' ? now.week : undefined;
  const s = now.phase === 'before' ? null : score(race, week);
  const waiting = waitingLines(race);
  const heading = now.phase === 'before' ? `Starts ${dayLabel(race.starts, true)}`
    : !s ? (now.phase === 'on' ? `Week ${now.number} is on` : race.season)
    : now.phase === 'over' ? `${gapLine(race, s, 'won')}. That was ${race.season}.`
    : week ? `${gapLine(race, s)}. ${leftLine(now.daysLeft)} in week ${now.number}.`
    : `${gapLine(race, s)} this season.${now.phase === 'break' ? ` On break until ${dayLabel(race.next_day!)}.` : ''}`;
  return (
    <div className={styles.board} style={raceColors(race) as CSSProperties}>
      <section className={styles.top}>
        <h2>{heading}</h2>
        <Pull race={race} score={s} big />
        {waiting.length > 0 && <p>{waiting.join(' ')} Know someone there? They join at somastudy.app/team.</p>}
        {week && <p>A new week starts Monday at midnight, Pacific time.</p>}
        <p><Link to="/map">See the land each school holds</Link></p>
      </section>
      <div className={styles.cols}>
        <Mine race={race} week={week} of={of} total={s?.[0]} />
        <Weeks race={race} />
      </div>
      <div className={`${styles.cols} ${styles.rules}`}>
        <section>
          <h2>What counts</h2>
          <ul>
            <li>Time on Soma’s focus timer, once you stop it. Time you type in yourself stays in your Insights and doesn’t count here.</li>
            <li>Up to 4 hours in one session and 10 hours in one day, so a timer left on can’t win a week.</li>
            <li>Days when both schools are in session, starting when you join your team.</li>
            <li>Other people see each school’s total, never your own time.</li>
          </ul>
        </section>
        <section>
          <h2>When each school is in session</h2>
          <dl>{race.schools.map(x => <div key={x.school}><dt>{schoolName(x.school)}</dt><dd>{x.terms.map(t => <span key={t.starts}>{t.name}: {dayLabel(t.starts)} to {dayLabel(t.ends)}</span>)}</dd></div>)}</dl>
          <p>Both at once: {dayLabel(race.starts)} to {dayLabel(race.ends)}, without the breaks. From each school’s official calendar.</p>
          <Waiting race={race} />
        </section>
      </div>
    </div>
  );
}

function Mine({ race, week, of, total }: { race: Race; week?: Race['weeks'][number]; of: 'week' | 'season'; total?: number }) {
  if (!race.mine) return (
    <section>
      <h2>Your hours</h2>
      {race.my_school ? <p>{schoolName(race.my_school)} isn’t in the race yet. The schools with the most people get added first.</p>
        : <><p>Join with your school email, and the time you study counts for your school.</p><Link className={styles.button} to="/team">Join your school’s team</Link></>}
    </section>
  );
  const seconds = of === 'week' ? myWeek(race, week) : mySeason(race), school = schoolName(race.my_school!);
  if (race.today < race.starts) return (
    <section>
      <h2>Your team</h2>
      <p>You’re on the {school} team. Your timer counts from {dayLabel(race.starts)}.</p>
    </section>
  );
  // The school's total can be a minute behind the student's own.
  const share = total ? Math.min(100, seconds / 36 / total) : 0;
  return (
    <section>
      <h2>What you added</h2>
      <p className={styles.you}><b><Roll>{timeLabel(seconds)}</Roll></b> this {of}</p>
      {seconds > 0 ? share > 0 && <p>{share < .1 ? 'Under 0.1' : share.toFixed(1).replace(/\.0$/, '')}% of {school}’s hours.</p>
        : <p>{race.next_day ? <><Link to="/dashboard">Start the focus timer</Link> to add your first hour for {school}.</> : `No hours from you in ${race.season}.`}</p>}
    </section>
  );
}

function Weeks({ race }: { race: Race }) {
  const now = raceNow(race);
  const rows = race.weeks.map(w => { const s = score(race, w); return { week: w, s, d: s ? s[0] - s[1] : 0, live: w === now.week }; });
  const [home, away] = race.schools.map(x => schoolName(x.school));
  const most = Math.max(1, ...rows.map(r => Math.abs(r.d))), done = rows.filter(r => !r.live && r.s);
  const won = (side: 1 | -1) => done.filter(r => Math.sign(r.d) === side).length;
  return (
    <section>
      <h2>Week by week{done.length > 0 && <span> {home} {won(1)}, {away} {won(-1)}</span>}</h2>
      {!rows.some(r => r.s) ? <p>Each week’s winner shows up here.</p> : <ol className={styles.weeks}>
        {rows.map((r, i) => <li key={r.week.week} data-live={r.live || undefined}>
          <span>Week {i + 1}</span>
          <div data-side={r.d >= 0 ? 'home' : 'away'} aria-hidden="true">{r.d !== 0 && <i style={{ width: `${Math.max(2, Math.abs(r.d) / most * 50)}%` }} />}</div>
          <b>{!r.s ? 'No total' : r.d === 0 ? 'Even' : `${r.d > 0 ? home : away} +${hoursLabel(Math.abs(r.d))}h`}{r.live && <small> so far</small>}</b>
        </li>)}
      </ol>}
    </section>
  );
}

/** Other schools with enough people waiting to be added. */
function Waiting({ race }: { race: Race }) {
  const [counts, setCounts] = useState<SchoolCount[]>([]);
  useEffect(() => { let live = true; void loadCounts().then(c => { if (live) setCounts(c); }); return () => { live = false; }; }, []);
  const others = counts.filter(c => !race.schools.some(s => s.school === c.school)).slice(0, 6);
  if (!others.length) return null;
  return <>
    <h2 className={styles.next}>Schools getting ready</h2>
    <ul className={styles.wait}>{others.map(c => <li key={c.school}><span>{schoolName(c.school)}</span><b>{hoursLabel(c.people)} waiting</b></li>)}</ul>
  </>;
}
