import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  ADAPTIVE_CONFIG, METHOD_VERSION, calibrationOf, estimateAssignment, methodOf, normalizeHistory, parseMethod, residualCorrection, shapeRange,
  type CalibrationObservation, type Observation, type SessionRow, type TaskRow,
} from '../src/lib/estimator';
import { remainingEffort } from '../src/lib/taskScheduler';
import { evaluateChronologically } from '../src/lib/estimateEvaluation';

/**
 * Stage 4B (2026-12-06): adaptive personalization from prediction errors.
 * src/lib/estimateCalibration.ts (pure) through src/lib/estimator.ts (range-v4).
 * Every fixture here is synthetic.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 8, 1, 17);
const iso = (ms: number) => new Date(ms).toISOString();
const noZ = (ms: number) => iso(ms).replace('Z', '');

type Row = { actual: number; low: number; high: number; planning?: number; method?: string; predictedBefore?: number; override?: number; status?: string; title?: string };
/** Finished problem sets, one per day: each predicted (saved) before its one session began. */
function history(rows: Row[], subject = 'phys') {
  const sessions: SessionRow[] = [], tasks: TaskRow[] = [];
  rows.forEach((r, i) => {
    const start = T0 + i * DAY;
    sessions.push({ id: `s${i}`, todo_id: `t${i}`, subject_id: subject, duration_seconds: r.actual * 60, start_time: noZ(start), end_time: noZ(start + r.actual * 60_000), date: iso(start).slice(0, 10) });
    tasks.push({
      id: `t${i}`, text: r.title ?? `Problem Set ${i + 1}`, status: r.status ?? 'done', subjectId: subject,
      original: { low: r.low, high: r.high, planning: r.planning ?? r.high, method: r.method ?? 'range-v3:course-type', at: iso(start - (r.predictedBefore ?? 3_600_000)) },
      ...(r.override ? { estimatedMinutes: r.override } : {}),
    });
  });
  return { sessions, tasks };
}
const obsOf = (rows: Row[]) => { const h = history(rows); return normalizeHistory(h.sessions, h.tasks); };
const target = { title: 'Problem Set 99', subjectId: 'phys', subjectName: 'Physics 7A' };
const PRO = { contentAware: true, adaptive: true };
const cal = (ratio: number, i: number, more: Partial<CalibrationObservation> = {}): CalibrationObservation => ({
  assignmentKey: `k${i}`, taskId: `t${i}`, subjectId: 'phys', kind: 'homework', predictedLowerMinutes: 60, predictedUpperMinutes: 90,
  preAdaptiveLowerMinutes: 60, preAdaptiveUpperMinutes: 90, preAdaptivePlanningMinutes: 85, actualCompletedMinutes: 75 * ratio,
  predictedAt: T0 + i * DAY - 1, firstWorkAt: T0 + i * DAY, completedAt: T0 + i * DAY + 1, methodologyVersion: 'range-v3', source: 'course-type',
  contentAdjusted: false, adaptiveApplied: false, ratio, ...more,
});

// ── A. Prediction integrity ────────────────────────────────────────────────

test('A: the method string carries what calibration needs; older methods parse; others are refused', () => {
  expect(parseMethod('range-v4:course-group+content+adaptive;pre=60/90/85')).toEqual({ version: 'range-v4', source: 'course-group', contentAdjusted: true, adaptiveApplied: true, pre: { lower: 60, upper: 90, planning: 85 } });
  expect(parseMethod('range-v2:typical')).toEqual({ version: 'range-v2', source: 'typical', contentAdjusted: false, adaptiveApplied: false });
  expect(parseMethod('history-v1')).toBeUndefined();
  expect(parseMethod("range-v3:x;drop table")).toBeUndefined();
  const e = estimateAssignment(target, obsOf(Array.from({ length: 6 }, () => ({ actual: 75, low: 60, high: 90 }))));
  expect(methodOf(e)).toBe(`${METHOD_VERSION}:course-type;pre=${e.lowerMinutes}/${e.upperMinutes}/${e.planningMinutes}`);
});

