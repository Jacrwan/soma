// Which Soma course a Canvas assignment belongs to: the same rules the app
// uses (subjectForCourse in src/lib/canvasDeepSync.ts), copied here because
// the extension has no build step. tests/extension-soma.spec.ts runs both and
// checks they agree, so a change to one must reach the other.
// How long it takes is extension/estimator.js (bundled from the app's
// src/lib/estimator.ts), not this file.

(() => {
  const g = typeof self !== 'undefined' ? self : globalThis;
  if (g.somaEstimate) return;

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

  g.somaEstimate = { subjectForCourse, sameCourse };
})();
