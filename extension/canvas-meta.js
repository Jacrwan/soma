// Canvas assignments as Soma's estimator sees them (Stage 2, 2026-12-05).
// One record per assignment, the same shape as AssignmentMeta in the app's
// src/lib/estimator.ts, built from Canvas's own JSON API on this site with
// the student's Canvas session (GET only, same origin). The card (panel.js)
// and the Canvas-wide chips (chips.js) both use it, so every estimate path
// gets the same metadata. The page's HTML is only used to find which rows
// are assignments (their links), never for the data itself.

(() => {
  const g = typeof self !== 'undefined' ? self : globalThis;
  if (g.somaCanvasMeta) return;

  const TTL = 5 * 60 * 1000;
  const MAX_PAGES = 5;

  /** A Canvas assignment from the API, with its group's name → the canonical record. */
  function fromApi(a, { host, courseId, courseName, groupName }) {
    const s = a.submission;
    return {
      host, courseId: Number(courseId), assignmentId: Number(a.id), title: String(a.name || ''),
      ...(courseName ? { courseName } : {}),
      ...(a.assignment_group_id ? { groupId: Number(a.assignment_group_id), groupName: String(groupName || '') } : {}),
      dueAt: a.due_at || null,
      lockAt: a.lock_at || null,
      published: a.published !== false,
      ...(s && typeof s === 'object' ? { submission: { state: s.workflow_state, submittedAt: s.submitted_at || null, excused: s.excused === true, missing: s.missing === true, redo: s.redo_request === true } } : {}),
      submissionTypes: Array.isArray(a.submission_types) ? a.submission_types.map(String) : [],
      ...(a.quiz_id ? { quizId: Number(a.quiz_id) } : {}),
      ...(a.discussion_topic && a.discussion_topic.id ? { discussionId: Number(a.discussion_topic.id) } : {}),
    };
  }

  /** Only what the background needs to estimate (no submission or grade details leave the page). */
  const forEstimate = m => ({ courseId: m.courseId, assignmentId: m.assignmentId, title: m.title, courseName: m.courseName, groupId: m.groupId, groupName: m.groupName, dueAt: m.dueAt });

  const LINK = /\/courses\/(\d+)\/(assignments|quizzes|discussion_topics)\/(\d+)(?:[/?#]|$)/;
  /** Which assignment a link on this site points at: { courseId, type, id }, or null. */
  function linkOf(href, origin) {
    try {
      const u = new URL(href, origin);
      if (u.origin !== origin) return null;
      const m = LINK.exec(u.pathname + (u.pathname.endsWith('/') ? '' : '/'));
      if (!m) return null;
      return { courseId: Number(m[1]), type: { assignments: 'assignment', quizzes: 'quiz', discussion_topics: 'discussion' }[m[2]], id: Number(m[3]) };
    } catch { return null; }
  }

  async function getJson(url) {
    const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (!res.ok) { const err = new Error(`Canvas answered ${res.status}`); err.status = res.status; throw err; }
    const raw = await res.text();
    const m = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('Link') || '');
    return { body: JSON.parse(raw.replace(/^while\(1\);/, '')), next: m ? m[1] : null };
  }
  async function getAll(origin, path) {
    const out = [];
    let url = origin + path;
    for (let i = 0; url && i < MAX_PAGES; i++) {
      const { body, next } = await getJson(url);
      if (Array.isArray(body)) out.push(...body);
      try { url = next && new URL(next).origin === origin ? next : null; } catch { url = null; }
    }
    return out;
  }

  const courses = new Map();   // `${origin}|${courseId}` → { at, promise }
  let names = null;            // { origin, at, promise } → Map courseId → name

  /** The student's active courses' names (for matching a Soma course), once per few minutes. */
  function courseNames(origin) {
    if (names && names.origin === origin && Date.now() - names.at < TTL) return names.promise;
    const promise = getAll(origin, '/api/v1/courses?enrollment_state=active&per_page=100')
      .then(list => new Map(list.filter(c => c && c.id).map(c => [Number(c.id), String(c.name || '')])))
      .catch(() => new Map());
    names = { origin, at: Date.now(), promise };
    return promise;
  }

  /**
   * One course's assignments, indexed by assignment, quiz and discussion id.
   * One paged call (groups with their assignments and the student's
   * submission). A course Canvas won't show resolves to an empty index.
   */
  function course(origin, courseId) {
    const key = `${origin}|${courseId}`;
    const hit = courses.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.promise;
    const promise = Promise.all([
      getAll(origin, `/api/v1/courses/${courseId}/assignment_groups?include[]=assignments&include[]=submission&include[]=discussion_topic&exclude_response_fields[]=description&exclude_response_fields[]=rubric&per_page=50`),
      courseNames(origin),
    ]).then(([groups, nameOf]) => {
      const host = new URL(origin).host.toLowerCase();
      const index = new Map();
      for (const grp of groups) for (const a of grp.assignments || []) {
        if (!a || !a.id) continue;
        const m = fromApi(a, { host, courseId, courseName: nameOf.get(Number(courseId)), groupName: grp.name });
        index.set(`assignment:${m.assignmentId}`, m);
        if (m.quizId) index.set(`quiz:${m.quizId}`, m);
        if (m.discussionId) index.set(`discussion:${m.discussionId}`, m);
      }
      return { ok: true, index };
    }).catch(err => { courses.delete(key); return { ok: false, status: err && err.status, index: new Map() }; });
    courses.set(key, { at: Date.now(), promise });
    return promise;
  }

  /** Several courses, at most `limit` at a time (Canvas rate limits per user). */
  async function forCourses(origin, ids, limit = 3) {
    const list = [...new Set(ids)];
    const out = new Map();
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const id = list[next++];
        out.set(id, await course(origin, id));
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
    return out;
  }

  const find = (byCourse, link) => {
    const c = link && byCourse.get(link.courseId);
    return c ? c.index.get(`${link.type}:${link.id}`) || null : null;
  };

  /** Forget everything read from Canvas (sign-out, another account). */
  const forget = () => { courses.clear(); names = null; };

  g.somaCanvasMeta = { fromApi, forEstimate, linkOf, course, courseNames, forCourses, find, forget, TTL };
})();
