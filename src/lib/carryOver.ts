/**
 * Work started and not checked off isn't done (2026-12-02): when its block's
 * time is over and the timer is off it, what's left of that time is planned
 * again. Never guessed complete.
 *
 * The second block is another session of the same task (and step). Its id is
 * worked out from the first one's, so the two are linked with nothing extra
 * saved, and two tabs or devices can't make it twice. Checking off either one
 * finishes both; what's still ahead then comes off the plan. Kept free of
 * runtime imports so tests load it on its own.
 */

export type CarrySession = { id: string; todoId: string; startTime?: string; endTime?: string; doneAt?: string; stepId?: string };
export type CarryTodo = { id: string; text: string; subjectId?: string; status: string; steps?: { id: string; title?: string; done?: boolean }[] | null };
export type CarryLog = { subject_id: string; task_text: string; duration_seconds: number; date?: string; start_time?: string; end_time?: string };

/** Nothing shorter is worth a block of its own. */
const SHORTEST = 15;
/** Ran over and still not done: how much more isn't known, so this much. */
const RAN_OVER = 30;

/** The id of the block that carries on from this one: the same every time. */
export function carryId(id: string): string {
  let hex = '';
  for (let seed = 1; seed <= 4; seed++) {
    let h = 0x811c9dc5 ^ (seed * 0x9e3779b1);
    for (const ch of `carry:${id}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    hex += ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Its carry-on, while it's still the same task (a block renamed on its own is the student's). */
export const carriedTo = <T extends CarrySession>(s: CarrySession, all: T[]): T | undefined => { const id = carryId(s.id); return all.find(x => x.id === id && x.todoId === s.todoId && x.stepId === s.stepId); };
export const carriedFrom = <T extends CarrySession>(s: CarrySession, all: T[]): T | undefined => all.find(x => x.todoId === s.todoId && x.stepId === s.stepId && carryId(x.id) === s.id);
/** Every block of one piece of work: the first, and what carries on from it. */
export function chainOf<T extends CarrySession>(s: T, all: T[]): T[] {
  let first = s;
  for (let p = carriedFrom(first, all); p; p = carriedFrom(first, all)) first = p;
  const out = [first];
  for (let n = carriedTo(first, all); n; n = carriedTo(n, all)) out.push(n);
  return out;
}

const ms = (iso: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);

/**
 * Minutes logged on each block of one name in one course (two tasks can share
 * a name, and the timer knows only the name). A session counts for the blocks
 * it ran in, by how much, and what's outside them for the one it's most in;
 * run outside them all, for the last that began before it that day, else the next.
 */
export function loggedPerBlock(todo: CarryTodo, sessions: CarrySession[], logs: CarryLog[], todos: CarryTodo[] = [todo]): Map<string, number> {
  const same = new Set(todos.filter(t => t.text === todo.text && t.subjectId === todo.subjectId).map(t => t.id).concat(todo.id));
  const mine = sessions.filter(s => same.has(s.todoId) && s.startTime && s.endTime).map(s => ({ id: s.id, a: ms(s.startTime!), z: ms(s.endTime!) })).sort((x, y) => x.a - y.a);
  const out = new Map(mine.map(s => [s.id, 0]));
  const give = (id: string, minutes: number) => out.set(id, out.get(id)! + minutes);
  const day = (t: number) => new Date(t).toDateString();
  for (const h of logs) {
    if (h.subject_id !== todo.subjectId || h.task_text !== todo.text || !h.start_time || !(h.duration_seconds > 0)) continue;
    const a = ms(h.start_time), minutes = h.duration_seconds / 60, z = h.end_time ? ms(h.end_time) : a + minutes * 60_000;
    const over = (s: { a: number; z: number }) => Math.max(0, Math.min(z, s.z) - Math.max(a, s.a)) / 60_000;
    const inside = mine.filter(s => over(s) > 0).sort((x, y) => over(y) - over(x));
    if (inside.length) {
      // Pauses: the time logged can be less than the time it spanned.
      const total = inside.reduce((n, s) => n + over(s), 0), share = Math.min(1, minutes / total);
      for (const s of inside) give(s.id, over(s) * share);
      give(inside[0].id, Math.max(0, minutes - total));
      continue;
    }
    const near = mine.filter(s => day(s.a) === day(a)), to = near.filter(s => s.a <= a).pop() ?? near[0];
    if (to) give(to.id, minutes);
  }
  return out;
}

/**
 * Blocks with Focus time counted for them: started, so they stay where they
 * are (the task scheduler never moves them; what's left goes on a new block).
 * Counted as the day view counts it (loggedPerBlock), the running timer too,
 * so a block focused on early or late isn't read as missed and moved away
 * while its time shows as logged (2026-12-10).
 */
export function startedBlocks(todo: CarryTodo, sessions: CarrySession[], logs: CarryLog[], todos: CarryTodo[] = [todo], live?: { subjectId: string; task: string; start: number } | null, now = Date.now()): Set<string> {
  const all = live && live.subjectId === todo.subjectId && live.task === todo.text && now > live.start
    ? [...logs, { subject_id: live.subjectId, task_text: live.task, duration_seconds: Math.round((now - live.start) / 1000), start_time: new Date(live.start).toISOString(), end_time: new Date(now).toISOString() }]
    : logs;
  return new Set([...loggedPerBlock(todo, sessions, all, todos)].filter(([, m]) => m > 0).map(([id]) => id));
}

export const restOf = (planned: number, did: number) => did >= planned ? RAN_OVER : Math.max(SHORTEST, Math.ceil((planned - did) / 5) * 5);

export type Carry = { id: string; from: CarrySession; todo: CarryTodo; minutes: number; planned: number; did: number };
export type CarryPlan = { add: Carry[]; remove: CarrySession[]; /** Worked on, and the piece of work is done: checked off with it. */ finish: string[] };

const finished = (s: CarrySession, todo: CarryTodo) => !!s.doneAt || todo.status === 'done' || !!(s.stepId && todo.steps?.find(x => x.id === s.stepId)?.done);

/**
 * What to plan again, and what to take off. `since`: how far back an unfinished
 * block is picked up. `live`: the running timer. `scheduled`: tasks whose total
 * the scheduler keeps; with other blocks of theirs ahead it already re-plans
 * what's left, so nothing is added.
 */
export function carryPlan({ sessions, todos, logs, now, since, live, scheduled }: {
  sessions: CarrySession[]; todos: CarryTodo[]; logs: CarryLog[]; now: number; since: number;
  live?: { subjectId: string; task: string } | null; scheduled?: Set<string>;
}): CarryPlan {
  const plan: CarryPlan = { add: [], remove: [], finish: [] };
  for (const todo of todos) {
    const mine = sessions.filter(s => s.todoId === todo.id && s.startTime && s.endTime);
    if (!mine.length) continue;
    const running = !!live && live.subjectId === todo.subjectId && live.task === todo.text;
    const did = loggedPerBlock(todo, sessions, logs, todos);
    for (const s of mine) {
      const next = carriedTo(s, mine), over = chainOf(s, mine).some(x => finished(x, todo));
      if (next) {
        // Finished after all: what carried on isn't needed. Time already put into it stays.
        if (!over) continue;
        if ((did.get(next.id) ?? 0) > 0) { if (!next.doneAt && todo.status !== 'done') plan.finish.push(next.id); }
        else if (!running && !next.doneAt) plan.remove.push(next);
        continue;
      }
      const end = ms(s.endTime!), worked = did.get(s.id) ?? 0;
      if (end > now || ms(s.startTime!) < since || running || worked <= 0 || over) continue;
      if (scheduled?.has(todo.id) && mine.some(x => x.id !== s.id && !x.doneAt && x.stepId === s.stepId && ms(x.endTime!) > now)) continue;
      // The work went straight on into another block of it ("more of this now" ends this one there): that block is the rest.
      if (mine.some(x => x.id !== s.id && ms(x.startTime!) === end && (!x.stepId || x.stepId === s.stepId))) continue;
      const planned = Math.round((end - ms(s.startTime!)) / 60000);
      plan.add.push({ id: carryId(s.id), from: s, todo, planned, did: Math.round(worked), minutes: restOf(planned, worked) });
    }
  }
  // Blocks of one name in one course are one piece of work cut up: what's left of it goes on once.
  const key = (c: Carry) => `${c.todo.subjectId}|${c.todo.text}|${c.from.stepId ?? ''}`;
  plan.add = plan.add.filter((c, i, all) => !all.some((x, j) => j !== i && key(x) === key(c) && (ms(x.from.startTime!) > ms(c.from.startTime!) || (x.from.startTime === c.from.startTime && j > i))));
  return plan;
}

export const carryReason = (c: Pick<Carry, 'did' | 'planned'>) => c.did >= c.planned ? `You ran over on it and it isn’t checked off` : `You put in ${c.did} of ${c.planned} min`;

export type Before = { todo: CarryTodo; session: CarrySession; did: number; planned: number; /** Which part of the task this was (2026-12-10): its step, or its sitting of several. */ step?: string; part?: { n: number; of: number } };

/**
 * The part a block is of its task: the step it's for, else its place among
 * the task's sittings when there's more than one (a carry-on counts with the
 * block it carries on from). Nothing when the block is the whole task.
 */
export function partOf(s: CarrySession, todo: CarryTodo, sessions: CarrySession[]): Pick<Before, 'step' | 'part'> {
  const step = s.stepId ? todo.steps?.find(x => x.id === s.stepId)?.title : undefined;
  if (step) return { step };
  const mine = sessions.filter(x => x.todoId === todo.id && x.startTime && x.endTime);
  const heads = mine.filter(x => !carriedFrom(x, mine)).sort((a, b) => ms(a.startTime!) - ms(b.startTime!));
  if (heads.length < 2) return {};
  const head = chainOf(s, mine)[0];
  const n = heads.findIndex(x => x.id === head.id);
  return n >= 0 ? { part: { n: n + 1, of: heads.length } } : {};
}
/**
 * The block to ask about: what was worked on just before the running (or
 * latest) Focus session, still not checked off. One at most.
 */
export function workedBefore({ sessions, todos, logs, live, since, now = Infinity }: { sessions: CarrySession[]; todos: CarryTodo[]; logs: CarryLog[]; live?: { subjectId: string; task: string } | null; since: number; now?: number }): Before | null {
  const list = logs.filter(h => h.start_time && h.duration_seconds > 0 && ms(h.start_time) >= since && ms(h.start_time) <= now).sort((a, b) => ms(b.start_time!) - ms(a.start_time!));
  const current = live ?? (list[0] ? { subjectId: list[0].subject_id, task: list[0].task_text } : null);
  if (!current) return null;
  const prev = list.find(h => h.subject_id !== current.subjectId || h.task_text !== current.task);
  if (!prev) return null;
  const at = ms(prev.start_time!);
  for (const todo of todos.filter(t => t.status !== 'done' && t.subjectId === prev.subject_id && t.text === prev.task_text)) {
    const did = loggedPerBlock(todo, sessions, logs, todos);
    const s = sessions.filter(x => x.todoId === todo.id && x.startTime && x.endTime && (did.get(x.id) ?? 0) >= 5 && !finished(x, todo) && new Date(ms(x.startTime)).toDateString() === new Date(at).toDateString())
      .sort((a, b) => ms(b.startTime!) - ms(a.startTime!))[0];
    if (s) return { todo, session: s, did: Math.round(did.get(s.id)!), planned: Math.round((ms(s.endTime!) - ms(s.startTime!)) / 60000), ...partOf(s, todo, sessions) };
  }
  return null;
}
