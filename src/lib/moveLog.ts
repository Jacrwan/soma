/**
 * What changed (2026-11-30): one record of every block Soma moved, and why,
 * and of every move it wanted to make but didn't because it would break a
 * rule ("needs you"). Before this, each mover showed its own note that a
 * reload or the next run wiped, and some moves showed nothing at all.
 *
 * Saved to `block_moves` (block_moves_migration.sql) and kept in this
 * browser too, so the list works before the migration runs and offline.
 */
import { supabase } from './supabase';
import { alreadyLogged, blockKey } from './moveNeeds';
import { noteMissing, tableMissing } from './missingTable';

export type MoveTrigger = 'scheduler' | 'calendar' | 'reclaim' | 'overrun' | 'catch-up' | 'hours' | 'chat' | 'drag' | 'connector';
export type MoveEntry = {
  id: string;
  at: string;
  title: string;
  sessionId?: string;
  todoId?: string;
  from?: { start: string; end: string } | null;
  to?: { start: string; end: string } | null;
  trigger: MoveTrigger;
  /** Plain words: why it moved, or why it couldn't. */
  reason: string;
  status: 'moved' | 'needs-you' | 'undone';
};
export const MOVES_CHANGED = 'soma_moves_changed';
const KEEP_DAYS = 14, KEEP_MAX = 200;
const key = (userId: string) => `soma_move_log:${userId}`;
const isUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function readLocal(userId: string): MoveEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(key(userId)) ?? '[]') as MoveEntry[];
    const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
    return Array.isArray(list) ? list.filter(e => e && typeof e.id === 'string' && +new Date(e.at) >= cutoff) : [];
  } catch { return []; }
}
function writeLocal(userId: string, list: MoveEntry[]) {
  try { localStorage.setItem(key(userId), JSON.stringify(list.slice(0, KEEP_MAX))); } catch { /* the account copy still has it */ }
}

const rowOf = (userId: string, e: MoveEntry) => ({
  id: e.id, user_id: userId, title: e.title.slice(0, 200),
  session_id: isUuid(e.sessionId) ? e.sessionId : null, todo_id: isUuid(e.todoId) ? e.todoId : null,
  from_start: e.from?.start ?? null, from_end: e.from?.end ?? null, to_start: e.to?.start ?? null, to_end: e.to?.end ?? null,
  trigger: e.trigger, reason: e.reason.slice(0, 300), status: e.status, created_at: e.at,
});
const entryOf = (r: Record<string, unknown>): MoveEntry => ({
  id: String(r.id), at: String(r.created_at), title: String(r.title ?? ''),
  ...(r.session_id ? { sessionId: String(r.session_id) } : {}), ...(r.todo_id ? { todoId: String(r.todo_id) } : {}),
  from: r.from_start && r.from_end ? { start: String(r.from_start), end: String(r.from_end) } : null,
  to: r.to_start && r.to_end ? { start: String(r.to_start), end: String(r.to_end) } : null,
  trigger: r.trigger as MoveTrigger, reason: String(r.reason ?? ''), status: r.status as MoveEntry['status'],
});

/** Record moves (and moves held back). Never throws: logging must not stop a move. */
export async function logMoves(userId: string, entries: Omit<MoveEntry, 'id' | 'at'>[]) {
  // A block stuck where it was is one entry, not one per run (2026-12-02).
  const local = readLocal(userId);
  entries = entries.filter((e, i) => e.status !== 'needs-you' || (!alreadyLogged(local, e) && entries.findIndex(x => x.status === 'needs-you' && blockKey(x) === blockKey(e)) === i));
  if (!entries.length) return;
  const at = new Date().toISOString();
  const full = entries.map(e => ({ ...e, id: crypto.randomUUID(), at }));
  writeLocal(userId, [...full.reverse(), ...readLocal(userId)]);
  window.dispatchEvent(new Event(MOVES_CHANGED));
  if (tableMissing('block_moves')) return;
  try {
    const { error } = await supabase.from('block_moves').insert(full.map(e => rowOf(userId, e)));
    if (error && noteMissing('block_moves', error)) console.warn('What changed is kept in this browser only until block_moves_migration.sql runs:', error.message);
    else if (error) console.warn('What changed could not be saved to your account:', error.message);
  } catch { /* kept in this browser */ }
}

