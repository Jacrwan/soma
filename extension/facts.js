// What a Canvas assignment page says about the assignment itself, worked out
// from Canvas's own API (no Soma needed): whether there's anything to prepare,
// whether it's done, how much of the course grade it's worth, and what score
// on it keeps (or lifts) the current letter. Pure functions, used by panel.js
// and checked in tests/extension-soma.spec.ts.

(() => {
  const g = typeof self !== 'undefined' ? self : globalThis;
  if (g.somaFacts) return;

  // Work with nothing to prepare: attendance, participation, a check-in.
  const NO_PREP = /\b(participation|attendance|attend|roll ?call|check-?in|sign-?in sheet|clicker|iclicker)\b/i;
  // Graded in class with nothing to hand in, but still worth preparing for.
  const STUDY = /\b(exam|examen|midterm|final|test|quiz|presentation|oral)s?\b/i;

  /** Nothing to prepare: participation-style items, or nothing to submit and nothing to study for. */
  function noPrep(a) {
    if (!a || !a.name) return false;
    if (NO_PREP.test(a.name)) return true;
    const types = Array.isArray(a.submission_types) ? a.submission_types : [];
    const nothingToHandIn = types.length > 0 && types.every(t => t === 'none' || t === 'not_graded');
    return nothingToHandIn && !STUDY.test(a.name);
  }

  /** Handed in, graded or excused (the same test as isTurnedIn in the app's canvasDeepSync). */
  function isDone(a) {
    const s = a && a.submission;
    if (!s) return false;
    return !!s.excused || !!s.submitted_at || ['submitted', 'graded', 'pending_review'].includes(s.workflow_state);
  }

  const counts = x => x && !x.omit_from_final_grade && typeof x.points_possible === 'number' && x.points_possible > 0;
  const graded = x => {
    const s = x.submission;
    return !!s && !s.excused && typeof s.score === 'number' && (s.workflow_state === 'graded' || s.posted_at || s.graded_at);
  };

  function find(groups, assignmentId) {
    for (const grp of groups || []) for (const x of grp.assignments || []) if (x.id === assignmentId) return { grp, x };
    return null;
  }

  /**
   * The share of the final grade this assignment is worth (0–1), or null.
   * Weighted courses: its group's weight (over all weights) times its points
   * over the group's points. Otherwise its points over all points.
   */
  function worth(groups, assignmentId, weighted) {
    const hit = find(groups, assignmentId);
    if (!hit || !counts(hit.x)) return null;
    const pts = xs => xs.filter(counts).reduce((n, x) => n + x.points_possible, 0);
    if (weighted) {
      const live = (groups || []).filter(grp => (grp.group_weight || 0) > 0 && pts(grp.assignments || []) > 0);
      const total = live.reduce((n, grp) => n + grp.group_weight, 0);
      if (!total || !(hit.grp.group_weight > 0)) return null;
      return (hit.grp.group_weight / total) * (hit.x.points_possible / pts(hit.grp.assignments));
    }
    const all = pts((groups || []).flatMap(grp => grp.assignments || []));
    return all ? hit.x.points_possible / all : null;
  }

  // Canvas's default grading scheme, when the course doesn't share its own.
  const CANVAS_SCALE = [['A', 94], ['A-', 90], ['B+', 87], ['B', 84], ['B-', 80], ['C+', 77], ['C', 74], ['C-', 70], ['D+', 67], ['D', 64], ['D-', 61], ['F', 0]].map(([letter, min]) => ({ letter, min }));

  /** A Canvas grading_scheme ([{ name, value }], value 0–1 or 0–100) as a scale, highest first. */
  function scaleFrom(scheme) {
    if (!Array.isArray(scheme) || !scheme.length) return CANVAS_SCALE;
    const big = scheme.some(s => s.value > 1);
    return scheme.map(s => ({ letter: String(s.name), min: big ? s.value : s.value * 100 })).sort((a, b) => b.min - a.min);
  }

  const letterFor = (percent, scale) => (scale.find(s => percent >= s.min - 1e-9) || {}).letter || null;

  /**
   * The running grade with this assignment scored at x (0–1, so 1 = full
   * marks), over graded work only, the way Canvas's current grade counts.
   * Returns a function of x, or null when nothing is graded yet.
   */
  function gradeWith(groups, assignmentId, weighted) {
    const hit = find(groups, assignmentId);
    if (!hit || !counts(hit.x)) return null;
    const P = hit.x.points_possible;
    const sums = (groups || []).map(grp => {
      const done = (grp.assignments || []).filter(x => x.id !== assignmentId && counts(x) && graded(x));
      return { grp, earned: done.reduce((n, x) => n + x.submission.score, 0), possible: done.reduce((n, x) => n + x.points_possible, 0) };
    });
    if (!sums.some(s => s.possible > 0)) return null;
    if (!weighted) {
      const E = sums.reduce((n, s) => n + s.earned, 0), Q = sums.reduce((n, s) => n + s.possible, 0);
      return { now: (E / Q) * 100, at: x => ((E + x * P) / (Q + P)) * 100 };
    }
    const live = sums.filter(s => (s.grp.group_weight || 0) > 0 && s.possible > 0);
    const W = live.reduce((n, s) => n + s.grp.group_weight, 0);
    if (!W || !(hit.grp.group_weight > 0)) return null;
    const now = live.reduce((n, s) => n + s.grp.group_weight * s.earned / s.possible, 0) / W * 100;
    const mine = sums.find(s => s.grp === hit.grp);
    const others = live.filter(s => s !== mine);
    const A = others.reduce((n, s) => n + s.grp.group_weight * s.earned / s.possible, 0);
    const Wx = others.reduce((n, s) => n + s.grp.group_weight, 0) + hit.grp.group_weight;
    return { now, at: x => (A + hit.grp.group_weight * (mine.earned + x * P) / (mine.possible + P)) / Wx * 100 };
  }

  /**
   * What this assignment needs for the current letter, and for the next one up
   * if that's within reach: [{ letter, percent, need, keep }], percent of its
   * points (rounded up) and need, the exact share of its points (0–1).
   * Empty when nothing is graded yet. A letter safe at any score gives
   * percent 0; one out of reach is left out (a lower letter is offered instead).
   */
  function needs(groups, assignmentId, weighted, scale = CANVAS_SCALE) {
    const g = gradeWith(groups, assignmentId, weighted);
    if (!g) return [];
    const at0 = g.at(0), at1 = g.at(1);
    const forMin = min => at1 === at0 ? (at0 >= min ? 0 : Infinity) : Math.max(0, (min - at0) / (at1 - at0) * 100);
    const current = letterFor(g.now, scale);
    const i = scale.findIndex(s => s.letter === current);
    if (i < 0) return [];
    const out = [];
    // Keep the current letter, or the best one still reachable below it.
    for (let j = i; j < scale.length; j++) {
      const p = forMin(scale[j].min);
      if (p <= 100) { out.push({ letter: scale[j].letter, percent: Math.ceil(p - 1e-6), need: p / 100, keep: j === i }); break; }
    }
    if (i > 0) {
      const p = forMin(scale[i - 1].min);
      if (p <= 100) out.push({ letter: scale[i - 1].letter, percent: Math.ceil(p - 1e-6), need: p / 100, keep: false, up: true });
    }
    return out;
  }

  /**
   * The current letter and, for it and every letter above it, the share of
   * this assignment's points it needs (need: 0–1; below 0 = safe whatever the
   * score, above 1 = out of reach on this alone). Null when nothing is graded.
   */
  function targets(groups, assignmentId, weighted, scale = CANVAS_SCALE) {
    const g = gradeWith(groups, assignmentId, weighted);
    if (!g) return null;
    const at0 = g.at(0), at1 = g.at(1);
    const current = letterFor(g.now, scale);
    const i = scale.findIndex(s => s.letter === current);
    if (i < 0) return null;
    const needFor = min => at1 === at0 ? (at0 >= min ? -1 : Infinity) : (min - at0) / (at1 - at0);
    const all = scale.map(s => ({ letter: s.letter, min: s.min, need: needFor(s.min) })).reverse();
    // letters: the current one and those above, lowest first; all: every letter on the scale, lowest first.
    return { current, percent: g.now, letters: all.slice(all.length - 1 - i), all };
  }

  g.somaFacts = { targets, noPrep, isDone, worth, needs, scaleFrom, letterFor, CANVAS_SCALE };
})();
