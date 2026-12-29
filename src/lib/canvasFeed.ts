import type { CanvasAssignment } from '../types';
import type { DeepAnnouncement, DeepCourse, SnapshotChange } from './canvasDeepSync';

/**
 * The student's Canvas calendar link (2026-12-29): courses, dated work,
 * instructions and announcements, read through api/canvas-ical.ts. It works on
 * a phone, where the Chrome extension can't, and carries no grades and no
 * record of what was handed in.
 *
 * What was read stays in this browser; only the link is saved to the account
 * (settings.canvasFeed), so another device reads it again for itself. When the
 * extension has the same assignment, mergeDeepSync takes the extension's.
 *
 * Pure apart from this browser's copy: canvas.ts does the reading and saving.
 */

export type FeedLink = { url: string; connectedAt: string; /** The student asked for orientation and training courses too. */ extras?: boolean };
export type FeedCourse = { id: number; name: string; code: string; /** Orientation or required training: left out unless asked for. */ extra?: boolean };
export type FeedWork = { id: number; courseId: number; name: string; /** null: Canvas has no due date for it. */ dueAt: string | null; description: string; htmlUrl: string };
/** `seenAt`: when Soma first read it, since a teacher can write one long before it's posted. */
export type FeedNews = DeepAnnouncement & { seenAt: string };
export type CanvasFeed = {
  v: 1; host: string; readAt: string; connectedAt: string; extras: boolean;
  courses: FeedCourse[]; assignments: FeedWork[]; announcements: FeedNews[]; changes: SnapshotChange[];
  /** Why the last read failed, in words for the student; what was read before stays. */
  problem?: string;
  /** When that was, so the next try waits its turn. */
  triedAt?: string;
};

const LOCAL_KEY = 'soma_canvas_feed';
const DAY = 86_400_000;
const KEEP_NEWS = 14 * DAY;

export function getFeed(): CanvasFeed | null {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as CanvasFeed | null;
    return raw && raw.v === 1 && Array.isArray(raw.courses) && Array.isArray(raw.assignments) && Array.isArray(raw.announcements) && Array.isArray(raw.changes) ? raw : null;
  } catch { return null; }
}
export function setFeed(feed: CanvasFeed) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(feed)); } catch { /* full or blocked: read again next time */ }
}
export function clearFeed() {
  try { localStorage.removeItem(LOCAL_KEY); } catch { /* nothing to clear */ }
}

/** settings.canvasFeed, checked; null when there's no link. */
export function readLink(raw: unknown): FeedLink | null {
  const r = raw as FeedLink | null | undefined;
  if (!r || typeof r !== 'object' || typeof r.url !== 'string' || !r.url) return null;
  return { url: r.url, connectedAt: typeof r.connectedAt === 'string' && !Number.isNaN(Date.parse(r.connectedAt)) ? r.connectedAt : new Date(0).toISOString(), ...(r.extras === true ? { extras: true } : {}) };
}

/**
 * What the student pasted, as the link Soma can read: Canvas shows it as
 * https, but calendar apps and some phones hand over webcal or http. null when
 * it isn't a Canvas calendar link, so it's never sent anywhere.
 */
export function cleanLink(pasted: string): string | null {
  const found = /(?:webcals?|https?):\/\/\S+/i.exec(pasted.trim())?.[0] ?? pasted.trim();
  try {
    const url = new URL(found.replace(/^(webcals?|http):/i, 'https:'));
    return url.protocol === 'https:' && /\/feeds\/calendars\/user_[^/]+\.ics$/i.test(url.pathname) ? `https://${url.host}${url.pathname}` : null;
  } catch { return null; }
}

// ── Orientation and training ────────────────────────────────────────────────

