import { useState } from 'react';
import type { Before } from '../../lib/carryOver';
import { parseLength } from '../../lib/taskDetails';
import styles from './DashboardV2.module.css';

/**
 * In the Focus card, once the student has moved on to something else
 * (2026-12-02): is what they were on before done? A line, never a pop-up, so
 * it can't interrupt checking a block off, and it names the block so it isn't
 * taken for the one running. Ignored, nothing is lost: what's left is planned.
 *
 * 2026-12-10: a block for one step (or one sitting of several) is asked about
 * as that step, not the whole task: "It's done" checks off that part, and the
 * task is done once every part is. How much more can be typed, not only picked.
 */
export default function BeforeThis({ before, onDone, onMore }: { before: Before; onDone: () => Promise<void>; /** Minutes when they said how much; nothing when the rest is already known. */ onMore: (minutes?: number) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save that.'); setBusy(false); } };
  const [other, setOther] = useState('');
  const over = before.did >= before.planned;
  const name = before.step ?? before.todo.text;
  const typed = () => {
    const m = parseLength(other);
    if (m === null) { setError('Type a length, like 45 or 1h 30m.'); return; }
    void run(() => onMore(Math.min(480, m)));
  };
  return (
    <div className={styles.beforeThis} role="group" aria-label={`Before this: ${name}`}>
      <p>Did you finish <strong>{name}</strong>{before.step ? <> of {before.todo.text}</> : before.part ? <> (part {before.part.n} of {before.part.of})</> : null}? <span>{before.did} of {before.planned} min</span></p>
      {asking
        ? <div><span>How much more?</span>{[15, 30, 60].map(m => <button key={m} type="button" disabled={busy} onClick={() => void run(() => onMore(m))}>{m} min</button>)}
          <form className={styles.beforeOther} onSubmit={e => { e.preventDefault(); typed(); }}>
            <input type="text" inputMode="text" aria-label="Other length" placeholder="Other, e.g. 90" value={other} disabled={busy} onChange={e => setOther(e.target.value)} />
            <button type="submit" disabled={busy || !other.trim()}>Set</button>
          </form></div>
        : <div><button type="button" disabled={busy} onClick={() => void run(onDone)}>It’s done</button><button type="button" disabled={busy} onClick={() => over ? setAsking(true) : void run(() => onMore())}>More to do</button></div>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
