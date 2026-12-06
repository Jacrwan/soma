import type { CanvasAssignment } from '../types';
import { cleanFeatures, type ComplexityFeatures } from './estimateContent';

/**
 * Deep sync: what the Soma for Canvas extension (extension/) reads from the
 * student's own Canvas session, which the calendar feed doesn't carry —
 * assignment descriptions, points and group weights, whether it was
 * submitted, current grades, and announcements.
 *
 * The extension posts a snapshot to the open Soma tab; this module checks it
 * and keeps it. Everything in a snapshot came from a web page, so it is
 * untrusted: every field is type-checked and cut to length here, and the AI
 * context frames it as data, never instructions.
 *
 * Pure on purpose: storage.ts merges these into the feed's assignments, and
 * canvasExtension.ts (which imports storage) does the bridge and the saving.
 */

export const SNAPSHOT_VERSION = 1;

export interface DeepCourse {
  id: number;
  name: string;
  courseCode: string;
  term?: string;
  /** Current score in percent, when the student lets grades sync. */
  currentScore?: number | null;
  currentGrade?: string | null;
  /** Whether the course weights its assignment groups. */
  weighted: boolean;
}

export interface DeepGroup { id: number; courseId: number; name: string; weight: number }

export interface DeepAssignment {
  id: number;
  courseId: number;
  name: string;
  dueAt: string | null;
  htmlUrl: string;
  /** Plain text, already stripped of HTML by the extension and cut here. */
  description: string;
  pointsPossible: number | null;
  groupId: number | null;
  submittedAt: string | null;
  /** Canvas's submission state: unsubmitted, submitted, graded, pending_review. */
  workflowState: string;
  score: number | null;
  grade: string | null;
  missing: boolean;
  late: boolean;
  excused: boolean;
  /** Canvas's lock date (late work accepted until then); absent from snapshots synced before 2026-12-06, null when it has none. */
  lockAt?: string | null;
  /** How it's handed in ("on_paper", "online_quiz"…). Kept since 2026-12-06 (the extension always sent it). */
  submissionTypes?: string[];
  /** Counts derived from its content at sync (Stage 4A); never the content itself. */
  features?: ComplexityFeatures;
}

export interface DeepAnnouncement { id: number; courseId: number; title: string; message: string; postedAt: string; htmlUrl: string }

/**
 * Something that changed between two syncs of a site, worked out by the
 * extension (extension/common.js) and kept on the snapshot for 14 days.
 */
export interface SnapshotChange {
  at: string;
  site: 'canvas' | 'gradescope' | 'webassign';
  type: 'new' | 'due_moved' | 'graded' | 'announcement';
  name: string;
  course: string;
  url: string;
  assignmentId?: number;
  from?: string | null;
  to?: string | null;
  score?: number | null;
  maxScore?: number | null;
}

export interface CanvasSnapshot {
  kind: 'canvas';
  changes: SnapshotChange[];
  v: number;
  host: string;
  syncedAt: string;
  courses: DeepCourse[];
  groups: DeepGroup[];
  assignments: DeepAssignment[];
  announcements: DeepAnnouncement[];
  /** Courses whose assignments weren't all read (refused, or more than the extension reads); the forecast shows it as partial. */
  incomplete?: { courseId: number; reason: string }[];
  /**
   * Which Canvas student it was read as (Stage 4C): a one-way hash of the
   * site and the Canvas user id (extension/canvas.js ownerOf), never the id
   * itself. Two students on one Canvas site give different values, so a
   * site already connected to a Soma account doesn't take another student's
   * Canvas (canvasExtension.receive, soma-api accountSnapshots). Missing on
   * snapshots from before it, or when Canvas wouldn't say.
   */
  owner?: string;
}
/** A snapshot owner as canvas.js writes it: hex, nothing else. */
export const ownerOk = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{16,64}$/.test(v);

