import { useEffect, useState } from 'react';
import { loadCounts, RIVALS, type Rival, type SchoolCount } from '../../lib/schoolTeam';
import Magnet from './Magnet';

/** The school competition's waitlist (/team). A school's number shows once 10 people have joined. */
export default function TeamBand() {
  const [counts, setCounts] = useState<SchoolCount[]>([]);
  useEffect(() => { void loadCounts().then(setCounts); }, []);
  const others = counts.filter(c => !(c.school in RIVALS)).slice(0, 6);
  return (
    <section className="ln-team" aria-labelledby="ln-team-title">
      <div className="ln-team-sides">
        {(Object.keys(RIVALS) as Rival[]).map(r => {
          const people = counts.find(c => c.school === r)?.people;
          return <p key={r} className={`is-${RIVALS[r].toLowerCase()}`}><b>{RIVALS[r]}</b>{people && <span>{people.toLocaleString('en-US')} joined</span>}</p>;
        })}
      </div>
      <div className="ln-team-words">
        <div>
          <h2 id="ln-team-title">Who studies more?</h2>
          <p>Soon, every hour you study with Soma’s timer counts for your school. Berkeley and Stanford go first.</p>
          {others.length > 0 && <p className="ln-fine">Also joining: {others.map(c => `${c.school} (${c.people.toLocaleString('en-US')})`).join(', ')}</p>}
        </div>
        <Magnet href="/team">Join your school’s team</Magnet>
      </div>
    </section>
  );
}
