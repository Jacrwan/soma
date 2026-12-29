import { useState, type FormEvent } from 'react';
import { Check, Copy, Search, UserPlus, Users } from 'lucide-react';
import Avatar from './Avatar';
import { FRIENDS, MINE, PAST, TODAY, WAITING, WEEK_NO, num, span, total } from './fixtures';
import { useLab } from './lab';
import { Badges, Frame, FriendRow, Pull, StreakRow, Title, useGap } from './parts';
import s from './Lab.module.css';
import c from './Compete.module.css';

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function Leaderboard() {
  const lab = useLab(), gap = useGap(), [of, setOf] = useState<'week' | 'season'>('week');
  const { home, away } = lab, a = PAST[home.id], b = PAST[away.id];
  const won = a.filter((x, i) => x > b[i]).length, most = Math.max(...a.map((x, i) => Math.abs(x - b[i])));
  const lead = total(home.id) - total(away.id), mine = of === 'week' ? lab.mineWeek : MINE.season + lab.mineWeek - MINE.week;
  const share = mine / (of === 'week' ? lab.week[home.id] : total(home.id)) * 100;
  return (
    <Frame page="Leaderboard" nav="rail">
      <Title side={<div className={s.seg} role="group" aria-label="Show">{([['week', 'This week'], ['season', 'Season']] as const).map(([id, n]) => <button key={id} aria-pressed={of === id} onClick={() => setOf(id)}>{n}</button>)}</div>}>Leaderboard</Title>
      <section className={c.big}>
        <h2>{of === 'week' ? `${gap}. 3 days left in week ${WEEK_NO}.` : `${lead > 0 ? home.name : away.name} leads the season by ${num(Math.abs(lead))} hours.`}</h2>
        <Pull of={of} />
        <p className={s.quiet}>{of === 'week' ? <>Today so far: {home.name} {TODAY[home.id]}h, {away.name} {TODAY[away.id]}h. The week resets Monday at midnight, Pacific.</> : <>Proposal: the season counts the weeks both schools are in session, and ends May 14.</>}</p>
      </section>
      <div className={c.cols}>
        <section>
          <h2>What you added</h2>
          <p className={c.you}><b className={s.num}>{span(mine * 60)}</b> {of === 'week' ? 'this week' : 'this season'}</p>
          <p>{share.toFixed(share < 1 ? 2 : 1)}% of {home.name}’s hours{of === 'week' && lab.week[home.id] < lab.week[away.id] ? `. ${num(lab.week[away.id] - lab.week[home.id])} more hours, from anyone, takes the lead.` : '.'}</p>
          <div className={c.streak}><StreakRow /></div>
          <Badges />
        </section>
        <section>
          <h2>Week by week <span className={s.quiet}>{home.name} {won}, {away.name} {a.length - won}</span></h2>
          <ol className={c.weeks}>{a.map((x, i) => {
            const d = x - b[i];
            return <li key={i}><span>Week {i + 1}</span><div data-side={d > 0 ? 'home' : 'away'}><i style={{ width: `${Math.max(3, Math.abs(d) / most * 50)}%` }} /></div><b className={s.num}>{d > 0 ? home.name : away.name} +{num(Math.abs(d))}h</b></li>;
          })}<li data-now><span>Week {WEEK_NO}</span><div data-side={lab.week[home.id] > lab.week[away.id] ? 'home' : 'away'}><i style={{ width: `${Math.max(3, Math.min(50, Math.abs(lab.week[home.id] - lab.week[away.id]) / most * 50))}%` }} /></div><b>In play</b></li></ol>
          <h2 className={c.next}>Schools getting ready</h2>
          <ul className={c.wait}>{WAITING.map(w => <li key={w.name}><span>{w.name}</span><b className={s.num}>{w.n} waiting</b></li>)}</ul>
        </section>
      </div>
      <section className={c.terms}>
        <h2>When each school’s season runs</h2>
        <ul>{[home, away].map(x => <li key={x.id}><b>{x.name}</b>{x.terms.map(t => <span key={t.name}>{t.name}: {day(t.start)} to {day(t.end)}</span>)}</li>)}</ul>
        <p className={s.quiet}>Your own totals follow your school’s dates. You never type them in.</p>
      </section>
    </Frame>
  );
}

