/**
 * What the Today tab adds to the plan, by the website's own rules: changing,
 * pinning and removing a block, what Soma moved and why, loose ends, habits,
 * the brain dump and Insights. Matched by ios/SomaKit/Sources/SomaKit/Day.swift.
 */
import { storage } from '../lib/storage';
import { clockOf, rangeOf } from '../lib/clockRange';
import { addDump, loadDump, removeDump } from '../lib/brainDump';
import { habitId, MAX_HABITS, toggleDay, weekDays, type Habits } from '../lib/habits';
import { loadHabits, saveHabits } from '../lib/habitsStore';
import { getInsightsSnapshot, loadInsights, summarizeInsights } from '../lib/insights';
import { listMoves, setMoveStatus, undoMove } from '../lib/moveLog';
import { stillNeeds } from '../lib/moveNeeds';
import { reasonParts } from '../lib/moveReasons';
import { canUndo, changeSentences, changesToday, shortenTo, stuckReason, whenWords } from '../lib/planPreview';
import { pinBlock, pinKey, unpinBlock } from '../lib/pinnedBlocks';
import { rescheduleTasks } from '../lib/reschedule';
import { eventKey, skippedKeys, updateSkipped } from '../lib/skippedEvents';
import { acceptAhead, declineAhead, firstOpen, lastSchedule, setSittingPinned, urgencyOf } from '../lib/taskSchedule';
import { deadlineOf } from '../lib/taskDetails';
import { dueMoment } from '../lib/taskScheduler';
import { formatClock } from '../lib/timeFormat';
import { dateAt, deletePlanBlock, localDate, readPlan, savePlanBlock } from '../components/DashboardV2/liveData';
import type { PlanBlock } from '../components/DashboardV2/PlanEditor';
import { account, expose, say, today } from './bridge';

const DAY = 86_400_000;
const dayOf = (date: string) => Math.round((+new Date(`${date}T00:00:00`) - +today()) / DAY);
/** The plan around two days: where a block is and where it's going. */
const around = (userId: string, a: number, b: number) => readPlan(userId, today(), Math.min(a, b), Math.abs(a - b) + 1);
const settle = async (userId: string) => { await rescheduleTasks(userId, 'plan'); };

// ── One block ───────────────────────────────────────────────────────────────
type Change = { id?: string | null; was?: string | null; title: string; courseId?: string | null; /** A class, shift or appointment rather than study. */ event?: boolean; day: string; /** "HH:MM", or null for any time that day. */ start: string | null; minutes: number };
/** Edit plan, for one block: a new one, or another name, course, day or time for one that's there. A time set by hand stays where it was put. */
async function blockSave(c: Change) {
  const userId = await account(), title = c.title.trim(), day = dayOf(c.day), was = c.was ? dayOf(c.was) : day;
  if (!title) throw say('Give it a name.');
  if (c.start && !(c.minutes >= 5 && c.minutes <= 720)) throw say('Pick a length between 5 minutes and 12 hours.');
  const s = await around(userId, was, day), old = c.id ? s.blocks.find(b => String(b.id) === c.id) : undefined;
  if (c.id && !old) throw new Error('changed_elsewhere');
  const from = c.start ? rangeOf(`${c.start}–${c.start}`)[0] : 0, time = c.start ? `${clockOf(from)}–${clockOf((from + c.minutes) % 1440)}` : '';
  const course = s.subjects.find(x => x.id === c.courseId);
  const block: PlanBlock = {
    ...(old ?? { id: Date.now(), color: 'blue', state: 'Planned' as const, manual: true }), title, subject: c.event ? 'Personal commitment' : course?.name ?? 'Personal', external: !!c.event, day, time, minutes: time ? c.minutes : 0,
    ...(time ? {} : { estimatedMinutes: c.minutes }),
  };
  const todoId = await savePlanBlock(userId, today(), block, s);
  if (time && (!old || old.time !== time || old.day !== day)) {
    pinBlock(userId, pinKey(todoId, c.day, time.split('–')[0]));
    if (old?.sessionId) await setSittingPinned(userId, old.sessionId, true).catch(() => undefined);
  }
  await settle(userId);
}
/**
 * From the Lock Screen, when its time comes: some minutes later, or, with none given, Soma's next open time after it.
 * `another`: not before the next day. They asked for it, so it stays there like a time set by hand. Answers with where it went.
 */