/**
 * Whether a snapshot the extension offers for a connected site is the same
 * Canvas student as the one this account connected (Stage 4C). Known on
 * both sides and different: no. Unknown on the account's side (saved before
 * owners existed): yes, and the account takes the new owner. Known on the
 * account's side but missing from the offer (an older extension): no, fail
 * closed. Pure.
 */
export function sameCanvasStudent(connectedOwner: string | undefined, offered: SourceSnapshot): boolean {
  if (!connectedOwner) return true;
  const o = (offered as { owner?: string }).owner;
  return !!o && o === connectedOwner;
}

// Caps: a snapshot is stored as one row and read into every AI prompt.
const MAX = { courses: 30, groups: 300, assignments: 3000, announcements: 60, description: 2000, message: 1500, name: 300 };
const LOCAL_KEY = 'soma_canvas_deep_sync';

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
const str = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const iso = (v: unknown): string | null => typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
/** Links go back to the Canvas site the snapshot came from, never elsewhere. */
const link = (v: unknown, host: string): string => {
  try { const u = new URL(String(v)); return u.protocol === 'https:' && u.host === host ? u.href : ''; } catch { return ''; }
};
const list = (v: unknown, max: number): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)).slice(0, max) : [];

/**
 * Gradescope, read from the student's own course pages (extension/gradescope.js).
 * Many courses take work there while Canvas shows nothing, or shows a linked
 * entry that never learns it was submitted.
 */
export interface GradescopeCourse { id: number; shortName: string; name: string; term?: string }
export interface GradescopeAssignment {
  id: number;
  courseId: number;
  name: string;
  dueAt: string | null;
  lateDueAt: string | null;
  htmlUrl: string;
  /** What the course page says: no submission, submitted, or a score posted. */
  status: 'not_submitted' | 'submitted' | 'graded';
  score: number | null;
  maxScore: number | null;
}
export interface GradescopeSnapshot {
  kind: 'gradescope';
  changes: SnapshotChange[];
  v: number;
  host: string;
  syncedAt: string;
  courses: GradescopeCourse[];
  assignments: GradescopeAssignment[];
}

/**
 * WebAssign, read from the student's class home page and each current
 * assignment's page (extension/webassign.js). Only current assignments: the
 * home page lists past ones by id alone.
 */
export interface WebassignAssignment {
  id: number;
  courseId: number;
  name: string;
  dueAt: string | null;
  htmlUrl: string;
  /** From the question parts: none answered, some, or all. */
  status: 'not_started' | 'in_progress' | 'complete';
  parts: number;
  answered: number;
  score: number | null;
  maxScore: number | null;
}
export interface WebassignSnapshot {
  kind: 'webassign';
  changes: SnapshotChange[];
  v: number;
  host: string;
  syncedAt: string;
  courses: { id: number; name: string }[];
  assignments: WebassignAssignment[];
}

export type SourceSnapshot = CanvasSnapshot | GradescopeSnapshot | WebassignSnapshot;
export const GRADESCOPE_HOST = 'www.gradescope.com';
export const WEBASSIGN_HOST = 'www.webassign.net';

