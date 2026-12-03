import { useCallback, useEffect, useState } from 'react';
import { formatClock } from '../../lib/timeFormat';
import { listMoves, MOVES_CHANGED, setMoveStatus, undoMove, whenLabel, type MoveEntry } from '../../lib/moveLog';
import { stillNeeds } from '../../lib/moveNeeds';
import { storage } from '../../lib/storage';
import styles from './DashboardV2.module.css';

const SHOW_DAYS = 2;
const WHO: Record<MoveEntry['trigger'], string> = {
  scheduler: 'Task scheduler', calendar: 'Calendar change', reclaim: 'Missed block', overrun: 'Ran late',
  'catch-up': 'Catch-Up', hours: 'Study hours', chat: 'Soma chat', drag: 'You', connector: 'Claude',
};

/**
 * What changed (2026-11-30): every block Soma moved in the last two days,
 * from where to where and why, with Undo; and blocks it couldn't move
 * without breaking a rule, on top, for the student to decide. Closed it's
 * one line, so it never crowds the plan.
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
  const todos = storage.getTodos();
  const needs = stillNeeds(moves, new Date(), todos.length ? new Set(todos.filter(t => t.status !== 'done').map(t => t.id)) : undefined);
  // A dismissed "needs you" never moved, so it isn't a move.
  const rest = moves.filter(e => e.status === 'moved' || (e.status === 'undone' && e.to != null));
  if (!needs.length && !rest.length) return null;
  const when = (iso?: string) => iso ? whenLabel(iso, formatClock) : '';
  const undo = async (e: MoveEntry) => {
    setBusy(e.id); setError('');
    try { await undoMove(userId, e); }
    catch (err) { setError(`${e.title}: ${err instanceof Error ? err.message : 'Could not undo.'}`); }
    finally { setBusy(''); }
  };
  const summary = [needs.length ? `${needs.length} ${needs.length === 1 ? 'block needs' : 'blocks need'} you` : '', rest.length ? `${rest.length} ${rest.length === 1 ? 'move' : 'moves'} in the last 2 days` : ''].filter(Boolean).join(' · ');
  return (
    <div className={styles.moveNote} role="region" aria-label="What changed">
      <div className={styles.moveNoteActions} style={{ marginTop: 0, justifyContent: 'space-between', alignItems: 'center' }}>
        <p className={styles.moveNoteHeading} style={{ margin: 0 }}>{summary}</p>
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open}>{open ? 'Hide' : 'See what changed'}</button>
      </div>
      {open && <>
        {error && <p role="alert" className={styles.moveNoteTimes}>{error}</p>}
        {needs.length > 0 && <ul style={{ marginTop: 10 }}>
          {needs.map(e => (
            <li key={e.id}>
              <span className={styles.moveNoteTitle}><strong>{e.title}</strong>{e.from ? ` · ${when(e.from.start)}` : ''}<br /><span className={styles.moveNoteTimes}>{e.reason}</span></span>
              <button type="button" onClick={() => void setMoveStatus(userId, e.id, 'undone')}>Got it</button>
            </li>
          ))}
        </ul>}
        {rest.length > 0 && <ul style={{ marginTop: 10 }}>
          {rest.map(e => (
            <li key={e.id}>
              <span className={styles.moveNoteTitle}>{e.title}<br /><span className={styles.moveNoteTimes}>{WHO[e.trigger]}: {e.reason}</span></span>
              <span className={styles.moveNoteTimes}>
                {e.from ? when(e.from.start) : 'new'} <span aria-hidden="true">→</span><span className={styles.srOnly}> to</span> {e.to ? when(e.to.start) : 'off the clock'}
                {' '}{e.status === 'undone'
                  ? <em>· undone</em>
                  : e.sessionId && e.from && +new Date(e.from.end) > Date.now() && <button type="button" disabled={!!busy} onClick={() => void undo(e)}>{busy === e.id ? 'Undoing…' : 'Undo'}</button>}
              </span>
            </li>
          ))}
        </ul>}
      </>}
    </div>
  );
}
