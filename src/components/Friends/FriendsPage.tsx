import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Ban, Check, Copy, Link2, MessageSquare, Share2, UserMinus, UserPlus, Users } from 'lucide-react';
import { act, askFriend, canPickContacts, dropLink, findPerson, keptLink, loadFriends, pickContacts, saveMe, studyLine, useFriends, type Action, type Contact, type Found, type Friend, type Home } from '../../lib/friends';
import { useChats } from '../../lib/messages';
import { inviteLink, lastReferralStatus, loadReferralStatus, type ReferralStatus } from '../../lib/referrals';
import Menu, { Ask } from '../shared/Menu';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import { Doing, useMoment } from '../shared/Motion';
import { shake } from '../../lib/typo';
import FriendRow from './FriendRow';
import styles from './Friends.module.css';

/**
 * Friends (2026-12-29): pick a username, add people by username, invite link
 * or contacts, answer requests, and see who is studying. What one student can
 * see of another is decided in friends_migration.sql.
 */
export default function FriendsPage({ userId, accountName }: { userId: string; accountName: string }) {
  const state = useFriends(userId, true);
  const [link, setLink] = useState(keptLink), [asked] = useSearchParams(), [inviting, setInviting] = useState(false);
  const done = () => { dropLink(); setLink(null); };
  return (
    <div className={frame.frame}>
      <PageHeader title="Friends" description="See when your friends are studying, and let them see you.">
        {typeof state === 'object' && state.home.me && <button type="button" className={ui.btn} onClick={() => setInviting(true)}><Link2 size={15} aria-hidden="true" />Invite link</button>}
      </PageHeader>
      {typeof state === 'object'
        ? state.home.me
          ? <>{link && <FromLink code={link} onDone={done} />}<Main userId={userId} home={state.home} me={state.home.me} at={state.at} first={asked.has('add')} /></>
          : <Setup home={state.home} fromLink={!!link} accountName={accountName} />
        : state === 'failed' ? <p role="alert" className={styles.note}>Couldn’t load your friends. <button type="button" className={ui.textBtn} onClick={() => void loadFriends()}>Try again</button></p>
        : state === 'loading' ? <Waiting label="Loading your friends…" /> : <p role="status" className={styles.note}>Friends isn’t open yet. Come back soon.</p>}
      {inviting && <Invite onClose={() => setInviting(false)} />}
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

export const SEES = 'Friends see your subject and time while your timer runs. Never your tasks, grades or calendar.';
const list = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;

function Setup({ home, fromLink, accountName }: { home: Home; fromLink: boolean; accountName: string }) {
  return (
    <section className={styles.setup}>
      <h2>{home.invited.length ? `${list(home.invited)} invited you` : fromLink ? 'A friend sent you their link' : 'Pick a username'}</h2>
      <p>{home.invited.length || fromLink ? 'Pick a username to add each other. ' : 'Friends find you with it. '}Nobody sees your email.</p>
      <MeForm username="" name={accountName.includes('@') ? '' : accountName.trim().split(/\s+/)[0]} sharing action="Continue" />
      <p className={styles.note}>Pick one you’ll like: you can’t change it later. {SEES} You can turn that off in Settings.</p>
    </section>
  );
}

export function MeForm({ username, name, sharing, action, onDone }: { username: string; name: string; sharing: boolean; action: string; onDone?: () => void }) {
  const [user, setUser] = useState(username), [shown, setShown] = useState(name.slice(0, 30));
  const { doing, error, run } = useDoing();
  const save = async (e: FormEvent) => { e.preventDefault(); if (await run('save', () => saveMe(user, shown, sharing))) onDone?.(); };
  return (
    <form className={styles.form} onSubmit={e => void save(e)}>
      <label>Username<span className={styles.field}><i aria-hidden="true">@</i><input value={user} onChange={e => setUser(e.target.value.toLowerCase().replace(/^@/, ''))} maxLength={20} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="jordan.k" aria-describedby={error ? 'me-error' : undefined} /></span></label>
      <label>Name your friends see<span className={styles.field}><input value={shown} onChange={e => setShown(e.target.value)} maxLength={30} autoComplete="given-name" placeholder="Jordan" /></span></label>
      {error && <p role="alert" id="me-error" className={styles.error}>{error}</p>}
      <div className={styles.buttons}><button className={ui.primary} disabled={!!doing || !user.trim() || !shown.trim()}><Doing busy={!!doing} working="Saving…">{action}</Doing></button></div>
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

function Main({ userId, home, me, at, first }: { userId: string; home: Home; me: NonNullable<Home['me']>; at: number; first: boolean }) {
  const { doing, error, run } = useDoing();
  const writes = typeof useChats(userId) === 'object';
  const go = (action: Action, who: string) => run(`${action} ${who}`, () => act(action, who));
  const group = (name: string, of: Friend[]) => of.length > 0 && <section aria-label={name}>
    <h2>{name}<span>{of.length}</span></h2>
    <ul>{of.map(f => <Mate key={f.username} friend={f} at={at} writes={writes} go={go} />)}</ul>
  </section>;
  return <>
    <Add home={home} me={me} first={first} />
    <div className={styles.lists}>
      {home.asks.length > 0 && <section className={styles.inbox}>
        <h2>{home.asks.length === 1 ? 'Wants to be friends' : 'Want to be friends'}</h2>
        <ul>{home.asks.map(p => <li key={p.username}><FriendRow person={p} school={p.school} line={`@${p.username}`}>
          <button type="button" className={ui.primary} disabled={!!doing} onClick={() => void go('accept', p.username)} aria-label={`Accept ${p.name}`}>Accept</button>
          <button type="button" className={ui.btn} disabled={!!doing} onClick={() => void go('ignore', p.username)} aria-label={`Ignore ${p.name}`}>Ignore</button>
        </FriendRow></li>)}</ul>
      </section>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {/* Whoever is studying first, like who's playing in a game. */}
      {group('Studying now', home.friends.filter(f => f.studying))}
      {group('Your friends', home.friends.filter(f => !f.studying))}
      {!home.friends.length && <section aria-label="Your friends"><h2>Your friends</h2><p className={styles.note}>Nobody here yet. Add someone by their username, or send them your invite link.</p></section>}
      {home.unnamed > 0 && <p className={styles.note}>{home.unnamed === 1 ? '1 friend' : `${home.unnamed} friends`} joined with your link and {home.unnamed === 1 ? 'hasn’t' : 'haven’t'} picked a username yet.</p>}
      {home.sent.length > 0 && <section aria-label="Waiting for an answer">
        <h2>Waiting for an answer<span>{home.sent.length}</span></h2>
        <ul>{home.sent.map(p => <li key={p.username}><FriendRow person={p} line={`@${p.username}`}><button type="button" className={ui.textBtn} disabled={!!doing} onClick={() => void go('remove', p.username)} aria-label={`Take back your request to ${p.name}`}>Take back</button></FriendRow></li>)}</ul>
      </section>}
    </div>
  </>;
}

function Mate({ friend, at, writes, go }: { friend: Friend; at: number; writes: boolean; go: (a: Action, who: string) => Promise<boolean> }) {
  const [asking, setAsking] = useState<'remove' | 'block' | null>(null), [busy, setBusy] = useState(false), navigate = useNavigate(), { name, username } = friend;
  const yes = async () => { setBusy(true); await go(asking!, username); setBusy(false); setAsking(null); };
  return (
    <li>
      <FriendRow person={friend} school={friend.school} line={studyLine(friend, at)} on={!!friend.studying}>
        {writes && <button type="button" className={ui.icon} title="Message" aria-label={`Message ${name}`} onClick={() => navigate(`/messages?with=${username}`)}><MessageSquare size={16} aria-hidden="true" /></button>}
        <Menu label={`More for ${name}`} items={[{ name: 'Remove friend', icon: UserMinus, onPick: () => setAsking('remove') }, { name: 'Block', icon: Ban, danger: true, onPick: () => setAsking('block') }]} />
      </FriendRow>
      {asking && <Ask title={asking === 'remove' ? `Remove ${name}?` : `Block ${name}?`} yes={asking === 'remove' ? 'Remove friend' : 'Block'} danger busy={busy} onYes={() => void yes()} onClose={() => setAsking(null)}>
        <p>{asking === 'remove' ? `You won’t see each other’s studying anymore. ${name} (@${username}) isn’t told, and either of you can ask again.` : `${name} (@${username}) can’t find you, write to you or see you in rooms, and you won’t see them. They aren’t told. You can undo it in Settings, Social.`}</p>
      </Ask>}
    </li>
  );
}

/** Always here, above the list, so adding someone never moves anything. */
function Add({ home, me, first }: { home: Home; me: NonNullable<Home['me']>; first: boolean }) {
  const [q, setQ] = useState(''), [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null), { doing, error, run } = useDoing();
  const box = useRef<HTMLInputElement>(null), [sent, saySent] = useMoment();
  const send = (e: FormEvent) => {
    e.preventDefault();
    const who = q.trim().replace(/^@/, '').toLowerCase();
    if (!who) return;
    const already = home.friends.find(f => f.username === who);
    if (already) { setSaid({ ok: true, text: `You and ${already.name} are friends already.` }); return; }
    setSaid(null);
    void run('ask', async () => {
      const to = await askFriend(who);
      if (!to) { setSaid({ ok: false, text: `Nobody goes by “${who}”. Check the spelling, or send them your invite link.` }); shake(box.current?.parentElement); return; }
      setSaid({ ok: true, text: to.friends ? `You and ${to.name} are friends now.` : `Request sent to ${to.name}.` }); setQ(''); if (!to.friends) saySent();
    });
  };
  return (
    <form className={styles.add} onSubmit={send} aria-label="Add a friend">
      <span className={styles.field}><UserPlus size={17} aria-hidden="true" /><input ref={box} autoFocus={first} value={q} onChange={e => { setQ(e.target.value); setSaid(null); }} aria-label="Their username" placeholder="Add a friend by username" maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="send" /></span>
      <button className={ui.primary} disabled={!!doing || !q.trim()}><Doing busy={!!doing} working="Sending…" done={sent} worked="Sent">Send request</Doing></button>
      <p role="status" data-ok={said?.ok || undefined} data-wrong={(said && !said.ok) || !!error || undefined}>{error || (said ? <>{said.ok && <Check size={15} aria-hidden="true" />}{said.text}</> : <span>Friends can add you as <b>@{me.username}</b>.</span>)}</p>
    </form>
  );
}

/** Your own link, and contacts where the browser has them. */
function Invite({ onClose }: { onClose: () => void }) {
  const [invite, setInvite] = useState<ReferralStatus | null | 'failed'>(lastReferralStatus);
  useEffect(() => { loadReferralStatus().then(setInvite).catch(() => setInvite(was => was ?? 'failed')); }, []);
  return (
    <Ask title="Invite with your link" onClose={onClose}>
      <div className={styles.way}>
        {!invite ? <p role="status" className={styles.note}>Loading your link…</p>
          : invite === 'failed' ? <p role="alert" className={styles.note}>Couldn’t load your invite link. Refresh the page to try again.</p>
          : <><ByLink invite={invite} />{canPickContacts() && <ByContacts link={inviteLink(invite.code)} />}</>}
      </div>
    </Ask>
  );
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
    <p>{invite.waitUntil ? 'You earned a free week with it.' : `${left} more ${left === 1 ? 'sign-up' : 'sign-ups'} within 2 months ${left === 1 ? 'earns' : 'earn'} you a free week.`}</p>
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
