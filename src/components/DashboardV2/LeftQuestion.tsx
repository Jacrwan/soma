import { useState } from 'react';
import { LEFT_CHOICES } from '../../lib/replanning';
import styles from './DashboardV2.module.css';

const words = (m: number) => m >= 60 ? `${m / 60} h` : `${m} min`;

/**
 * In the Focus card, after Focus (Stage 4C): a task's estimate ran out and
 * it isn't done, so how much is left can't be worked out. Asked once per
 * task and revision (lib/replanning.ts remainingQuestion), never while Focus
 * runs on it, as a line like "Before this", never a pop-up. "Later" changes
 * nothing but stops the question until something changes.
 */
export default function LeftQuestion({ title, did, planned, onDone, onLeft, onLater }: {
  title: string; did: number; planned: number;
  onDone: () => Promise<void>; onLeft: (minutes: number) => Promise<void>; onLater: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save that.'); setBusy(false); } };
  return (
    <div className={styles.beforeThis} role="group" aria-label={`How much is left: ${title}`}>
      <p>How much is left on <strong>{title}</strong>? <span>{did} of {planned} min done</span></p>
      <div>
        <button type="button" disabled={busy} onClick={() => void run(onDone)}>It’s done</button>
        {LEFT_CHOICES.map(m => <button key={m} type="button" disabled={busy} aria-label={`About ${words(m)} left`} onClick={() => void run(() => onLeft(m))}>{words(m)}</button>)}
        <button type="button" disabled={busy} onClick={() => void run(onLater)}>Later</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
