import type { CSSProperties, ReactNode } from 'react';
import { schoolName, type Rival } from '../../lib/schoolTeam';
import { SCHOOL_COLORS } from '../../lib/schoolColors';
import type { Person } from '../../lib/friends';
import styles from './Friends.module.css';

/** One person: their initial, name, a line about them, and what can be done. */
export default function FriendRow({ person, school, line, on = false, children }: { person: Person; /** Their team, beside their name. */ school?: string | null; line: ReactNode; on?: boolean; children?: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.face} data-on={on || undefined} aria-hidden="true">{[...person.name][0]?.toUpperCase()}</span>
      <span className={styles.who}><span><b>{person.name}</b><School school={school ?? null} /></span><small>{line}</small></span>
      {children}
    </div>
  );
}

/** A school team's name, in its color when it has one. */
export function School({ school }: { school: string | null }) {
  if (!school) return null;
  const ink = SCHOOL_COLORS[school as Rival]?.ink;
  return <span className={styles.school} style={ink && { '--ink': ink[0], '--ink-dark': ink[1] } as CSSProperties}>{schoolName(school)}</span>;
}
