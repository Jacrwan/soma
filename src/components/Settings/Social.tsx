import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { act, loadFriends, saveMe, useFriends, type Home } from '../../lib/friends';
import FriendRow from '../Friends/FriendRow';
import { SEES, useDoing } from '../Friends/FriendsPage';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import styles from './SettingsTab.module.css';
import social from './Social.module.css';

const RENAMES = 'You can change it once every 3 months.';
/** Whether the username can change now, and what to say if not. Usernames stay put, so friends can rely on them; Premium may change one every 3 months. */
function renaming(when?: string): { can: boolean; why: string } {
  if (!when) return { can: false, why: 'Your username can’t be changed. The name friends see can.' };
  if (when === 'plan') return { can: false, why: 'It stays the same. With Soma Premium you can change it every 3 months.' };
  const at = new Date(when);
  return +at <= Date.now() ? { can: true, why: RENAMES } : { can: false, why: `You can change it again on ${at.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })}.` };
}

/** Settings, Social: who you are to other students, and what they can see. */
export default function Social({ userId }: { userId: string }) {
  const state = useFriends(userId), navigate = useNavigate(), me = typeof state === 'object' ? state.home.me : null;
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>Social</h2>
      {typeof state === 'object' ? me ? <Mine me={me} home={state.home} />
        : <div className={social.none}><p>Pick a username on Friends first. Until then nobody sees anything about you.</p><button type="button" className={ui.btn} onClick={() => navigate('/friends')}>Go to Friends</button></div>
        : state === 'loading' ? <Waiting label="Loading…" rows={3} />
        : state === 'failed' ? <p role="alert">Couldn’t load this. <button type="button" className={ui.textBtn} onClick={() => void loadFriends()}>Try again</button></p>
        : <p>Friends isn’t open yet.</p>}
    </section>
  );
}

function Mine({ me, home }: { me: NonNullable<Home['me']>; home: Home }) {
  const { doing, error, run } = useDoing(), { can, why } = renaming(me.rename);
  return <div className={social.rows}>
    <Line label="Username" value={me.username} at can={can} note={why} save={v => saveMe(v, me.name, me.sharing)} />
    <Line label="Name your friends see" value={me.name} can save={v => saveMe(me.username, v, me.sharing)} />
    <div>
      <label className={social.check}><span><b>Show friends when I’m studying</b><small>{me.sharing ? SEES : 'Friends and people in study rooms don’t see your subject or time.'}</small></span><input type="checkbox" role="switch" checked={me.sharing} disabled={!!doing} onChange={() => void run('share', () => saveMe(me.username, me.name, !me.sharing))} /></label>
    </div>
    {error && <p role="alert" className={social.wrong}>{error}</p>}
    <div>
      <b>Blocked</b>
      {home.blocked.length ? <ul>{home.blocked.map(p => <li key={p.username}><FriendRow person={p} line={`@${p.username}`}><button type="button" className={ui.btn} disabled={!!doing} onClick={() => void run(p.username, () => act('unblock', p.username))} aria-label={`Unblock ${p.name}`}>Unblock</button></FriendRow></li>)}</ul>
        : <small>Nobody. You can block someone from the three dots beside their name.</small>}
    </div>
  </div>;
}

/** One thing about you, and changing it in place. */
function Line({ label, value, at, can, note, save }: { label: string; value: string; at?: boolean; can: boolean; note?: string; save: (v: string) => Promise<unknown> }) {
  const [text, setText] = useState<string | null>(null), { doing, error, run, setError } = useDoing(), stop = () => { setText(null); setError(''); };
  const go = async (e: FormEvent) => { e.preventDefault(); if (text!.trim() === value || await run('save', () => save(text!))) stop(); };
  if (text !== null) return (
    <form onSubmit={e => void go(e)}>
      <label className={social.edit}><b>{label}</b><input autoFocus value={text} maxLength={at ? 20 : 30} autoComplete="off" autoCapitalize={at ? 'none' : undefined} spellCheck={false} onChange={e => setText(at ? e.target.value.toLowerCase().replace(/^@/, '') : e.target.value)} onKeyDown={e => { if (e.key === 'Escape') stop(); }} /></label>
      {at && <small>{RENAMES} Friends who know you as @{value} won’t find you by it anymore.</small>}
      {error && <p role="alert" className={social.wrong}>{error}</p>}
      <div className={social.buttons}><button className={ui.primary} disabled={!!doing || !text.trim()}>{doing ? 'Saving…' : 'Save'}</button><button type="button" className={ui.btn} onClick={stop}>Cancel</button></div>
    </form>
  );
  return <div className={social.line}><span><b>{label}</b><em>{at && '@'}{value}</em>{note && <small>{note}</small>}</span>{can && <button type="button" className={ui.btn} aria-label={`Change ${label.toLowerCase()}`} onClick={() => setText(value)}>Change</button>}</div>;
}
