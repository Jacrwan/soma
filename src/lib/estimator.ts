// Imports only estimateContent.ts (also pure), so extension/build-estimator.mjs
// can bundle both into extension/estimator.js, and tests can load it on its own.
import {
  classify, contentAdjustment, adjustmentLine, cleanFeatures,
  type ComplexityFeatures, type ContentAdjustment, type ContentConfig, CONTENT_CONFIG,
} from './estimateContent';
export {
  FEATURE_VERSION, CONTENT_CONFIG, contentText, extractFeatures, cleanFeatures, classify, contentAdjustment,
  adjustmentLine, featureStatus, problemCount, wordRequirement, pageRequirements, attachmentCount, deliverablesIn,
  revisionOf, measureFor, KNOWN_KINDS,
} from './estimateContent';
export type { ComplexityFeatures, ContentAdjustment, ContentInput, FeatureStatus, Measure, ClassifyInput } from './estimateContent';
import {
  ADAPTIVE_CONFIG, calibrationOf, comparableContext, residualCorrection,
  type AdaptiveConfig, type AdaptiveCorrection, type CalibrationObservation, type Ineligible, type SavedPrediction,
} from './estimateCalibration';
export { ADAPTIVE_CONFIG, ADAPTIVE_VERSION, COMPATIBLE_METHODS, calibrationOf, comparableContext, parseMethod, residualCorrection } from './estimateCalibration';
export type { AdaptiveConfig, AdaptiveCorrection, CalibrationObservation, CalibrationInput, Ineligible, ParsedMethod, SavedPrediction } from './estimateCalibration';

/**
 * Soma's assignment estimator (Stage 1, 2026-12-05). No AI: the same inputs
 * always give the same answer, and every answer says where it came from.
 *
 * One implementation for the app and the Chrome extension (bundled into
 * extension/estimator.js by `npm run build:extension-estimator`, like the
 * scheduler). It never reads a database, the network, sign-in state or
 * browser storage: callers gather the rows (data acquisition) and pass them in.
 *
 *   normalizeHistory  timer sessions + tasks → one observation per finished task
 *   estimateAssignment  target + observations → AssignmentEstimate (pure numbers)
 *   formatRange / estimateLine  AssignmentEstimate → what the student reads
 *
 * Method (METHOD_VERSION 'range-v2'; v2 = Canvas groups by id, not title):
 * 1. Sessions shorter than 5 minutes, or with no valid length, are left out.
 *    Each remaining session belongs to exactly one task: its saved todo_id,
 *    else its Canvas site + assignment id, else (sessions from before
 *    2026-12-05) the one task in the same course with the same title. A
 *    session that fits no task, or more than one, is left out. Sessions add
 *    up per task: three 30-minute sittings are one 90-minute observation.
 * 2. Only tasks marked done count: unfinished work isn't a finished length.
 * 3. Which past work: the same course and Canvas assignment group (by the
 *    group's id on its own Canvas site, never its name or a title), else the
 *    same kind of work (homework, essay, lab…) in the course, else that kind
 *    in any course. Each level needs 3 finished tasks after outliers go.
 *    Below that: the typical range for the kind, else a general range.
 * 4. The 8 most recent, by when their last session ended. A task longer
 *    than 3× the plain median of those is an outlier and left out.
 * 5. Weights: the newest gets 1, each older one RECENCY_DECAY (0.85) times
 *    the one after it (1, .85, .72, … .32 for the eighth). Gentle on purpose:
 *    with 3 to 8 points, a steep decay would let one assignment decide.
 * 6. Weighted percentiles, each point at the middle of its weight
 *    ((cumulative − w/2) / total), straight lines between points, flat
 *    beyond the ends. With equal weights this is the usual Hazen percentile.
 *    The range is the 25th to 75th; the 50th is the weighted median.
 * 7. Rounded outward to 15 minutes (lower down, upper up), at least 15
 *    minutes wide and at least 15 minutes long, at most 10 hours.
 * 8. Planning length (what the scheduler uses): lower + 0.75 × width, up to
 *    the next 5 minutes (the scheduler's step), inside the range.
 *    (range-v5: the middle, 0.5 × width.)
 *
 * range-v5 (2026-12-19), from a replay of real finished tasks (161, two
 * students) against the deployed planIt estimate: v4 planned at 0.75 of a
 * range whose actuals sat lower, skipped a course's own mixed history, and
 * fell back to fixed typical ranges well above these students' pace.
 * - Planning at the range's middle (planningPosition 0.5).
 * - A 'course' level after course-type, before type across courses: 3+
 *   finished tasks in the course of the same kind or of no kind (never a
 *   different kind: labs say nothing about readings).
 * - Typical/general ranges scaled by the student's pace (paceOf): the
 *   weighted median of actual ÷ typical middle over their 8 most recent,
 *   shrunk toward 1 by n/(n+3), bounded 0.5–2, from 3 finished tasks.
 * - The range is at least median × e^±q, q the weighted median of each past
 *   task's log distance from the median of the others (widened): a few
 *   tasks understate how much work varies. Only ever wider; the planning
 *   length stays the middle of the plain 25th–75th.
 * - A kind the student picked for a task whose name doesn't say
 *   (todos.chosen_kind, Task details) is used like any stated kind.
 *
 * range-v3 (Stage 4A, 2026-12-06) adds, for everyone, classification from
 * the task's own category, Spanish/Korean words, review/"final project"
 * fixes and Canvas structure (estimateContent.classify); and, only when the
 * caller passes { contentAware: true } (Pro, decided outside), one bounded
 * content ratio on top of the baseline range:
 * 9. The target's one measure (problems for homework, words or pages for an
 *    essay, pages to read, quiz questions) against the same measure in
 *    comparable finished work: same course + group, else course + kind,
 *    else kind; at least 3 that state it, the 8 most recent.
 * 10. ratio = (target / recency-weighted median)^(n / (n + 3)), kept within
 *    0.5×–2.5×; within ±10% it does nothing. The baseline's lower and upper
 *    are multiplied by it, then step 7–8 shape the range as before. The
 *    baseline is kept beside it (AssignmentEstimate.baseline).
 *
 * range-v4 (Stage 4B, 2026-12-06) adds, only with { adaptive: true } (Pro,
 * decided outside), one residual correction (estimateCalibration.ts):
 * 11. Calibration observations: finished tasks whose first prediction was
 *     saved before any of their logged work began, by a compatible method
 *     (range-v2/v3/v4), without a length the student set, actual / predicted
 *     centre within 0.25×–4×. One per task. The target never counts.
 * 12. Only predictions made the way the current one is: history-based (the
 *     baseline's own levels; never typical/generic) and with the same content
 *     context (a content ratio applied, or not). Levels: same course + group →
 *     course + kind → kind; ≥5; newest 20.
 * 13. factor = exp(weighted median of ln(actual / centre) × n / (n + 5)),
 *     within 0.75×–1.5×, neutral within ±8%. The pre-adaptive p25/p75 (after
 *     step 10) × factor, shaped by steps 7–8.
 *
 * Why nothing is counted twice: the baseline (steps 3–6) learns how long work
 * like this takes; the content ratio (9–10) scales for this assignment's size
 * against that same history; the correction (11–13) learns only how far
 * predictions made by those two steps missed, measured against the very
 * prediction that was shown (its pre-adaptive centre, which already contained
 * any content ratio). A student who is simply slow is already in the baseline,
 * so their past predictions were already slow and their residuals sit near 1:
 * no correction. Residuals of typical/generic predictions (which would mostly
 * say "you differ from typical", which history already knows) and of the
 * other content context are never used. The factor is recomputed from the
 * observations each time, applied once, and saved with the pre-adaptive range
 * (methodOf: ";pre=L/H/P") so later residuals are measured before it.
 */

