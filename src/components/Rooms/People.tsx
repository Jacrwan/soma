import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, MoreHorizontal, UserPlus } from 'lucide-react';
import { act, useFriends } from '../../lib/friends';
import { REASONS, reportPerson, type Reason } from '../../lib/messages';
import { inviteTo, leadTo, lookAgain, removeFrom, type Mate, type Room } from '../../lib/rooms';
import FriendRow, { School } from '../Friends/FriendRow';
import { useDoing } from '../Friends/FriendsPage';
import form from '../Friends/Friends.module.css';
import ui from '../shared/ui.module.css';
import styles from './Rooms.module.css';

/** Who is here, who was, and who to invite. */
export default function People({ userId, room, left, note, full, tell }: { userId: string; room: Room; left: Mate[]; note: (m: Mate) => string; full: boolean; tell: () => void }) {
  const friends = useFriends(userId), blocked = typeof friends === 'object' ? friends.home.blocked.map(b => b.username) : [];
  // Everyone's page looks again at once, the removed or blocked person's too.
  const changed = () => { tell(); lookAgain(); };
  const one = (m: Mate, here: boolean) => <One key={m.username} mate={m} line={!here ? 'Left' : m.username === room.leader ? `Leader · ${note(m)}` : note(m)} canRemove={here && !!room.mine} canLead={here && !!room.mine && room.leader !== undefined && !m.away} blocked={blocked.includes(m.username)} changed={changed} />;
  return <>
    <section aria-label="In this room">
      <h2>In this room</h2>
      {room.mine && room.leader !== undefined && <p className={form.note}>You lead it: you pick the background, and can remove people or make someone else the leader.</p>}
      {room.people.length ? <ul>{room.people.map(m => one(m, true))}</ul> : <p className={form.note}>Nobody else yet.</p>}
    </section>
    {left.length > 0 && <section aria-label="Were here"><h2>Were here</h2><ul>{left.map(m => one(m, false))}</ul></section>}
    <Invite userId={userId} room={room} full={full} />
  </>;
}

function One({ mate, line, canRemove, canLead, blocked, changed }: { mate: Mate; line: ReactNode; canRemove: boolean; canLead: boolean; blocked: boolean; changed: () => void }) {
  const [open, setOpen] = useState<'' | 'menu' | 'lead' | 'remove' | 'report' | 'reported'>(''), [said, setSaid] = useState(''), { doing, error, run } = useDoing(), row = useRef<HTMLLIElement>(null);
  const { name, username } = mate, busy = !!doing;
  useEffect(() => { if (open) row.current?.scrollIntoView({ block: 'nearest' }); }, [open]);
  const block = !blocked && <button type="button" className={`${ui.btn} ${form.danger}`} disabled={busy} onClick={() => void run('block', async () => { await act('block', username); changed(); })}>Block</button>;
  return (
    <li ref={row}>
      <FriendRow person={mate} line={line} on={!!mate.studying}>
        <School school={mate.school} />
        <button type="button" className={ui.icon} aria-expanded={!!open} aria-label={`${canLead ? 'Make leader, remove, report' : canRemove ? 'Remove, report' : 'Report'} or block ${name}`} onClick={() => setOpen(open ? '' : 'menu')}><MoreHorizontal size={16} aria-hidden="true" /></button>
      </FriendRow>
      {open === 'menu' && <div className={form.more}>
        <p>@{username}. {blocked ? 'You blocked them.' : 'If you block them, neither of you sees, hears or can write to the other. They aren’t told.'}</p>
        {canLead && <button type="button" className={ui.btn} disabled={busy} onClick={() => setOpen('lead')}>Make leader</button>}
        {canRemove && <button type="button" className={ui.btn} disabled={busy} onClick={() => setOpen('remove')}>Remove from room</button>}
        <button type="button" className={ui.btn} disabled={busy} onClick={() => setOpen('report')}>Report</button>
        {block}
      </div>}
      {open === 'lead' && canLead && <div className={form.more}>
        <p>Make {name} the leader? They’ll pick the background and can remove people, you too. Only they can give it back.</p>
        <button type="button" className={ui.btn} disabled={busy} onClick={() => void run('lead', async () => { await leadTo(username); changed(); setOpen(''); })}>Make {name} leader</button>
        <button type="button" className={ui.btn} onClick={() => setOpen('')}>Cancel</button>
      </div>}
      {open === 'remove' && <div className={form.more}>
        <p>Remove {name}? They can’t come back to this room unless you invite them again.</p>
        <button type="button" className={`${ui.btn} ${form.danger}`} disabled={busy} onClick={() => void run('remove', async () => { await removeFrom(username); changed(); })}>Remove {name}</button>
        <button type="button" className={ui.btn} onClick={() => setOpen('')}>Cancel</button>
      </div>}
      {open === 'report' && <div className={`${form.more} ${styles.report}`}>
        <label>What happened? You can leave this empty.<textarea rows={3} maxLength={1000} value={said} onChange={e => setSaid(e.target.value)} /></label>
        <p id={`why-${username}`}>Pick a reason to send it. {name} isn’t told.</p>
        <div role="group" aria-labelledby={`why-${username}`}>{(Object.keys(REASONS) as Reason[]).map(r => <button key={r} type="button" className={ui.btn} disabled={busy} onClick={() => void run('report', async () => { await reportPerson(username, r, said.trim()); setOpen('reported'); })}>{REASONS[r]}</button>)}</div>
        <button type="button" className={ui.textBtn} onClick={() => setOpen('')}>Cancel</button>
      </div>}
      {open === 'reported' && <div className={form.more}>
        <p role="status">Reported. We read every report. {name} isn’t told.</p>
        {canRemove && <button type="button" className={ui.btn} disabled={busy} onClick={() => setOpen('remove')}>Remove from room</button>}
        {block}
        <button type="button" className={ui.textBtn} onClick={() => setOpen('')}>Close</button>
      </div>}
      {error && <p role="alert" className={form.error}>{error}</p>}
    </li>
  );
}

function Invite({ userId, room, full }: { userId: string; room: Room; full: boolean }) {
  const navigate = useNavigate(), state = useFriends(userId), { doing, error, run } = useDoing();
  if (typeof state !== 'object') return null;
  const free = state.home.friends.filter(f => !room.people.some(p => p.username === f.username));
  return (
    <section aria-label="Invite friends">
      <h2>Invite friends</h2>
      {full ? <p className={form.note}>The room is full.</p>
        : free.length ? <ul>{free.map(f => (
          <li key={f.username}><FriendRow person={f} line={f.studying ? 'Studying now' : `@${f.username}`} on={!!f.studying}>
            {room.invited.includes(f.username) ? <span className={form.sent}><Check size={15} aria-hidden="true" />Invited</span>
              : <button type="button" className={ui.btn} disabled={!!doing} onClick={() => void run(f.username, () => inviteTo(f.username))} aria-label={`Invite ${f.name}`}>Invite</button>}
          </FriendRow></li>
        ))}</ul>
        : <><p className={form.note}>{state.home.friends.length ? 'All your friends are here.' : 'Add friends to bring them in, from any school.'}</p>
          <div className={form.buttons}><button type="button" className={ui.btn} onClick={() => navigate('/friends?add')}><UserPlus size={15} aria-hidden="true" />Add friends</button></div></>}
      {error && <p role="alert" className={form.error}>{error}</p>}
    </section>
  );
}
