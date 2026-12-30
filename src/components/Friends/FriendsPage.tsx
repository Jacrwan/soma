import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Copy, MessageSquare, MoreHorizontal, Search, Share2, UserPlus, Users, X } from 'lucide-react';
import { act, canPickContacts, dropLink, findPerson, keptLink, loadFriends, pickContacts, saveMe, studyLine, useFriends, type Action, type Contact, type Found, type Friend, type Home } from '../../lib/friends';
import { useChats } from '../../lib/messages';
import { inviteLink, lastReferralStatus, loadReferralStatus, type ReferralStatus } from '../../lib/referrals';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import FriendRow, { School } from './FriendRow';
import styles from './Friends.module.css';

/**
 * Friends (2026-12-29): pick a username, add people by username, invite link
 * or contacts, answer requests, and see who is studying. What one student can
 * see of another is decided in friends_migration.sql.
 */
export default function FriendsPage({ userId, accountName }: { userId: string; accountName: string }) {
  const state = useFriends(userId, true);
  const [link, setLink] = useState(keptLink), [asked] = useSearchParams(), [adding, setAdding] = useState(asked.has('add'));
  const done = () => { dropLink(); setLink(null); };
  return (
    <div className={frame.frame}>
      <PageHeader title="Friends" description="See when your friends are studying, and let them see you.">
        {typeof state === 'object' && state.home.me && <button type="button" className={ui.primary} aria-expanded={adding} onClick={() => setAdding(!adding)}><UserPlus size={15} aria-hidden="true" />Add a friend</button>}
      </PageHeader>
      {typeof state === 'object'
        ? state.home.me
          ? <>{link && <FromLink code={link} onDone={done} />}<Main userId={userId} home={state.home} me={state.home.me} at={state.at}>{adding && <Add home={state.home} me={state.home.me} onClose={() => setAdding(false)} />}</Main></>
          : <Setup home={state.home} fromLink={!!link} accountName={accountName} />
        : state === 'failed' ? <p role="alert" className={styles.note}>Couldn’t load your friends. <button type="button" className={ui.textBtn} onClick={() => void loadFriends()}>Try again</button></p>
        : state === 'loading' ? <Waiting label="Loading your friends…" /> : <p role="status" className={styles.note}>Friends isn’t open yet. Come back soon.</p>}
    </div>
  );
}

/** Runs one thing at a time; what went wrong is said in words. */
export function useDoing() {
  const [doing, setDoing] = useState(''), [error, setError] = useState('');
  const run = async (what: string, job: () => Promise<unknown>) => {
    if (doing) return false;
    setDoing(what); setError('');
    try { await job(); return true; } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'); return false; } finally { setDoing(''); }
  };
  return { doing, error, run, setError };
}

const SEES = 'Friends see your subject and time while your timer runs. Never your tasks, grades or calendar.';
const list = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;

function Setup({ home, fromLink, accountName }: { home: Home; fromLink: boolean; accountName: string }) {
  return (
    <section className={styles.setup}>
      <h2>{home.invited.length ? `${list(home.invited)} invited you` : fromLink ? 'A friend sent you their link' : 'Pick a username'}</h2>
      <p>{home.invited.length || fromLink ? 'Pick a username to add each other. ' : 'Friends find you with it. '}Nobody sees your email.</p>
      <MeForm username="" name={accountName.includes('@') ? '' : accountName.trim().split(/\s+/)[0]} sharing action="Continue" />
      <p className={styles.note}>{SEES} You can turn that off at any time.</p>
    </section>
  );
}

export function MeForm({ username, name, sharing, action, onDone, children }: { username: string; name: string; sharing: boolean; action: string; onDone?: () => void; children?: ReactNode }) {
  const [user, setUser] = useState(username), [shown, setShown] = useState(name.slice(0, 30));
  const { doing, error, run } = useDoing();
  const save = async (e: FormEvent) => { e.preventDefault(); if (await run('save', () => saveMe(user, shown, sharing))) onDone?.(); };
  return (
    <form className={styles.form} onSubmit={e => void save(e)}>
      <label>Username<span className={styles.field}><i aria-hidden="true">@</i><input value={user} onChange={e => setUser(e.target.value.toLowerCase().replace(/^@/, ''))} maxLength={20} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="jordan.k" aria-describedby={error ? 'me-error' : undefined} /></span></label>
      <label>Name your friends see<span className={styles.field}><input value={shown} onChange={e => setShown(e.target.value)} maxLength={30} autoComplete="given-name" placeholder="Jordan" /></span></label>
      {error && <p role="alert" id="me-error" className={styles.error}>{error}</p>}
      <div className={styles.buttons}><button className={ui.primary} disabled={!!doing || !user.trim() || !shown.trim()}>{doing ? 'Saving…' : action}</button>{children}</div>
    </form>
  );
}

