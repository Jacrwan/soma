import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDown, Ban, Flag, SendHorizontal, Trash2 } from 'lucide-react';
import { act } from '../../lib/friends';
import { MESSAGE_MAX, REASONS, linked, reportMessage, type Message, type Place, type Reason, type Talk as Said } from '../../lib/messages';
import { useDoing } from '../Friends/FriendsPage';
import face from '../Friends/Friends.module.css';
import Menu, { Ask, type Item } from '../shared/Menu';
import ui from '../shared/ui.module.css';
import Waiting from '../shared/Waiting';
import styles from './Messages.module.css';

const day = (d: Date) => {
  const back = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  return back <= 0 ? 'Today' : back === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(back > 300 && { year: 'numeric' }) });
};
export const clock = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const Words = ({ text }: { text: string }) => <>{linked(text).map((p, i) => p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a> : <Fragment key={i}>{p.text}</Fragment>)}</>;

/** A conversation and the box to write in: with a friend, or with everyone in a room. */
export default function Talk({ talk, place, label, empty, me, cannot, onBlocked }: { talk: Said; place: Place; label: string; empty: string; /** Your own name, for your letter. In a room each message has it. */ me?: string; cannot?: string; onBlocked?: () => void }) {
  const list = useRef<HTMLDivElement>(null), end = useRef(true), [behind, setBehind] = useState(false);
  const [loading, setLoading] = useState(false);
  const { messages, unsent } = talk, last = messages[messages.length - 1]?.id, first = messages[0]?.id;

  // Stays at the newest message, unless they scrolled up to read. Then older ones coming in above don't move the page.
  const was = useRef({ first: 0, height: 0 });
  useLayoutEffect(() => {
    const el = list.current; if (!el) return;
    if (was.current.first && first && first < was.current.first) el.scrollTop += el.scrollHeight - was.current.height;
    else if (end.current) el.scrollTop = el.scrollHeight;
    else if (last) setBehind(true);
    was.current = { first: first ?? 0, height: el.scrollHeight };
  }, [first, last, unsent.length]);
  const scrolled = () => { const el = list.current!; end.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; if (end.current) setBehind(false); };
  const down = () => { end.current = true; setBehind(false); list.current!.scrollTop = list.current!.scrollHeight; };
  const older = async () => { setLoading(true); try { await talk.older(); } catch { /* the button stays */ } setLoading(false); };

  return (
    <div className={styles.talk}>
      <div className={styles.list} ref={list} onScroll={scrolled} role="log" aria-label={label} tabIndex={0}>
        {talk.more && <button type="button" className={ui.textBtn} disabled={loading} onClick={() => void older()}>{loading ? 'Loading…' : 'Show earlier messages'}</button>}
        {talk.state === 'loading' ? <div className={styles.empty}><Waiting label="Loading the messages…" rows={3} /></div>
          : talk.state === 'failed' ? <p role="alert" className={styles.empty}>Couldn’t load the messages. <button type="button" className={ui.textBtn} onClick={talk.look}>Try again</button></p>
          : !messages.length && !unsent.length && <p className={styles.empty}>{empty}</p>}
        {messages.map((m, i) => {
          const at = new Date(m.at), prev = messages[i - 1], before = prev && new Date(prev.at), fresh = !before || day(before) !== day(at);
          const starts = fresh || prev.mine !== m.mine || prev.username !== m.username || +at - +before > 5 * 60_000;
          return <Fragment key={m.id}>
            {fresh && (place === 'direct' || i > 0) && <p className={styles.day}><span>{day(at)}</span></p>}
            <One m={m} name={m.mine ? 'You' : m.name ?? talk.person?.name ?? ''} letter={m.mine ? m.name ?? me ?? 'You' : m.name ?? talk.person?.name ?? ''} who={m.username ?? talk.person?.username ?? ''} at={at} starts={starts} place={place} unsay={() => talk.unsay(m.id)} onBlocked={onBlocked} />
          </Fragment>;
        })}
        {unsent.map(u => (
          <div key={u.key} className={styles.unsent}>
            <p>{u.text}</p>
            {u.why ? <small role="alert">Not sent. {u.why} <button type="button" className={ui.textBtn} onClick={() => talk.retry(u.key)}>Try again</button><button type="button" className={ui.textBtn} onClick={() => talk.drop(u.key)}>Delete</button></small> : <small>Sending…</small>}
          </div>
        ))}
      </div>
      {behind && <button type="button" className={`${ui.btn} ${styles.down}`} onClick={down}><ArrowDown size={15} aria-hidden="true" />New messages</button>}
      {talk.can ? <Write label={label} off={talk.state === 'loading'} say={t => { end.current = true; talk.say(t); }} /> : <p className={styles.cannot}>{cannot}</p>}
    </div>
  );
}

