import { supabase } from './supabase';
import { storage } from './storage';
import { CANVAS_CHANGED } from './canvasExtension';
import { subjectForCourse } from './canvasDeepSync';
import { cleanLink, clearFeed, currentCourses, feedFrom, getFeed, setFeed, type CanvasFeed, type FeedLink } from './canvasFeed';
import { Typo } from './typo';

/**
 * Reading and saving the Canvas calendar link (canvasFeed.ts says what's in
 * it): connected in sign-up, Settings or Deadlines, then read again every two
 * hours while Soma is open.
 */

const CHECK_EVERY = 2 * 60 * 60_000;
export const NOT_THE_LINK = 'That isn’t a Canvas calendar link. It has /feeds/calendars/ in it and ends in .ics.';
const TRY_AGAIN = 'Canvas isn’t answering right now. Try again in a minute.';

async function read(link: FeedLink): Promise<CanvasFeed> {
  const { data: { session } } = await supabase.auth.getSession();
  let res: Response;
  try {
    res = await fetch('/api/canvas-ical', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ icalUrl: link.url }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch { throw new Error(TRY_AGAIN); }
  const body = await res.json().catch(() => null) as { error?: unknown } | null;
  if (res.status === 400 && typeof body?.error === 'string') throw new Typo(body.error);
  // Only the route's own sentences are shown; anything else is a fault of ours.
  if (!res.ok) throw new Error(res.status < 500 && res.status !== 401 && res.status !== 403 && res.status !== 429 && typeof body?.error === 'string' ? body.error : TRY_AGAIN);
  const feed = feedFrom(body, link, getFeed());
  if (!feed) throw new Error(TRY_AGAIN);
  return feed;
}

/** Courses with current work become Subjects, or join the student's own course of the same name or number. */
async function saveCourses(feed: CanvasFeed) {
  const mine = await storage.fetchSubjects();
  await storage.syncCanvasSubjects(currentCourses(feed).map(c => ({
    id: 0, name: '', courseId: c.id,
    // "Physics 5A" typed by the student matches the course's code, not its full name.
    courseName: !subjectForCourse(mine, c.id, c.name) && subjectForCourse(mine, c.id, c.courseCode) ? c.courseCode : c.name,
    dueAt: '', htmlUrl: '', status: 'not_started' as const,
  })));
}

async function keep(feed: CanvasFeed) {
  await saveCourses(feed);
  setFeed(feed);
  // Every page reads again, and the dashboard plans the new work.
  window.dispatchEvent(new Event(CANVAS_CHANGED));
}

/** Connect a pasted link. Nothing is saved unless Canvas answers it. */
export async function connectCanvasLink(pasted: string): Promise<CanvasFeed> {
  const url = cleanLink(pasted);
  if (!url) throw new Typo(NOT_THE_LINK);
  const link: FeedLink = { url, connectedAt: new Date().toISOString() };
  const feed = await read(link);
  await storage.saveCanvasFeedLink(link);
  await keep(feed);
  return feed;
}

/** Orientation and training courses too, for the student who wants them. */
export async function includeExtras(): Promise<void> {
  const link = storage.getCanvasFeedLink(), feed = getFeed();
  if (!link || !feed) return;
  await storage.saveCanvasFeedLink({ ...link, extras: true });
  await keep({ ...feed, extras: true });
}

/** Courses and tasks stay; the link and what was read from it go. */
export async function disconnectCanvasLink(): Promise<void> {
  await storage.saveCanvasFeedLink(null);
  clearFeed();
  window.dispatchEvent(new Event(CANVAS_CHANGED));
}

let running: Promise<void> | null = null;

/** Read the link again when it's due, or `now` when the student asks. One read at a time. */
export function checkCanvasLink(now = false): Promise<void> {
  running ??= (async () => {
    const link = storage.getCanvasFeedLink();
    if (!link) return;
    const feed = getFeed();
    if (!now && feed && Date.now() - Date.parse(feed.triedAt ?? feed.readAt) < CHECK_EVERY) return;
    try {
      const next = await read(link);
      // Disconnected while it was reading: don't bring it back.
      if (storage.getCanvasFeedLink()?.url === link.url) await keep(next);
    } catch (e) {
      // What was read before stays, and the next check is in two hours, not every few minutes.
      if (feed) setFeed({ ...feed, triedAt: new Date().toISOString(), problem: e instanceof Error ? e.message : TRY_AGAIN });
      window.dispatchEvent(new Event(CANVAS_CHANGED));
      if (now) throw e;
    }
  })().finally(() => { running = null; });
  return running;
}