/** A snapshot as the extension sent it, checked; null when it isn't one. */
export function normalizeSnapshot(raw: unknown): SourceSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const host = typeof r.host === 'string' && /^[a-z0-9.-]+(:\d+)?$/i.test(r.host) ? r.host.toLowerCase() : '';
  const syncedAt = iso(r.syncedAt);
  if (r.v !== SNAPSHOT_VERSION || !host || !syncedAt) return null;
  // Snapshots from before Gradescope have no kind: they are Canvas.
  if (r.kind === 'gradescope') return host === GRADESCOPE_HOST ? normalizeGradescope(r, syncedAt) : null;
  if (r.kind === 'webassign') return host === WEBASSIGN_HOST ? normalizeWebassign(r, syncedAt) : null;
  if (r.kind !== undefined && r.kind !== 'canvas') return null;

  const courses: DeepCourse[] = list(r.courses, MAX.courses).flatMap(c => {
    const id = num(c.id), name = str(c.name, MAX.name);
    if (id === null || !name) return [];
    const score = num(c.currentScore);
    return [{
      id, name, courseCode: str(c.courseCode, MAX.name) || name,
      ...(str(c.term, 100) ? { term: str(c.term, 100) } : {}),
      ...(score !== null ? { currentScore: Math.round(score * 10) / 10 } : {}),
      ...(str(c.currentGrade, 10) ? { currentGrade: str(c.currentGrade, 10) } : {}),
      weighted: c.weighted === true,
    }];
  });
  const courseIds = new Set(courses.map(c => c.id));
  const groups: DeepGroup[] = list(r.groups, MAX.groups).flatMap(g => {
    const id = num(g.id), courseId = num(g.courseId), weight = num(g.weight);
    return id !== null && courseId !== null && courseIds.has(courseId)
      ? [{ id, courseId, name: str(g.name, 120), weight: weight ?? 0 }] : [];
  });
  const assignments: DeepAssignment[] = list(r.assignments, MAX.assignments).flatMap(a => {
    const id = num(a.id), courseId = num(a.courseId), name = str(a.name, MAX.name);
    if (id === null || courseId === null || !courseIds.has(courseId) || !name) return [];
    return [{
      id, courseId, name,
      dueAt: iso(a.dueAt),
      htmlUrl: link(a.htmlUrl, host),
      description: str(a.description, MAX.description),
      pointsPossible: num(a.pointsPossible),
      groupId: num(a.groupId),
      submittedAt: iso(a.submittedAt),
      workflowState: str(a.workflowState, 30) || 'unsubmitted',
      score: num(a.score),
      grade: str(a.grade, 20) || null,
      missing: a.missing === true,
      late: a.late === true,
      excused: a.excused === true,
      ...('lockAt' in a ? { lockAt: iso(a.lockAt) } : {}),
      ...(Array.isArray(a.submissionTypes) ? { submissionTypes: (a.submissionTypes as unknown[]).filter((t): t is string => typeof t === 'string').slice(0, 6).map(t => t.slice(0, 40)) } : {}),
      ...(cleanFeatures(a.features) ? { features: cleanFeatures(a.features)! } : {}),
    }];
  });
  const announcements: DeepAnnouncement[] = list(r.announcements, MAX.announcements).flatMap(n => {
    const id = num(n.id), courseId = num(n.courseId), postedAt = iso(n.postedAt);
    if (id === null || courseId === null || !courseIds.has(courseId) || !postedAt) return [];
    return [{ id, courseId, title: str(n.title, MAX.name), message: str(n.message, MAX.message), postedAt, htmlUrl: link(n.htmlUrl, host) }];
  });
  const incomplete = list(r.incomplete, MAX.courses).flatMap(x => {
    const courseId = num(x.courseId);
    return courseId !== null && courseIds.has(courseId) ? [{ courseId, reason: str(x.reason, 20) || 'partial' }] : [];
  });
  // Cut here too: more assignments than Soma keeps is a partial list, said so.
  if (list(r.assignments, Infinity).length > MAX.assignments) for (const c of courses) if (!incomplete.some(x => x.courseId === c.id)) incomplete.push({ courseId: c.id, reason: 'too-many' });
  return { kind: 'canvas', v: SNAPSHOT_VERSION, host, syncedAt, courses, groups, assignments, announcements, changes: normalizeChanges(r.changes, host, 'canvas'), ...(incomplete.length ? { incomplete } : {}), ...(ownerOk(r.owner) ? { owner: r.owner } : {}) };
}

const CHANGE_TYPES = ['new', 'due_moved', 'graded', 'announcement'];