test('A: a first prediction is saved when a planned task is first committed, before any work; never from a view, a set length or after work', () => {
  const src = read('src/lib/taskSchedule.ts');
  // Wired once, in the scheduler run, through the write-once storage call.
  expect(src).toMatch(/if \(needsFirstPrediction\(t, all, logged\)\)/);
  expect(read('src/lib/storage.ts')).toMatch(/\.is\('original_estimate_planning_minutes', null\)/);
  expect(read('extension/soma-api.js')).not.toContain('keepOriginal');
});

test('A: needsFirstPrediction (pure rule)', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const { needsFirstPrediction } = await import('/src/lib/taskSchedule.ts');
    const t = (more: Record<string, unknown> = {}) => ({ id: 'a', text: 'HW', status: 'nothing', date: '2026-12-06', ...more }) as never;
    return [
      needsFirstPrediction(t(), [], 0),
      needsFirstPrediction(t({ originalEstimate: { low: 1, high: 2, planning: 2, method: 'x', at: 'y' } }), [], 0),
      needsFirstPrediction(t({ estimatedMinutes: 90 }), [], 0),
      needsFirstPrediction(t(), [], 12),
      needsFirstPrediction(t(), [{ done: true }], 0),
      needsFirstPrediction(t(), [{ started: true }], 0),
      needsFirstPrediction(t({ status: 'done' }), [], 0),
      needsFirstPrediction(t({ steps: [{ id: 's', title: 'x', minutes: 30 }] }), [], 0),
      needsFirstPrediction(t(), [{ done: false, started: false }], 0),
    ];
  });
  expect(r).toEqual([true, false, false, false, false, false, false, false, true]);
});

test('A: tasks without a saved prediction, or predicted after work began, never become observations', () => {
  const h = history([{ actual: 60, low: 45, high: 75 }, { actual: 60, low: 45, high: 75, predictedBefore: -60_000 }]);
  delete h.tasks[0].original;
  const obs = normalizeHistory(h.sessions, h.tasks);
  expect(obs.find(o => o.taskId === 't0')).toMatchObject({ minutes: 60 });
  expect(obs.find(o => o.taskId === 't0')!.calibration).toBeUndefined();
  expect(obs.find(o => o.taskId === 't0')!.calibrationIssue).toBeUndefined(); // nothing saved: not even a reason
  expect(obs.find(o => o.taskId === 't1')!.calibrationIssue).toBe('predicted-after-work');
});

// ── B. Normalization ───────────────────────────────────────────────────────

test('B: several sessions are one observation; duplicates once; unfinished, overridden, incompatible and untimed are left out', () => {
  const h = history([{ actual: 40, low: 60, high: 90 }]);
  h.sessions.push({ ...h.sessions[0], id: 's0b', start_time: noZ(T0 + 3_600_000), end_time: noZ(T0 + 3_600_000 + 35 * 60_000), duration_seconds: 35 * 60 });
  h.sessions.push({ ...h.sessions[0] }); // same row again (a retry)
  const one = normalizeHistory(h.sessions, h.tasks);
  expect(one).toHaveLength(1);
  expect(one[0].calibration).toMatchObject({ actualCompletedMinutes: 75, ratio: 1, taskId: 't0' });

  const cases: [Row, string | undefined][] = [
    [{ actual: 60, low: 45, high: 75, status: 'in_progress' }, 'unfinished'],
    [{ actual: 60, low: 45, high: 75, override: 120 }, 'manual-override'],
    [{ actual: 60, low: 45, high: 75, override: 75 }, undefined], // Plan it's suggested length accepted as is: still the prediction
    [{ actual: 60, low: 45, high: 75, method: 'range-v1:course-type' }, 'incompatible-method'],
    [{ actual: 60, low: 45, high: 75, method: 'range-v4:course-type+adaptive' }, 'incompatible-method'], // adaptive without its pre-adaptive range
    [{ actual: 600, low: 45, high: 75 }, 'implausible-ratio'],
    [{ actual: 60, low: 90, high: 45 }, 'invalid-prediction'],
  ];
  for (const [row, why] of cases) {
    const obs = obsOf([row]);
    if (why === 'unfinished') { expect(obs).toHaveLength(0); continue; }
    if (!why) { expect(obs[0].calibration).toBeDefined(); continue; }
    expect(obs[0].calibration, why).toBeUndefined();
    expect(obs[0].calibrationIssue, why).toBe(why);
  }
  // A session known only by its day: timing unknown, so it can't prove the prediction came first.
  const dayOnly = history([{ actual: 60, low: 45, high: 75 }]);
  dayOnly.sessions[0] = { id: 's0', todo_id: 't0', duration_seconds: 3600, date: '2026-09-01' };
  expect(normalizeHistory(dayOnly.sessions, dayOnly.tasks)[0].calibrationIssue).toBe('unknown-timing');
  // range-v4 with adaptive: residuals are measured against its pre-adaptive range.
  expect(calibrationOf({ taskId: 'x', subjectId: null, original: { low: 90, high: 120, planning: 115, method: 'range-v4:type+adaptive;pre=60/90/85', at: iso(T0) }, actualMinutes: 75, firstWorkAt: T0 + 1, completedAt: T0 + 2 }))
    .toMatchObject({ ratio: 1, preAdaptiveLowerMinutes: 60, predictedLowerMinutes: 90, adaptiveApplied: true });
});

