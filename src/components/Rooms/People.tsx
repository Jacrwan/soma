import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, Check, Crown, Flag, UserMinus, UserPlus } from 'lucide-react';
import { act, useFriends } from '../../lib/friends';
import { REASONS, reportPerson, type Reason } from '../../lib/messages';
import { inviteTo, leadTo, lookAgain, removeFrom, type Mate, type Room } from '../../lib/rooms';
import FriendRow from '../Friends/FriendRow';
import { useDoing } from '../Friends/FriendsPage';
import form from '../Friends/Friends.module.css';
import Menu, { Ask, type Item } from '../shared/Menu';
import ui from '../shared/ui.module.css';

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
  const [open, setOpen] = useState<'lead' | 'remove' | 'report' | 'reported' | 'block' | null>(null), [said, setSaid] = useState(''), { doing, error, run, setError } = useDoing();
  const { name, username } = mate, busy = !!doing, close = () => { setOpen(null); setError(''); }, ask = (what: typeof open) => () => { setError(''); setOpen(what); };
  const items: Item[] = [...(canLead ? [{ name: 'Make leader', icon: Crown, onPick: ask('lead') }] : []), ...(canRemove ? [{ name: 'Remove from room', icon: UserMinus, onPick: ask('remove') }] : []), { name: 'Report', icon: Flag, onPick: ask('report') }, ...(blocked ? [] : [{ name: 'Block', icon: Ban, danger: true, onPick: ask('block') }])];
  return (
    <li>
      <FriendRow person={mate} school={mate.school} line={blocked ? 'Blocked' : line} on={!!mate.studying}><Menu label={`More for ${name}`} items={items} /></FriendRow>
      {open === 'lead' && canLead && <Ask title={`Make ${name} the leader?`} yes="Make leader" busy={busy} error={error} onClose={close} onYes={() => void run('lead', async () => { await leadTo(username); changed(); close(); })}>
        <p>They’ll pick the background and can remove people, you too. Only they can give it back.</p>
      </Ask>}
      {open === 'remove' && <Ask title={`Remove ${name} from the room?`} yes="Remove" danger busy={busy} error={error} onClose={close} onYes={() => void run('remove', async () => { await removeFrom(username); changed(); close(); })}>
        <p>They can’t come back to this room unless you invite them again.</p>
      </Ask>}
      {open === 'block' && <Ask title={`Block ${name}?`} yes="Block" danger busy={busy} error={error} onClose={close} onYes={() => void run('block', async () => { await act('block', username); changed(); close(); })}>
        <p>Neither of you sees, hears or can write to the other. {name} (@{username}) isn’t told. You can undo it in Settings, Social.</p>
      </Ask>}
      {open === 'report' && <Ask title={`Report ${name}`} error={error} onClose={close}>
        <label>What happened? You can leave this empty.<textarea rows={3} maxLength={1000} value={said} onChange={e => setSaid(e.target.value)} /></label>
        <p id={`why-${username}`}>Pick a reason to send it. {name} isn’t told.</p>
        <div role="group" aria-labelledby={`why-${username}`}>{(Object.keys(REASONS) as Reason[]).map(r => <button key={r} type="button" className={ui.btn} disabled={busy} onClick={() => void run('report', async () => { await reportPerson(username, r, said.trim()); setOpen('reported'); })}>{REASONS[r]}</button>)}</div>
      </Ask>}
      {open === 'reported' && <Ask title="Thanks for telling us" onClose={close}>
        <p role="status">Reported. We read every report. {name} isn’t told.</p>
        <div role="group" aria-label="What else you can do">{canRemove && <button type="button" className={ui.btn} onClick={ask('remove')}>Remove from room</button>}{!blocked && <button type="button" className={ui.btn} onClick={ask('block')}>Block {name}</button>}</div>
      </Ask>}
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
