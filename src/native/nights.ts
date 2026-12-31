/**
 * What the app's evening notifications say: the streak, and a look at the day
 * after. The app sets them on the phone days ahead, so everything is asked in
 * one go. Matched by `Nights` in ios/SomaKit/Sources/SomaKit/Nights.swift.
 */
import { rangeOf } from '../lib/clockRange';
import { loadCourseItems } from '../lib/courseItems';
import { getInsightsSnapshot, loadInsights, summarizeInsights } from '../lib/insights';
import { heldOn, pinnedKeys } from '../lib/pinnedBlocks';
import { placeInSeries } from '../lib/series';
import { eventKey, skippedKeys } from '../lib/skippedEvents';
import { storage } from '../lib/storage';
import { deadlineOf } from '../lib/taskDetails';
import { dueMoment } from '../lib/taskScheduler';
import { firstOpen, urgencyOf } from '../lib/taskSchedule';
import { dateAt, localDate, readPlan, type LiveBlock } from '../components/DashboardV2/liveData';
import { account, expose, today } from './bridge';
import { deadlineList } from './work';

/** Evenings set ahead. After that the app has to be opened again: someone who ignores them stops getting them. */
const AHEAD = 3;
/** A day with this much study left is a lot. */
const HEAVY = 300;

async function nights() {
  const userId = await account(), origin = today(), now = new Date();
  await storage.whenTokensLoaded();
  const [s, todos] = await Promise.all([readPlan(userId, origin, 0, 8), storage.fetchAllTodos(), loadInsights(userId)]);
  const items = await loadCourseItems(userId).catch(() => []);
  const { data } = getInsightsSnapshot(userId), streak = data && summarizeInsights(data, 0, 0, now);
  const due = deadlineList(todos).filter(d => d.due && d.status !== 'done'), pins = pinnedKeys(userId, s.sessions), skips = skippedKeys(userId);
  const at = (day: number, minutes: number) => { const d = dateAt(origin, day); d.setMinutes(minutes); return d; };
  const open = (day: number) => s.blocks.filter(b => b.day === day && !b.external && !b.legacyId && b.state !== 'Completed');
  const total = (day: number) => open(day).reduce((n, b) => n + (b.time ? b.minutes : 0), 0);
  // Work that goes in order stays where it is: moving one of them would put it after the next.
  const order = (b: LiveBlock) => placeInSeries({ ...b, covers: b.covers?.map(c => c.id) }, items)?.key, week = Array.from({ length: 8 }, (_, d) => open(d)).flat();

  /** On a day with a lot, one thing that could just as well wait: the least urgent, on a day that stays lighter for it. */
  const offer = (day: number) => {
    if (total(day) < HEAVY) return null;
    const could = open(day).filter(b => b.time && b.todoId && b.sessionId && b.minutes >= 30 && !b.focusedSeconds
      && !heldOn(pins, b.todoId, localDate(dateAt(origin, day)), b.time.split('–')[0]) && !week.some(x => x !== b && x.todoId !== b.todoId && order(b) && order(x) === order(b)))
      .map(b => ({ b, todo: todos.find(t => t.id === b.todoId) })).sort((x, y) => urgencyOf(y.todo) - urgencyOf(x.todo));
    for (const { b, todo } of could) {
      const by = todo && deadlineOf(todo), to = firstOpen(userId, { ...s, blocks: s.blocks.filter(x => x !== b) }, origin, b.minutes, by ? +dueMoment(by) : Infinity, dateAt(origin, day + 1));
      const lands = to && Math.round((+new Date(to.start).setHours(0, 0, 0, 0) - +origin) / 86_400_000);
      if (to && lands && total(lands) + b.minutes <= total(day) - b.minutes) return { id: String(b.id), title: b.step ?? b.title, to: to.start.toISOString() };
    }
    return null;
  };
  return {
    streak: { days: streak ? streak.streak : 0, today: !!streak && streak.streak > 0 && !streak.streakAtRisk },
    evenings: Array.from({ length: AHEAD }, (_, i) => {
      const day = i + 1, date = localDate(dateAt(origin, day));
      const first = s.blocks.filter(b => b.day === day && b.time && b.state !== 'Completed' && (!b.external || !skips.has(eventKey(b.id, date)))).sort((a, b) => rangeOf(a.time)[0] - rangeOf(b.time)[0])[0];
      return {
        day: date, minutes: total(day), due: due.filter(d => localDate(new Date(d.due!)) === date).map(d => d.title),
        first: first ? { title: first.step ?? first.title, at: at(day, rangeOf(first.time)[0]).toISOString(), event: !!first.external } : null,
        offer: offer(day),
      };
    }),
  };
}

expose({ nights });
