import { rangeOf } from './clockRange';
import { outsideHours, placeInside } from './hoursChange';
import { logMoves } from './moveLog';
import { HOURS_REASON } from './moveReasons';
import { pinnedKeys } from './pinnedBlocks';
import { checkMoveAt } from './placementRules';
import { reschedule } from './reschedule';
import { storage } from './storage';
import { deadlineOf } from './taskDetails';
import { dueMoment } from './taskScheduler';
import { dateAt, readPlan, savePlanBlock } from '../components/DashboardV2/liveData';

/** Moves the picked blocks inside the study hours. The website asks in HoursChangePrompt, the iPhone app in its own sheet. */
export async function moveInside(userId: string, picked: Set<string>) {
  // In the reschedule queue (lib/reschedule.ts), on the plan as it is when
  // its turn comes: a ticked block something else already moved inside
  // the hours stays where it is now (2026-11-30).
  return reschedule({ kind: 'hours', userId, reason: 'study-hours', run: async () => {
    const now = new Date(), origin = dateAt(now, 0);
    const snapshot = await readPlan(userId, origin, 0, 7);
    if (snapshot.calendarError) throw new Error('Your calendar couldn’t be fully read, so nothing moved. Try again in a moment.');
    const pins = pinnedKeys(userId, snapshot.sessions);
    const moving = outsideHours(snapshot, storage.getSomaSettings().studyWindow, origin, now, pins).filter(o => picked.has(String(o.block.id))).map(o => o.block);
    const placed = placeInside(snapshot, moving, storage.getSomaSettings(), origin, now, pins);
    const at = (day: number, t: string, end = false) => { const [a, z] = rangeOf(t); const d = dateAt(origin, day); d.setHours(0, end ? z : a, 0, 0); return d.toISOString(); };
    // Every move passes the placement rules (placementRules.ts); one that
    // doesn't stays where it is, and What changed says why. A pinned
    // block the student ticked is moved: they chose it here.
    const nowAbs = Math.round((+now - +origin) / 60000);
    const refused: { block: typeof moving[number]; why: string }[] = [];
    const moves = placed.moves.filter(m => {
      const todo = snapshot.todos.find(t => t.id === m.block.todoId), due = todo ? deadlineOf(todo) : undefined;
      const [a, z] = rangeOf(m.time), [x, y] = rangeOf(m.block.time);
      const why = checkMoveAt({ start: m.day * 1440 + a, end: m.day * 1440 + z, dueAbs: due ? Math.round((+dueMoment(due) - +origin) / 60000) : undefined, wasMinutes: y - x }, nowAbs);
      if (why) refused.push({ block: m.block, why });
      return !why;
    });
    for (const m of moves) await savePlanBlock(userId, origin, { ...m.block, day: m.day, time: m.time, minutes: m.block.minutes }, snapshot);
    // What changed (moveLog.ts).
    void logMoves(userId, [
      ...moves.filter(m => m.block.time).map(m => ({ title: m.block.title, todoId: m.block.todoId, sessionId: m.block.sessionId, from: { start: at(m.block.day, m.block.time), end: at(m.block.day, m.block.time, true) }, to: { start: at(m.day, m.time), end: at(m.day, m.time, true) }, trigger: 'hours' as const, status: 'moved' as const, reason: HOURS_REASON })),
      ...refused.map(({ block, why }) => ({ title: block.title, todoId: block.todoId, sessionId: block.sessionId, from: { start: at(block.day, block.time), end: at(block.day, block.time, true) }, to: null, trigger: 'hours' as const, status: 'needs-you' as const, reason: `Soma wanted to move it inside your study hours but didn’t: ${why}.` })),
    ]);
    return { moves, left: [...placed.left, ...refused.map(r => r.block)] };
  } });
}