/** A snapshot's changes, checked like the rest of it. Its site is the snapshot's, whatever the entry says. */
function normalizeChanges(raw: unknown, host: string, site: SnapshotChange['site']): SnapshotChange[] {
  return list(raw, 50).flatMap(c => {
    const at = iso(c.at), name = str(c.name, MAX.name);
    if (!at || !name || !CHANGE_TYPES.includes(c.type as string)) return [];
    const assignmentId = num(c.assignmentId), score = num(c.score), maxScore = num(c.maxScore);
    return [{
      at, site, type: c.type as SnapshotChange['type'], name,
      course: str(c.course, 60), url: link(c.url, host),
      ...(assignmentId !== null ? { assignmentId } : {}),
      ...(c.from !== undefined ? { from: iso(c.from) } : {}),
      ...(c.to !== undefined ? { to: iso(c.to) } : {}),
      ...(score !== null ? { score } : {}),
      ...(maxScore !== null ? { maxScore } : {}),
    }];
  });
}

/** What changed across every site in the last `days`, newest first. */
export function recentChanges(days = 7, snapshots = getLocalSnapshots(), now = Date.now()): SnapshotChange[] {
  const since = now - days * 86_400_000;
  return Object.values(snapshots).flatMap(s => s.changes)
    .filter(c => Date.parse(c.at) >= since)
    .sort((a, b) => b.at.localeCompare(a.at));
}

function normalizeGradescope(r: Record<string, unknown>, syncedAt: string): GradescopeSnapshot {
  const host = GRADESCOPE_HOST;
  const courses: GradescopeCourse[] = list(r.courses, MAX.courses).flatMap(c => {
    const id = num(c.id), shortName = str(c.shortName, MAX.name), name = str(c.name, MAX.name);
    if (id === null || !(shortName || name)) return [];
    return [{ id, shortName: shortName || name, name: name || shortName, ...(str(c.term, 100) ? { term: str(c.term, 100) } : {}) }];
  });
  const courseIds = new Set(courses.map(c => c.id));
  const STATUSES = ['not_submitted', 'submitted', 'graded'];
  const assignments: GradescopeAssignment[] = list(r.assignments, MAX.assignments).flatMap(a => {
    const id = num(a.id), courseId = num(a.courseId), name = str(a.name, MAX.name);
    if (id === null || courseId === null || !courseIds.has(courseId) || !name) return [];
    return [{
      id, courseId, name,
      dueAt: iso(a.dueAt), lateDueAt: iso(a.lateDueAt),
      htmlUrl: link(a.htmlUrl, host),
      status: (STATUSES.includes(a.status as string) ? a.status : 'not_submitted') as GradescopeAssignment['status'],
      score: num(a.score), maxScore: num(a.maxScore),
    }];
  });
  return { kind: 'gradescope', v: SNAPSHOT_VERSION, host, syncedAt, courses, assignments, changes: normalizeChanges(r.changes, host, 'gradescope') };
}

function normalizeWebassign(r: Record<string, unknown>, syncedAt: string): WebassignSnapshot {
  const host = WEBASSIGN_HOST;
  const courses = list(r.courses, MAX.courses).flatMap(c => {
    const id = num(c.id), name = str(c.name, MAX.name);
    return id !== null && name ? [{ id, name }] : [];
  });
  const courseIds = new Set(courses.map(c => c.id));
  const STATUSES = ['not_started', 'in_progress', 'complete'];
  const assignments: WebassignAssignment[] = list(r.assignments, MAX.assignments).flatMap(a => {
    const id = num(a.id), courseId = num(a.courseId), name = str(a.name, MAX.name);
    if (id === null || courseId === null || !courseIds.has(courseId) || !name) return [];
    const parts = Math.max(0, num(a.parts) ?? 0), answered = Math.min(parts, Math.max(0, num(a.answered) ?? 0));
    return [{
      id, courseId, name, dueAt: iso(a.dueAt), htmlUrl: link(a.htmlUrl, host),
      status: (STATUSES.includes(a.status as string) ? a.status : 'not_started') as WebassignAssignment['status'],
      parts, answered, score: num(a.score), maxScore: num(a.maxScore),
    }];
  });
  return { kind: 'webassign', v: SNAPSHOT_VERSION, host, syncedAt, courses, assignments, changes: normalizeChanges(r.changes, host, 'webassign') };
}

// ── This browser's copy, by Canvas site ─────────────────────────────────────

