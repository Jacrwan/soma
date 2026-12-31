import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { readSelf, write, FIRST, type Self } from '../../lib/character';
import { loadRooms, joinRoom, declineRoom, makeRoom, useRooms, ROOM_SIZE, type Invite, type Listed, type RoomsHome } from '../../lib/rooms';
import { schoolName } from '../../lib/schoolTeam';
import { useCharacter } from '../../lib/useCharacter';
import Avatar, { Scene } from '../Character/Avatar';
import { MeForm, useDoing } from '../Friends/FriendsPage';
import form from '../Friends/Friends.module.css';
import { Doing } from '../shared/Motion';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import RoomView from './RoomView';
import RoomTimer from './RoomTimer';
import { schoolTop } from './top';
import { useClasses } from './useClasses';
import styles from './Rooms.module.css';

/**
 * Study rooms (2026-12-29): the rooms open at your school, invites, and making
 * one. In a room, the page is the room. Who may enter is decided in
 * study_rooms_migration.sql, who leads it in room_leader_migration.sql.
 */
export default function RoomsPage({ userId, accountName }: { userId: string; accountName: string }) {
  const state = useRooms(userId), who = useCharacter(), { self } = who;
  if (typeof state === 'object' && state.home.room) return <RoomView key={state.home.room.id} userId={userId} room={state.home.room} at={state.at} who={who} top={schoolTop(state.home.school)} />;
  const school = typeof state === 'object' ? state.home.school : null;
  return (
    <div className={frame.frame}>
      <PageHeader title="Study rooms" description={`Study alongside people${school ? ` from ${schoolName(school)}` : ''}. They see your character, not your face, unless you choose to show it.`}><RoomTimer /></PageHeader>
      {typeof state === 'object'
        ? !state.home.school ? <NeedsSchool invites={state.home.invites} />
          : !state.home.named ? <NeedsName accountName={accountName} />
          : <Lobby home={state.home} school={state.home.school} lost={state.lost} removed={state.removed} self={self} top={schoolTop(state.home.school)} />
        : state === 'failed' ? <p role="alert" className={form.note}>Couldn’t load the rooms. <button type="button" className={ui.textBtn} onClick={() => void loadRooms()}>Try again</button></p>
        : state === 'loading' ? <Waiting label="Loading the rooms…" /> : <p role="status" className={form.note}>Study rooms aren’t open yet. Come back soon.</p>}
    </div>
  );
}

function NeedsSchool({ invites }: { invites: Invite[] }) {
  const navigate = useNavigate();
  return (
    <section className={form.setup}>
      <h2>{invites.length ? `${invites[0].from} invited you to ${invites[0].name}` : 'Which school are you at?'}</h2>
      <p>Everyone in a room has a school email that was checked with a code. Join your school’s team to get in.</p>
      <div className={form.buttons}><button type="button" className={ui.primary} onClick={() => navigate('/team')}>Join your school’s team</button></div>
    </section>
  );
}

function NeedsName({ accountName }: { accountName: string }) {
  return (
    <section className={form.setup}>
      <h2>What should people call you?</h2>
      <p>People in a room with you see this name, not your email. It’s also how friends add you.</p>
      <MeForm username="" name={accountName.includes('@') ? '' : accountName.trim().split(/\s+/)[0]} sharing action="Continue" onDone={() => void loadRooms()} />
    </section>
  );
}

