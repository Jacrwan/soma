/// <reference types="node" />
import { createClient } from '@supabase/supabase-js';
import { isRateLimited } from './_rateLimit';
import { isConnectedAppToken } from './_delegated';
import { safeFetch, SafeFetchError } from './_safeFetch';
import { htmlToText } from './_html';

const ALLOWED_ORIGINS = [
  'https://somastudy.app',
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5173'] : []),
];

// Canvas calendar feeds all share the same path shape regardless of which
// university hosts them — e.g. school.instructure.com, bruinlearn.ucla.edu,
// canvas.harvard.edu. The hostname is not a reliable signal, so we identify a
// Canvas feed by its path (/feeds/calendars/user_<token>.ics) and rely on
// safeFetch to keep the fetch away from anything internal.
const CANVAS_FEED_PATH_RE = /\/feeds\/calendars\/user_[^/]+\.ics$/i;

type FetchDeps = Pick<Parameters<typeof safeFetch>[1], 'fetchImpl' | 'lookup'>;

/**
 * The feed's text. The URL is the student's, so it is untrusted: it goes
 * through safeFetch (HTTPS, default port, public addresses only, every
 * redirect re-checked, size capped), the same guard the course-site import
 * uses. Until 2026-11-15 this route had its own weaker check: it followed
 * redirects without looking at where they led and had no size limit.
 */
export async function readFeed(icalUrl: string, deps: FetchDeps = {}): Promise<string> {
  let parsed: URL;
  try { parsed = new URL(icalUrl); } catch { throw new SafeFetchError('invalid_url'); }
  if (parsed.protocol !== 'https:') throw new SafeFetchError('https_required');
  if (!CANVAS_FEED_PATH_RE.test(parsed.pathname)) throw new SafeFetchError('not_a_canvas_feed');
  const page = await safeFetch(icalUrl, { accept: /^(text\/(calendar|plain)|application\/octet-stream)\b/, maxBytes: 5_000_000, timeoutMs: 25_000, ...deps });
  return page.body;
}

/**
 * The student's news feed on the same Canvas site: /feeds/users/<code>.atom,
 * opened by the same code as the calendar link. It has each course's full
 * name, assignment instructions, work with no due date, and recent
 * announcements, none of which the calendar carries. Null when Canvas doesn't
 * give it: the calendar alone is enough.
 */
export async function readNews(icalUrl: string, deps: FetchDeps = {}): Promise<string | null> {
  try {
    const url = new URL(icalUrl);
    url.pathname = url.pathname.replace(/\/feeds\/calendars\/(user_[^/]+)\.ics$/i, '/feeds/users/$1.atom');
    url.search = '';
    const page = await safeFetch(url.toString(), { accept: /^(application\/(atom\+)?xml|text\/(xml|plain))\b/, maxBytes: 5_000_000, timeoutMs: 15_000, ...deps });
    return page.body.includes('<feed') ? page.body : null;
  } catch { return null; }
}

/** What the student is told for each way reading the feed can fail. */
const NOT_THE_LINK = 'That isn’t a Canvas calendar link. It has /feeds/calendars/ in it and ends in .ics.';
const FEED_ERRORS: Record<string, string> = {
  invalid_url: NOT_THE_LINK,
  https_required: NOT_THE_LINK,
  not_a_canvas_feed: NOT_THE_LINK,
  private_address: NOT_THE_LINK,
  port_not_allowed: NOT_THE_LINK,
  credentials_in_url: NOT_THE_LINK,
  host_not_found: 'Soma couldn’t find that Canvas site. Check the link and try again.',
  unsupported_content_type: 'Canvas didn’t accept that link. Copy it again from your Canvas calendar.',
  too_large: 'That Canvas calendar is too large for Soma to read.',
  fetch_timeout: 'Canvas took too long to answer. Try again in a minute.',
};
const feedError = (code: string) => FEED_ERRORS[code]
  // Canvas answers a link that was reset, or copied in part, with a refusal.
  ?? (/^upstream_4\d\d$/.test(code) ? FEED_ERRORS.unsupported_content_type : 'Canvas isn’t answering right now. Try again in a minute.');

