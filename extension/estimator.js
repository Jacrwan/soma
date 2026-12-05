// GENERATED from src/lib/estimator.ts by extension/build-estimator.mjs. Do not edit by hand.
var somaEstimator = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/lib/estimator.ts
  var estimator_exports = {};
  __export(estimator_exports, {
    ESTIMATOR_CONFIG: () => ESTIMATOR_CONFIG,
    GENERIC_RANGE: () => GENERIC_RANGE,
    METHOD_VERSION: () => METHOD_VERSION,
    TYPICAL_RANGES: () => TYPICAL_RANGES,
    assignmentKey: () => assignmentKey,
    canvasDirectory: () => canvasDirectory,
    estimateAssignment: () => estimateAssignment,
    estimateLine: () => estimateLine,
    estimateMany: () => estimateMany,
    formatRange: () => formatRange,
    groupKeyOf: () => groupKeyOf,
    isOutstanding: () => isOutstanding,
    kindOf: () => kindOf,
    median: () => median,
    minutesLabel: () => minutesLabel,
    normalizeHistory: () => normalizeHistory,
    originalEstimateOf: () => originalEstimateOf,
    recencyWeights: () => recencyWeights,
    shapeRange: () => shapeRange,
    targetOf: () => targetOf,
    usableSample: () => usableSample,
    weightedPercentile: () => weightedPercentile,
    workloadTotal: () => workloadTotal
  });
  var METHOD_VERSION = "range-v2";
  var ESTIMATOR_CONFIG = {
    minSessionMinutes: 5,
    maxSample: 8,
    minSample: 3,
    outlierFactor: 3,
    recencyDecay: 0.85,
    lowerPercentile: 0.25,
    upperPercentile: 0.75,
    displayStep: 15,
    planningStep: 5,
    planningPosition: 0.75,
    shortest: 15,
    longest: 600
  };
  var KINDS = [
    // Plurals too: Canvas group names ("Projects", "Labs") give the kind when a title doesn't.
    ["exam", /\b(exam|examen|midterm|final|test)s?\b/i],
    ["quiz", /\bquiz/i],
    ["lab", /\blabs?\b/i],
    ["project", /\bprojects?\b/i],
    ["discussion", /\b(discussion|forum)s?\b/i],
    ["essay", /\b(essay|paper|draft|reflection|response|report|write-?up)s?\b/i],
    ["homework", /\b(homework|hw|problem sets?|psets?|worksheets?)\b/i],
    ["reading", /\b(reading|chapter|ch\.)/i]
  ];
  var kindOf = (title) => KINDS.find(([, re]) => re.test(title))?.[0];
  var TYPICAL_RANGES = {
    exam: [120, 210],
    quiz: [30, 60],
    lab: [90, 150],
    project: [180, 300],
    discussion: [15, 45],
    essay: [120, 240],
    homework: [60, 120],
    reading: [30, 60]
  };
  var GENERIC_RANGE = [45, 75];
  var SITTING = / · \d+ of \d+$/;
  var baseTitle = (t) => t.replace(SITTING, "").trim();
  function endOf(s) {
    for (const t of [s.end_time, s.start_time]) {
      if (!t) continue;
      const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
      if (Number.isFinite(ms)) return ms;
    }
    const d = s.date ? Date.parse(`${s.date}T12:00:00Z`) : NaN;
    return Number.isFinite(d) ? d : 0;
  }
  function normalizeHistory(sessions, tasks, groupOf, config = ESTIMATOR_CONFIG) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const byCanvas = /* @__PURE__ */ new Map();
    const byTitle = /* @__PURE__ */ new Map();
    for (const t of tasks) {
      if (t.assignmentId && t.canvasHost) {
        const k2 = `${t.canvasHost}|${t.assignmentId}`;
        byCanvas.set(k2, [...byCanvas.get(k2) ?? [], t]);
      }
      const k = `${t.subjectId ?? ""}|${baseTitle(t.text)}`;
      byTitle.set(k, [...byTitle.get(k) ?? [], t]);
    }
    const taskFor = (s) => {
      if (s.todo_id) return byId.get(s.todo_id);
      if (s.canvas_host && s.canvas_assignment_id) {
        const hits2 = (byCanvas.get(`${s.canvas_host}|${s.canvas_assignment_id}`) ?? []).filter((t) => !s.canvas_course_id || !t.canvasCourseId || t.canvasCourseId === s.canvas_course_id);
        return hits2.length === 1 ? hits2[0] : void 0;
      }
      if (!s.task_text || !s.subject_id) return void 0;
      const hits = byTitle.get(`${s.subject_id}|${baseTitle(s.task_text)}`) ?? [];
      return hits.length === 1 ? hits[0] : void 0;
    };
    const seen = /* @__PURE__ */ new Set();
    const sums = /* @__PURE__ */ new Map();
    for (const s of sessions) {
      const minutes = Number(s.duration_seconds) / 60;
      if (!Number.isFinite(minutes) || minutes < config.minSessionMinutes) continue;
      if (s.id !== void 0 && s.id !== null) {
        const key = String(s.id);
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const task = taskFor(s);
      if (!task) continue;
      const at = endOf(s);
      const cur = sums.get(task.id);
      if (cur) {
        cur.minutes += minutes;
        cur.sessions += 1;
        cur.lastAt = Math.max(cur.lastAt, at);
      } else sums.set(task.id, { task, minutes, sessions: 1, lastAt: at });
    }
    const out = [];
    for (const { task, minutes, sessions: n, lastAt } of sums.values()) {
      if (task.status !== "done") continue;
      const title = baseTitle(task.text);
      const group = groupOf?.(task);
      out.push({
        taskId: task.id,
        subjectId: task.subjectId ?? null,
        title,
        kind: kindOf(title) ?? (group ? kindOf(group.name) : void 0),
        ...group ? { group: group.name, groupKey: group.key } : {},
        minutes,
        sessions: n,
        lastAt
      });
    }
    return out.sort(byRecency);
  }
  var byRecency = (a, b) => b.lastAt - a.lastAt || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0);
  function median(xs) {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function weightedPercentile(values, weights, p) {
    const pts = values.map((v, i) => [v, weights[i]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const total = pts.reduce((n, [, w]) => n + w, 0);
    let cum = 0;
    const pos = pts.map(([v, w]) => {
      cum += w;
      return [(cum - w / 2) / total, v];
    });
    if (p <= pos[0][0]) return pos[0][1];
    for (let i = 1; i < pos.length; i++) {
      const [p1, v1] = pos[i];
      if (p <= p1) {
        const [p0, v0] = pos[i - 1];
        return p1 === p0 ? v1 : v0 + (v1 - v0) * (p - p0) / (p1 - p0);
      }
    }
    return pos[pos.length - 1][1];
  }
  var recencyWeights = (n, decay = ESTIMATOR_CONFIG.recencyDecay) => Array.from({ length: n }, (_, i) => decay ** i);
  function shapeRange(low, high, config = ESTIMATOR_CONFIG) {
    const step = config.displayStep;
    let lower = Math.floor(low / step + 1e-9) * step;
    let upper = Math.ceil(high / step - 1e-9) * step;
    lower = Math.min(config.longest - step, Math.max(config.shortest, lower));
    upper = Math.min(config.longest, Math.max(lower + step, upper));
    const raw = lower + config.planningPosition * (upper - lower);
    const planning = Math.min(upper, Math.max(lower, Math.ceil(raw / config.planningStep - 1e-9) * config.planningStep));
    return { lowerMinutes: lower, upperMinutes: upper, planningMinutes: planning };
  }
  function usableSample(obs, config = ESTIMATOR_CONFIG) {
    const recent = [...obs].sort(byRecency).slice(0, config.maxSample);
    if (recent.length < config.minSample) return null;
    const m = median(recent.map((o) => o.minutes));
    const kept = recent.filter((o) => o.minutes <= config.outlierFactor * m);
    return kept.length >= config.minSample ? kept : null;
  }
  function confidenceOf(source, n, spread) {
    if (source === "typical" || source === "generic") return "low";
    if (n >= 5 && spread <= 0.5 && source !== "type") return "high";
    if (spread <= 1) return "medium";
    return "low";
  }
  var PLURAL = {
    exam: "exams",
    quiz: "quizzes",
    lab: "labs",
    project: "projects",
    discussion: "discussions",
    essay: "essays",
    homework: "homework assignments",
    reading: "readings"
  };
  var article = (kind) => kind === "homework" ? "homework" : `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
  function explain(source, n, target, kind, group) {
    switch (source) {
      case "course-group":
        return `Based on your last ${n} in ${group}`;
      case "course-type":
        return `Based on your last ${n} ${PLURAL[kind] ?? "assignments"}${target.subjectName ? ` in ${target.subjectName}` : ""}`;
      case "type":
        return `Based on your last ${n} ${PLURAL[kind] ?? "assignments"} across your courses`;
      case "typical":
        return `Typical for ${article(kind)}; Soma learns your pace`;
      default:
        return "General estimate; Soma learns your pace";
    }
  }
  function estimateAssignment(target, history, config = ESTIMATOR_CONFIG) {
    const group = target.groupKey ? target.group || void 0 : void 0;
    const kind = kindOf(target.title) ?? (target.group ? kindOf(target.group) : void 0);
    const pool = history.filter((o) => o.taskId !== target.taskId && Number.isFinite(o.minutes) && o.minutes > 0);
    const inCourse = target.subjectId ? pool.filter((o) => o.subjectId === target.subjectId) : [];
    const levels = [];
    if (group && target.subjectId) levels.push(["course-group", inCourse.filter((o) => o.groupKey === target.groupKey)]);
    if (kind) {
      if (target.subjectId) levels.push(["course-type", inCourse.filter((o) => o.kind === kind)]);
      levels.push(["type", pool.filter((o) => o.kind === kind)]);
    }
    for (const [source2, obs] of levels) {
      const sample = usableSample(obs, config);
      if (!sample) continue;
      const values = sample.map((o) => o.minutes);
      const weights = recencyWeights(sample.length, config.recencyDecay);
      const p25 = weightedPercentile(values, weights, config.lowerPercentile);
      const p50 = weightedPercentile(values, weights, 0.5);
      const p75 = weightedPercentile(values, weights, config.upperPercentile);
      const shaped = shapeRange(p25, p75, config);
      return {
        ...shaped,
        medianMinutes: p50,
        source: source2,
        sampleSize: sample.length,
        confidence: confidenceOf(source2, sample.length, p50 > 0 ? (p75 - p25) / p50 : Infinity),
        explanation: explain(source2, sample.length, target, kind, group),
        ...kind ? { kind } : {},
        methodologyVersion: METHOD_VERSION
      };
    }
    const [lo, hi] = kind ? TYPICAL_RANGES[kind] : GENERIC_RANGE;
    const source = kind ? "typical" : "generic";
    return {
      ...shapeRange(lo, hi, config),
      source,
      sampleSize: 0,
      confidence: "low",
      explanation: explain(source, 0, target, kind, group),
      ...kind ? { kind } : {},
      methodologyVersion: METHOD_VERSION
    };
  }
  var estimateMany = (targets, history, config = ESTIMATOR_CONFIG) => targets.map((t) => estimateAssignment(t, history, config));
  var groupKeyOf = (host, courseId, groupId) => `${host.toLowerCase()}|${courseId}|${groupId}`;
  var assignmentKey = (m) => `${m.host.toLowerCase()}|${m.courseId}|${m.assignmentId}`;
  function targetOf(m, subject) {
    return {
      taskId: m.todoId ?? null,
      title: m.title,
      subjectId: subject?.id ?? null,
      subjectName: subject?.name ?? "",
      ...m.groupName ? { group: m.groupName } : {},
      ...m.groupId ? { groupKey: groupKeyOf(m.host, m.courseId, m.groupId) } : {}
    };
  }
  function canvasDirectory(snapshots) {
    const byId = /* @__PURE__ */ new Map();
    const names = /* @__PURE__ */ new Map();
    for (const s of snapshots) {
      if (s.kind && s.kind !== "canvas") continue;
      const host = s.host.toLowerCase();
      for (const g of s.groups ?? []) names.set(groupKeyOf(host, g.courseId, g.id), g.name ?? "");
      for (const a of s.assignments ?? []) byId.set(a.id, [...byId.get(a.id) ?? [], { host, courseId: a.courseId, groupId: a.groupId }]);
    }
    const groupOf = (host, assignmentId) => {
      if (!assignmentId) return void 0;
      const hits = (byId.get(assignmentId) ?? []).filter((h) => !host || h.host === host.toLowerCase());
      if (hits.length !== 1 || !hits[0].groupId) return void 0;
      const key = groupKeyOf(hits[0].host, hits[0].courseId, hits[0].groupId);
      return { key, name: names.get(key) ?? "" };
    };
    return { groupOf, groupOfTask: (t) => groupOf(t.canvasHost, t.assignmentId) };
  }
  function isOutstanding(m, now) {
    if (m.published === false) return false;
    if (m.todoDone) return false;
    const s = m.submission ?? {};
    if (s.excused) return false;
    const handedIn = !!s.submittedAt || s.state === "submitted" || s.state === "graded" || s.state === "pending_review";
    if (handedIn && !s.redo) return false;
    if (m.lockAt && Date.parse(m.lockAt) < now) return false;
    const offline = !!m.submissionTypes?.length && m.submissionTypes.every((t) => OFFLINE.has(t));
    if (offline && m.dueAt && Date.parse(m.dueAt) < now) return false;
    return true;
  }
  var OFFLINE = /* @__PURE__ */ new Set(["none", "on_paper", "not_graded"]);
  function workloadTotal(items, within) {
    const seen = /* @__PURE__ */ new Set();
    let lower = 0, upper = 0, count = 0;
    for (const i of items) {
      if (seen.has(i.key) || !i.outstanding || !i.dueAt || within && !within(i.dueAt)) continue;
      if (!Number.isFinite(i.lowerMinutes) || !Number.isFinite(i.upperMinutes)) continue;
      seen.add(i.key);
      lower += i.lowerMinutes;
      upper += i.upperMinutes;
      count++;
    }
    return { lowerMinutes: lower, upperMinutes: upper, count };
  }
  var minutesLabel = (m) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`;
  function formatRange(e) {
    const { lowerMinutes: lo, upperMinutes: hi } = e;
    if (lo % 60 === 0 && hi % 60 === 0) return `${lo / 60}–${hi / 60}h`;
    return `${minutesLabel(lo)}–${minutesLabel(hi)}`;
  }
  var estimateLine = (e) => `${formatRange(e)} · ${e.explanation}`;
  var originalEstimateOf = (e, at) => ({
    low: e.lowerMinutes,
    high: e.upperMinutes,
    planning: e.planningMinutes,
    method: `${e.methodologyVersion}:${e.source}`,
    at
  });
  return __toCommonJS(estimator_exports);
})();