const SHOWN = 12;
function Lobby({ home, school, lost, removed, self, top }: { home: RoomsHome; school: string; lost: string; removed: boolean; self: Self; top: string }) {
  const { doing, error, run } = useDoing(), [all, setAll] = useState(false), at = schoolName(school), me = write(self);
  const join = (id: string) => void run(id, () => joinRoom(id, me));
  return (
    <div className={styles.lobby}>
      <section>
        {lost && <p role="status" className={styles.lost}>{removed ? <>You were removed from {lost} by its leader.</> : <>You were away for a few minutes, so your seat in {lost} was freed.</>}</p>}
        {home.invites.map(i => (
          <div key={i.id} className={form.inbox}>
            <h2>{i.from} invited you to {i.name}</h2>
            <p>{i.count === 1 ? '1 person is' : `${i.count} people are`} there now{i.school !== school && `, at ${schoolName(i.school)}`}.</p>
            <div className={form.buttons}>
              <button type="button" className={ui.primary} disabled={!!doing || i.count >= ROOM_SIZE} onClick={() => join(i.id)}>{i.count >= ROOM_SIZE ? 'Full right now' : 'Join'}</button>
              <button type="button" className={ui.btn} disabled={!!doing} onClick={() => void run(i.id, () => declineRoom(i.id))}>No thanks</button>
            </div>
          </div>
        ))}
        <h2>Open at {at}</h2>
        {error && <p role="alert" className={form.error}>{error}</p>}
        {home.rooms.length
          ? <ul>{home.rooms.slice(0, all ? undefined : SHOWN).map(r => <Row key={r.id} room={r} school={school} place={self.scene} busy={!!doing} going={doing === r.id} onJoin={() => join(r.id)} />)}</ul>
          : <p className={form.note}>Nobody has a room open right now. Make one, and people at {at} can sit down with you.</p>}
        {!all && home.rooms.length > SHOWN && <button type="button" className={ui.btn} onClick={() => setAll(true)}>Show {home.rooms.length - SHOWN} more</button>}
      </section>
      <Make at={at} self={self} top={top} />
    </div>
  );
}

const names = (list: string[]) => list.length < 3 ? list.join(' and ') : `${list.slice(0, 2).join(', ')} and ${list.length - 2} more friends`;
function Row({ room, school, place, busy, going, onJoin }: { room: Listed; school: string; place: Self['scene']; busy: boolean; going: boolean; onJoin: () => void }) {
  const full = room.count >= ROOM_SIZE;
  return (
    <li className={styles.row} data-going={going || undefined}>
      <div className={styles.window} aria-hidden="true"><Scene of={place} /><div>{room.characters.slice(0, 3).map((c, i) => <Avatar key={i} self={readSelf(c) ?? FIRST} top={schoolTop(school)} />)}</div></div>
      <div className={styles.what}>
        <h3>{room.name}</h3>
        <p>{room.count} of {ROOM_SIZE} here{room.friends.length > 0 && <>, with <b>{names(room.friends)}</b></>}</p>
      </div>
      <button type="button" className={ui.btn} disabled={busy || full} onClick={onJoin} aria-label={going ? `Joining ${room.name}` : full ? `${room.name} is full` : `Join ${room.name}`}>{full ? 'Full' : <Doing busy={going} working="Joining…">Join</Doing>}</button>
    </li>
  );
}

function Make({ at, self, top }: { at: string; self: Self; top: string }) {
  const navigate = useNavigate(), { doing, error, run } = useDoing();
  const [name, setName] = useState(''), [open, setOpen] = useState(true);
  const classes = useClasses().slice(0, 6).map(s => s.name.slice(0, 40));
  const make = (e: FormEvent) => { e.preventDefault(); void run('make', () => makeRoom(name, open, write(self))); };
  return (
    <section className={styles.make}>
      <h2>Make a room</h2>
      <div className={styles.you}><Scene of={self.scene} /><Avatar self={self} top={top} title="Your character" /><button type="button" className={ui.btn} onClick={() => navigate('/character')}>Change your character</button></div>
      <form className={form.form} onSubmit={make}>
        <label>What are you studying?<span className={form.field}><input value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="CS 61A midterm" autoComplete="off" /></span></label>
        {classes.length > 0 && <div className={styles.classes} role="group" aria-label="Your classes">{classes.map(c => <button key={c} type="button" className={ui.btn} aria-pressed={name === c} onClick={() => setName(c)}>{c}</button>)}</div>}
        <div className={ui.seg} role="group" aria-label="Who can join">
          <button type="button" aria-pressed={open} onClick={() => setOpen(true)}>Anyone at {at}</button>
          <button type="button" aria-pressed={!open} onClick={() => setOpen(false)}>Only people invited</button>
        </div>
        {error && <p role="alert" className={form.error}>{error}</p>}
        <div className={form.buttons}><button className={ui.primary} disabled={!!doing || !name.trim()}><Doing busy={!!doing} working="Opening…">Open the room</Doing></button></div>
      </form>
      <p className={form.note}>Up to {ROOM_SIZE} people. It closes by itself once everyone has left.</p>
    </section>
  );
}
