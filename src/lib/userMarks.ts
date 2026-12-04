/**
 * Skips and pins on the account (2026-11-30). skippedEvents.ts and
 * pinnedBlocks.ts keep their quick, synchronous browser copies; this saves
 * each change to `user_marks` (block_moves_migration.sql) and reads the
 * account's back on load, so "I'm skipping CS lecture" or a time the student
 * set holds on every device. Before the migration runs, it quietly does
 * nothing and the browser copies work as before.
 */
import { supabase } from './supabase';
import { MARK_CHANGED, mergePinned } from './pinnedBlocks';
import { mergeSkipped } from './skippedEvents';
import { noteMissing, tableMissing } from './missingTable';

type Change = { userId: string; kind: 'skip' | 'pin'; add: string[]; remove: string[] };
const dateIn = (key: string) => /@(\d{4}-\d{2}-\d{2})/.exec(key)?.[1];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let listening = false;
export function watchMarks() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener(MARK_CHANGED, e => { void save((e as CustomEvent<Change>).detail); });
}

async function save(c: Change) {
  if (!c?.userId || tableMissing('user_marks')) return;
  try {
    const rows = c.add.filter(dateIn).map(key => ({ user_id: c.userId, kind: c.kind, key, on_date: dateIn(key)! }));
    if (rows.length && noteMissing('user_marks', (await supabase.from('user_marks').upsert(rows, { onConflict: 'user_id,kind,key' })).error)) return;
    if (c.remove.length) noteMissing('user_marks', (await supabase.from('user_marks').delete().eq('user_id', c.userId).eq('kind', c.kind).in('key', c.remove)).error);
  } catch { /* the browser copy still has it */ }
}

/** Read the account's skips and pins into this browser. */
export async function pullMarks(userId: string): Promise<void> {
  if (tableMissing('user_marks')) return;
  try {
    const { data, error } = await supabase.from('user_marks').select('kind,key').eq('user_id', userId).gte('on_date', today());
    if (error) { noteMissing('user_marks', error); return; }
    if (!Array.isArray(data)) return;
    const rows = data as { kind: string; key: string }[];
    mergeSkipped(userId, rows.filter(r => r.kind === 'skip').map(r => r.key));
    mergePinned(userId, rows.filter(r => r.kind === 'pin').map(r => r.key));
  } catch { /* the browser copies stand */ }
}