/** Someone with an account opened a friend's invite link: one tap adds them. */
function FromLink({ code, onDone }: { code: string; onDone: () => void }) {
  const [found, setFound] = useState<Found | null | 'loading'>('loading');
  const { doing, error, run, setError } = useDoing();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let live = true;
    findPerson({ code }).then(f => { if (live) setFound(f); }).catch(e => { if (live) { setFound(null); setError(e.message === 'That’s you.' ? 'This is your own invite link. Send it to a friend.' : e.message); } });
    return () => { live = false; };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (found === 'loading') return null;
  const name = found?.person?.name ?? 'your friend';
  const title = asked ? `You asked ${name}` : !found ? 'That invite link didn’t work' : found.tie === 'friends' ? `You and ${name} are friends already` : `Add ${name}?`;
  const add = async () => { if (await run('add', async () => { if (await act('join', code)) onDone(); else setAsked(true); })) dropLink(); };
  return (
    <div className={styles.inbox}>
      <h2>{title}</h2>
      <p>{error || (asked ? 'They’ll see your request.' : !found ? 'Ask for a new one, or add them by username.' : found.tie === 'friends' ? 'Nothing else to do.' : found.person ? `@${found.person.username} sent you this link. ${SEES}` : `They haven’t picked a username yet. You’ll see each other once they do.`)}</p>
      <div className={styles.buttons}>
        {found && found.tie !== 'friends' && !asked && <button type="button" className={ui.primary} disabled={!!doing} onClick={() => void add()}><UserPlus size={15} aria-hidden="true" />Add friend</button>}
        <button type="button" className={ui.btn} onClick={onDone}>{found && found.tie !== 'friends' && !asked ? 'Not now' : 'OK'}</button>
      </div>
    </div>
  );
}