function applyCors(req: any, res: any): boolean {
  const origin = req.headers['origin'] as string | undefined;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

// ── iCal parser ──────────────────────────────────────────────────────────────

function unfold(raw: string): string {
  // RFC 5545: CRLF + single whitespace = line continuation
  return raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
}

function unescape(val: string): string {
  return val
    .replace(/\\n/g, '\n')
    .replace(/\\N/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parsePropLine(line: string): { name: string; value: string } | null {
  const colonIdx = line.indexOf(':');
  if (colonIdx < 0) return null;
  // Property name is everything before the first colon, minus any parameters
  const namePart = line.slice(0, colonIdx).split(';')[0].toUpperCase();
  const value = line.slice(colonIdx + 1);
  return { name: namePart, value };
}

function parseIcalDate(raw: string): string {
  const v = raw.trim();
  // DATE-TIME with Z: 20240118T045900Z
  const dtMatch = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (dtMatch) {
    const [, yr, mo, dy, hr, mi, se] = dtMatch;
    return `${yr}-${mo}-${dy}T${hr}:${mi}:${se}.000Z`;
  }
  // DATE only: 20240118. Canvas writes work due at 11:59 PM this way, with no
  // time zone. The day goes back as it is and the student's browser makes it
  // 11:59 PM there; read as UTC (until 2026-12-29) it came out as 3:59 PM in
  // California.
  const dMatch = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dMatch) return `${dMatch[1]}-${dMatch[2]}-${dMatch[3]}`;
  const other = new Date(v);
  return Number.isNaN(+other) ? '' : other.toISOString();
}

interface IcalEvent {
  uid: string;
  summary: string;
  dtstart: string;
  due: string;
  url: string;
  description: string;
}

function parseEvents(raw: string): IcalEvent[] {
  const unfolded = unfold(raw);
  const lines = unfolded.split(/\r?\n/);
  const events: IcalEvent[] = [];
  let inEvent = false;
  let current: Partial<IcalEvent> = {};

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      inEvent = false;
      if (current.uid && current.summary) {
        events.push({
          uid: current.uid,
          summary: unescape(current.summary),
          dtstart: current.dtstart ?? '',
          due: current.due || current.dtstart || '',
          url: current.url ?? '',
          description: unescape(current.description ?? ''),
        });
      }
      continue;
    }
    if (!inEvent) continue;

    const parsed = parsePropLine(line);
    if (!parsed) continue;
    const { name, value } = parsed;

    if (name === 'UID')         current.uid = value.trim();
    if (name === 'SUMMARY')     current.summary = value;
    if (name === 'DTSTART')     current.dtstart = parseIcalDate(value);
    if (name === 'DUE')         current.due = parseIcalDate(value);
    if (name === 'URL')         current.url = value.trim();
    if (name === 'DESCRIPTION') current.description = value;
  }

  return events;
}

// ── Map iCal events → CanvasAssignment ──────────────────────────────────────

function simpleHash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(31, h) + str.charCodeAt(i) | 0;
  }
  return Math.abs(h);
}

/**
 * Canvas's own ids, so an assignment is the same one the extension reads.
 * Canvas writes UID "event-assignment-123" and a URL ending
 * "?include_contexts=course_45&…#assignment_123". A student with their own due
 * date gets UID "event-assignment-override-9", where 9 is the override: the
 * URL has the assignment. (Until 2026-12-29 only "assignment_123" was looked
 * for in the UID, so every id was made up.)
 */
function extractIds(event: IcalEvent): { assignmentId: number; courseId: number } {
  const id = /#assignment_(\d+)/i.exec(event.url)?.[1]
    ?? /\/assignments\/(\d+)/.exec(event.url)?.[1]
    ?? /assignment[_-](\d+)/i.exec(event.uid)?.[1];
  const course = /\/courses\/(\d+)\//.exec(event.url)?.[1] ?? /course_(\d+)/.exec(event.url)?.[1];
  return { assignmentId: id ? Number(id) : simpleHash(event.uid), courseId: course ? Number(course) : 0 };
}

