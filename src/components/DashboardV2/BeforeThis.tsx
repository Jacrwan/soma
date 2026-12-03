import { useState } from 'react';
import type { Before } from '../../lib/carryOver';
import styles from './DashboardV2.module.css';

/**
 * In the Focus card, once the student has moved on to something else
 * (2026-12-02): is what they were on before done? A line, never a pop-up, so
 * it can't interrupt checking a block off, and it names the block so it isn't
 * taken for the one running. Ignored, nothing is lost: what's left is planned.
 */
export default function BeforeThis({ before, onDone, onMore }: { before: Before; onDone: () => Promise<void>; /** Minutes when they said how much; nothing when the rest is already known. */ onMore: (minutes?: number) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save that.'); setBusy(false); } };
  const over = before.did >= before.planned;
  return (
    <div className={styles.beforeThis} role="group" aria-label={`Before this: ${before.todo.text}`}>
      <p>Did you finish <strong>{before.todo.text}</strong>? <span>{before.did} of {before.planned} min</span></p>
      {asking
        ? <div><span>How much more?</span>{[15, 30, 60].map(m => <button key={m} type="button" disabled={busy} onClick={() => void run(() => onMore(m))}>{m} min</button>)}</div>
        : <div><button type="button" disabled={busy} onClick={() => void run(onDone)}>It’s done</button><button type="button" disabled={busy} onClick={() => over ? setAsking(true) : void run(() => onMore())}>More to do</button></div>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
