// Pure, no runtime imports: bundled with the estimator (extension/estimator.js,
// extension/forecast.js). No database, network, sign-in or plan checks here.

/**
 * Adaptive personalization, Stage 4B (2026-12-06). Deterministic, no AI.
 *
 * It learns from prediction ERRORS, never from durations alone: for each
 * finished task that had an original prediction saved before any work began,
 * how the time actually logged compares with the CENTRE of that prediction's
 * pre-adaptive range. The baseline (Stage 1) already learns durations, and the
 * content ratio (Stage 4A) already scales for size, so a correction built from
 * durations would count them twice. The decomposition, and why each part is
 * applied once, is in the header of estimator.ts (range-v4).
 *
 *   parseMethod          estimate_method → version, source, flags, pre-adaptive range
 *   calibrationOf        a finished task + its saved prediction → CalibrationObservation | why not
 *   residualCorrection   comparable observations → one bounded, shrunk factor (or neutral)
 */

export const ADAPTIVE_VERSION = 1;

/** Every tunable number for 4B, in one place. Engineering defaults, not validated accuracy claims. */
export const ADAPTIVE_CONFIG = {
  /** Comparable finished predictions needed before any correction. */
  minSample: 5,
  /** The most recent this many are used. */
  maxSample: 20,
  /** Recency weight: newest 1, each older one this times the next (gentler than the baseline's 0.85: 20 points). */
  recencyDecay: 0.92,
  /** Strength n / (n + k) in log space: 5 → half, 20 → 0.8. */
  shrinkK: 5,
  minFactor: 0.75,
  maxFactor: 1.5,
  /** A factor this close to 1 is left out (noise, not a pattern). */
  neutralBand: 0.08,
  /** A single task whose actual/predicted is beyond these is untrustworthy (timer left running, most work untimed). */
  minRatio: 0.25,
  maxRatio: 4,
} as const;
export type AdaptiveConfig = typeof ADAPTIVE_CONFIG;

/**
 * Prediction methods whose saved numbers mean the same thing: range-v2 (groups
 * by id), range-v3 (+content), range-v4 (+adaptive, with its pre-adaptive
 * range). range-v1 and anything else (titles-only grouping, hand-made or AI
 * guesses) are left out of calibration.
 */
export const COMPATIBLE_METHODS = ['range-v2', 'range-v3', 'range-v4', 'range-v5'] as const;
const HISTORY_SOURCES = new Set(['course-group', 'course-type', 'course', 'type']);

export type ParsedMethod = {
  version: string;
  source: string;
  contentAdjusted: boolean;
  adaptiveApplied: boolean;
  /** The range and planning length before the adaptive factor (range-v4 writes it; earlier = the saved numbers). */
  pre?: { lower: number; upper: number; planning: number };
};

/** "range-v4:course-group+content+adaptive;pre=60/90/85" → its parts. Undefined when it isn't one. */
export function parseMethod(method: string | null | undefined): ParsedMethod | undefined {
  const m = /^(range-v\d+):([a-z-]+)((?:\+[a-z]+)*)(?:;pre=(\d{1,4})\/(\d{1,4})\/(\d{1,4}))?$/.exec(String(method ?? ''));
  if (!m) return undefined;
  const flags = m[3].split('+').filter(Boolean);
  return {
    version: m[1], source: m[2], contentAdjusted: flags.includes('content'), adaptiveApplied: flags.includes('adaptive'),
    ...(m[4] ? { pre: { lower: Number(m[4]), upper: Number(m[5]), planning: Number(m[6]) } } : {}),
  };
}

/** A task's saved first prediction (todos.original_estimate_*). */
export type SavedPrediction = { low: number; high: number; planning: number; method: string; at: string };

/**
 * One finished task as calibration sees it: what was predicted before work
 * began, and what was logged. One per task (the sampling unit), never per session.
 */
export type CalibrationObservation = {
  /** Stable identity: Canvas site|course|assignment when linked, else the task id. */
  assignmentKey: string;
  taskId: string;
  subjectId: string | null;
  kind?: string;
  groupKey?: string;
  /** The range first saved (what the student saw). */
  predictedLowerMinutes: number;
  predictedUpperMinutes: number;
  /** The pre-adaptive range: what residuals are measured against (its centre). */
  preAdaptiveLowerMinutes: number;
  preAdaptiveUpperMinutes: number;
  preAdaptivePlanningMinutes: number;
  actualCompletedMinutes: number;
  /** ms since 1970. predictedAt ≤ firstWorkAt, by eligibility. */
  predictedAt: number;
  firstWorkAt: number;
  completedAt: number;
  methodologyVersion: string;
  source: string;
  contentAdjusted: boolean;
  adaptiveApplied: boolean;
  /** actual / centre of the pre-adaptive range. */
  ratio: number;
};

export type Ineligible =
  | 'no-prediction' | 'invalid-prediction' | 'incompatible-method' | 'manual-override'
  | 'predicted-after-work' | 'unknown-timing' | 'implausible-ratio' | 'no-actual';

export type CalibrationInput = {
  taskId: string;
  assignmentKey?: string;
  subjectId: string | null;
  kind?: string;
  groupKey?: string;
  original?: SavedPrediction | null;
  /** A length the student set. Different from the prediction's planning length: overridden, left out. The same (Plan it's default accepted): eligible. */
  estimatedMinutes?: number | null;
  actualMinutes: number;
  /** First and last moment of logged work, ms. 0 = unknown. */
  firstWorkAt: number;
  completedAt: number;
};