/** "Homework 3: Kinematics [PHYSICS 7A]": the title as the teacher wrote it, then the course code. */
function parseSummary(summary: string): { code: string; name: string } {
  const m = /^([\s\S]*?)\s*\[([^\]]+)\]\s*$/.exec(summary);
  return m && m[1].trim() ? { code: m[2].trim(), name: m[1].trim() } : { code: '', name: summary.trim() };
}

// ── The news feed (Atom) ─────────────────────────────────────────────────────

const unescapeXml = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&#x0*27;|&apos;/gi, "'").replace(/&amp;/g, '&');
const tag = (entry: string, name: string) => unescapeXml(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(entry)?.[1] ?? '').trim();
const MAX_TEXT = 1000;

export interface NewsAssignment { id: number; courseId: number; courseName: string; name: string; description: string; dated: boolean }
export interface NewsAnnouncement { id: number; courseId: number; title: string; message: string; postedAt: string }

/** The parts Soma uses: assignments and announcements. Everything else (pages, events, discussions) is left out. */
export function parseNews(xml: string): { assignments: NewsAssignment[]; announcements: NewsAnnouncement[] } {
  const assignments: NewsAssignment[] = [], announcements: (NewsAnnouncement & { raw: string })[] = [];
  const names = new Map<number, string>();
  // Split, not matched: an unclosed entry costs no more than its length.
  for (const part of xml.split('<entry>').slice(1)) {
    const entry = part.slice(0, 200_000).split('</entry>')[0];
    const href = unescapeXml(/<link[^>]*\bhref="([^"]*)"/.exec(entry)?.[1] ?? '');
    const at = /\/courses\/(\d+)\/(assignments|discussion_topics)\/(\d+)/.exec(href);
    if (!at) continue;
    const courseId = Number(at[1]), id = Number(at[3]), title = tag(entry, 'title');
    if (at[2] === 'assignments') {
      // "Assignment, <course>: <name>", and the author of an assignment is its course.
      const courseName = tag(/<author>([\s\S]*?)<\/author>/.exec(entry)?.[1] ?? '', 'name').slice(0, 300);
      const cut = title.indexOf(`${courseName}: `);
      if (!courseName || cut < 0) continue;
      names.set(courseId, courseName);
      assignments.push({
        id, courseId, courseName, name: title.slice(cut + courseName.length + 2).trim().slice(0, 300),
        // The text opens with the due date ("Due: Sep 8 by 9:30am<br/>"), which the calendar gives exactly.
        description: htmlToText(tag(entry, 'content').replace(/^Due:[^<]*<br\s*\/?>/i, '')).slice(0, MAX_TEXT),
        dated: !/_none\s*<\/id>/.test(entry),
      });
    } else if (/^Announcement\b/i.test(title)) {
      const posted = new Date(tag(entry, 'published'));
      if (Number.isNaN(+posted)) continue;
      announcements.push({ id, courseId, title: '', raw: title, message: htmlToText(tag(entry, 'content')).slice(0, MAX_TEXT), postedAt: posted.toISOString() });
    }
  }
  return {
    assignments,
    // "Announcement and <course>: <title>". The course's name can have a colon in it, so it's cut by name when known.
    announcements: announcements.map(({ raw, ...n }) => {
      const course = names.get(n.courseId), cut = course ? raw.indexOf(`${course}: `) : -1;
      const title = cut >= 0 ? raw.slice(cut + course!.length + 2) : raw.slice(raw.indexOf(': ') + 2);
      return { ...n, title: title.trim().slice(0, 300) };
    }),
  };
}

// ── What goes back to the browser ────────────────────────────────────────────