export function getLocalSnapshots(): Record<string, SourceSnapshot> {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.values(raw).map(normalizeSnapshot).filter((s): s is SourceSnapshot => !!s).map(s => [s.host, s]));
  } catch { return {}; }
}

export const canvasSnapshots = (all = getLocalSnapshots()) =>
  Object.values(all).filter((s): s is CanvasSnapshot => s.kind === 'canvas');

/**
 * Which Canvas site and course an assignment id belongs to, from the synced
 * snapshots: only when exactly one site has it (ids repeat across schools'
 * sites). Undefined otherwise; never a guess (estimationRecords.ts).
 */
export function canvasOriginOf(assignmentId: number, all = getLocalSnapshots()): { host: string; courseId: number } | undefined {
  const hits = canvasSnapshots(all).flatMap(s => s.assignments.filter(a => a.id === assignmentId).map(a => ({ host: s.host, courseId: a.courseId })));
  return hits.length === 1 ? hits[0] : undefined;
}

export function setLocalSnapshot(snapshot: SourceSnapshot) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...getLocalSnapshots(), [snapshot.host]: snapshot })); } catch { /* full or blocked: the server copy remains */ }
}

export function removeLocalSnapshot(host: string) {
  const rest = getLocalSnapshots();
  delete rest[host];
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(rest)); } catch { /* blocked: nothing kept */ }
}

export function clearLocalSnapshots() {
  try { localStorage.removeItem(LOCAL_KEY); } catch { /* nothing to clear */ }
}

// ── Merging into the feed's assignments ─────────────────────────────────────

/** Handed in, graded or excused: the work is done whatever the plan says. */
export const isTurnedIn = (a: DeepAssignment) =>
  a.excused || !!a.submittedAt || a.workflowState === 'submitted' || a.workflowState === 'graded' || a.workflowState === 'pending_review';

function enrich(base: CanvasAssignment | undefined, a: DeepAssignment, s: CanvasSnapshot): CanvasAssignment {
  const course = s.courses.find(c => c.id === a.courseId);
  const group = s.groups.find(g => g.id === a.groupId);
  return {
    id: a.id,
    host: s.host.toLowerCase(),
    name: base?.name ?? a.name,
    courseId: a.courseId,
    // The feed's course name is the one Subjects were made from; keep it.
    courseName: base?.courseName || course?.name || '',
    dueAt: a.dueAt ?? base?.dueAt ?? '',
    htmlUrl: a.htmlUrl || base?.htmlUrl || '',
    status: isTurnedIn(a) ? 'done' : base?.status ?? 'not_started',
    description: a.description || base?.description,
    submittedAt: a.submittedAt,
    score: a.score,
    pointsPossible: a.pointsPossible,
    ...(group ? { groupName: group.name, ...(course?.weighted ? { groupWeight: group.weight } : {}) } : {}),
    missing: a.missing,
    late: a.late,
    deepSynced: true,
  };
}

/**
 * The feed's assignments with what deep sync knows about each, plus dated
 * assignments the feed left out (Canvas omits some, such as ones without a
 * calendar entry). Due dates from the last two weeks on, so a whole
 * semester's history doesn't land on Deadlines.
 */
