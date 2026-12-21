import {
  calibrationOf, estimateAssignment, methodOf, median,
  type AssignmentEstimate, type EstimateOptions, type EstimateTarget, type Observation,
} from './estimator';

/**
 * Chronological evaluation of the estimator (Stage 4B, 2026-12-06). Pure, in
 * memory: nothing is saved, no record is invented in the database.
 *
 * Replays a student's finished tasks in the order their work began. Each one
 * is predicted three ways (Free baseline, + content, + content + adaptive)
 * from only what was known before its work began: tasks finished earlier,
 * and their predictions made the same way earlier in the replay (the replay's
 * own, in-memory "original" predictions; the target's own time is never
 * used). Then each prediction is compared with what the task actually took.
 *
 * Metrics, per mode: n, mean and median absolute error of the planning length
 * (minutes), median actual/planning ratio, share of actuals inside the range.
 * Use for comparison only: parameters are not tuned on it, and synthetic
 * inputs prove nothing about real accuracy.
 */
export type Mode = 'baseline' | 'content' | 'adaptive';
export type ModeMetrics = { n: number; meanAbsError: number; medianAbsError: number; medianRatio: number; coverage: number };
export type Evaluation = Record<Mode, ModeMetrics> & { skipped: number };

const MODES: Record<Mode, EstimateOptions> = { baseline: {}, content: { contentAware: true }, adaptive: { contentAware: true, adaptive: true } };

const targetOfObs = (o: Observation): EstimateTarget => ({
  taskId: o.taskId, title: o.title, subjectId: o.subjectId, subjectName: '',
  ...(o.group ? { group: o.group } : {}), ...(o.groupKey ? { groupKey: o.groupKey } : {}),
  ...(o.features ? { features: o.features } : {}),
});

export function evaluateChronologically(observations: Observation[]): Evaluation {
  const timed = observations.filter(o => o.firstWorkAt && o.firstWorkAt <= o.lastAt)
    .sort((a, b) => a.firstWorkAt! - b.firstWorkAt! || (a.taskId < b.taskId ? -1 : 1));
  const replayed: Observation[] = [];
  const errors: Record<Mode, { abs: number; ratio: number; inside: boolean }[]> = { baseline: [], content: [], adaptive: [] };
  for (const o of timed) {
    const start = o.firstWorkAt!;
    // Known before its work began: finished earlier (their replayed predictions included).
    const known = replayed.filter(h => h.lastAt < start);
    const est: Record<Mode, AssignmentEstimate> = {
      baseline: estimateAssignment(targetOfObs(o), known, undefined, MODES.baseline),
      content: estimateAssignment(targetOfObs(o), known, undefined, MODES.content),
      adaptive: estimateAssignment(targetOfObs(o), known, undefined, MODES.adaptive),
    };
    for (const m of Object.keys(MODES) as Mode[]) {
      const e = est[m];
      errors[m].push({ abs: Math.abs(o.minutes - e.planningMinutes), ratio: o.minutes / e.planningMinutes, inside: o.minutes >= e.lowerMinutes && o.minutes <= e.upperMinutes });
    }
    // Its replayed "original": the full Pro prediction, made just before its work began.
    const shown = est.adaptive;
    const cal = calibrationOf({
      taskId: o.taskId, subjectId: o.subjectId, ...(o.kind ? { kind: o.kind } : {}), ...(o.groupKey ? { groupKey: o.groupKey } : {}),
      original: { low: shown.lowerMinutes, high: shown.upperMinutes, planning: shown.planningMinutes, method: methodOf(shown), at: new Date(start - 1).toISOString() },
      actualMinutes: o.minutes, firstWorkAt: start, completedAt: o.lastAt,
    });
    const { calibration: _c, calibrationIssue: _i, ...rest } = o;
    replayed.push(typeof cal === 'string' ? rest : { ...rest, calibration: cal });
  }
  const summary = (xs: { abs: number; ratio: number; inside: boolean }[]): ModeMetrics => xs.length ? {
    n: xs.length,
    meanAbsError: xs.reduce((n, x) => n + x.abs, 0) / xs.length,
    medianAbsError: median(xs.map(x => x.abs)),
    medianRatio: median(xs.map(x => x.ratio)),
    coverage: xs.filter(x => x.inside).length / xs.length,
  } : { n: 0, meanAbsError: NaN, medianAbsError: NaN, medianRatio: NaN, coverage: NaN };
  return { baseline: summary(errors.baseline), content: summary(errors.content), adaptive: summary(errors.adaptive), skipped: observations.length - timed.length };
}