type Way = 'user' | 'link' | 'contacts';
const PEOPLE = [{ name: 'Noor', user: 'noor.reads', school: 'Berkeley', look: 1 }, { name: 'Noah', user: 'noahw', school: 'Stanford', look: 4 }, { name: 'Nora', user: 'nora_b', school: 'Berkeley', look: 5 }];
const BOOK = [{ name: 'Ella M.', on: true, look: 3 }, { name: 'Diego R.', on: true, look: 2 }, { name: 'Priya S.', on: false, look: 5 }];
export function Friends() {
  const lab = useLab(), [way, setWay] = useState<Way>('user'), [q, setQ] = useState('no'), [asked, setAsked] = useState<string[]>([]);
  const [copied, setCopied] = useState(false), [can, setCan] = useState(true), [picked, setPicked] = useState(false), [inbox, setInbox] = useState(true), [mates, setMates] = useState(FRIENDS);
  const link = 'somastudy.app/?ref=k7m2qxa4', clean = q.trim().toLowerCase().replace(/^@/, '');
  const found = clean.length > 1 ? PEOPLE.filter(p => p.user.startsWith(clean) || p.name.toLowerCase().startsWith(clean)) : [];
  const ask = (id: string) => setAsked(v => [...v, id]);
  const Ask = ({ id, label = 'Add' }: { id: string; label?: string }) => asked.includes(id) ? <span className={c.sent}><Check size={15} aria-hidden="true" />{label === 'Add' ? 'Asked' : 'Invited'}</span> : <button className={s.btn} onClick={() => ask(id)} aria-label={`${label} ${id}`}>{label === 'Add' && <UserPlus size={15} aria-hidden="true" />}{label}</button>;
  return (
    <Frame page="Friends" nav="rail">
      <Title>Friends</Title>
      <div className={c.friends}>
        <section>
          <h2>Add a friend</h2>
          <div className={s.seg} role="group" aria-label="How to add">{([['user', 'Username'], ['link', 'Invite link'], ['contacts', 'Contacts']] as const).map(([id, n]) => <button key={id} aria-pressed={way === id} onClick={() => setWay(id)}>{n}</button>)}</div>
          <div className={c.way}>
            {way === 'user' && <>
              <form className={c.field} onSubmit={(e: FormEvent) => e.preventDefault()}><Search size={17} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} aria-label="Username or first name" placeholder="Username" autoComplete="off" autoCapitalize="none" spellCheck={false} /></form>
              <ul>{found.map(p => <li key={p.user} className={s.friend}><span className={s.face}><Avatar who={p.look} /></span><span>{p.name}<small>@{p.user}, {p.school}</small></span><Ask id={p.user} /></li>)}</ul>
              {!found.length && <p className={s.quiet}>{clean.length > 1 ? `Nobody goes by “${clean}”. Check the spelling, or send them your link.` : 'Type at least two letters.'}</p>}
              <p className={c.note}>People find you as <b>@jordan.k</b>. They never see your email.</p>
            </>}
            {way === 'link' && <>
              <div className={c.link}><code>{link}</code><button className={s.btn} onClick={() => { navigator.clipboard?.writeText(`https://${link}`).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}</button></div>
              <p>Whoever signs up with it becomes your friend straight away. No request needed.</p>
              <p className={c.note}><b>2 friends</b> joined with your link. 3 more by Mar 28 earns you a free week.</p>
            </>}
            {way === 'contacts' && <>
              {!can ? <><p><b>Contacts aren’t available in this browser.</b></p><p>Add people by username, or send your link in a message.</p><button className={s.ghost} onClick={() => setWay('link')}>Get my invite link</button></>
                : !picked ? <><p>Pick who to look for. Soma sees only the people you tap, and forgets anyone who isn’t here.</p><button className={s.btn} onClick={() => setPicked(true)}><Users size={15} aria-hidden="true" />Choose contacts</button></>
                : <ul>{BOOK.map(p => <li key={p.name} className={s.friend}><span className={s.face}><Avatar who={p.look} /></span><span>{p.name}<small>{p.on ? 'Already on Soma' : 'Not on Soma yet'}</small></span><Ask id={p.name} label={p.on ? 'Add' : 'Invite'} /></li>)}</ul>}
              <label className={c.lab}><input type="checkbox" checked={!can} onChange={e => { setCan(!e.target.checked); setPicked(false); }} />Mockup switch: show a browser without contacts. Safari, Firefox and desktop Chrome would hide this tab.</label>
            </>}
          </div>
        </section>
        <section>
          {inbox && <div className={c.inbox}><h2>Wants to be friends</h2><div className={s.friend}><span className={s.face}><Avatar who={2} /></span><span>Kai<small>@kai.codes, {lab.away.name}</small></span><button className={s.btn} onClick={() => { setInbox(false); setMates(m => [{ id: 'kai', name: 'Kai', user: 'kai.codes', school: lab.away.id, subject: 'Physics 41', minutes: 12, day: [], look: 2 }, ...m]); }}>Accept</button><button className={s.ghost} onClick={() => setInbox(false)}>Ignore</button></div></div>}
          <h2>Your friends</h2>
          {mates.map(f => <FriendRow key={f.id} friend={f}><span className={c.school} data-side={f.school === lab.home.id ? 'home' : 'away'}>{f.school === lab.home.id ? lab.home.name : lab.away.name}</span></FriendRow>)}
          <p className={c.note}>Friends see your subject and time while your timer runs. Never your tasks, grades or calendar.</p>
        </section>
      </div>
    </Frame>
  );
}