/** The last two weeks, newest first: the account's copy when it can be read, else this browser's. */
export async function listMoves(userId: string): Promise<MoveEntry[]> {
  const local = readLocal(userId);
  if (tableMissing('block_moves')) return local;
  try {
    const since = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    const { data, error } = await supabase.from('block_moves').select('*').eq('user_id', userId).gte('created_at', since).order('created_at', { ascending: false }).limit(KEEP_MAX);
    if (error) { if (noteMissing('block_moves', error)) console.warn('What changed is kept in this browser only until block_moves_migration.sql runs:', error.message); return local; }
    if (!Array.isArray(data)) return local;
    const remote = data.map(r => entryOf(r as Record<string, unknown>));
    // Anything this browser logged that didn't reach the account yet.
    const ids = new Set(remote.map(e => e.id));
    return [...remote, ...local.filter(e => !ids.has(e.id))].sort((a, b) => b.at.localeCompare(a.at));
  } catch { return local; }
}

export async function setMoveStatus(userId: string, id: string, status: MoveEntry['status']) {
  writeLocal(userId, readLocal(userId).map(e => e.id === id ? { ...e, status } : e));
  if (!tableMissing('block_moves')) {
    try {
      const { error } = await supabase.from('block_moves').update({ status }).eq('id', id).eq('user_id', userId);
      noteMissing('block_moves', error);
    } catch { /* this browser has it */ }
  }
  // After the account's copy has it: lists read that first, and showed the old status.
  window.dispatchEvent(new Event(MOVES_CHANGED));
}

/** "Mon 4:00 PM" for a moment. */
export const whenLabel = (iso: string, clock: (hhmm: string) => string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${clock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)}`;
};

/**
 * Put a moved block back where it was, and keep it there: the student chose
 * that time now, so it is pinned. Refused, with why, when that time has
 * passed or another block of theirs sits there now.
 */
export async function undoMove(userId: string, e: MoveEntry): Promise<void> {
  if (!e.sessionId || !e.from || !e.to) throw new Error('This move can’t be undone from here. Move the block yourself in Edit plan.');
  const start = new Date(e.from.start), end = new Date(e.from.end);
  if (+end <= Date.now()) throw new Error('Its old time has already passed.');
  const { data, error } = await supabase.from('todo_sessions').select('id,start_time,end_time').eq('user_id', userId).lt('start_time', end.toISOString()).gt('end_time', start.toISOString());
  if (error) throw new Error(error.message);
  const other = (data ?? []).find(r => String((r as { id: string }).id) !== e.sessionId);
  if (other) throw new Error('Another block is in its old time now. Move one of them yourself in Edit plan.');
  const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const row = { date: local(start), start_time: start.toISOString(), end_time: end.toISOString() };
  let { error: saveError } = await supabase.from('todo_sessions').update({ ...row, pinned: true }).eq('id', e.sessionId).eq('user_id', userId);
  // Before task_scheduler_migration.sql there's no pinned column: the time still goes back.
  if (saveError && /pinned/.test(saveError.message)) ({ error: saveError } = await supabase.from('todo_sessions').update(row).eq('id', e.sessionId).eq('user_id', userId));
  if (saveError) throw new Error(saveError.message);
  if (e.todoId) {
    const { pinBlock, pinKey } = await import('./pinnedBlocks');
    pinBlock(userId, pinKey(e.todoId, row.date, `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`));
  }
  await setMoveStatus(userId, e.id, 'undone');
  window.dispatchEvent(new Event('soma_todos_changed'));
}