// ── C. Correction ──────────────────────────────────────────────────────────

test('C: neutral without enough; conservative up and down; mixed stays put; extremes don\'t dominate; bounds; deterministic; idempotent', () => {
  expect(residualCorrection([1, 2, 3, 4].map(i => cal(1.4, i)), 'type')).toBeNull();
  const up = residualCorrection([1, 2, 3, 4, 5].map(i => cal(1.4, i)), 'type')!;
  expect(up.applied).toBe(true);
  expect(up.factor).toBeCloseTo(Math.exp(Math.log(1.4) * 5 / 10), 9); // halfway in log terms with 5
  expect(up.factor).toBeLessThan(1.4);
  const down = residualCorrection([1, 2, 3, 4, 5, 6, 7, 8].map(i => cal(0.7, i)), 'type')!;
  expect(down.factor).toBeGreaterThan(0.7);
  expect(down.factor).toBeLessThan(1);
  const mixed = residualCorrection([0.7, 1.4, 0.8, 1.25, 1.0, 0.9, 1.1].map((r, i) => cal(r, i)), 'type')!;
  expect(mixed).toMatchObject({ applied: false, factor: 1 });
  const spikes = residualCorrection([1, 1, 1, 1, 3.9, 3.9].map((r, i) => cal(r, i)), 'type')!;
  expect(spikes.factor).toBe(1);
  expect(residualCorrection(Array.from({ length: 20 }, (_, i) => cal(3.9, i)), 'type')!.factor).toBe(ADAPTIVE_CONFIG.maxFactor);
  expect(residualCorrection(Array.from({ length: 20 }, (_, i) => cal(0.26, i)), 'type')!.factor).toBe(ADAPTIVE_CONFIG.minFactor);
  const set = [1, 2, 3, 4, 5, 6].map(i => cal(1.3, i));
  expect(residualCorrection(set, 'type')).toEqual(residualCorrection([...set].reverse(), 'type'));
  // The same completion processed twice is one observation: nothing compounds.
  expect(residualCorrection([...set, set[5], set[5]], 'type')).toEqual(residualCorrection(set, 'type'));
  // At most 20, newest first.
  expect(residualCorrection(Array.from({ length: 30 }, (_, i) => cal(1.3, i)), 'type')!.sample).toBe(ADAPTIVE_CONFIG.maxSample);
});

test('C: applied in the estimator once, from the pre-adaptive p25/p75, with the pre-adaptive range kept', () => {
  // Predictions said 60–90 (centre 75); actual 105 every time: steady under-prediction (ratio 1.4).
  const obs = obsOf(Array.from({ length: 8 }, () => ({ actual: 105, low: 60, high: 90 })));
  const free = estimateAssignment(target, obs);
  const pro = estimateAssignment(target, obs, undefined, PRO);
  expect(free.adaptive).toBeUndefined();
  expect(pro.preAdaptive).toEqual({ lowerMinutes: free.lowerMinutes, upperMinutes: free.upperMinutes, planningMinutes: free.planningMinutes });
  const f = pro.adaptive!.factor;
  expect(f).toBeCloseTo(Math.exp(Math.log(1.4) * 8 / 13), 9);
  // Exactly once: the baseline's own p25/p75 (all 105 here) × f, shaped once.
  expect({ lowerMinutes: pro.lowerMinutes, upperMinutes: pro.upperMinutes, planningMinutes: pro.planningMinutes }).toEqual(shapeRange(105 * f, 105 * f));
  expect(pro.explanation).toBe('Based on your last 8 homework assignments in Physics 7A; adjusted using your recent completion times');
  expect(methodOf(pro)).toBe(`${METHOD_VERSION}:course-type+adaptive;pre=${free.lowerMinutes}/${free.upperMinutes}/${free.planningMinutes}`);
  // Pro on a typical (no-history) estimate: no correction.
  expect(estimateAssignment({ title: 'Lab 1', subjectId: 'phys' }, obs, undefined, PRO).adaptive).toBeUndefined();
});

