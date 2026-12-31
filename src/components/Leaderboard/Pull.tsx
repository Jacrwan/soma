import type { CSSProperties } from 'react';
import { hoursLabel, raceColors, type Race, type Score } from '../../lib/schoolRace';
import { schoolName } from '../../lib/schoolTeam';
import { Roll } from '../shared/Motion';
import styles from './Leaderboard.module.css';

/** Two schools pulling on one bar; the mark is an even split. Without a score, the names and an empty bar. */
export default function Pull({ race, score, big = false }: { race: Race; score: Score | null; big?: boolean }) {
  const [home, away] = race.schools.map(s => schoolName(s.school));
  const total = score ? score[0] + score[1] : 0;
  const share = total ? score![0] / total * 100 : 50;
  return (
    <div className={`${styles.pull}${big ? ` ${styles.pullBig}` : ''}`} style={raceColors(race) as CSSProperties}>
      <div className={styles.pullTop} aria-hidden="true">
        <span>{home}{score && <b><Roll>{`${hoursLabel(score[0])}h`}</Roll></b>}</span>
        <span>{away}{score && <b><Roll>{`${hoursLabel(score[1])}h`}</Roll></b>}</span>
      </div>
      <div className={styles.pullBar} data-empty={!total || undefined} role="img"
        aria-label={score ? `${home} ${hoursLabel(score[0])} hours, ${away} ${hoursLabel(score[1])} hours` : `${home} against ${away}, no hours yet`}>
        <i style={{ width: `calc(${share}% - 3px)` }} /><i />
      </div>
    </div>
  );
}
