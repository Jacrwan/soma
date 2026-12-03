import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildBrief, briefIsEmpty, planMyDayPrompt, type Brief } from '../../lib/brief';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { listMoves, MOVES_CHANGED, type MoveEntry } from '../../lib/moveLog';
import { reasonParts } from '../../lib/moveReasons';
import { stillNeeds } from '../../lib/moveNeeds';
import { canUndo, changeSentences, changesToday, dueSentence, stuckReason, summaryLine, whenWords, type PreviewDue } from '../../lib/planPreview';
import { storage } from '../../lib/storage';
import { formatClock } from '../../lib/timeFormat';
import styles from './DashboardV2.module.css';

const SHOW_DAYS = 2, SHOW_MAX = 8;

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

type Props = {
  full: boolean; /** Due today and finished. */ done: number; due: PreviewDue[]; tomorrow: PreviewDue[]; moves: MoveEntry[]; needs: MoveEntry[];
  /** Names of work that doesn't fit before it's due. */
  atRisk: string[]; next?: { title: string; time: string };
  open: boolean; onOpen: (open: boolean) => void;
  onUndo: (e: MoveEntry) => Promise<void>; onKeep: (e: MoveEntry) => void; onTasks: () => void;
};

/**
 * The preview in today's plan (2026-12-02): sentences on the day's first look,
 * one line after. "See why" opens every change in place, with its reasons and
 * Undo. Never a card of its own, and it doesn't collapse while in use.
 */
export default function PlanPreview({ full, done, due, tomorrow, moves, needs, atRisk, next, open, onOpen, onUndo, onKeep, onTasks }: Props) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const now = new Date();
  const changes = changesToday(moves, now);
  const list = [...moves].sort((a, b) => b.at.localeCompare(a.at));
  const why = list.length > 0 || needs.length > 0
    ? <button type="button" className={styles.previewWhy} aria-expanded={open} onClick={() => onOpen(!open)}>{open ? 'Hide' : changes.length || needs.length ? 'See why' : 'Recent changes'}</button> : null;
  const undo = async (e: MoveEntry) => {
    setBusy(e.id); setError('');
    try { await onUndo(e); }
    catch (err) { setError(`${e.title}: ${err instanceof Error ? err.message : 'Could not undo.'}`); }
    finally { setBusy(''); }
  };
  const when = (iso: string) => whenWords(iso, now, formatClock);
  const facts = (e: MoveEntry) => { const { left, landed } = reasonParts(e.reason); return `${left}.${landed ? ` ${landed}.` : ''}`; };
  return (
    <div className={styles.preview2} role="region" aria-label="Today at a glance">
      {full ? <>
        <p>{dueSentence(due, tomorrow, now, formatClock, done)}{!due.length && next ? ` ${next.title} is at ${formatClock(next.time)}.` : ''}</p>
        {changes.length > 0 && <p className={styles.previewSoft}>{changeSentences(changes, now, formatClock).join(' ')} {why}</p>}
      </> : <p className={styles.previewSoft}>{summaryLine(due.length, changes.filter(e => e.from).length, done)} {why}</p>}
      {atRisk.length > 0 && <p className={styles.previewRisk}>{atRisk.length === 1 ? `${atRisk[0]} doesn’t fit before it’s due.` : `These don’t fit before they’re due: ${atRisk.join(', ')}.`} <button type="button" className={styles.previewWhy} onClick={onTasks}>See tasks</button></p>}
      {full && changes.length === 0 && why && <p className={styles.previewSoft}>{why}</p>}
      {open && why && <div className={styles.previewList} role="region" aria-label="What changed">
        {error && <p role="alert" className={styles.previewRisk}>{error}</p>}
        <ul>
          {needs.map(e => <li key={e.id}>
            <span><strong>{e.title}</strong>{e.from ? ` · ${when(e.from.start)}` : ''}<small>{stuckReason(e.reason)}</small></span>
            <button type="button" onClick={() => onKeep(e)}>Keep it</button>
          </li>)}
          {(all ? list : list.slice(0, SHOW_MAX)).map(e => <li key={e.id}>
            <span>{e.title}: {e.from ? when(e.from.start) : 'added'} <span aria-hidden="true">→</span><span className={styles.srOnly}> to</span> {e.to ? when(e.to.start) : 'off the calendar'}<small>{facts(e)}</small></span>
            {e.status === 'undone' ? <em>Undone</em> : canUndo(e, now) && <button type="button" aria-label={`Undo: ${e.title}`} disabled={!!busy} onClick={() => void undo(e)}>{busy === e.id ? 'Undoing…' : 'Undo'}</button>}
          </li>)}
        </ul>
        {!all && list.length > SHOW_MAX && <button type="button" className={styles.previewWhy} onClick={() => setAll(true)}>Show all {list.length}</button>}
      </div>}
    </div>
  );
}

/** "Plan my day" in the plan's tools: takes what's due and what slipped to the AI page. No AI until pressed. */
export function PlanMyDay({ worked }: { worked?: Set<string> }) {
  const navigate = useNavigate();
  const [brief, setBrief] = useState<Brief>(() => buildBrief(new Date(), worked));
  useEffect(() => {
    // Tasks and synced work load after the dashboard.
    const refresh = () => setBrief(buildBrief(new Date(), worked));
    refresh();
    const events = ['soma_todos_changed', 'soma_subjects_changed', CANVAS_CHANGED];
    events.forEach(e => window.addEventListener(e, refresh));
    const t = setTimeout(refresh, 1500);
    return () => { clearTimeout(t); events.forEach(e => window.removeEventListener(e, refresh)); };
  }, [worked]);
  return briefIsEmpty(brief) ? null : <button type="button" onClick={() => navigate('/ai', { state: { ask: planMyDayPrompt(brief) } })}>Plan my day</button>;
}

/** The note and the decision under a block. */
export function BlockAsk({ reason, shorten, onShorten, onChange, onKeep }: { reason: string; shorten?: number; onShorten?: () => void; onChange: () => void; onKeep: () => void }): ReactNode {
  return <div className={styles.blockAsk}><p>{reason}</p><span>
    {shorten && onShorten ? <button type="button" onClick={onShorten}>Shorten to {shorten} min</button> : <button type="button" onClick={onChange}>Change time</button>}
    <button type="button" onClick={onKeep}>Keep</button>
  </span></div>;
}