export const METHOD_VERSION = 'range-v5';

/** Every tunable number, in one place. */
export const ESTIMATOR_CONFIG = {
  minSessionMinutes: 5,
  maxSample: 8,
  minSample: 3,
  outlierFactor: 3,
  recencyDecay: 0.85,
  lowerPercentile: 0.25,
  upperPercentile: 0.75,
  displayStep: 15,
  planningStep: 5,
  planningPosition: 0.5,
  /** range-v5: the typical/general range is scaled to the student's own pace once this many tasks are finished. */
  paceMinSample: 3,
  /** Shrinkage toward 1 for the pace factor: n / (n + paceShrink). */
  paceShrink: 3,
  paceMin: 0.5,
  paceMax: 2,
  /** range-v5: the course's finished work of this kind or no kind, before the kind across courses. */
  courseLevel: true,
  /** range-v5: widen the range to how far each past task fell from the others (leave-one-out), never narrow it. */
  looWiden: true,
  shortest: 15,
  longest: 600,
} as const;
export type EstimatorConfig = typeof ESTIMATOR_CONFIG;

// ── Classification (estimateContent.classify, range-v3) ─────────────────────

/** The kind of work a title names ("homework", "essay"…), if any. Title rules only. */
export const kindOf = (title: string): string | undefined => classify({ title });

/**
 * What a kind of work usually takes before Soma knows the student's pace, in
 * minutes, as a range. Fixed numbers, not learned. The old single guesses
 * (exam 3h, lab 2h, homework 1h 30m…) sit inside each range.
 */
export const TYPICAL_RANGES: Record<string, [number, number]> = {
  exam: [120, 210], quiz: [30, 60], lab: [90, 150], project: [180, 300],
  discussion: [15, 45], essay: [120, 240], homework: [60, 120], reading: [30, 60],
};
/** No kind to go on. */
export const GENERIC_RANGE: [number, number] = [45, 75];

const SITTING = / · \d+ of \d+$/;
const baseTitle = (t: string) => t.replace(SITTING, '').trim();

// ── Contract ────────────────────────────────────────────────────────────────

/** A timer_sessions row, as stored (snake_case). */
export type SessionRow = {
  id?: string | number;
  todo_id?: string | null;
  subject_id?: string | null;
  task_text?: string | null;
  duration_seconds?: number | null;
  date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  canvas_host?: string | null;
  canvas_course_id?: number | null;
  canvas_assignment_id?: number | null;
};

/** A task (todo) the sessions may belong to. */
export type TaskRow = {
  id: string;
  text: string;
  status?: string | null;
  subjectId?: string | null;
  assignmentId?: number | null;
  canvasHost?: string | null;
  canvasCourseId?: number | null;
  /** A category the student chose (classify step 1). Not todos.kind, which importers default to "homework". */
  kind?: string | null;
  /** Its first saved prediction (todos.original_estimate_*), for calibration (Stage 4B). */
  original?: SavedPrediction | null;
  /** A length the student set (todos.estimated_minutes). */
  estimatedMinutes?: number | null;
};