export function mergeDeepSync(feed: CanvasAssignment[], snapshots = getLocalSnapshots(), now = new Date()): CanvasAssignment[] {
  const all = Object.values(snapshots);
  if (!all.length) return feed;
  // One entry per site and assignment (Stage 4E H2): the same id on two
  // schools' Canvas sites is two assignments. The calendar feed names no
  // site, so a feed item is enriched only when one site has its id.
  const deep = new Map<string, { a: DeepAssignment; s: CanvasSnapshot }>();
  const byId = new Map<number, string[]>();
  for (const s of canvasSnapshots(snapshots)) for (const a of s.assignments) {
    const key = `${s.host.toLowerCase()}|${a.id}`;
    if (!deep.has(key)) byId.set(a.id, [...(byId.get(a.id) ?? []), key]);
    deep.set(key, { a, s });
  }
  // With two sites for its id the feed item can't say which it is: the sites'
  // own entries stand for it (each with its site), never merged into one.
  const used = new Set<string>();
  const merged = feed.flatMap(f => {
    const keys = byId.get(f.id) ?? [];
    if (!keys.length) return [f];
    if (keys.length > 1) return [];
    used.add(keys[0]);
    const d = deep.get(keys[0])!;
    return [enrich(f, d.a, d.s)];
  });
  const since = now.getTime() - 14 * 86_400_000;
  for (const [key, { a, s }] of deep) {
    if (used.has(key) || !a.dueAt || Date.parse(a.dueAt) < since) continue;
    merged.push(enrich(undefined, a, s));
  }
  const courses = canvasCoursesIn(merged, canvasSnapshots(snapshots));
  for (const g of all) if (g.kind === 'gradescope') mergeGradescope(merged, g, since, courses);
  for (const w of all) if (w.kind === 'webassign') mergeWebassign(merged, w, courses);
  return merged;
}

/**
 * Canvas work with no due date that isn't handed in, graded or excused
 * (2026-11-30: Physics HW10 had no date on bCourses, so no page showed it).
 * Only from courses with dated work in the last 60 days or ahead, so
 * orientation and training courses don't fill the list. Kept apart from
 * mergeDeepSync: every reader of that list counts on a due date.
 */
export function undatedWork(snapshots = getLocalSnapshots(), now = new Date()): CanvasAssignment[] {
  const out: CanvasAssignment[] = [];
  const since = now.getTime() - 60 * 86_400_000;
  for (const s of canvasSnapshots(snapshots)) {
    const active = new Set(s.assignments.filter(a => a.dueAt && Date.parse(a.dueAt) >= since).map(a => a.courseId));
    for (const a of s.assignments) {
      if (a.dueAt || isTurnedIn(a) || a.score != null || !active.has(a.courseId)) continue;
      out.push(enrich(undefined, a, s));
    }
  }
  return out;
}

// ── Gradescope ──────────────────────────────────────────────────────────────

// Departments spelled differently on the two sites.
const NOT_DEPT = new Set(['fall', 'spring', 'summer', 'winter', 'fa', 'sp', 'su', 'wi', 'term', 'semester', 'quarter', 'section', 'sec', 'lec', 'lecture', 'lab', 'dis', 'disc', 'discussion', 'sem', 'seminar', 'group', 'week', 'unit', 'chapter', 'part']);
const DEPT_ALIASES: Record<string, string> = { compsci: 'cs', computerscience: 'cs', comsci: 'cs', phys: 'physics', mathematics: 'math', eleng: 'ee', chem: 'chemistry' };

/**
 * The department-and-number pairs a course name could mean: "PHYSICS 7A - LEC
 * 001" gives physics 7a (and lec 001); "Computer Science 61A" gives science
 * 61a and computerscience 61a.
 */
function courseParts(name: string): { dept: string; num: string }[] {
  const out: { dept: string; num: string }[] = [];
  // Dashes and underscores separate parts too: "CS-170-1", "FA26_CS_170_1".
  for (const m of name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').matchAll(/(?:([a-z]+)\s+)?([a-z]+)\s*(\d+[a-z]*)\b/g)) {
    // "Fall 2026", "LEC 001", "FA26" name the term or section, not the course.
    if (NOT_DEPT.has(m[2]) || /^(19|20)\d\d$/.test(m[3])) continue;
    for (const raw of [m[2], m[1] && !NOT_DEPT.has(m[1]) ? m[1] + m[2] : '']) {
      if (raw) out.push({ dept: DEPT_ALIASES[raw] ?? raw, num: m[3] });
    }
  }
  return out;
}

/**
 * "PHYSICS 7A - LEC 001 - Fall 2026" and "Physics 7A" are one course, and so
 * are "BIO 101" and "Biology 101": the same number, and one department name
 * is the other or starts it.
 */