function Main({ userId, home, me, at, children }: { userId: string; home: Home; me: NonNullable<Home['me']>; at: number; children: ReactNode }) {
  const { doing, error, run } = useDoing();
  const writes = typeof useChats(userId) === 'object';
  const go = (action: Action, who: string) => run(`${action} ${who}`, () => act(action, who));
  return (
    <div className={styles.cols}>
      <section>
        {home.asks.length > 0 && <div className={styles.inbox}>
          <h2>{home.asks.length === 1 ? 'Wants to be friends' : 'Want to be friends'}</h2>
          <ul>{home.asks.map(p => <li key={p.username}><FriendRow person={p} line={<>@{p.username}{p.school && <>, <School school={p.school} /></>}</>}>
            <button type="button" className={ui.primary} disabled={!!doing} onClick={() => void go('accept', p.username)} aria-label={`Accept ${p.name}`}>Accept</button>
            <button type="button" className={ui.btn} disabled={!!doing} onClick={() => void go('ignore', p.username)} aria-label={`Ignore ${p.name}`}>Ignore</button>
          </FriendRow></li>)}</ul>
        </div>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <h2>Your friends</h2>
        {home.friends.length > 0 ? <ul>{home.friends.map(f => <Mate key={f.username} friend={f} at={at} writes={writes} busy={!!doing} go={go} />)}</ul>
          : <p className={styles.note}>Nobody here yet. Add someone by username, or send them your link.</p>}
        {home.unnamed > 0 && <p className={styles.note}>{home.unnamed === 1 ? '1 friend' : `${home.unnamed} friends`} joined with your link and {home.unnamed === 1 ? 'hasn’t' : 'haven’t'} picked a username yet.</p>}
        <Sharing me={me} />
        {home.sent.length > 0 && <>
          <h2 className={styles.next}>Waiting for an answer</h2>
          <ul>{home.sent.map(p => <li key={p.username}><FriendRow person={p} line={`@${p.username}`}><button type="button" className={ui.textBtn} disabled={!!doing} onClick={() => void go('remove', p.username)} aria-label={`Take back your request to ${p.name}`}>Take back</button></FriendRow></li>)}</ul>
        </>}
        {home.blocked.length > 0 && <>
          <h2 className={styles.next}>Blocked</h2>
          <ul>{home.blocked.map(p => <li key={p.username}><FriendRow person={p} line={`@${p.username}`}><button type="button" className={ui.textBtn} disabled={!!doing} onClick={() => void go('unblock', p.username)} aria-label={`Unblock ${p.name}`}>Unblock</button></FriendRow></li>)}</ul>
        </>}
      </section>
      {children}
    </div>
  );
}

function Mate({ friend, at, writes, busy, go }: { friend: Friend; at: number; writes: boolean; busy: boolean; go: (a: Action, who: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false), navigate = useNavigate();
  return (
    <li>
      <FriendRow person={friend} line={studyLine(friend, at)} on={!!friend.studying}>
        <School school={friend.school} />
        {writes && <button type="button" className={ui.icon} title="Message" aria-label={`Message ${friend.name}`} onClick={() => navigate(`/messages?with=${friend.username}`)}><MessageSquare size={16} aria-hidden="true" /></button>}
        <button type="button" className={ui.icon} aria-expanded={open} aria-label={`Remove or block ${friend.name}`} onClick={() => setOpen(!open)}><MoreHorizontal size={16} aria-hidden="true" /></button>
      </FriendRow>
      {open && <div className={styles.more}>
        <p>@{friend.username}. They aren’t told either way. Blocking also stops them from finding you.</p>
        <button type="button" className={ui.btn} disabled={busy} onClick={() => void go('remove', friend.username)}>Remove friend</button>
        <button type="button" className={`${ui.btn} ${styles.danger}`} disabled={busy} onClick={() => void go('block', friend.username)}>Block</button>
      </div>}
    </li>
  );
}

function Sharing({ me }: { me: NonNullable<Home['me']> }) {
  const { doing, error, run } = useDoing();
  return <>
    <label className={styles.share}><input type="checkbox" checked={me.sharing} disabled={!!doing} onChange={() => void run('share', () => saveMe(me.username, me.name, !me.sharing))} />Show friends when I’m studying</label>
    <p className={styles.note}>{me.sharing ? SEES : 'Friends see you as not studying.'}</p>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </>;
}

type Way = 'user' | 'link' | 'contacts';
function Add({ home, me, onClose }: { home: Home; me: NonNullable<Home['me']>; onClose: () => void }) {
  const [way, setWay] = useState<Way>('user'), [editing, setEditing] = useState(false);
  const [invite, setInvite] = useState<ReferralStatus | null | 'failed'>(lastReferralStatus);
  const asked = useRef(false);
  useEffect(() => {
    if (way === 'user' || asked.current) return;
    asked.current = true;
    loadReferralStatus().then(setInvite).catch(() => setInvite(was => was ?? 'failed'));
  }, [way]);
  const ways = ([['user', 'Username'], ['link', 'Invite link'], ['contacts', 'Contacts']] as const).filter(([id]) => id !== 'contacts' || canPickContacts());
  return (
    <section aria-label="Add a friend">
      <div className={styles.addHead}><h2>Add a friend</h2><button type="button" className={ui.icon} aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button></div>
      <div className={ui.seg} role="group" aria-label="How to add">{ways.map(([id, name]) => <button key={id} type="button" aria-pressed={way === id} onClick={() => setWay(id)}>{name}</button>)}</div>
      <div className={styles.way}>
        {way === 'user' ? <ByUsername home={home} onLink={() => setWay('link')} />
          : !invite ? <p role="status" className={styles.note}>Loading your link…</p>
          : invite === 'failed' ? <p role="alert" className={styles.note}>Couldn’t load your invite link. Refresh the page to try again.</p>
          : way === 'link' ? <ByLink invite={invite} /> : <ByContacts link={inviteLink(invite.code)} />}
      </div>
      {editing ? <div className={styles.edit}><MeForm username={me.username} name={me.name} sharing={me.sharing} action="Save" onDone={() => setEditing(false)}><button type="button" className={ui.btn} onClick={() => setEditing(false)}>Cancel</button></MeForm></div>
        : <p className={styles.note}>People find you as <b>@{me.username}</b>, and see the name {me.name}. Never your email. <button type="button" className={ui.textBtn} onClick={() => setEditing(true)}>Edit</button></p>}
    </section>
  );
}

function ByUsername({ home, onLink }: { home: Home; onLink: () => void }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Found | null>(null), [none, setNone] = useState('');
  const { doing, error, run } = useDoing();
  const look = (e: FormEvent) => {
    e.preventDefault();
    const username = q.trim().replace(/^@/, '');
    if (!username) return;
    setFound(null); setNone('');
    void run('find', async () => { const f = await findPerson({ username }); if (f) setFound(f); else setNone(username); });
  };
  const p = found?.person;
  // What the lists say now, so the row follows an answer that came in since.
  const is = (people: { username: string }[]) => people.some(x => x.username === p?.username);
  const tie = !p ? null : is(home.friends) ? 'friends' : is(home.sent) ? 'sent' : is(home.asks) ? 'asks' : null;
  return <>
    <form className={styles.find} onSubmit={look} role="search">
      <span className={styles.field}><Search size={17} aria-hidden="true" /><input autoFocus value={q} onChange={e => { setQ(e.target.value); setNone(''); }} aria-label="Their username" placeholder="Their username" maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" /></span>
      <button className={ui.btn} disabled={!!doing || !q.trim()}>{doing === 'find' ? 'Looking…' : 'Find'}</button>
    </form>
    <div role="status">
      {p && <FriendRow person={p} line={`@${p.username}`}>
        {tie === 'friends' || tie === 'sent' ? <span className={styles.sent}><Check size={15} aria-hidden="true" />{tie === 'sent' ? 'Asked' : 'Friends'}</span>
          : <button type="button" className={ui.primary} disabled={!!doing} onClick={() => void run('add', () => act('ask', p.username))} aria-label={`${tie === 'asks' ? 'Accept' : 'Add'} ${p.name}`}>{tie === 'asks' ? 'Accept' : <><UserPlus size={15} aria-hidden="true" />Add</>}</button>}
      </FriendRow>}
      {none && <p className={styles.note}>Nobody goes by “{none}”. Check the spelling, or <button type="button" className={ui.textBtn} onClick={onLink}>send them your link</button></p>}
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </>;
}

function ByLink({ invite }: { invite: ReferralStatus }) {
  const [copied, setCopied] = useState(false), field = useRef<HTMLInputElement>(null), url = inviteLink(invite.code), left = invite.needed - invite.counted;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch { field.current?.select(); return; }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  return <>
    <div className={styles.find}>
      <span className={styles.field}><input ref={field} readOnly value={url} aria-label="Your invite link" onFocus={e => e.currentTarget.select()} /></span>
      <button type="button" className={ui.primary} onClick={() => void copy()}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}</button>
      {typeof navigator.share === 'function' && <button type="button" className={ui.btn} onClick={() => { navigator.share({ text: 'Study with me on Soma', url }).catch(() => { /* closed without sharing */ }); }}><Share2 size={15} aria-hidden="true" />Share</button>}
    </div>
    <p>Whoever signs up with it becomes your friend straight away. If they’re on Soma already, one tap adds you.</p>
    <p className={styles.note}>{invite.waitUntil ? 'You earned a free week with it.' : `${left} more ${left === 1 ? 'sign-up' : 'sign-ups'} within 2 months ${left === 1 ? 'earns' : 'earn'} you a free week.`}</p>
  </>;
}

function ByContacts({ link }: { link: string }) {
  const [picked, setPicked] = useState<Contact[] | null>(null);
  const { doing, error, run } = useDoing();
  // Closing the picker without choosing anyone is not an error.
  const choose = () => void run('pick', async () => { const people = await pickContacts(link).catch(() => { throw new Error('Couldn’t open your contacts. You can send your invite link instead.'); }); setPicked(people); });
  return <>
    <p>Pick people and send each of them your link. Your contacts stay on your phone: Soma never gets them.</p>
    <button type="button" className={picked?.length ? ui.btn : ui.primary} disabled={!!doing} onClick={choose}><Users size={15} aria-hidden="true" />{picked?.length ? 'Choose others' : 'Choose contacts'}</button>
    {picked && (picked.length ? <ul>{picked.map((c, i) => <li key={i} className={styles.row}><span className={styles.who}><b>{c.name}</b></span><a className={ui.btn} href={c.href} aria-label={`${c.how} ${c.name}`}>{c.how}</a></li>)}</ul>
      : <p className={styles.note}>Nobody picked, or they have no number or email.</p>)}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </>;
}