/** One finished task's total time: what the estimator learns from. */
export type Observation = {
  taskId: string;
  subjectId: string | null;
  title: string;
  kind?: string;
  /** Its Canvas assignment group's name (for explanations) and identity (site|course|group id). */
  group?: string;
  groupKey?: string;
  minutes: number;
  sessions: number;
  /** When its last session ended, ms since 1970 (UTC). Newer = more weight. */
  lastAt: number;
  /** When its logged work began (ms); absent when a session's time is only a day. */
  firstWorkAt?: number;
  /** What its Canvas content said (derived counts only), when synced. */
  features?: ComplexityFeatures;
  /** Stage 4B: its prediction-versus-actual, when eligible; else why not. */
  calibration?: CalibrationObservation;
  calibrationIssue?: Ineligible;
};

/** What is being estimated. */
export type EstimateTarget = {
  /** Its Soma task, if added: never learns from itself. */
  taskId?: string | null;
  title: string;
  subjectId?: string | null;
  subjectName?: string;
  /** Its Canvas assignment group: name ("Problem Sets") and identity (site|course|group id). */
  group?: string;
  groupKey?: string;
  /** A category the student chose: wins when known (classify step 1). */
  kind?: string | null;
  /** Its Canvas content's counts and how it's handed in. */
  features?: ComplexityFeatures;
  submissionTypes?: string[];
};

export type EstimateSource = 'course-group' | 'course-type' | 'course' | 'type' | 'typical' | 'generic';
export type EstimateConfidence = 'high' | 'medium' | 'low';

export type AssignmentEstimate = {
  lowerMinutes: number;
  upperMinutes: number;
  /** The one length the scheduler plans with. Inside the range. */
  planningMinutes: number;
  /** The weighted median, unrounded (history only). */
  medianMinutes?: number;
  source: EstimateSource;
  /** Distinct finished tasks used, never sessions. 0 for typical/generic. */
  sampleSize: number;
  confidence: EstimateConfidence;
  /** "Based on your last 5 in Problem Sets". */
  explanation: string;
  kind?: string;
  methodologyVersion: string;
  /** Content-aware only: the historical range before the content ratio (internal; never shown by default). */
  baseline?: { lowerMinutes: number; upperMinutes: number; planningMinutes: number };
  /** Content-aware only: the comparison behind it, applied or not. */
  content?: ContentAdjustment;
  /** Adaptive only: the range before the correction (baseline + content), and the correction, applied or not. */
  preAdaptive?: { lowerMinutes: number; upperMinutes: number; planningMinutes: number };
  adaptive?: AdaptiveCorrection;
};

/** What the canvas directory knows about an assignment. */
export type AssignmentInfo = { group?: CanvasGroup; features?: ComplexityFeatures; submissionTypes?: string[] };

// ── Normalization ───────────────────────────────────────────────────────────

/** Session times are saved without a zone in UTC; dates are local days. */
function endOf(s: SessionRow): number {
  for (const t of [s.end_time, s.start_time]) {
    if (!t) continue;
    const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
    if (Number.isFinite(ms)) return ms;
  }
  const d = s.date ? Date.parse(`${s.date}T12:00:00Z`) : NaN;
  return Number.isFinite(d) ? d : 0;
}