// ── D. Double counting ─────────────────────────────────────────────────────

test('D1: a slow student is already in the baseline; their past predictions were slow too, so no pace multiplier', () => {
  // Takes 150 minutes every time; predictions (history-based) said 135–165. A naive "average / typical" factor would be 150/90 ≈ 1.7.
  const obs = obsOf(Array.from({ length: 10 }, () => ({ actual: 150, low: 135, high: 165 })));
  const free = estimateAssignment(target, obs), pro = estimateAssignment(target, obs, undefined, PRO);
  expect(pro.adaptive).toMatchObject({ applied: false, factor: 1 });
  expect([pro.lowerMinutes, pro.upperMinutes, pro.planningMinutes]).toEqual([free.lowerMinutes, free.upperMinutes, free.planningMinutes]);
});

test('D2: a content-driven increase is not a pace adjustment; content contexts are never mixed', () => {
  // Predictions WITH content applied matched (ratio 1); predictions WITHOUT content ran long (ratio 1.4).
  const content = Array.from({ length: 6 }, () => ({ actual: 75, low: 60, high: 90, method: 'range-v3:course-type+content' }));
  const plain = Array.from({ length: 6 }, () => ({ actual: 105, low: 60, high: 90, method: 'range-v3:course-type' }));
  const obs = obsOf([...plain, ...content]);
  // No content ratio on this target → only the plain residuals (1.4) → upward.
  expect(estimateAssignment(target, obs, undefined, PRO).adaptive).toMatchObject({ applied: true, sample: 6 });
  // Residuals from typical predictions ("you differ from typical": history knows) are never used.
  const typical = obsOf(Array.from({ length: 10 }, () => ({ actual: 150, low: 60, high: 120, method: 'range-v3:typical' })));
  expect(estimateAssignment(target, typical, undefined, PRO).adaptive).toBeUndefined();
});

test('D3: the target never contributes its own completion; nothing from the future', () => {
  const rows = Array.from({ length: 6 }, () => ({ actual: 75, low: 60, high: 90 }));
  const obs = obsOf(rows);
  const self = obsOf([...rows, { actual: 300, low: 60, high: 90 }]).map(o => o.taskId === 't6' ? { ...o, taskId: 'me' } : o);
  const a = estimateAssignment({ ...target, taskId: 'me' }, self, undefined, PRO);
  const b = estimateAssignment({ ...target, taskId: 'me' }, obs, undefined, PRO);
  expect(a).toEqual(b);
  // Chronological replay: changing what happened later can't change an earlier prediction's error.
  const base = Array.from({ length: 12 }, (_, i) => ({ actual: 60 + i * 5, low: 45, high: 75 }));
  const e1 = evaluateChronologically(obsOf(base.slice(0, 8)));
  const e2 = evaluateChronologically(obsOf([...base.slice(0, 8), { actual: 500, low: 1, high: 2 }]).filter(o => o.taskId !== 't8'));
  expect(e2).toEqual(e1);
});

// ── E. Remaining effort ────────────────────────────────────────────────────