// Whole phrases, so a real class ("Drugs and the Brain") isn't caught by a word.
const EXTRA = /\b(orientation|onboarding|golden bear (prep|advising)|first[- ]year advising|advising (first|transfer|new)|bear pact|party ?safe|alcohol ?edu|alcohol and other drugs?|hazing|(sexual|gender)[- ](violence|harassment|assault|misconduct)|(violence|harassment|hazing) prevention|title ix|(safety|compliance|required|mandatory|annual|online) training|training (module|hub|requirement)s?|approaching stanford|new student (hub|guide|program)s?)\b/i;
const TERM = /\b(fa|fl|sp|su|wi|fall|spring|summer|winter)[ -]?'?(20)?\d\d\b|\b20\d\d\b/gi;
/** "PHYSICS 7A", "CS-170", "L&S C70U": a department and number, once the term is out of the way. */
const NUMBERED = /\b[a-z&]{2,}[\s-]*[a-z]?\d{1,3}[a-z]{0,2}\b/i;

/** Orientation, advising and required training run through Canvas like classes, but nobody plans study time for them. */
export const isExtraCourse = (name: string, code = '') =>
  EXTRA.test(name) && ![name, code].some(s => NUMBERED.test(s.replace(TERM, ' ')));

// ── From the server's answer ────────────────────────────────────────────────

/** Canvas gives work due at 11:59 PM as a day with no time: 11:59 PM where the student is. */
const dueMoment = (due: string) => /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(`${due}T23:59:00`).toISOString() : due;
const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const id = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
const when = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null;
const rows = (v: unknown, max: number) => Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').slice(0, max) : [];

/** One read of the link, with what changed since the last one. */
export function feedFrom(raw: unknown, link: FeedLink, prev: CanvasFeed | null, now = new Date()): CanvasFeed | null {
  const r = raw as Record<string, unknown> | null;
  const host = text(r?.host, 200);
  if (!r || !/^[a-z0-9.-]+$/.test(host)) return null;
  const at = now.toISOString(), before = prev?.host === host ? prev : null;
  const page = (v: unknown) => { const u = text(v, 500); return u.startsWith(`https://${host}/`) ? u : ''; };

  const courses: FeedCourse[] = rows(r.courses, 60).flatMap(c => {
    const cid = id(c.id), code = text(c.code, 200);
    let name = text(c.name, 300);
    if (cid === null || !name) return [];
    // The full name comes from the news feed; a read without it keeps the one it had.
    const known = before?.courses.find(x => x.id === cid);
    if (r.news !== true && known) name = known.name;
    return [{ id: cid, name, code, ...(isExtraCourse(name, code) ? { extra: true } : {}) }];
  });
  const names = new Map(courses.map(c => [c.id, c.name]));
  const assignments: FeedWork[] = rows(r.assignments, 1500).flatMap(a => {
    const aid = id(a.id), courseId = id(a.courseId), name = text(a.name, 300), due = when(a.dueAt);
    if (aid === null || courseId === null || !names.has(courseId) || !name) return [];
    return [{ id: aid, courseId, name, dueAt: due && dueMoment(due), description: text(a.description, 600), htmlUrl: page(a.htmlUrl) }];
  });
  // No news this time: what it gave before still holds.
  if (r.news !== true && before) {
    const now = new Map(assignments.map(a => [a.id, a]));
    for (const a of before.assignments) {
      const same = now.get(a.id);
      if (same) { same.description ||= a.description; same.name = a.name; }
      else if (!a.dueAt && names.has(a.courseId)) assignments.push(a);
    }
  }
  const fresh: FeedNews[] = rows(r.announcements, 60).flatMap(n => {
    const nid = id(n.id), courseId = id(n.courseId), postedAt = when(n.postedAt), title = text(n.title, 300);
    return nid !== null && courseId !== null && names.has(courseId) && postedAt && title
      ? [{ id: nid, courseId, title, message: text(n.message, 1000), postedAt, htmlUrl: page(n.htmlUrl),
        // On the first read an announcement is as new as the day it was posted, so an old one isn't news.
        seenAt: before ? before.announcements.find(b => b.id === nid)?.seenAt ?? at : postedAt }] : [];
  });

  // Canvas drops an announcement from the feed after a week; Soma keeps it for two.
  const announcements = [...fresh, ...(before?.announcements ?? []).filter(n => !fresh.some(f => f.id === n.id) && names.has(n.courseId))]
    .filter(n => +now - Date.parse(n.seenAt) < KEEP_NEWS);

  const change = (type: SnapshotChange['type'], x: { id: number; courseId: number; htmlUrl: string }, name: string, more: Partial<SnapshotChange> = {}): SnapshotChange =>
    ({ at, site: 'canvas', type, name, course: names.get(x.courseId) ?? '', url: x.htmlUrl, assignmentId: x.id, ...more });
  const old = new Map((before?.assignments ?? []).map(a => [a.id, a]));
  const found: SnapshotChange[] = [];
  if (before) for (const a of assignments) {
    const was = old.get(a.id);
    if (!was) { if (!a.dueAt || Date.parse(a.dueAt) > +now) found.push(change('new', a, a.name, { to: a.dueAt })); }
    else if (a.dueAt && was.dueAt && Date.parse(a.dueAt) !== Date.parse(was.dueAt)) found.push(change('due_moved', a, a.name, { from: was.dueAt, to: a.dueAt }));
  }
  for (const n of fresh) if (!before?.announcements.some(b => b.id === n.id)) found.push(change('announcement', n, n.title, { at: n.seenAt }));

  return {
    v: 1, host, readAt: at, connectedAt: link.connectedAt, extras: !!link.extras,
    courses, assignments, announcements,
    changes: [...found, ...(before?.changes ?? [])].filter(c => +now - Date.parse(c.at) < KEEP_NEWS).slice(0, 60),
  };
}