/** When a session's work began, ms; 0 when only its day is known. */
function startOf(s: SessionRow, minutes: number): number {
  const parse = (t: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
  if (s.start_time) { const ms = parse(s.start_time); if (Number.isFinite(ms)) return ms; }
  if (s.end_time) { const ms = parse(s.end_time); if (Number.isFinite(ms)) return ms - minutes * 60_000; }
  return 0;
}

/**
 * One observation per task that has finished, from its sessions. Raw rows
 * are not changed. `groupOf` gives a task's Canvas assignment group (see
 * canvasDirectory); without one, the task has no group (never guessed).
 */
export function normalizeHistory(
  sessions: SessionRow[], tasks: TaskRow[],
  infoOf?: (task: TaskRow) => AssignmentInfo | CanvasGroup | undefined,
  config: EstimatorConfig = ESTIMATOR_CONFIG,
): Observation[] {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const byCanvas = new Map<string, TaskRow[]>();
  const byTitle = new Map<string, TaskRow[]>();
  for (const t of tasks) {
    if (t.assignmentId && t.canvasHost) {
      const k = `${t.canvasHost}|${t.assignmentId}`;
      byCanvas.set(k, [...(byCanvas.get(k) ?? []), t]);
    }
    const k = `${t.subjectId ?? ''}|${baseTitle(t.text)}`;
    byTitle.set(k, [...(byTitle.get(k) ?? []), t]);
  }
  const taskFor = (s: SessionRow): TaskRow | undefined => {
    if (s.todo_id) return byId.get(s.todo_id);
    if (s.canvas_host && s.canvas_assignment_id) {
      const hits = (byCanvas.get(`${s.canvas_host}|${s.canvas_assignment_id}`) ?? [])
        .filter(t => !s.canvas_course_id || !t.canvasCourseId || t.canvasCourseId === s.canvas_course_id);
      return hits.length === 1 ? hits[0] : undefined;
    }
    // Before 2026-12-05: the one task in this course with this title.
    if (!s.task_text || !s.subject_id) return undefined;
    const hits = byTitle.get(`${s.subject_id}|${baseTitle(s.task_text)}`) ?? [];
    return hits.length === 1 ? hits[0] : undefined;
  };

  const seen = new Set<string>();
  const sums = new Map<string, { task: TaskRow; minutes: number; sessions: number; lastAt: number; firstAt: number }>();
  for (const s of sessions) {
    const minutes = Number(s.duration_seconds) / 60;
    if (!Number.isFinite(minutes) || minutes < config.minSessionMinutes) continue;
    // The same row twice (paged reads, a retry) counts once.
    if (s.id !== undefined && s.id !== null) {
      const key = String(s.id);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const task = taskFor(s);
    if (!task) continue;
    const at = endOf(s);
    const start = startOf(s, minutes);
    const cur = sums.get(task.id);
    // firstAt: when its logged work began; 0 once any session's time is only a day (unknown).
    if (cur) { cur.minutes += minutes; cur.sessions += 1; cur.lastAt = Math.max(cur.lastAt, at); cur.firstAt = cur.firstAt && start ? Math.min(cur.firstAt, start) : 0; }
    else sums.set(task.id, { task, minutes, sessions: 1, lastAt: at, firstAt: start });
  }

  const out: Observation[] = [];
  for (const { task, minutes, sessions: n, lastAt, firstAt } of sums.values()) {
    if (task.status !== 'done') continue;
    const title = baseTitle(task.text);
    const raw = infoOf?.(task);
    const info: AssignmentInfo | undefined = raw && 'key' in raw ? { group: raw } : raw;
    const group = info?.group;
    const kind = classify({ title, group: group?.name, userKind: task.kind, submissionTypes: info?.submissionTypes, features: info?.features });
    const cal = calibrationOf({
      taskId: task.id, subjectId: task.subjectId ?? null, ...(kind ? { kind } : {}), ...(group ? { groupKey: group.key } : {}),
      ...(task.assignmentId && task.canvasHost ? { assignmentKey: `${task.canvasHost.toLowerCase()}|${task.canvasCourseId ?? ''}|${task.assignmentId}` } : {}),
      original: task.original, estimatedMinutes: task.estimatedMinutes, actualMinutes: minutes, firstWorkAt: firstAt, completedAt: lastAt,
    });
    out.push({
      taskId: task.id, subjectId: task.subjectId ?? null, title, kind,
      ...(group ? { group: group.name, groupKey: group.key } : {}),
      ...(info?.features ? { features: info.features } : {}),
      minutes, sessions: n, lastAt, ...(firstAt ? { firstWorkAt: firstAt } : {}),
      ...(typeof cal === 'string' ? (task.original ? { calibrationIssue: cal } : {}) : { calibration: cal }),
    });
  }
  return out.sort(byRecency);
}

/** Newest first; ties by task id so the order never depends on input order. */
const byRecency = (a: Observation, b: Observation) => b.lastAt - a.lastAt || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0);

// ── Statistics (pure) ───────────────────────────────────────────────────────

/** Plain median. */
export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Weighted percentile `p` (0–1): points sorted by value sit at
 * (cumulative weight − own weight / 2) / total; linear between them, the
 * end values beyond the first and last point.
 */
export function weightedPercentile(values: number[], weights: number[], p: number): number {
  const pts = values.map((v, i) => [v, weights[i]] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const total = pts.reduce((n, [, w]) => n + w, 0);
  let cum = 0;
  const pos = pts.map(([v, w]) => { cum += w; return [(cum - w / 2) / total, v] as const; });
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

/** Weights for newest-first observations: 1, d, d², … */
export const recencyWeights = (n: number, decay: number = ESTIMATOR_CONFIG.recencyDecay) => Array.from({ length: n }, (_, i) => decay ** i);

/** A range in minutes, rounded outward, made a whole range, with its planning length. */
export function shapeRange(low: number, high: number, config: EstimatorConfig = ESTIMATOR_CONFIG): { lowerMinutes: number; upperMinutes: number; planningMinutes: number } {
  const step = config.displayStep;
  let lower = Math.floor(low / step + 1e-9) * step;
  let upper = Math.ceil(high / step - 1e-9) * step;
  lower = Math.min(config.longest - step, Math.max(config.shortest, lower));
  upper = Math.min(config.longest, Math.max(lower + step, upper));
  const raw = lower + config.planningPosition * (upper - lower);
  const planning = Math.min(upper, Math.max(lower, Math.ceil(raw / config.planningStep - 1e-9) * config.planningStep));
  return { lowerMinutes: lower, upperMinutes: upper, planningMinutes: planning };
}

/**
 * The 8 most recent, outliers (over 3× their plain median) out. Null when
 * fewer than 3 are left.
 */
export function usableSample(obs: Observation[], config: EstimatorConfig = ESTIMATOR_CONFIG): Observation[] | null {
  const recent = [...obs].sort(byRecency).slice(0, config.maxSample);
  if (recent.length < config.minSample) return null;
  const m = median(recent.map(o => o.minutes));
  const kept = recent.filter(o => o.minutes <= config.outlierFactor * m);
  return kept.length >= config.minSample ? kept : null;
}

/**
 * How much to trust it, from the evidence only: how many tasks, how close
 * they are to the target, how much they vary (IQR / median). Not a probability.
 */
function confidenceOf(source: EstimateSource, n: number, spread: number): EstimateConfidence {
  if (source === 'typical' || source === 'generic') return 'low';
  if (n >= 5 && spread <= 0.5 && source !== 'type') return 'high';
  if (spread <= 1) return 'medium';
  return 'low';
}

// ── Explanations ────────────────────────────────────────────────────────────

const PLURAL: Record<string, string> = {
  exam: 'exams', quiz: 'quizzes', lab: 'labs', project: 'projects', discussion: 'discussions',
  essay: 'essays', homework: 'homework assignments', reading: 'readings',
};
const article = (kind: string) => kind === 'homework' ? 'homework' : `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind}`;

function explain(source: EstimateSource, n: number, target: EstimateTarget, kind?: string, group?: string): string {
  switch (source) {
    case 'course-group': return `Based on your last ${n} in ${group}`;
    case 'course-type': return `Based on your last ${n} ${PLURAL[kind!] ?? 'assignments'}${target.subjectName ? ` in ${target.subjectName}` : ''}`;
    case 'course': return `Based on your last ${n} assignments${target.subjectName ? ` in ${target.subjectName}` : ' in this course'}`;
    case 'type': return `Based on your last ${n} ${PLURAL[kind!] ?? 'assignments'} across your courses`;
    case 'typical': return `Typical for ${article(kind!)}; Soma learns your pace`;
    default: return 'General estimate; Soma learns your pace';
  }
}

// ── The estimate ────────────────────────────────────────────────────────────

/**
 * How long the target will take, as a range. `history` is normalizeHistory's
 * output (or any observations). Deterministic: no clock, no randomness.
 */
export type EstimateOptions = {
  /** Content-aware adjustment (Pro, Stage 4A). The caller decides entitlement; the estimator never checks it. */
  contentAware?: boolean;
  /** Adaptive residual correction (Pro, Stage 4B). Same: decided by the caller. */
  adaptive?: boolean;
  content?: ContentConfig;
  adaptiveConfig?: AdaptiveConfig;
};

export function estimateAssignment(target: EstimateTarget, history: Observation[], config: EstimatorConfig = ESTIMATOR_CONFIG, options: EstimateOptions = {}): AssignmentEstimate {
  const group = target.groupKey ? target.group || undefined : undefined;
  const kind = classify({ title: baseTitle(target.title), group: target.group, userKind: target.kind, submissionTypes: target.submissionTypes, features: target.features });
  const pool = history.filter(o => o.taskId !== target.taskId && Number.isFinite(o.minutes) && o.minutes > 0);
  const inCourse = target.subjectId ? pool.filter(o => o.subjectId === target.subjectId) : [];

  const levels: [EstimateSource, Observation[]][] = [];
  if (group && target.subjectId) levels.push(['course-group', inCourse.filter(o => o.groupKey === target.groupKey)]);
  if (kind) {
    if (target.subjectId) levels.push(['course-type', inCourse.filter(o => o.kind === kind)]);
  }
  // The course's work that isn't a different kind: same kind, or no kind ("Week 3", "Problem 4").
  if (config.courseLevel && target.subjectId) levels.push(['course', inCourse.filter(o => !o.kind || !kind || o.kind === kind)]);
  if (kind) levels.push(['type', pool.filter(o => o.kind === kind)]);
  for (const [source, obs] of levels) {
    const sample = usableSample(obs, config);
    if (!sample) continue;
    const values = sample.map(o => o.minutes);
    const weights = recencyWeights(sample.length, config.recencyDecay);
    const p25raw = weightedPercentile(values, weights, config.lowerPercentile);
    const p50 = weightedPercentile(values, weights, 0.5);
    const p75raw = weightedPercentile(values, weights, config.upperPercentile);
    const [p25, p75] = config.looWiden ? widened(values, weights, p25raw, p50, p75raw) : [p25raw, p75raw];
    // The range shows the spread; the planning length stays the middle of the plain 25th–75th.
    const wide = shapeRange(p25, p75, config);
    const shaped = { ...wide, planningMinutes: Math.min(wide.upperMinutes, Math.max(wide.lowerMinutes, shapeRange(p25raw, p75raw, config).planningMinutes)) };
    const base: AssignmentEstimate = {
      ...shaped, medianMinutes: p50, source, sampleSize: sample.length,
      confidence: confidenceOf(source, sample.length, p50 > 0 ? (p75 - p25) / p50 : Infinity),
      explanation: explain(source, sample.length, target, kind, group),
      ...(kind ? { kind } : {}), methodologyVersion: METHOD_VERSION,
    };
    const withC = options.contentAware ? withContent(base, p25, p75, target, kind, group, levels, config, options.content) : { e: base, lo: p25, hi: p75 };
    return options.adaptive ? withAdaptive(withC.e, withC.lo, withC.hi, target, kind, group, pool, inCourse, config, options.adaptiveConfig) : withC.e;
  }
  const [lo, hi] = kind ? TYPICAL_RANGES[kind] : GENERIC_RANGE;
  const source: EstimateSource = kind ? 'typical' : 'generic';
  const pace = paceOf(pool, config);
  return {
    ...shapeRange(lo * pace, hi * pace, config), source, sampleSize: 0, confidence: 'low',
    explanation: explain(source, 0, target, kind, group) + (pace !== 1 ? ', scaled to your pace' : ''),
    ...(kind ? { kind } : {}), methodologyVersion: METHOD_VERSION,
  };
}

/**
 * Content-aware step (9–10 above). Comparable work: the same levels as the
 * baseline (group → course kind → kind), outliers out as usual, first level
 * with enough that state the measure. Nothing to compare: the baseline as it
 * was. Otherwise the baseline's unrounded p25/p75 times one ratio, shaped
 * the same way; the baseline is kept beside it.
 */
function withContent(
  base: AssignmentEstimate, p25: number, p75: number, target: EstimateTarget, kind: string | undefined, group: string | undefined,
  levels: [EstimateSource, Observation[]][], config: EstimatorConfig, content: ContentConfig = CONTENT_CONFIG,
): { e: AssignmentEstimate; lo: number; hi: number } {
  const same = { e: base, lo: p25, hi: p75 };
  if (!target.features) return same;
  for (const [source, obs] of levels) {
    const recent = [...obs].sort(byRecency);
    const m = recent.length ? median(recent.slice(0, config.maxSample).map(o => o.minutes)) : 0;
    const pool = recent.filter(o => o.minutes <= config.outlierFactor * m);
    const adj = contentAdjustment(target.features, kind, pool, config.recencyDecay, content);
    if (!adj) continue;
    const baseline = { lowerMinutes: base.lowerMinutes, upperMinutes: base.upperMinutes, planningMinutes: base.planningMinutes };
    if (!adj.applied) return { e: { ...base, baseline, content: adj }, lo: p25, hi: p75 };
    const shaped = shapeRange(p25 * adj.ratio, p75 * adj.ratio, config);
    return { e: { ...base, ...shaped, baseline, content: adj, explanation: adjustmentLine(adj, scopeOf(source, adj.comparable, target, kind, group)) }, lo: p25 * adj.ratio, hi: p75 * adj.ratio };
  }
  return same;
}

/**
 * Stage 4B step 11–13: one residual correction on the pre-adaptive estimate
 * (baseline + content, unrounded p25/p75). Only for history-based estimates;
 * calibration observations from the same levels, same content context.
 * Not enough: the estimate as it was, with the (neutral) reason kept.
 */
function withAdaptive(
  pre: AssignmentEstimate, lo: number, hi: number, target: EstimateTarget, kind: string | undefined, group: string | undefined,
  pool: Observation[], inCourse: Observation[], config: EstimatorConfig, adaptive: AdaptiveConfig = ADAPTIVE_CONFIG,
): AssignmentEstimate {
  if (pre.source !== 'course-group' && pre.source !== 'course-type' && pre.source !== 'type') return pre;
  const contentAdjusted = !!pre.content?.applied;
  const usable = (obs: Observation[]) => obs.flatMap(o => o.calibration && comparableContext(o.calibration, contentAdjusted) ? [o.calibration] : []);
  const levels: [AdaptiveCorrection['level'], CalibrationObservation[]][] = [];
  if (group && target.subjectId && target.groupKey) levels.push(['course-group', usable(inCourse.filter(o => o.groupKey === target.groupKey))]);
  if (kind) {
    if (target.subjectId) levels.push(['course-type', usable(inCourse.filter(o => o.kind === kind))]);
    levels.push(['type', usable(pool.filter(o => o.kind === kind))]);
  }
  const preAdaptive = { lowerMinutes: pre.lowerMinutes, upperMinutes: pre.upperMinutes, planningMinutes: pre.planningMinutes };
  for (const [level, obs] of levels) {
    const c = residualCorrection(obs, level, adaptive);
    if (!c) continue;
    if (!c.applied) return { ...pre, preAdaptive, adaptive: c };
    const shaped = shapeRange(lo * c.factor, hi * c.factor, config);
    // Rounding can absorb a small factor: then nothing visible changed, so the reason doesn't claim it.
    const changed = shaped.lowerMinutes !== pre.lowerMinutes || shaped.upperMinutes !== pre.upperMinutes || shaped.planningMinutes !== pre.planningMinutes;
    return { ...pre, ...shaped, preAdaptive, adaptive: c, ...(changed ? { explanation: `${pre.explanation}; adjusted using your recent completion times` } : {}) };
  }
  return pre;
}

function scopeOf(source: EstimateSource, n: number, target: EstimateTarget, kind?: string, group?: string): string {
  switch (source) {
    case 'course-group': return `your last ${n} in ${group}`;
    case 'course-type': return `your last ${n} ${PLURAL[kind!] ?? 'assignments'}${target.subjectName ? ` in ${target.subjectName}` : ''}`;
    case 'course': return `your last ${n} assignments${target.subjectName ? ` in ${target.subjectName}` : ''}`;
    default: return `your last ${n} ${PLURAL[kind!] ?? 'assignments'}`;
  }
}

/**
 * range-v5: a handful of tasks understates how much they vary. Each task's
 * distance from the median of the others (in log terms); the weighted median
 * of those distances, q, is how far half of new tasks should land from the
 * median. The range becomes at least median × e^±q. Only ever wider.
 */
function widened(values: number[], weights: number[], p25: number, p50: number, p75: number): [number, number] {
  if (values.length < 3 || p50 <= 0) return [p25, p75];
  const dist = values.map((v, i) => Math.abs(Math.log(v / median(values.filter((_, j) => j !== i)))));
  const q = weightedPercentile(dist, weights, 0.5);
  return [Math.min(p25, p50 * Math.exp(-q)), Math.max(p75, p50 * Math.exp(q))];
}

/**
 * range-v5: how the student's finished work compares with the typical range
 * for its kind (the general range without one): the recency-weighted median
 * of actual ÷ the range's middle, over their 8 most recent, shrunk toward 1
 * by n / (n + paceShrink), bounded. 1 below paceMinSample tasks.
 */
export function paceOf(pool: Observation[], config: EstimatorConfig = ESTIMATOR_CONFIG): number {
  const recent = [...pool].sort(byRecency).slice(0, config.maxSample);
  if (recent.length < config.paceMinSample) return 1;
  const logs = recent.map(o => {
    const [lo, hi] = o.kind && TYPICAL_RANGES[o.kind] ? TYPICAL_RANGES[o.kind] : GENERIC_RANGE;
    return Math.log(o.minutes / ((lo + hi) / 2));
  });
  const m = weightedPercentile(logs, recencyWeights(logs.length, config.recencyDecay), 0.5);
  const shrunk = Math.exp(m * recent.length / (recent.length + config.paceShrink));
  return Math.min(config.paceMax, Math.max(config.paceMin, Math.round(shrunk * 100) / 100));
}

/** Several targets against one history (Stage 2's Canvas lists). Same answers as one at a time. */
export const estimateMany = (targets: EstimateTarget[], history: Observation[], config: EstimatorConfig = ESTIMATOR_CONFIG, options: EstimateOptions = {}) =>
  targets.map(t => estimateAssignment(t, history, config, options));

// ── Canonical Canvas assignment metadata (Stage 2) ──────────────────────────

/** A Canvas assignment group, by identity (site|course|group id) and name. */
export type CanvasGroup = { key: string; name: string };
export const groupKeyOf = (host: string, courseId: number, groupId: number) => `${host.toLowerCase()}|${courseId}|${groupId}`;

/**
 * One Canvas assignment, as every estimate path sees it: the card, the
 * Canvas-wide chips, the extension's scheduler and the app. Identity is
 * site + course + assignment id (ids repeat across schools' sites); names
 * are for display only. Fields Canvas didn't give stay undefined.
 */
export type AssignmentMeta = {
  host: string;
  courseId: number;
  assignmentId: number;
  title: string;
  courseName?: string;
  groupId?: number;
  groupName?: string;
  dueAt?: string | null;
  /** Late work still accepted until this moment (Canvas lock_at). */
  lockAt?: string | null;
  published?: boolean;
  /** From the student's own submission. Missing = not known, never "done". */
  submission?: { state?: string; submittedAt?: string | null; excused?: boolean; missing?: boolean; redo?: boolean };
  /** How it's handed in ("online_upload", "on_paper", "none"…). */
  submissionTypes?: string[];
  /** Soma's side, when the student added it. */
  todoId?: string;
  todoDone?: boolean;
  /** A length the student set in Soma: shown as theirs, never replaced by an estimate. */
  overrideMinutes?: number;
  /** Counts from its Canvas content (synced snapshot), and a category the student chose. */
  features?: ComplexityFeatures;
  kind?: string | null;
};

/** Stable identity: "host|course|assignment". */
export const assignmentKey = (m: Pick<AssignmentMeta, 'host' | 'courseId' | 'assignmentId'>) => `${m.host.toLowerCase()}|${m.courseId}|${m.assignmentId}`;

/** The estimator's target for an assignment, in a Soma course (subject) if known. */
export function targetOf(m: AssignmentMeta, subject?: { id: string; name: string } | null): EstimateTarget {
  return {
    taskId: m.todoId ?? null, title: m.title,
    subjectId: subject?.id ?? null, subjectName: subject?.name ?? '',
    ...(m.groupName ? { group: m.groupName } : {}),
    ...(m.groupId ? { groupKey: groupKeyOf(m.host, m.courseId, m.groupId) } : {}),
    ...(m.kind ? { kind: m.kind } : {}),
    ...(m.features ? { features: m.features } : {}),
    ...(m.submissionTypes?.length ? { submissionTypes: m.submissionTypes } : {}),
  };
}

/** The Canvas data synced into Soma (canvas.js snapshots: one per site). */
export type CanvasSnapshotLike = {
  kind?: string; host: string;
  groups?: { id: number; courseId: number; name: string }[];
  assignments?: { id: number; courseId: number; name?: string; groupId: number | null; features?: unknown; submissionTypes?: string[] }[];
};

/**
 * Which Canvas group a task's assignment is in, from the synced snapshots.
 * A task's site is its own (canvasHost); without one, the assignment id must
 * be on exactly one site (as canvasOriginOf). Tasks with no assignment get
 * no group: a title never decides it.
 */
export function canvasDirectory(snapshots: CanvasSnapshotLike[]) {
  type Hit = { host: string; courseId: number; groupId: number | null; features?: ComplexityFeatures; submissionTypes?: string[] };
  const byId = new Map<number, Hit[]>();
  const names = new Map<string, string>();
  for (const s of snapshots) {
    if (s.kind && s.kind !== 'canvas') continue;
    const host = s.host.toLowerCase();
    for (const g of s.groups ?? []) names.set(groupKeyOf(host, g.courseId, g.id), g.name ?? '');
    for (const a of s.assignments ?? []) {
      const features = cleanFeatures(a.features);
      const types = Array.isArray(a.submissionTypes) ? a.submissionTypes.filter(t => typeof t === 'string') : undefined;
      byId.set(a.id, [...(byId.get(a.id) ?? []), { host, courseId: a.courseId, groupId: a.groupId, ...(features ? { features } : {}), ...(types?.length ? { submissionTypes: types } : {}) }]);
    }
  }
  const hitOf = (host: string | null | undefined, assignmentId: number | null | undefined) => {
    if (!assignmentId) return undefined;
    const hits = (byId.get(assignmentId) ?? []).filter(h => !host || h.host === host.toLowerCase());
    return hits.length === 1 ? hits[0] : undefined;
  };
  const groupOf = (host: string | null | undefined, assignmentId: number | null | undefined): CanvasGroup | undefined => {
    const hit = hitOf(host, assignmentId);
    if (!hit || !hit.groupId) return undefined;
    const key = groupKeyOf(hit.host, hit.courseId, hit.groupId);
    return { key, name: names.get(key) ?? '' };
  };
  /** Group, content counts and hand-in types: one site's assignment only, never a guess. */
  const infoOf = (host: string | null | undefined, assignmentId: number | null | undefined): AssignmentInfo | undefined => {
    const hit = hitOf(host, assignmentId);
    if (!hit) return undefined;
    const group = groupOf(host, assignmentId);
    return { ...(group ? { group } : {}), ...(hit.features ? { features: hit.features } : {}), ...(hit.submissionTypes ? { submissionTypes: hit.submissionTypes } : {}) };
  };
  return { groupOf, infoOf, groupOfTask: (t: TaskRow) => groupOf(t.canvasHost, t.assignmentId), infoOfTask: (t: TaskRow) => infoOf(t.canvasHost, t.assignmentId) };
}

/**
 * Whether an assignment is still work to do (one rule for every Canvas
 * surface and the totals). Not: excused; handed in or graded (unless Canvas
 * asked for a redo); done in Soma; unpublished; closed (its lock date
 * passed, so Canvas no longer takes it); or handed in offline and past due.
 * Overdue but still open counts.
 * Unknown submission state counts as not done.
 */
export function isOutstanding(m: AssignmentMeta, now: number): boolean {
  if (m.published === false) return false;
  if (m.todoDone) return false;
  const s = m.submission ?? {};
  if (s.excused) return false;
  const handedIn = !!s.submittedAt || s.state === 'submitted' || s.state === 'graded' || s.state === 'pending_review';
  if (handedIn && !s.redo) return false;
  if (m.lockAt && Date.parse(m.lockAt) < now) return false;
  // Handed in on paper or not at all: Canvas never shows it handed in, so once
  // it's past due there's nothing left to tell; it isn't counted as work ahead.
  const offline = !!m.submissionTypes?.length && m.submissionTypes.every(t => OFFLINE.has(t));
  if (offline && m.dueAt && Date.parse(m.dueAt) < now) return false;
  return true;
}
const OFFLINE = new Set(['none', 'on_paper', 'not_graded']);

/** One assignment's range, as totals need it. */
export type RangeItem = { key: string; lowerMinutes: number; upperMinutes: number; dueAt?: string | null; outstanding: boolean };

/**
 * Estimated work for a set of assignments: lower bounds added, upper bounds
 * added. Each assignment once; only outstanding ones with a due date (and
 * `within` it, if given). Assignment workload, not study time.
 */
export function workloadTotal(items: RangeItem[], within?: (dueAt: string) => boolean): { lowerMinutes: number; upperMinutes: number; count: number } {
  const seen = new Set<string>();
  let lower = 0, upper = 0, count = 0;
  for (const i of items) {
    if (seen.has(i.key) || !i.outstanding || !i.dueAt || (within && !within(i.dueAt))) continue;
    if (!Number.isFinite(i.lowerMinutes) || !Number.isFinite(i.upperMinutes)) continue;
    seen.add(i.key);
    lower += i.lowerMinutes; upper += i.upperMinutes; count++;
  }
  return { lowerMinutes: lower, upperMinutes: upper, count };
}

// ── Presentation (formatting only: never works out a length) ───────────────

/** "1h 30m", "45m", "2h". */
export const minutesLabel = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;

/** "1h 30m–2h", "45m–1h 15m", "1–2h". */
export function formatRange(e: Pick<AssignmentEstimate, 'lowerMinutes' | 'upperMinutes'>): string {
  const { lowerMinutes: lo, upperMinutes: hi } = e;
  if (lo % 60 === 0 && hi % 60 === 0) return `${lo / 60}–${hi / 60}h`;
  return `${minutesLabel(lo)}–${minutesLabel(hi)}`;
}

/**
 * Weekly totals (workload, open study time), as the website and the extension
 * both show them (Stage 5B): to the half hour from 30 minutes up ("2h", "5.5h",
 * "61.5h"), and to 5 minutes below that, so a small nonzero amount never reads
 * as 0 ("25m"). Presentation only: assignment estimates keep formatRange,
 * sessions their real length, timers their seconds.
 */
export function summaryDuration(m: number): string {
  const v = Math.max(0, m);
  if (v === 0) return '0h';
  if (v < 30) return `${Math.max(5, Math.round(v / 5) * 5)}m`;
  return `${Math.round(v / 30) / 2}h`;
}

/** "2–5.5h", "25m–1.5h", "3h" (a range whose ends round alike shows once). */
export function summaryRange(lo: number, hi: number): string {
  const a = summaryDuration(lo), b = summaryDuration(hi);
  if (a === b) return a;
  return a.endsWith('h') && b.endsWith('h') ? `${a.slice(0, -1)}–${b}` : `${a}–${b}`;
}

/** "1h 30m–2h · Based on your last 5 in Problem Sets". */
export const estimateLine = (e: AssignmentEstimate) => `${formatRange(e)} · ${e.explanation}`;

/** The columns of a first (original) estimate for a todo row. */
export const originalEstimateOf = (e: AssignmentEstimate, at: string) => ({
  low: e.lowerMinutes, high: e.upperMinutes, planning: e.planningMinutes, method: methodOf(e), at,
});

/** What a stored estimate says it came from: "range-v3:course-group", "+content" when the ratio was applied. */
export const methodOf = (e: Pick<AssignmentEstimate, 'methodologyVersion' | 'source' | 'content' | 'adaptive' | 'preAdaptive' | 'lowerMinutes' | 'upperMinutes' | 'planningMinutes'>) => {
  const pre = e.preAdaptive ?? { lowerMinutes: e.lowerMinutes, upperMinutes: e.upperMinutes, planningMinutes: e.planningMinutes };
  // range-v4 always carries its pre-adaptive range, so a later residual is measured before any correction.
  return `${e.methodologyVersion}:${e.source}${e.content?.applied ? '+content' : ''}${e.adaptive?.applied ? '+adaptive' : ''};pre=${pre.lowerMinutes}/${pre.upperMinutes}/${pre.planningMinutes}`;
};