test('E: remaining effort: one rule for the scheduler and the forecast', () => {
  expect(remainingEffort({ total: 120, logged: 45, doneMinutes: 0 })).toEqual({ state: 'estimated', minutes: 75, total: 120, progress: 45, revision: 'estimate' });
  // Focus time during a done sitting overlaps it: the larger counts, never both.
  expect(remainingEffort({ total: 120, logged: 45, doneMinutes: 60 }).minutes).toBe(60);
  // Sittings still ahead are plans: not passed, not subtracted.
  expect(remainingEffort({ total: 120, logged: 0, doneMinutes: 0 }).minutes).toBe(120);
  // Past the estimate and unfinished: exhausted, not done; nothing is changed.
  expect(remainingEffort({ total: 120, logged: 150, doneMinutes: 0 })).toEqual({ state: 'exhausted', minutes: 0, total: 120, progress: 150, revision: 'estimate' });
  // Open steps are an explicit remaining amount.
  expect(remainingEffort({ total: 120, logged: 200, doneMinutes: 0, steps: [{ minutes: 30 }, { minutes: 15 }] })).toMatchObject({ state: 'steps', minutes: 45 });
  // A carried block's floor raises the total before this (schedTaskFor); the rule doesn't add it again.
  expect(remainingEffort({ total: 150, logged: 45, doneMinutes: 45 }).minutes).toBe(105);
  for (const file of ['src/lib/taskScheduler.ts', 'src/lib/forecast.ts']) expect(read(file), file).toMatch(/remainingEffort\(\{ total:/);
  expect(read('src/lib/forecast.ts')).not.toMatch(/Math\.max\(0, len - Math\.max\(t\.logged, doneMin\)\)/);
});

// ── F. Entitlements ────────────────────────────────────────────────────────

test('F: two Pro capabilities in the shared table; signed out gets nothing; the engine never checks a plan', () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/entitlements.js'), ctx);
  const { decide } = ctx.somaEntitlements as { decide: (f: string, w: { signedIn: boolean; status?: string }) => string };
  for (const f of ['contentEstimates', 'adaptiveEstimates']) {
    expect(decide(f, { signedIn: true, status: 'trialing' })).toBe('ok');
    expect(decide(f, { signedIn: true, status: 'free' })).toBe('pro');
    expect(decide(f, { signedIn: true })).toBe('pro'); // lookup failed: Free
    expect(decide(f, { signedIn: false })).toBe('signin');
  }
  expect(decide('estimates', { signedIn: true, status: 'free' })).toBe('ok');
  for (const file of ['src/lib/estimator.ts', 'src/lib/estimateCalibration.ts', 'src/lib/estimateEvaluation.ts']) expect(read(file), file).not.toMatch(/subscription|somaEntitlements|entitlements'/);
  // Account switch: the extension's plan and history caches are per account and cleared on sign-out.
  const api = read('extension/soma-api.js');
  expect(api).toMatch(/dropHistory\(\);\n\s+planCache = null;/);
  expect(api).toMatch(/planCache\.userId === userId/);
});

// ── G. Bundles ─────────────────────────────────────────────────────────────

test('G: the bundled estimator, forecast and scheduler carry Stage 4B', () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/estimator.js'), ctx);
  const ext = ctx.somaEstimator as typeof import('../src/lib/estimator');
  expect(ext.METHOD_VERSION).toBe('range-v4');
  const obs = obsOf(Array.from({ length: 8 }, () => ({ actual: 105, low: 60, high: 90 })));
  const h = history(Array.from({ length: 8 }, () => ({ actual: 105, low: 60, high: 90 })));
  expect(JSON.parse(JSON.stringify(ext.estimateAssignment(target, ext.normalizeHistory(h.sessions, h.tasks), undefined, PRO))))
    .toEqual(JSON.parse(JSON.stringify(estimateAssignment(target, obs, undefined, PRO))));
  expect(read('extension/forecast.js')).toContain('adjusted using your recent completion times');
  expect(read('extension/scheduler.js')).toContain('exhausted');
  // The forecast passes the same Pro steps to every estimate it makes (its tasks and Canvas work alike).
  expect(read('src/lib/forecast.ts').match(/obs, undefined, estOpts\)/g)).toHaveLength(2);
});

// ── Evaluation (synthetic demonstration only) ──────────────────────────────

test('evaluation: chronological replay is deterministic and reports each mode (synthetic: proves nothing about real accuracy)', () => {
  // A student whose problem sets slowly take longer each week (drift the baseline lags behind).
  const rows = Array.from({ length: 30 }, (_, i) => ({ actual: Math.round(60 * (1 + i * 0.03)), low: 45, high: 75 }));
  const e = evaluateChronologically(obsOf(rows));
  expect(e).toEqual(evaluateChronologically(obsOf(rows)));
  for (const m of ['baseline', 'content', 'adaptive'] as const) expect(e[m].n).toBe(30);
  console.log('synthetic drift evaluation', JSON.stringify(e));
});
