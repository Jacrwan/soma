/**
 * Soma's planning code for the iPhone app. The app's screens are native; what's
 * on the plan, what a check-off does and what gets moved all come from the same
 * files the website runs, so the two can't disagree. Built into
 * ios/Soma/Core by `npm run ios`, and run in a web view nobody sees
 * (ios/Soma/Core/SomaCore.swift).
 *
 * Everything returned is plain JSON, matched by ios/SomaKit/Sources/SomaKit/Plan.swift.
 */
import { supabase } from '../lib/supabase';
import { storage } from '../lib/storage';
import { pullMarks } from '../lib/userMarks';
import type { ColorPick } from '../lib/schoolColors';
import { rescheduleTasks } from '../lib/reschedule';
import { setSittingDone } from '../lib/taskSchedule';
import { listMoves, type MoveEntry } from '../lib/moveLog';
import { changesToday, moveOf, noteOf } from '../lib/planPreview';
import { heldOn, pinnedKeys } from '../lib/pinnedBlocks';
import { eventKey, skippedKeys } from '../lib/skippedEvents';
import { formatClock } from '../lib/timeFormat';
import { progressSegments } from '../components/DashboardV2/progress';
import { dateAt, localDate, readPlan, markCarried, setTaskStatus, type LiveBlock, type Snapshot } from '../components/DashboardV2/liveData';
import { account, expose, today } from './bridge';
import './work';
import './talk';
import './together';
import './day';
import './nights';
import './you';

type Block = {
  id: string; day: string; title: string; detail: string; subject: string; subjectId: string | null;
  /** What the timer files its time under: the task's own name, never the step's. */
  task: string;
  color: string | null; start: string | null; end: string | null; minutes: number; studiedSeconds: number;
  done: boolean; started: boolean; event: boolean; canCheck: boolean;
  /** Stays at its time; not going to it; added in Soma rather than read from a calendar; and where it moved from today, and why. */
  pinned: boolean; skipped: boolean; mine: boolean; note: string | null; taskId: string | null;
};
type Around = { pins: Set<string>; skips: Set<string>; changes: MoveEntry[]; now: Date };

/** A block's clock range as moments, so the app never works out a date from "23:30–00:15". */
function moments(block: LiveBlock, snapshot: Snapshot, origin: Date): [string | null, string | null] {
  const sitting = block.sessionId ? snapshot.sessions.find(s => s.id === block.sessionId) : undefined;
  if (sitting?.startTime && sitting.endTime) return [sitting.startTime, sitting.endTime];
  if (!block.time) return [null, null];
  const [from, to] = block.time.split('–').map(t => { const [h, m] = t.split(':').map(Number); const d = dateAt(origin, block.day); d.setHours(h, m); return d; });
  if (to <= from) to.setDate(to.getDate() + 1);
  return [from.toISOString(), to.toISOString()];
}

function blockOf(block: LiveBlock, snapshot: Snapshot, origin: Date, { pins, skips, changes, now }: Around): Block {
  const [start, end] = moments(block, snapshot, origin);
  const subject = snapshot.subjects.find(s => s.id === block.subjectId);
  const event = !!block.external, date = localDate(dateAt(origin, block.day));
  const move = !event && start && block.sessionId ? moveOf(changes, block.sessionId, new Date(start)) : undefined;
  return {
    id: String(block.id), day: date,
    title: block.step ?? block.title, detail: event ? '' : block.step ? `${block.subject} · ${block.title}` : block.subject,
    task: block.title, subject: block.subject, subjectId: event ? null : block.subjectId ?? null,
    color: event ? null : subject?.color ?? null, start, end, minutes: block.minutes,
    studiedSeconds: event ? 0 : Math.round(block.actualSeconds ?? 0),
    done: block.state === 'Completed', started: block.state === 'Partially completed' || (block.focusedSeconds ?? 0) > 0,
    event, canCheck: !event && !!block.todoId,
    pinned: !event && !!block.todoId && !!block.time && heldOn(pins, block.todoId, date, block.time.split('–')[0]),
    skipped: event && skips.has(eventKey(block.id, date)), mine: !event || !!block.manual, taskId: event ? null : block.todoId ?? null,
    note: move ? noteOf(move, now, formatClock) : null,
  };
}

const order = (a: Block, b: Block) => (a.start ?? '~').localeCompare(b.start ?? '~') || a.title.localeCompare(b.title);

