/**
 * Sittings of one task trade times when its steps are reordered (2026-12-10:
 * saving Task details failed with the database's "duplicate key" error,
 * todo_sessions_todo_date_start_unique, because one sitting moved onto a time
 * another still held, before that one had moved). A write that lands on a
 * taken time waits until the sitting there has moved; sittings that only swap
 * with each other are set aside (`park`) and then put in place. Kept free of
 * runtime imports so tests load it on its own.
 */
export type SlotError = { message: string; code?: string } | null;
export type SlotWrite = { id?: string; write: () => PromiseLike<{ error: SlotError }>; done: () => void };

export const takenTime = (e: SlotError) => !!e && (e.code === '23505' || /duplicate key/.test(e.message));

/** Runs the writes; throws `stuck` when a time stays taken by something that isn't moving. */
export async function writeSlots(writes: SlotWrite[], park: (id: string) => PromiseLike<{ error: SlotError }>, fail: (e: SlotError) => void, stuck: string) {
  let wait: SlotWrite[] = [];
  const attempt = async (w: SlotWrite) => {
    const { error } = await w.write();
    if (takenTime(error)) { wait.push(w); return; }
    fail(error); w.done();
  };
  for (const w of writes) await attempt(w);
  for (let parked = false; wait.length;) {
    const batch = wait; wait = [];
    for (const w of batch) await attempt(w);
    if (wait.length < batch.length) continue;
    if (parked) throw new Error(stuck);
    parked = true;
    for (const w of wait) if (w.id) fail((await park(w.id)).error);
  }
}