// ── What the rest of Soma reads ─────────────────────────────────────────────

/** The courses Soma plans for: not orientation or training, unless the student asked. */
export const feedCourses = (feed = getFeed()): DeepCourse[] =>
  (feed?.courses ?? []).filter(c => feed!.extras || !c.extra).map(c => ({ id: c.id, name: c.name, courseCode: c.code || c.name, weighted: false }));
/** The ones left out, to say so. */
export const leftOut = (feed = getFeed()): FeedCourse[] => feed && !feed.extras ? feed.courses.filter(c => c.extra) : [];

/** Courses with work due ahead or in the last two weeks: a class that ended isn't added as a new one. */
export function currentCourses(feed = getFeed(), now = Date.now()): DeepCourse[] {
  const active = new Set((feed?.assignments ?? []).filter(a => a.dueAt && Date.parse(a.dueAt) > now - 14 * DAY).map(a => a.courseId));
  return feedCourses(feed).filter(c => active.has(c.id));
}

const asAssignment = (a: FeedWork, courseName: string): CanvasAssignment => ({
  id: a.id, name: a.name, courseId: a.courseId, courseName, dueAt: a.dueAt ?? '', htmlUrl: a.htmlUrl,
  status: 'not_started', ...(a.description ? { description: a.description } : {}),
});

/**
 * Dated work for Deadlines, the plan and the AI. The link doesn't say what was
 * handed in, so anything already due when the student connected is left out:
 * a month of finished homework would all read as late.
 */
export function feedAssignments(feed = getFeed(), now = Date.now()): CanvasAssignment[] {
  if (!feed) return [];
  const names = new Map(feedCourses(feed).map(c => [c.id, c.name]));
  const since = Math.max(Date.parse(feed.connectedAt), now - 14 * DAY);
  return feed.assignments.flatMap(a => a.dueAt && names.has(a.courseId) && Date.parse(a.dueAt) >= since ? [asAssignment(a, names.get(a.courseId)!)] : []);
}

/** Work with no due date, from current courses. */
export function feedUndated(feed = getFeed(), now = Date.now()): CanvasAssignment[] {
  const names = new Map(currentCourses(feed, now).map(c => [c.id, c.name]));
  return (feed?.assignments ?? []).flatMap(a => !a.dueAt && names.has(a.courseId) ? [asAssignment(a, names.get(a.courseId)!)] : []);
}

export function feedAnnouncements(feed = getFeed()): DeepAnnouncement[] {
  const ids = new Set(feedCourses(feed).map(c => c.id));
  return (feed?.announcements ?? []).filter(n => ids.has(n.courseId));
}

export function feedChanges(feed = getFeed()): SnapshotChange[] {
  const names = new Set(feedCourses(feed).map(c => c.name));
  return (feed?.changes ?? []).filter(c => names.has(c.course));
}