/** The plan for `days` days, `from` days from today. Unlike the website it never reschedules by itself; see `refresh`. */
async function plan(from: number, days: number) {
  const userId = await account(), origin = today(), now = new Date();
  const [snapshot, moves] = await Promise.all([readPlan(userId, origin, from, days), listMoves(userId).catch(() => [])]);
  const around = { pins: pinnedKeys(userId, snapshot.sessions), skips: skippedKeys(userId), changes: changesToday(moves, now), now };
  const mine = snapshot.blocks.filter(b => !b.legacyId);
  return {
    today: localDate(origin),
    days: Array.from({ length: days }, (_, i) => {
      const day = from + i, blocks = mine.filter(b => b.day === day);
      const segments = progressSegments(blocks.filter(b => !b.external));
      return {
        date: localDate(dateAt(origin, day)), blocks: blocks.map(b => blockOf(b, snapshot, origin, around)).sort(order),
        plannedMinutes: blocks.filter(b => !b.external).reduce((n, b) => n + b.minutes, 0),
        studiedSeconds: snapshot.history.filter(h => h.date === localDate(dateAt(origin, day))).reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0),
        bars: segments.map(s => ({ subject: s.subject, color: snapshot.subjects.find(x => x.name === s.subject)?.color ?? null, share: s.total ? s.weight / s.total : 0, fill: s.fill, minutes: s.planned })),
      };
    }),
    courses: snapshot.subjects.filter(s => !s.archived && s.name !== 'Personal commitments').map(s => ({ id: s.id, name: s.name, color: s.color })),
    calendarFailed: !!snapshot.calendarError,
  };
}

/** Check a block off, or take the check back: the same writes as the dashboard's checkmark. */
async function check(id: string, date: string, done: boolean) {
  const userId = await account(), origin = today();
  const day = Math.round((+new Date(`${date}T00:00:00`) - +origin) / 86_400_000);
  const snapshot = await readPlan(userId, origin, day, 1);
  const block = snapshot.blocks.find(b => String(b.id) === id), todo = snapshot.todos.find(t => t.id === block?.todoId);
  if (!block || !todo) throw new Error('changed_elsewhere');
  if (block.sitting && block.sessionId) await setSittingDone(userId, snapshot, todo, block.sessionId, done);
  else {
    await markCarried(userId, snapshot, block.sessionId, done);
    await setTaskStatus(userId, snapshot, todo, done ? 'done' : 'nothing');
  }
  await storage.fetchAllTodos();
}

/** Missed and unfinished work moves on, as it does when the dashboard opens. True when the plan changed. */
async function refresh(): Promise<boolean> {
  const r = await rescheduleTasks(await account(), 'load');
  return !!(r.moved.length || r.created || r.removed);
}

/** Once per account, before anything else: its settings (study hours and scheduling decide where work goes). */
async function open() {
  const userId = await account();
  storage.claimLocalCache(userId);
  const [{ data, error }] = await Promise.all([supabase.from('settings').select('data').eq('user_id', userId).maybeSingle(), storage.loadTokens()]);
  if (error) throw new Error('offline');
  // Only what deciding times needs, never the rest (the Canvas link is private).
  const s = await storage.getSettings(), { studyWindow, chunks, invadePersonalTime, schedule, timeFormat, theme, character, university, colors } = s;
  storage.setSomaSettings({ ...storage.getSomaSettings(), studyWindow, chunks, invadePersonalTime, schedule, timeFormat, theme, character, university, colors });
  // Skips and "keep it" choices made on the website, which decide what moves.
  await pullMarks(userId);
  return { set: !!data, theme: s.theme, timeFormat: s.timeFormat ?? '12h', university: s.university?.name ?? null, colors: s.colors ?? null, setupDone: !!s.onboardingCompleted };
}

/** Whether the website would show its paywall (src/App.tsx) instead of the plan. Not when billing couldn't be checked: that may be someone who pays. */
async function locked(): Promise<'payment' | 'ended' | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('signed_out');
  try {
    const res = await fetch('/api/stripe', {
      method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get-subscription' }), signal: AbortSignal.timeout(10_000),
    });
    const status = res.ok ? (await res.json())?.status : null;
    return status === 'past_due' || status === 'unpaid' ? 'payment' : status === 'canceled' ? 'ended' : null;
  } catch { return null; }
}

/** The same setting as Settings → Appearance → Colors on the website. */
async function saveColors(colors: ColorPick) {
  await account();
  await storage.saveSettings({ colors });
}

if (import.meta.env.MODE === 'demo') void import('./demo');
expose({ open, plan, check, refresh, saveColors, locked });
