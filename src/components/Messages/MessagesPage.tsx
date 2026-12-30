import { ArrowLeft, UserPlus } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { studyLine, useFriends, type Friend } from '../../lib/friends';
import { loadChats, useChats, useTalk, type Chat } from '../../lib/messages';
import { schoolName } from '../../lib/schoolTeam';
import face from '../Friends/Friends.module.css';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import Talk, { clock } from './Talk';
import styles from './Messages.module.css';

const ABOUT = 'Write to your friends, at any school.';
const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? clock(d) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** Messages (2026-12-29): one friend at a time. ?with= says who. */
export default function MessagesPage({ userId }: { userId: string }) {
  const state = useChats(userId, true), circle = useFriends(userId, true), navigate = useNavigate(), [params, setParams] = useSearchParams(), who = params.get('with');
  const go = (username: string | null) => setParams(username ? { with: username } : {});
  if (typeof state !== 'object' || typeof circle !== 'object') {
    const failed = state === 'failed' || circle === 'failed', closed = state === 'closed' || circle === 'closed';
    if (!failed && !closed) return <div className={`${frame.frame} ${frame.fill} ${styles.page}`}><PageHeader title="Messages" description={ABOUT} /><div className={`${frame.panel} ${styles.cols}`}><nav className={styles.first}><Waiting label="Loading your messages…" /></nav></div></div>;
    return <div className={frame.frame}><PageHeader title="Messages" description={ABOUT} /><p role={failed ? 'alert' : 'status'} className={face.note}>{failed ? <>Couldn’t load your messages. <button type="button" className={ui.textBtn} onClick={() => void loadChats()}>Try again</button></> : 'Messages aren’t open yet. Come back soon.'}</p></div>;
  }
  const { chats, named } = state.home, { friends } = circle.home, others = friends.filter(f => !chats.some(c => c.username === f.username));
  if (!named || (!chats.length && !friends.length)) return (
    <div className={frame.frame}>
      <PageHeader title="Messages" description={ABOUT} />
      <section className={face.setup}>
        <h2>{named ? 'Add a friend to write to' : 'Pick a username first'}</h2>
        <p>{named ? 'You can write to anyone who’s your friend on Soma, at any school.' : 'It’s how friends add you. Nobody sees your email.'}</p>
        <div className={face.buttons}><button type="button" className={ui.primary} onClick={() => navigate(named ? '/friends?add' : '/friends')}><UserPlus size={15} aria-hidden="true" />{named ? 'Add friends' : 'Go to Friends'}</button></div>
      </section>
    </div>
  );
  return (
    <div className={`${frame.frame} ${frame.fill} ${styles.page}`} data-talking={who ? '' : undefined}>
      <PageHeader title="Messages" description={ABOUT} />
      <div className={`${frame.panel} ${styles.cols}`}>
        <nav aria-label="Conversations">
          {chats.length > 0 && <ul>{chats.map(c => <li key={c.username}><Pick chat={c} on={friends.some(f => f.username === c.username && f.studying)} open={c.username === who} onPick={() => go(c.username)} /></li>)}</ul>}
          {others.length > 0 && <><h2>Your friends</h2><ul>{others.map(f => (
            <li key={f.username}><button type="button" className={styles.pick} aria-current={f.username === who || undefined} onClick={() => go(f.username)}>
              <span className={face.face} data-on={!!f.studying || undefined} aria-hidden="true">{[...f.name][0]?.toUpperCase()}</span>
              <span className={face.who}><b>{f.name}</b><small>@{f.username}</small></span>
            </button></li>))}</ul></>}
        </nav>
        {who ? <One key={who} who={who} friend={friends.find(f => f.username === who)} at={circle.at} me={circle.home.me?.name} back={() => go(null)} /> : <p className={styles.none}>Pick a friend to write to.</p>}
      </div>
    </div>
  );
}

function Pick({ chat, on, open, onPick }: { chat: Chat; on: boolean; open: boolean; onPick: () => void }) {
  const unread = open ? 0 : chat.unread;
  return (
    <button type="button" className={styles.pick} aria-current={open || undefined} data-unread={unread || undefined} onClick={onPick}>
      <span className={face.face} data-on={on || undefined} aria-hidden="true">{[...chat.name][0]?.toUpperCase()}</span>
      <span className={face.who}><b>{chat.name}</b><small>{chat.last.text ? <>{chat.last.mine && 'You: '}{chat.last.text}</> : '\u00a0'}</small></span>
      <span className={styles.when}><time dateTime={chat.last.at}>{when(chat.last.at)}</time>{unread > 0 && <b aria-label={`${unread} new`}>{unread >= 99 ? '99+' : unread}</b>}</span>
    </button>
  );
}

function One({ who, friend, at, me, back }: { who: string; friend?: Friend; at: number; me?: string; back: () => void }) {
  const talk = useTalk(who), name = talk.person?.name ?? friend?.name ?? `@${who}`, school = talk.person?.school ?? friend?.school;
  if (talk.state === 'gone' || talk.state === 'closed') return <div className={styles.none}><p>There’s no conversation with @{who}. You can write to anyone who’s your friend.</p><button type="button" className={ui.btn} onClick={back}>Back to your messages</button></div>;
  return (
    <section className={styles.with} aria-label={name}>
      <header>
        <button type="button" className={`${ui.icon} ${styles.back}`} onClick={back} aria-label="Back to your messages"><ArrowLeft size={18} aria-hidden="true" /></button>
        <span className={face.face} data-on={!!friend?.studying || undefined} aria-hidden="true">{[...name][0]?.toUpperCase()}</span>
        <span className={face.who}><b>{name}</b><small>{[`@${who}`, school && schoolName(school), friend?.studying && studyLine(friend, at)].filter(Boolean).join(', ')}</small></span>
      </header>
      <Talk talk={talk} me={me} place="direct" label={`Messages with ${name}`} empty={`Say hi to ${name}. It stays between you two, unless one of you reports a message.`}
        cannot={`You and ${name} aren’t friends right now, so you can’t write to each other.`} onBlocked={() => { void loadChats(); back(); }} />
    </section>
  );
}