function One({ m, name, letter, who, at, starts, place, unsay, onBlocked }: { m: Message; name: string; letter: string; who: string; at: Date; starts: boolean; place: Place; unsay: () => Promise<void>; onBlocked?: () => void }) {
  const [open, setOpen] = useState<'delete' | 'report' | 'reported' | 'block' | null>(null), { doing, error, run, setError } = useDoing(), busy = !!doing;
  const close = () => { setOpen(null); setError(''); }, ask = (what: typeof open) => () => { setError(''); setOpen(what); };
  const items: Item[] = m.mine ? [{ name: 'Delete', icon: Trash2, danger: true, onPick: ask('delete') }] : [{ name: 'Report message', icon: Flag, onPick: ask('report') }, { name: `Block ${name}`, icon: Ban, danger: true, onPick: ask('block') }];
  return (
    <div className={styles.one} data-starts={starts || undefined}>
      {starts && <span className={face.face} aria-hidden="true">{[...letter][0]?.toUpperCase()}</span>}
      <div className={styles.said}>
        {starts ? <p className={styles.by}><b>{name}</b><time dateTime={m.at}>{clock(at)}</time></p> : <span className={styles.hidden}>{name}, {clock(at)}</span>}
        <p className={styles.text} dir="auto"><Words text={m.text} /></p>
      </div>
      <Menu className={styles.dots} label={m.mine ? `Delete “${m.text.slice(0, 40)}”` : `Report or block ${name}`} items={items} />
      {open === 'delete' && <Ask title="Delete this message?" yes="Delete for everyone" danger busy={busy} error={error} onClose={close} onYes={() => void run('delete', unsay)}><p>It goes away for everyone who could read it.</p></Ask>}
      {open === 'report' && <Ask title="Report this message?" error={error} onClose={close}>
        <p id={`why-${m.id}`}>Soma gets a copy of it. {name} isn’t told. Pick a reason to send it.</p>
        <div role="group" aria-labelledby={`why-${m.id}`}>{(Object.keys(REASONS) as Reason[]).map(r => <button key={r} type="button" className={ui.btn} disabled={busy} onClick={() => void run('report', async () => { await reportMessage(place, m.id, r); setOpen('reported'); })}>{REASONS[r]}</button>)}</div>
      </Ask>}
      {open === 'reported' && <Ask title="Thanks for telling us" onClose={close}><p role="status">Reported. We read every report. {name} isn’t told.</p><div role="group" aria-label="What else you can do"><button type="button" className={ui.btn} onClick={ask('block')}>Block {name}</button></div></Ask>}
      {open === 'block' && <Ask title={`Block ${name}?`} yes="Block" danger busy={busy} error={error} onClose={close} onYes={() => void run('block', async () => { await act('block', who); close(); onBlocked?.(); })}><p>Neither of you can find, see or write to the other. {name} isn’t told. You can undo it in Settings, Social.</p></Ask>}
    </div>
  );
}

function Write({ label, off, say }: { label: string; off: boolean; say: (text: string) => void }) {
  const [text, setText] = useState(''), box = useRef<HTMLTextAreaElement>(null), left = MESSAGE_MAX - text.length;
  useEffect(() => { const el = box.current!; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; }, [text]);
  const go = (e?: FormEvent) => { e?.preventDefault(); if (!text.trim() || off) return; say(text); setText(''); box.current?.focus(); };
  // Enter sends. While choosing a character in Korean, Chinese or Japanese it only picks it.
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } };
  return (
    <form className={styles.write} data-chat onSubmit={go}>
      <textarea ref={box} rows={1} value={text} maxLength={MESSAGE_MAX} onChange={e => setText(e.target.value)} onKeyDown={key} aria-label={`Write: ${label}`} placeholder="Write a message" enterKeyHint="send" />
      {left < 100 && <small aria-live="polite">{left}</small>}
      <button className={`${ui.primary} ${styles.send}`} disabled={!text.trim() || off} aria-label="Send"><SendHorizontal size={16} aria-hidden="true" /></button>
    </form>
  );
}
