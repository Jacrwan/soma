import { useCallback, useEffect, useState } from 'react';
import { formatClock } from '../../lib/timeFormat';
import { listMoves, MOVES_CHANGED, undoMove, whenLabel, type MoveEntry } from '../../lib/moveLog';
import { reasonParts } from '../../lib/moveReasons';
import { ChevronRight } from 'lucide-react';
import styles from './WhatChanged.module.css';

const SHOW_DAYS = 2;
/**
 * Recent changes, at the end of Tasks: what Soma moved in the last two days,
 * why, and Undo. One line until opened. What needs a decision is a loose end
 * on the dashboard; it was repeated here as "1 block needs you" until 2026-12-03.
 */
export default function WhatChanged({ userId }: { userId: string }) {
  const [moves, setMoves] = useState<MoveEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    void listMoves(userId).then(list => setMoves(list.filter(e => +new Date(e.at) >= Date.now() - SHOW_DAYS * 86_400_000)));
  }, [userId]);
  useEffect(() => {
    load();
    // Checking a task off settles what it needed.
    const events = [MOVES_CHANGED, 'soma_todos_changed'];
    events.forEach(e => window.addEventListener(e, load));
    return () => events.forEach(e => window.removeEventListener(e, load));
  }, [load]);
  // A dismissed "needs you" never moved, so it isn't a move.
  const rest = moves.filter(e => e.status === 'moved' || (e.status === 'undone' && e.to != null));
  if (!rest.length) return null;
  // Why it left its old time, then why it landed on the new one.
  const why = (reason: string) => { const { left, landed } = reasonParts(reason); return <>{left}.{landed && <> {landed}.</>}</>; };
  const when = (iso?: string) => iso ? whenLabel(iso, formatClock) : '';
  const undo = async (e: MoveEntry) => {
    setBusy(e.id); setError('');
    try { await undoMove(userId, e); }
    catch (err) { setError(`${e.title}: ${err instanceof Error ? err.message : 'Could not undo.'}`); }
    finally { setBusy(''); }
  };
  return (
    <section className={styles.changes} aria-label="Recent changes">
      <button type="button" className={styles.toggle} onClick={() => setOpen(v => !v)} aria-expanded={open}><ChevronRight size={15} aria-hidden="true" />Recent changes ({rest.length})</button>
      {open && <>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <ul>
          {rest.map(e => (
            <li key={e.id}>
              <span className={styles.what}>{e.title}<small>{why(e.reason)}</small></span>
              <span className={styles.when}>{e.from ? when(e.from.start) : 'Added'} <span aria-hidden="true">→</span><span className={styles.srOnly}> to</span> {e.to ? when(e.to.start) : 'off the clock'}</span>
              <span className={styles.act}>{e.status === 'undone' ? <em>Undone</em>
                : e.sessionId && e.from && e.to && +new Date(e.from.end) > Date.now() && <button type="button" aria-label={`Undo: ${e.title}`} disabled={!!busy} onClick={() => void undo(e)}>{busy === e.id ? 'Undoing…' : 'Undo'}</button>}</span>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