/** The calendar and the news feed as courses, work and announcements. Pure, so it is tested without a server. */
export function buildFeed(icalText: string, newsText: string | null, host: string) {
  const news = newsText ? parseNews(newsText) : { assignments: [], announcements: [] };
  const details = new Map(news.assignments.map(a => [a.id, a]));
  const fullNames = new Map(news.assignments.map(a => [a.courseId, a.courseName]));
  const courses = new Map<number, { id: number; name: string; code: string }>();
  const work = new Map<number, { id: number; courseId: number; name: string; dueAt: string | null; description: string; htmlUrl: string }>();
  const url = (courseId: number, id: number) => `https://${host}/courses/${courseId}/assignments/${id}`;

  // The calendar reaches 30 days back and a year ahead, for the student's current courses.
  for (const e of parseEvents(icalText).sort((a, b) => a.due.localeCompare(b.due))) {
    if (!/assignment/i.test(e.uid) && !/assignments?[/_]\d/.test(e.url)) continue;
    if (!e.due) continue;
    const { assignmentId: id, courseId: known } = extractIds(e);
    const { code, name } = parseSummary(e.summary.slice(0, 500));
    const courseId = known || simpleHash(`course:${code || 'Canvas'}`);
    if (work.has(id)) continue;
    if (!courses.has(courseId)) courses.set(courseId, { id: courseId, name: fullNames.get(courseId) || code || 'Canvas', code });
    const more = details.get(id);
    work.set(id, { id, courseId, name: more?.name || name, dueAt: e.due, description: more?.description ?? '', htmlUrl: url(courseId, id) });
  }
  // Work with no due date is only in the news feed, and only counts in a course that has dated work.
  for (const a of news.assignments) {
    if (a.dated || work.has(a.id) || !courses.has(a.courseId)) continue;
    work.set(a.id, { id: a.id, courseId: a.courseId, name: a.name, dueAt: null, description: a.description, htmlUrl: url(a.courseId, a.id) });
  }
  return {
    host, news: newsText !== null,
    courses: [...courses.values()], assignments: [...work.values()],
    announcements: news.announcements.filter(n => courses.has(n.courseId)).map(n => ({ ...n, htmlUrl: `https://${host}/courses/${n.courseId}/discussion_topics/${n.id}` })),
  };
}

// ── Handler ──────────────────────────────────────────────────────────────────

export default async function handler(req: any, res: any) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Auth
  const authHeader = req.headers['authorization'] as string | undefined;
  const sbToken = authHeader?.replace('Bearer ', '') ?? '';
  if (!sbToken) return res.status(401).json({ error: 'Unauthorized' });

  const supabaseUrl = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: 'Server not configured' });
  }

  const supabase = createClient(
    supabaseUrl,
    serviceKey,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data: { user }, error: authError } = await supabase.auth.getUser(sbToken);
  if (authError || !user) return res.status(401).json({ error: 'Unauthorized' });

  // Rate limiting
  if (isConnectedAppToken(sbToken)) return res.status(403).json({ error: 'not_for_connected_apps' });
  if (isRateLimited(req, 'canvas-ical', { max: 30, windowMs: 60_000 })) {
    return res.status(429).json({ error: 'Rate limited' });
  }

  // Parse body
  let body = req.body as Record<string, unknown> | string | undefined;
  if (typeof body === 'string') {
    try { body = JSON.parse(body) as Record<string, unknown>; } catch { body = {}; }
  }
  body = body ?? {};
  const icalUrl = typeof body?.icalUrl === 'string' ? body.icalUrl.trim() : '';
  if (!icalUrl || icalUrl.length > 1000) return res.status(400).json({ error: NOT_THE_LINK });

  let icalText: string, newsText: string | null;
  try {
    [icalText, newsText] = await Promise.all([readFeed(icalUrl), readNews(icalUrl)]);
  } catch (e) {
    // A refused link is the student's to fix (400); Canvas being down isn't.
    if (e instanceof SafeFetchError) return res.status(/^upstream_4\d\d$/.test(e.code) ? 400 : e.status).json({ error: feedError(e.code) });
    // Never the URL: it opens the student's calendar.
    console.error('[canvas-ical] fetch failed:', e instanceof Error ? e.name : 'error');
    return res.status(502).json({ error: feedError('') });
  }
  if (!icalText.includes('BEGIN:VCALENDAR')) return res.status(400).json({ error: FEED_ERRORS.unsupported_content_type });

  return res.status(200).json(buildFeed(icalText, newsText, new URL(icalUrl).hostname.toLowerCase()));
}