export function sameCourse(a: string, b: string): boolean {
  const ys = courseParts(b);
  return courseParts(a).some(x => ys.some(y => {
    if (x.num !== y.num) return false;
    const [short, long] = x.dept.length <= y.dept.length ? [x.dept, y.dept] : [y.dept, x.dept];
    return short === long || (short.length >= 2 && long.startsWith(short));
  }));
}

/**
 * The student's Soma course for a synced one, the same on every page: the
 * course linked to it by Canvas id (whatever the student renamed it), else one
 * with the same name, else one with the same department and number ("Physics
 * 5A" for "PHYSICS 5A - LEC 001 - Fall 2026"). The last is never an archived
 * course or one linked to another Canvas course, so last term's MATH 1A can't
 * take this term's work. A courseId of 0 means not known (Gradescope,
 * WebAssign, a change record).
 */
export function subjectForCourse<T extends { name: string; canvasCourseId?: number; archived?: boolean }>(
  subjects: T[], courseId: number, courseName: string,
): T | undefined {
  const linked = courseId ? subjects.find(s => s.canvasCourseId === courseId) : undefined;
  if (linked) return linked;
  const name = courseName.trim().toLowerCase();
  if (!name) return undefined;
  return subjects.find(s => s.name.trim().toLowerCase() === name)
    ?? subjects.find(s => !s.archived && (!courseId || !s.canvasCourseId) && sameCourse(s.name, courseName));
}

/**
 * The Canvas course a change record is about. The record carries only the
 * course's name, cut to 30 characters by the extension ("Learning about
 * Translation thr"), so the course is found from the synced assignment or
 * announcement it names, and only then by name.
 */
export function canvasCourseOfChange(c: SnapshotChange, snapshots = getLocalSnapshots()): DeepCourse | undefined {
  if (c.site !== 'canvas') return undefined;
  const canvas = canvasSnapshots(snapshots);
  const courses = canvas.flatMap(s => s.courses);
  const id = (c.assignmentId ? canvas.flatMap(s => s.assignments).find(a => a.id === c.assignmentId)?.courseId : undefined)
    ?? (c.type === 'announcement' ? canvas.flatMap(s => s.announcements).find(n => n.title === c.name)?.courseId : undefined);
  return courses.find(x => x.id === id)
    ?? courses.find(x => x.name === c.course || (!!c.course && x.name.startsWith(c.course)));
}

/** The Soma course for a change record (see canvasCourseOfChange). */
export function subjectForChange<T extends { name: string; canvasCourseId?: number; archived?: boolean }>(
  subjects: T[], c: SnapshotChange, snapshots = getLocalSnapshots(),
): T | undefined {
  const course = canvasCourseOfChange(c, snapshots);
  return subjectForCourse(subjects, course?.id ?? 0, course?.name ?? c.course);
}

const workName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** "Homework 4" in Canvas is "Homework 4" or "Homework 4: Kinematics" on Gradescope. */
export const sameWork = (a: string, b: string) => {
  const x = workName(a), y = workName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 5 && (long.startsWith(`${short} `) || long.endsWith(` ${short}`));
};

/**
 * Gradescope work into the list. A course that also takes it in Canvas (a
 * linked "external tool" assignment) keeps the Canvas entry, which learns it
 * was handed in; anything else is added as its own deadline, under the
 * Canvas course of the same department and number when there is one.
 */
