import { Link } from 'react-router-dom';
import { dayLabel, gapLine, leftLine, mySeason, myWeek, raceNow, score, timeLabel, useRace, waitingLines, type Race } from '../../lib/schoolRace';
import dash from '../DashboardV2/DashboardV2.module.css';
import Pull from './Pull';
import styles from './Leaderboard.module.css';

/** The Rivalry week widget: this week's hours for both schools, who leads, and what the student added. */
export default function RivalryWidget({ userId }: { userId: string }) {
  const [state] = useRace(userId);
  const race = typeof state === 'object' ? state.race : null;
  const now = race && raceNow(race);
  return (
    <section className={dash.widgetCard} aria-labelledby="w-rivalry">
      <div className={dash.sectionHeading}>
        <h2 id="w-rivalry">Rivalry week{now?.phase === 'on' ? ` ${now.number}` : ''}</h2>
        <Link to="/leaderboard">Leaderboard</Link>
      </div>
      {race ? <Body race={race} /> : <p className={dash.description} role="status">{state === 'loading' ? 'Loading…' : state === 'closed' ? 'The race isn’t open yet.' : 'Couldn’t load the race. It tries again in a minute.'}</p>}
    </section>
  );
}

function Body({ race }: { race: Race }) {
  const { phase, week, daysLeft } = raceNow(race), s = phase === 'before' ? null : score(race, week);
  const waiting = waitingLines(race);
  const line = phase === 'before' ? `Starts ${dayLabel(race.starts, true)}.`
    : waiting.length ? waiting[0]
    : phase === 'on' ? `${gapLine(race, s!)}. ${leftLine(daysLeft)}.`
    : phase === 'break' ? `On break until ${dayLabel(race.next_day!)}. ${gapLine(race, s!)}.`
    : `${gapLine(race, s!, 'won')}.`;
  return (
    <div className={styles.widget}>
      <Pull race={race} score={s} />
      <p>{line}</p>
      {race.mine ? phase !== 'before' && <p className={styles.quiet}>You added <b>{timeLabel(week ? myWeek(race, week) : mySeason(race))}</b> this {week ? 'week' : 'season'}.</p>
        : !race.my_school && <p className={styles.quiet}><Link to="/team">Join your school’s team</Link> so your hours count.</p>}
    </div>
  );
}