async function blockLater(id: string, date: string, minutes: number | null, another = false) {
  const userId = await account(), was = dayOf(date), now = new Date(), s = await readPlan(userId, today(), Math.min(was, 0), 8);
  const block = s.blocks.find(b => String(b.id) === id && b.day === was);
  if (!block?.time || block.external || block.state === 'Completed') throw new Error('changed_elsewhere');
  const [from, to] = rangeOf(block.time), at = (m: number) => { const d = dateAt(today(), was); d.setMinutes(m); return d; };
  const later = (d: Date) => Math.max(+now, +d), step = 5 * 60_000;
  let start = new Date(Math.ceil((later(at(from)) + (minutes ?? 0) * 60_000) / step) * step);
  if (minutes === null) {
    const todo = s.todos.find(t => t.id === block.todoId), due = todo && deadlineOf(todo);
    const open = firstOpen(userId, { ...s, blocks: s.blocks.filter(b => b !== block) }, today(), to - from, due ? +dueMoment(due) : Infinity, new Date(later(at(another ? 1440 : to))));
    if (!open) throw say('There’s no open time left for it. Open Soma to pick one.');
    start = open.start;
  }
  await blockSave({ id, was: date, title: block.title, courseId: block.subjectId, day: localDate(start), start: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`, minutes: to - from });
  return { start: start.toISOString() };
}
/** Off the plan. The task itself stays on Tasks unless `task`. */
async function blockRemove(id: string, date: string, task: boolean) {
  const userId = await account(), s = await around(userId, dayOf(date), dayOf(date)), target = s.blocks.find(b => String(b.id) === id);
  if (!target) throw new Error('changed_elsewhere');
  await deletePlanBlock(target, s.sessions, false, task);
  await settle(userId);
}
async function blockPin(id: string, date: string, on: boolean) {
  const userId = await account(), s = await around(userId, dayOf(date), dayOf(date)), session = s.sessions.find(x => x.id === id);
  if (!session?.startTime) throw new Error('changed_elsewhere');
  const at = new Date(session.startTime), key = pinKey(session.todoId, session.date, `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
  if (on) pinBlock(userId, key); else unpinBlock(userId, key);
  await setSittingPinned(userId, id, on).catch(() => undefined);
}
/** Not going to a class or event: Soma can use the time. */
async function eventSkip(id: string, date: string, on: boolean) {
  const userId = await account(), key = eventKey(id, date);
  updateSkipped(userId, on ? [key] : [], on ? [] : [key]);
  await settle(userId);
}

// ── What Soma moved, and what it needs ──────────────────────────────────────
const recent = async (userId: string) => (await listMoves(userId)).filter(e => +new Date(e.at) >= Date.now() - 2 * DAY);
/** What changed, and loose ends: read together, as the dashboard shows them together. */
async function changes() {
  const userId = await account(), [list, s] = await Promise.all([recent(userId), readPlan(userId, today(), 0, 7)]), now = new Date();
  const needs = stillNeeds(list, now, s.todos.length ? new Set(s.todos.filter(t => t.status !== 'done').map(t => t.id)) : undefined), skipped = skippedKeys(userId);
  const loose = needs.map(e => {
    const b = e.sessionId ? s.blocks.find(x => x.sessionId === e.sessionId) : undefined;
    const events = b ? s.blocks.filter(x => x.external && !x.manual && x.day === b.day && x.time && !skipped.has(eventKey(x.id, localDate(dateAt(today(), x.day))))).map(x => rangeOf(x.time) as [number, number]) : [];
    const cut = b?.time ? shortenTo(...(rangeOf(b.time) as [number, number]), events, Math.max(15, storage.getSomaSettings().chunks?.min ?? 30)) : null;
    return { rank: urgencyOf(s.todos.find(t => t.id === e.todoId)), id: e.id, title: e.title, when: e.from ? whenWords(e.from.start, now, formatClock) : null, words: stuckReason(e.reason), blockId: b ? String(b.id) : null, day: b ? localDate(dateAt(today(), b.day)) : null, shorten: cut ? cut[1] - cut[0] : null };
  }).sort((a, b) => a.rank - b.rank).map(({ rank: _, ...x }) => x);
  const offer = lastSchedule()?.ahead;
  return {
    sentences: changeSentences(changesToday(list, now), now, formatClock),
    moves: list.filter(e => e.status === 'moved' || (e.status === 'undone' && e.to != null)).map(e => {
      const { left, landed } = reasonParts(e.reason);
      return { id: e.id, title: e.title, at: e.at, from: e.from?.start ?? null, to: e.to?.start ?? null, why: `${left}.${landed ? ` ${landed}.` : ''}`, undone: e.status === 'undone', canUndo: canUndo(e, now) };
    }),
    loose,
    ahead: offer ? { title: offer.title, opened: offer.opened, from: offer.from?.toISOString() ?? null, start: offer.start.toISOString(), end: offer.end.toISOString() } : null,
  };
}
async function moveUndo(id: string) {
  const userId = await account(), e = (await recent(userId)).find(x => x.id === id);
  if (!e) throw new Error('changed_elsewhere');
  await undoMove(userId, e);
  return changes();
}
/** A loose end: shorten it to what fits, or leave it as it is. */
async function looseEnd(id: string, shorten: boolean) {
  const userId = await account();
  if (shorten) {
    const l = (await changes()).loose.find(x => x.id === id), s = await readPlan(userId, today(), 0, 7), b = s.blocks.find(x => String(x.id) === l?.blockId);
    if (!l?.shorten || !b) throw new Error('changed_elsewhere');
    const events = s.blocks.filter(x => x.external && !x.manual && x.day === b.day && x.time).map(x => rangeOf(x.time) as [number, number]);
    const cut = shortenTo(...(rangeOf(b.time) as [number, number]), events, 15);
    if (!cut) throw new Error('changed_elsewhere');
    await savePlanBlock(userId, today(), { ...b, time: `${clockOf(cut[0])}–${clockOf(cut[1] % 1440)}`, minutes: cut[1] - cut[0] }, s);
  }
  await setMoveStatus(userId, id, 'undone');
  return changes();
}
/** Time opened up today and later work could use it. Soma never fills it by itself. */
async function aheadAnswer(yes: boolean) {
  const userId = await account(), offer = lastSchedule()?.ahead;
  if (offer && yes) { await acceptAhead(userId, offer); await settle(userId); } else declineAhead(userId);
  if (lastSchedule()) delete lastSchedule()!.ahead;
  return changes();
}

// ── Habits and the brain dump ───────────────────────────────────────────────
const shown = (h: Habits) => ({ week: weekDays(), room: h.items.length < MAX_HABITS, items: h.items.map(x => ({ ...x, done: h.done[x.id] ?? [] })) });
const habits = async () => { await account(); return shown(await loadHabits()); };
async function change(run: (h: Habits) => Habits) { await account(); const next = run(await loadHabits()); await saveHabits(next); return shown(next); }
const habitDay = (id: string, day: string) => change(h => toggleDay(h, id, day));
const habitSave = (id: string | null, title: string, perWeek: number) => change(h => {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, 40), n = Math.max(1, Math.min(7, Math.round(perWeek)));
  if (!name) throw say('Give it a name.');
  if (id) return { ...h, items: h.items.map(x => x.id === id ? { ...x, title: name, perWeek: n } : x) };
  if (h.items.length >= MAX_HABITS) throw say(`${MAX_HABITS} habits is the most Soma keeps.`);
  return { ...h, items: [...h.items, { id: habitId(name, h.items), title: name, perWeek: n }] };
});
const habitRemove = (id: string) => change(h => ({ items: h.items.filter(x => x.id !== id), done: Object.fromEntries(Object.entries(h.done).filter(([k]) => k !== id)) }));

const dump = async () => await loadDump(await account()) ?? [];
async function dumpAdd(text: string) {
  const lines = text.split('\n').map(x => x.trim().slice(0, 500)).filter(Boolean);
  if (!await addDump(await account(), lines.map(text => ({ id: crypto.randomUUID(), text })))) throw new Error('offline');
  return dump();
}
async function dumpRemove(id: string) { await removeDump(await account(), id); return dump(); }

// ── Insights ────────────────────────────────────────────────────────────────
/** `week` and `month` count back from now: 0 is this one, -1 the one before. */
async function insights(week: number, month: number, fresh: boolean) {
  const userId = await account();
  await loadInsights(userId, fresh);
  const { data, error } = getInsightsSnapshot(userId);
  if (!data) throw error ? say(error) : new Error('offline');
  const s = summarizeInsights(data, week, month), names = new Map(s.subjects.map(x => [x.id, x]));
  const first = new Date(); first.setHours(12, 0, 0, 0); first.setDate(1); first.setMonth(first.getMonth() + month);
  return {
    any: data.sessions.length > 0, week: s.weekly.map(d => ({ day: d.day, minutes: d.minutes })), courses: s.breakdown.map(b => ({ name: b.subjectName, color: b.color, minutes: b.minutes })),
    streak: s.streak, atRisk: s.streakAtRisk, hours: Array.from({ length: 24 }, (_, h) => s.peakHoursData[h] ?? 0),
    month: localDate(first), days: Array.from({ length: new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate() }, (_, i) => s.heatmapMinutesMap[i + 1] ?? 0),
    guesses: Object.entries(s.timeAccuracyData).flatMap(([id, v]) => { const c = names.get(id); return c && !c.archived ? [{ name: c.name, color: c.color, off: v.avgDeltaMinutes, tasks: v.sampleCount, sitting: s.subjectPacingData[id] ?? 0 }] : []; }).sort((a, b) => b.tasks - a.tasks),
  };
}

expose({ blockSave, blockLater, blockRemove, blockPin, eventSkip, changes, moveUndo, looseEnd, aheadAnswer, habits, habitDay, habitSave, habitRemove, dump, dumpAdd, dumpRemove, insights });