function mergeGradescope(merged: CanvasAssignment[], g: GradescopeSnapshot, since: number, canvasCourses: CanvasCourseRef[]) {
  for (const a of g.assignments) {
    if (!a.dueAt) continue;
    const handedIn = a.status !== 'not_submitted';
    const due = Date.parse(a.lateDueAt ?? a.dueAt);
    // Old work only matters if it was never handed in and is still open.
    if (Date.parse(a.dueAt) < since && (handedIn || due < since)) continue;
    const course = g.courses.find(c => c.id === a.courseId);
    const home = course && canvasCourses.find(c => sameCourse(c.name, course.shortName) || sameCourse(c.name, course.name));
    const twin = home && merged.find(m => m.courseId === home.id && !m.platform && sameWork(m.name, a.name));
    if (twin) {
      twin.platform = 'gradescope';
      twin.htmlUrl = a.htmlUrl || twin.htmlUrl;
      twin.lateDueAt = a.lateDueAt ?? undefined;
      if (handedIn) twin.status = 'done';
      continue;
    }
    merged.push({
      // Negative, so it can never collide with a Canvas assignment id.
      id: -a.id,
      name: a.name,
      courseId: home?.id ?? 0,
      courseName: home?.name ?? course?.shortName ?? 'Gradescope',
      dueAt: a.dueAt,
      htmlUrl: a.htmlUrl,
      status: handedIn ? 'done' : 'not_started',
      pointsPossible: a.maxScore,
      score: a.score,
      platform: 'gradescope',
      ...(a.lateDueAt ? { lateDueAt: a.lateDueAt } : {}),
      deepSynced: true,
    });
  }
}

type CanvasCourseRef = { id: number; name: string };

/**
 * The Canvas courses a platform's work can join by name: those in the list
 * and those deep sync knows (a course whose only work is old isn't in the
 * list). Busiest first, so "PHYS 151" lands in PHYS-151-1, where the work is,
 * rather than its empty PHYS-151-LAB1 section.
 */
function canvasCoursesIn(merged: CanvasAssignment[], canvas: CanvasSnapshot[] = []): CanvasCourseRef[] {
  const work = new Map<number, number>();
  for (const a of merged) if (!a.platform) work.set(a.courseId, (work.get(a.courseId) ?? 0) + 1);
  for (const s of canvas) for (const a of s.assignments) work.set(a.courseId, (work.get(a.courseId) ?? 0) + 1);
  const byId = new Map<number, CanvasCourseRef>();
  // The feed's name first: it's the one Subjects were made from.
  for (const a of merged) if (a.courseName && !a.platform && !byId.has(a.courseId)) byId.set(a.courseId, { id: a.courseId, name: a.courseName });
  for (const s of canvas) for (const c of s.courses) if (!byId.has(c.id)) byId.set(c.id, { id: c.id, name: c.name });
  return [...byId.values()].sort((a, b) => (work.get(b.id) ?? 0) - (work.get(a.id) ?? 0));
}

/**
 * WebAssign work into the list, under the Canvas course with the same
 * department and number ("PHYS 151, Fall 2026" is PHYS-151-1). Done when
 * every question part has been answered; partly answered is in progress. A
 * Canvas entry with the same name (a linked assignment) takes that status
 * instead of a second row.
 */
function mergeWebassign(merged: CanvasAssignment[], w: WebassignSnapshot, canvasCourses: CanvasCourseRef[]) {
  for (const a of w.assignments) {
    if (!a.dueAt) continue;
    const course = w.courses.find(c => c.id === a.courseId);
    const home = course && canvasCourses.find(c => sameCourse(c.name, course.name));
    const status: CanvasAssignment['status'] = a.status === 'complete' ? 'done' : a.status === 'in_progress' ? 'in_progress' : 'not_started';
    const progress = a.parts ? `${a.answered} of ${a.parts} parts answered` : undefined;
    const twin = home && merged.find(m => m.courseId === home.id && !m.platform && sameWork(m.name, a.name));
    if (twin) {
      twin.platform = 'webassign';
      twin.htmlUrl = a.htmlUrl || twin.htmlUrl;
      if (status !== 'not_started') twin.status = status;
      if (progress) twin.progress = progress;
      continue;
    }
    merged.push({
      id: -a.id,
      name: a.name,
      courseId: home?.id ?? 0,
      courseName: home?.name ?? course?.name ?? 'WebAssign',
      dueAt: a.dueAt,
      htmlUrl: a.htmlUrl,
      status,
      pointsPossible: a.maxScore,
      score: a.score,
      platform: 'webassign',
      ...(progress ? { progress } : {}),
      deepSynced: true,
    });
  }
}
