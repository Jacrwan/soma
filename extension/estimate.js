// How long a Canvas assignment will take, and which Soma course it belongs
// to: the same rules the app uses (src/lib/planIt.ts estimate, and
// subjectForCourse in src/lib/canvasDeepSync.ts), copied here because the
// extension has no build step. tests/extension-soma.spec.ts runs both on the
// same history and checks they agree, so a change to one must reach the other.

(() => {
  const g = typeof self !== 'undefined' ? self : globalThis;
  if (g.somaEstimate) return;

  const SITTING = / · \d+ of \d+$/;
  // Plurals too: Canvas group names ("Projects", "Labs") give the kind when a title doesn't.
  const KINDS = [
    ['exam', /\b(exam|examen|midterm|final|test)s?\b/i], ['quiz', /\bquiz/i], ['lab', /\blabs?\b/i],
    ['project', /\bprojects?\b/i], ['discussion', /\b(discussion|forum)s?\b/i],
    ['essay', /\b(essay|paper|draft|reflection|response|report|write-?up)s?\b/i],
    ['homework', /\b(homework|hw|problem sets?|psets?|worksheets?)\b/i], ['reading', /\b(reading|chapter|ch\.)/i],
  ];
  const kindOf = title => (KINDS.find(([, re]) => re.test(title)) || [])[0];
  const round = (n, to) => Math.max(to, Math.round(n / to) * to);
  const TYPICAL = { exam: 180, quiz: 45, lab: 120, project: 240, discussion: 30, essay: 180, homework: 90, reading: 45 };

  /**
   * `history` rows are timer_sessions ({ subject_id, task_text, duration_seconds }).
   * `groupOf(title)` names a task's Canvas assignment group, when known.
   * Past work in the same group, else of the same kind, else what that kind
   * usually takes, else an hour. Never the course average.
   */
  function estimate(target, history, groupOf) {
    const perTask = new Map();
    for (const h of history) {
      if (h.subject_id !== target.subjectId || !h.task_text || h.task_text === target.title) continue;
      const t = h.task_text.replace(SITTING, '');
      perTask.set(t, (perTask.get(t) || 0) + (h.duration_seconds || 0) / 60);
    }
    const tasks = [...perTask.entries()].filter(([, m]) => m >= 10);
    const avg = xs => xs.reduce((n, [, m]) => n + m, 0) / xs.length;
    const group = target.group || (groupOf && groupOf(target.title));
    if (group && groupOf) {
      const same = tasks.filter(([t]) => groupOf(t) === group);
      if (same.length) return { minutes: Math.min(600, round(avg(same), 15)), basis: `your last ${same.length === 1 ? 'one' : same.length} in ${group} took about that` };
    }
    const kind = kindOf(target.title);
    const alike = kind ? tasks.filter(([t]) => kindOf(t) === kind) : [];
    if (alike.length) return { minutes: Math.min(600, round(avg(alike), 15)), basis: `your last ${alike.length === 1 ? kind : `${alike.length} ${kind === 'quiz' ? 'quizze' : kind}s`} in ${target.subject} took about that` };
    const typical = kind || (group ? kindOf(group) : undefined);
    if (typical) return { minutes: TYPICAL[typical], basis: `typical for ${typical === 'homework' ? 'homework' : `${/^[aeiou]/.test(typical) ? 'an' : 'a'} ${typical}`}; Soma learns your pace as you focus` };
    return { minutes: 60, basis: 'a guess: Soma learns your pace as you focus' };
  }

  const NOT_DEPT = new Set(['fall', 'spring', 'summer', 'winter', 'fa', 'sp', 'su', 'wi', 'term', 'semester', 'quarter', 'section', 'sec', 'lec', 'lecture', 'lab', 'dis', 'disc', 'discussion', 'sem', 'seminar', 'group', 'week', 'unit', 'chapter', 'part']);
  const DEPT_ALIASES = { compsci: 'cs', computerscience: 'cs', comsci: 'cs', phys: 'physics', mathematics: 'math', eleng: 'ee', chem: 'chemistry' };

  function courseParts(name) {
    const out = [];
    for (const m of name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').matchAll(/(?:([a-z]+)\s+)?([a-z]+)\s*(\d+[a-z]*)\b/g)) {
      if (NOT_DEPT.has(m[2]) || /^(19|20)\d\d$/.test(m[3])) continue;
      for (const raw of [m[2], m[1] && !NOT_DEPT.has(m[1]) ? m[1] + m[2] : '']) {
        if (raw) out.push({ dept: DEPT_ALIASES[raw] || raw, num: m[3] });
      }
    }
    return out;
  }

  function sameCourse(a, b) {
    const ys = courseParts(b);
    return courseParts(a).some(x => ys.some(y => {
      if (x.num !== y.num) return false;
      const [short, long] = x.dept.length <= y.dept.length ? [x.dept, y.dept] : [y.dept, x.dept];
      return short === long || (short.length >= 2 && long.startsWith(short));
    }));
  }

  /** subjects rows: { id, name, canvas_course_id, archived }. */
  function subjectForCourse(subjects, courseId, courseName) {
    const linked = courseId ? subjects.find(s => s.canvas_course_id === courseId) : undefined;
    if (linked) return linked;
    const name = String(courseName || '').trim().toLowerCase();
    if (!name) return undefined;
    return subjects.find(s => s.name.trim().toLowerCase() === name)
      || subjects.find(s => !s.archived && (!courseId || !s.canvas_course_id) && sameCourse(s.name, courseName));
  }

  /** "1h 30m", "45m". */
  const minutesLabel = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;

  g.somaEstimate = { estimate, kindOf, subjectForCourse, sameCourse, minutesLabel };
})();