/** The eligible observation, or why a finished task can't be one. Pure. */
export function calibrationOf(t: CalibrationInput, config: AdaptiveConfig = ADAPTIVE_CONFIG): CalibrationObservation | Ineligible {
  const o = t.original;
  if (!o) return 'no-prediction';
  const at = Date.parse(o.at);
  if (![o.low, o.high, o.planning].every(n => Number.isFinite(n) && n > 0) || o.low > o.high || !Number.isFinite(at)) return 'invalid-prediction';
  const parsed = parseMethod(o.method);
  if (!parsed || !(COMPATIBLE_METHODS as readonly string[]).includes(parsed.version)) return 'incompatible-method';
  if (parsed.adaptiveApplied && !parsed.pre) return 'incompatible-method';
  if (t.estimatedMinutes && t.estimatedMinutes > 0 && Math.round(t.estimatedMinutes) !== Math.round(o.planning)) return 'manual-override';
  if (!(t.actualMinutes > 0) || !Number.isFinite(t.actualMinutes)) return 'no-actual';
  if (!t.firstWorkAt) return 'unknown-timing';
  if (at > t.firstWorkAt) return 'predicted-after-work';
  const pre = parsed.pre ?? { lower: o.low, upper: o.high, planning: o.planning };
  if (!(pre.lower > 0) || pre.lower > pre.upper) return 'invalid-prediction';
  const ratio = t.actualMinutes / ((pre.lower + pre.upper) / 2);
  if (ratio < config.minRatio || ratio > config.maxRatio) return 'implausible-ratio';
  return {
    assignmentKey: t.assignmentKey ?? t.taskId, taskId: t.taskId, subjectId: t.subjectId,
    ...(t.kind ? { kind: t.kind } : {}), ...(t.groupKey ? { groupKey: t.groupKey } : {}),
    predictedLowerMinutes: o.low, predictedUpperMinutes: o.high,
    preAdaptiveLowerMinutes: pre.lower, preAdaptiveUpperMinutes: pre.upper, preAdaptivePlanningMinutes: pre.planning,
    actualCompletedMinutes: t.actualMinutes, predictedAt: at, firstWorkAt: t.firstWorkAt, completedAt: t.completedAt,
    methodologyVersion: parsed.version, source: parsed.source, contentAdjusted: parsed.contentAdjusted, adaptiveApplied: parsed.adaptiveApplied,
    ratio,
  };
}

/** Whether an observation's prediction was made the way the current one is: history-based, same content context. */
export const comparableContext = (o: Pick<CalibrationObservation, 'source' | 'contentAdjusted'>, contentAdjusted: boolean) =>
  HISTORY_SOURCES.has(o.source) && o.contentAdjusted === contentAdjusted;

export type AdaptiveCorrection = {
  version: number;
  /** Which comparable set it came from (same rule as the baseline's levels). */
  level: 'course-group' | 'course-type' | 'type';
  sample: number;
  /** Recency-weighted median of actual / predicted centre, before shrinkage. */
  medianRatio: number;
  /** After shrinkage and bounds; 1 when neutral. */
  factor: number;
  applied: boolean;
};

function weightedMedian(values: number[], weights: number[]): number {
  const pts = values.map((v, i) => [v, weights[i]] as const).sort((a, b) => a[0] - b[0]);
  const total = pts.reduce((n, [, w]) => n + w, 0);
  let cum = 0;
  for (let i = 0; i < pts.length; i++) {
    cum += pts[i][1];
    // Exactly half: the midpoint of the two middle values (symmetric).
    if (Math.abs(cum - total / 2) < 1e-9 && i + 1 < pts.length) return (pts[i][0] + pts[i + 1][0]) / 2;
    if (cum > total / 2) return pts[i][0];
  }
  return pts[pts.length - 1][0];
}

/**
 * One factor from comparable observations: newest `maxSample` by completion
 * (ties by task id), at least `minSample`; weighted median of log ratios;
 * factor = exp(median × n / (n + k)), within bounds; inside the neutral band
 * it's 1. Recomputed from the set every time (no stored, growing multiplier):
 * the same observation twice is one observation (deduplicated by task).
 */
export function residualCorrection(obs: CalibrationObservation[], level: AdaptiveCorrection['level'], config: AdaptiveConfig = ADAPTIVE_CONFIG): AdaptiveCorrection | null {
  const byTask = new Map<string, CalibrationObservation>();
  for (const o of obs) if (!byTask.has(o.taskId)) byTask.set(o.taskId, o);
  const pool = [...byTask.values()].sort((a, b) => b.completedAt - a.completedAt || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)).slice(0, config.maxSample);
  if (pool.length < config.minSample) return null;
  const logs = pool.map(o => Math.log(o.ratio));
  const weights = pool.map((_, i) => config.recencyDecay ** i);
  const med = weightedMedian(logs, weights);
  const n = pool.length;
  const raw = Math.exp(med * n / (n + config.shrinkK));
  const bounded = Math.min(config.maxFactor, Math.max(config.minFactor, raw));
  const applied = Math.abs(bounded - 1) > config.neutralBand;
  return { version: ADAPTIVE_VERSION, level, sample: n, medianRatio: Math.exp(med), factor: applied ? bounded : 1, applied };
}
