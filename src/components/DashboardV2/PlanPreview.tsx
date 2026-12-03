import { useCallback, useEffect, useState } from 'react';
import { listMoves, MOVES_CHANGED, type MoveEntry } from '../../lib/moveLog';
import { stillNeeds } from '../../lib/moveNeeds';
import { changeSentences, changesToday } from '../../lib/planPreview';
import { storage } from '../../lib/storage';
import { formatClock } from '../../lib/timeFormat';
import styles from './DashboardV2.module.css';

const SHOW_DAYS = 2;

/** The move log, followed live: what changed in the last two days, and what's stuck. */
export function useMoves(userId: string) {
  const [moves, setMoves] = useState<MoveEntry[]>([]);
  const load = useCallback(() => {
    void listMoves(userId).then(list => setMoves(list.filter(e => +new Date(e.at) >= Date.now() - SHOW_DAYS * 86_400_000)));
  }, [userId]);
  useEffect(() => {
    load();
    const events = [MOVES_CHANGED, 'soma_todos_changed'];
    events.forEach(e => window.addEventListener(e, load));
    return () => events.forEach(e => window.removeEventListener(e, load));
  }, [load]);
  const todos = storage.getTodos();
  return {
    moves: moves.filter(e => e.status === 'moved' || (e.status === 'undone' && e.to != null)),
    needs: stillNeeds(moves, new Date(), todos.length ? new Set(todos.filter(t => t.status !== 'done').map(t => t.id)) : undefined),
  };
}

/**
 * What moved today and why, as sentences at the top of the plan (2026-12-02).
 * Since 2026-12-03 it's only read: the reason is on each moved block too, and
 * opening the block puts it back. Every change is listed on Tasks.
 */
export default function PlanPreview({ moves, atRisk, onTasks }: {
  moves: MoveEntry[];
  /** Names of work that doesn't fit before it's due. */
  atRisk: string[];
  onTasks: () => void;
}) {
  const now = new Date();
  const changes = changesToday(moves, now);
  if (!changes.length && !atRisk.length) return null;
  return (
    <div className={styles.preview2} role="region" aria-label="What moved today">
      {changes.length > 0 && <p className={styles.previewSoft}>{changeSentences(changes, now, formatClock).join(' ')}</p>}
      {atRisk.length > 0 && <p className={styles.previewRisk}>{atRisk.length === 1 ? `${atRisk[0]} doesn’t fit before it’s due.` : `These don’t fit before they’re due: ${atRisk.join(', ')}.`} <button type="button" className={styles.previewWhy} onClick={onTasks}>See tasks</button></p>}
    </div>
  );
}
