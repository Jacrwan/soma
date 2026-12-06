import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_CONFIG, FEATURE_VERSION, METHOD_VERSION, attachmentCount, canvasDirectory, classify, cleanFeatures, contentAdjustment,
  contentText, estimateAssignment, extractFeatures, featureStatus, formatRange, methodOf, normalizeHistory, originalEstimateOf,
  pageRequirements, problemCount, wordRequirement, type ComplexityFeatures, type Observation,
} from '../src/lib/estimator';
import { estimateFor } from '../src/lib/estimates';
import { normalizeSnapshot } from '../src/lib/canvasDeepSync';
import type { History } from '../src/components/DashboardV2/liveData';
import type { Todo } from '../src/types';

/**
 * Stage 4A (2026-12-06): deterministic content-aware estimation.
 * src/lib/estimateContent.ts (pure), wired through src/lib/estimator.ts.
 * All fixtures here are synthetic.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 9, 1);
const GROUP = 'school.instructure.com|7|10';
const f = (more: Partial<ComplexityFeatures>): ComplexityFeatures => ({ v: FEATURE_VERSION, rev: 'r', text: true, ...more });
/** Finished problem sets, oldest first, each with a problem count. */
const sets = (rows: [minutes: number, problems?: number][]): Observation[] => rows.map(([minutes, problems], i) => ({
  taskId: `ps${i}`, subjectId: 'phys', title: `Problem Set ${i + 1}`, kind: 'homework', group: 'Problem Sets', groupKey: GROUP,
  minutes, sessions: 1, lastAt: T0 + i * DAY, ...(problems ? { features: f({ problems }) } : {}),
}));
const target = (features?: ComplexityFeatures) => ({ title: 'Problem Set 9', subjectId: 'phys', subjectName: 'Physics 7A', group: 'Problem Sets', groupKey: GROUP, ...(features ? { features } : {}) });
const PRO = { contentAware: true };

// ── A. Normalization ───────────────────────────────────────────────────────

test('A: Canvas HTML becomes text with lines, list items and headings kept; nothing executable survives', () => {
  const html = '<h2>Instructions</h2><p>Do <b>problems</b> 1&ndash;12.</p><ul><li>Show work</li><li>Box answers &amp; units</li></ul>'
    + '<script>alert(1)</script><style>p{}</style><iframe src="x"></iframe><img src=x onerror="alert(2)"><!-- hidden 99 problems -->';
  const text = contentText(html);
  expect(text).toBe('Instructions\n\nDo problems 1–12.\n\n• Show work\n\n• Box answers & units');
  expect(text).not.toMatch(/alert|onerror|<|hidden/);
  expect(contentText('Already plain: problems 1-5')).toBe('Already plain: problems 1-5');
  expect(contentText(null)).toBe('');
  // Size limits: input and output are cut.
  expect(contentText('a'.repeat(500_000)).length).toBe(CONTENT_CONFIG.maxText);
  expect(contentText('&#x1F600; &#1114112; &bogus;')).toBe('😀 &bogus;');
});

test('A: attachments are counted from distinct file links, nothing is fetched', () => {
  expect(attachmentCount('<a href="/courses/1/files/55/download">a</a> <a href="/files/55">again</a> <img src="/files/56/preview">')).toBe(2);
  expect(attachmentCount('')).toBeUndefined();
});

// ── B. Classification ──────────────────────────────────────────────────────

test('B: classification in English, Spanish and Korean, with the documented precedence', () => {
  const cases: [string, string | undefined][] = [
    ['Exam Review', undefined], ['Midterm Review Sheet', undefined], ['Practice Exam', undefined], ['Repaso del examen', undefined], ['시험 복습', undefined],
    ['Midterm 2', 'exam'], ['Examen final', 'exam'], ['중간고사', 'exam'], ['Final', 'exam'],
    ['Final Project', 'project'], ['Ensayo final', 'essay'], ['El VIDEO del proyecto de MASTER CHEF', 'project'], ['프로젝트 발표', 'project'],
    ['Video Quiz 3', 'quiz'], ['쪽지시험 3', 'quiz'], ['Cuestionario 2', 'quiz'],
    ['Tarea 4', 'homework'], ['Ejercicios 3', 'homework'], ['과제 2', 'homework'],
    ['Laboratorio 5', 'lab'], ['Lab Report 2', 'lab'], ['Ensayo 1', 'essay'], ['에세이', 'essay'],
    ['Lectura: capítulo 4', 'reading'], ['Ch. 4 notes', 'reading'], ['Foro semana 3', 'discussion'],
    ['Week 3 check-in', undefined],
  ];
  for (const [title, kind] of cases) expect(classify({ title }), title).toBe(kind);
  // Group name only when the title says nothing; content only when title and group say nothing.
  expect(classify({ title: 'Week 3', group: 'Problem Sets' })).toBe('homework');
  expect(classify({ title: 'Exam Review', group: 'Homework' })).toBe('homework');
  expect(classify({ title: 'Week 3', features: f({ problems: 12 }) })).toBe('homework');
  expect(classify({ title: 'Week 3', features: f({ words: 800 }) })).toBe('essay');
  expect(classify({ title: 'Week 3', submissionTypes: ['online_quiz'] })).toBe('quiz');
  // Content that disagrees with itself: the existing fallback.
  expect(classify({ title: 'Week 3', features: f({ problems: 5, words: 500 }) })).toBeUndefined();
  // A chosen category wins over everything; "other" doesn't count.
  expect(classify({ title: 'Midterm 2', userKind: 'essay' })).toBe('essay');
  expect(classify({ title: 'Midterm 2', userKind: 'other' })).toBe('exam');
  // Title beats a structural hint ("Video Quiz" set up as an assignment is still a quiz; a project is not a quiz).
  expect(classify({ title: 'El VIDEO del proyecto de MASTER CHEF', submissionTypes: ['online_quiz'] })).toBe('project');
});

// ── C. Extraction ──────────────────────────────────────────────────────────

test('C: problem counts from ranges and lists, deduplicated; dates, pages, points never counted', () => {
  const cases: [string, number | undefined][] = [
    ['Problems 1-12', 12], ['Do problems 1, 3, 5-9 and #12', 8], ['Odd exercises 1-29', 15], ['Exercises 1-20 (odd)', 10],
    ['Ejercicios 3 a 15', 13], ['문제 1-10', 10], ['문제 10개를 푸세요', 10], ['Complete 10 questions', 10],
    ['Problems 2.3: 1-15', 15], ['Problems 1-6 (Section 3). Problems 1-6 again for review', 6],
    ['Problems 1-6 from 2.1 and problems 1-4 from 2.2', 10],
    ['Due Dec 1-5. Worth 10 points.', undefined], ['Read pages 12-30', undefined], ['Chapter 3-4 summary', undefined],
    ['Problems 1-500', undefined], ['Spend 30 minutes on it', undefined], ['', undefined],
  ];
  for (const [text, n] of cases) expect(problemCount(text), text).toBe(n);
});

test('C: writing length kept apart from reading pages', () => {
  expect(wordRequirement('Write a 1,500-2,000 word essay')).toBe(1750);
  expect(wordRequirement('Escribe un ensayo de 500 palabras')).toBe(500);
  expect(wordRequirement('1000자 이상 작성하세요')).toBe(1000);
  expect(wordRequirement('Read the 3000 word article')).toBeUndefined();
  expect(pageRequirements('5-7 page paper, double spaced', undefined)).toEqual({ pages: 6 });
  expect(pageRequirements('Read pages 45-60 and pp. 70-79', undefined)).toEqual({ readingPages: 26 });
  expect(pageRequirements('Read 20 pages of chapter 3', undefined)).toEqual({ readingPages: 20 });
  expect(pageRequirements('Read pages 10-20, then write a 3 page response', undefined)).toEqual({ readingPages: 11, pages: 3 });
});

test('C: features carry provenance: missing, unsupported, confirmed zero, extracted; never fabricated', () => {
  const none = extractFeatures({ title: 'Homework 3', description: '' });
  expect(featureStatus(none, 'problems')).toBe('missing');
  expect(none.text).toBeUndefined();
  const noCount = extractFeatures({ title: 'Homework 3', description: '<p>Show all work.</p>' });
  expect(featureStatus(noCount, 'problems')).toBe('missing'); // no number stated ≠ zero problems
  expect(featureStatus(noCount, 'attachments')).toBe('confirmed-zero');
  const quiz = extractFeatures({ title: 'Quiz 2', description: '', rubric: [], quiz: { questionCount: 20, timeLimit: null } });
  expect(quiz).toMatchObject({ quizQuestions: 20, rubricCriteria: 0 });
  expect(featureStatus(quiz, 'quizMinutes')).toBe('missing'); // no time limit isn't a zero-minute quiz
  const newQuiz = extractFeatures({ title: 'Quiz 3', quiz: 'unsupported' });
  expect(featureStatus(newQuiz, 'quizQuestions')).toBe('unsupported');
  expect(extractFeatures({ title: 'HW', description: 'Problems 1-12' })).toMatchObject({ v: FEATURE_VERSION, problems: 12, text: true });
  // Deterministic.
  expect(extractFeatures({ title: 'HW', description: 'Problems 1-12' })).toEqual(extractFeatures({ title: 'HW', description: 'Problems 1-12' }));
});

test('C: stored features are checked; anything odd is dropped', () => {
  expect(cleanFeatures({ v: FEATURE_VERSION, rev: 'x', problems: 12, quizQuestions: null, evil: '<script>' })).toEqual({ v: FEATURE_VERSION, rev: 'x', problems: 12, quizQuestions: null });
  expect(cleanFeatures({ v: 99, rev: 'x', problems: 12 })).toBeUndefined();
  expect(cleanFeatures({ v: FEATURE_VERSION, rev: 'x', problems: -3, words: 'many', deliverables: ['video', 'bomb'] })).toEqual({ v: FEATURE_VERSION, rev: 'x', deliverables: ['video'] });
});

// ── D. Adjustment ──────────────────────────────────────────────────────────

test('D: one shrunk, bounded ratio; dead band; needs 3 comparable; same measure only', () => {
  const hist = [{ minutes: 60, lastAt: 1, features: f({ problems: 6 }) }, { minutes: 60, lastAt: 2, features: f({ problems: 6 }) }, { minutes: 60, lastAt: 3, features: f({ problems: 6 }) }];
  const a = contentAdjustment(f({ problems: 12 }), 'homework', hist, 0.85)!;
  expect(a).toMatchObject({ measure: 'problems', targetValue: 12, referenceValue: 6, comparable: 3, rawRatio: 2, applied: true });
  expect(a.ratio).toBeCloseTo(Math.SQRT2, 6); // 2^(3/6)
  // Bounds.
  expect(contentAdjustment(f({ problems: 200 }), 'homework', hist, 0.85)!.ratio).toBe(CONTENT_CONFIG.maxRatio);
  expect(contentAdjustment(f({ problems: 1 }), 'homework', hist, 0.85)!.ratio).toBe(CONTENT_CONFIG.minRatio);
  // Within ±10%: nothing.
  expect(contentAdjustment(f({ problems: 6 }), 'homework', hist, 0.85)).toMatchObject({ applied: false, ratio: 1 });
  // Two comparable: none.
  expect(contentAdjustment(f({ problems: 12 }), 'homework', hist.slice(0, 2), 0.85)).toBeNull();
  // Different measure: words aren't compared with problems.
  expect(contentAdjustment(f({ words: 1000 }), 'essay', hist, 0.85)).toBeNull();
  // Points, rubric and attachments never make a ratio.
  expect(contentAdjustment(f({ rubricCriteria: 8, attachments: 3 }), 'homework', hist, 0.85)).toBeNull();
});

// ── Fixtures 1–5 ───────────────────────────────────────────────────────────

test('fixture 1: six vs twelve problems; Free keeps the baseline, Pro scales it with a short reason', () => {
  const history = sets([[55, 6], [60, 6], [65, 6], [60, 6], [62, 7]]);
  const free = estimateAssignment(target(f({ problems: 12 })), history);
  const six = estimateAssignment(target(f({ problems: 6 })), history, undefined, PRO);
  const twelve = estimateAssignment(target(f({ problems: 12 })), history, undefined, PRO);
  expect(free.content).toBeUndefined();
  expect(free.baseline).toBeUndefined();
  expect(six).toMatchObject({ lowerMinutes: free.lowerMinutes, upperMinutes: free.upperMinutes, planningMinutes: free.planningMinutes });
  expect(six.content?.applied).toBe(false);
  expect(twelve.baseline).toEqual({ lowerMinutes: free.lowerMinutes, upperMinutes: free.upperMinutes, planningMinutes: free.planningMinutes });
  expect(twelve.upperMinutes).toBeGreaterThan(free.upperMinutes);
  expect(twelve.lowerMinutes).toBeGreaterThan(free.lowerMinutes);
  expect(twelve.planningMinutes).toBeGreaterThanOrEqual(twelve.lowerMinutes);
  expect(twelve.planningMinutes).toBeLessThanOrEqual(twelve.upperMinutes);
  expect(twelve.lowerMinutes % 15 + twelve.upperMinutes % 15 + twelve.planningMinutes % 5).toBe(0);
  expect(twelve.explanation).toBe('12 problems; your last 5 in Problem Sets had about 6');
  expect(twelve.source).toBe('course-group');
  // range-v4 (Stage 4B) adds the pre-adaptive range after ';pre=' (no adaptive step here, so it's the range itself).
  expect(methodOf(twelve)).toBe(`${METHOD_VERSION}:course-group+content;pre=${twelve.lowerMinutes}/${twelve.upperMinutes}/${twelve.planningMinutes}`);
  expect(methodOf(six)).toBe(`${METHOD_VERSION}:course-group;pre=${six.lowerMinutes}/${six.upperMinutes}/${six.planningMinutes}`);
  expect(originalEstimateOf(twelve, 'at').method).toBe(methodOf(twelve));
  // Pro without content: the baseline, unchanged.
  expect(estimateAssignment(target(), history, undefined, PRO)).toEqual(free);
});

test('fixture 2: "El VIDEO del proyecto de MASTER CHEF" is a project, not a quiz', () => {
  const e = estimateAssignment({ title: 'El VIDEO del proyecto de MASTER CHEF', subjectId: 'span', subjectName: 'Español 2' }, []);
  expect(e).toMatchObject({ kind: 'project', source: 'typical' });
  expect(formatRange(e)).toBe('3–5h');
});

test('fixture 3: a new student keeps the typical range, even with rich content and Pro', () => {
  const e = estimateAssignment(target(f({ problems: 40, rubricCriteria: 6, attachments: 3 })), [], undefined, PRO);
  expect(e).toMatchObject({ source: 'typical', lowerMinutes: 60, upperMinutes: 120, sampleSize: 0 });
  expect(e.content).toBeUndefined();
  // Two comparable sets with counts aren't enough either.
  const two = estimateAssignment(target(f({ problems: 12 })), sets([[60], [60], [60, 6], [60, 6]]), undefined, PRO);
  expect(two.content).toBeUndefined();
});

test('fixture 4: misleading points change nothing', () => {
  const history = sets([[55, 6], [60, 6], [65, 6]]);
  const low = estimateAssignment(target(f({ problems: 6 })), history, undefined, PRO);
  const highPoints = extractFeatures({ title: 'Problem Set 9', description: 'Problems 1-6. Worth 100 points (10 points each, 25 pts bonus).', pointsPossible: 100 });
  expect(highPoints.problems).toBe(6);
  const high = estimateAssignment(target(highPoints), history, undefined, PRO);
  expect([high.lowerMinutes, high.upperMinutes, high.planningMinutes]).toEqual([low.lowerMinutes, low.upperMinutes, low.planningMinutes]);
});

test('fixture 5: a content revision is a new revision and a new answer; the same content is the same answer', () => {
  const before = extractFeatures({ title: 'Problem Set 9', description: 'Problems 1-6' });
  const same = extractFeatures({ title: 'Problem Set 9', description: '<p>Problems 1-6</p>' });
  const after = extractFeatures({ title: 'Problem Set 9', description: 'Problems 1-14' });
  expect(same.rev).toBe(before.rev);
  expect(after.rev).not.toBe(before.rev);
  const history = sets([[55, 6], [60, 6], [65, 6]]);
  const a = estimateAssignment(target(before), history, undefined, PRO);
  const b = estimateAssignment(target(after), history, undefined, PRO);
  expect(b.upperMinutes).toBeGreaterThan(a.upperMinutes);
  expect(b.baseline).toEqual({ lowerMinutes: a.lowerMinutes, upperMinutes: a.upperMinutes, planningMinutes: a.planningMinutes });
});

// ── E. Parity ──────────────────────────────────────────────────────────────

test('E: the extension bundle and the app give the same content-aware answer from the same rows and snapshot', () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/estimator.js'), ctx);
  const ext = ctx.somaEstimator as typeof import('../src/lib/estimator');
  const history: History[] = [1, 2, 3, 4].map(i => ({ id: `h${i}`, subject_id: 'phys', task_text: `Problem Set ${i}`, duration_seconds: (50 + i * 5) * 60, date: `2026-10-0${i}`, todo_id: `p${i}` }));
  const todos = [1, 2, 3, 4].map(i => ({ id: `p${i}`, text: `Problem Set ${i}`, status: 'done', subjectId: 'phys', date: '', assignmentId: 100 + i, canvasHost: 'school.instructure.com' })) as Todo[];
  const feats = (n: number) => extractFeatures({ title: 'x', description: `Problems 1-${n}` });
  const snapshots = [{ kind: 'canvas', host: 'school.instructure.com', groups: [{ id: 10, courseId: 7, name: 'Problem Sets' }],
    assignments: [...[1, 2, 3, 4].map(i => ({ id: 100 + i, courseId: 7, groupId: 10, features: feats(6) })), { id: 105, courseId: 7, groupId: 10, features: feats(12) }] }];
  const app = estimateFor({ title: 'Problem Set 5', subjectId: 'phys', subjectName: 'Physics 7A', assignmentId: 105, canvasHost: 'school.instructure.com' }, { history, todos }, snapshots, PRO);
  const dir = ext.canvasDirectory(snapshots);
  const extObs = ext.normalizeHistory(history, todos.map(x => ({ id: x.id, text: x.text, status: x.status, subjectId: x.subjectId, assignmentId: x.assignmentId ?? null, canvasHost: x.canvasHost ?? null })), dir.infoOfTask);
  const info = dir.infoOf('school.instructure.com', 105)!;
  const meta = { host: 'school.instructure.com', courseId: 7, assignmentId: 105, title: 'Problem Set 5', groupId: 10, groupName: 'Problem Sets', features: info.features };
  const fromExt = ext.estimateAssignment(ext.targetOf(meta, { id: 'phys', name: 'Physics 7A' }), extObs, undefined, PRO);
  expect(JSON.parse(JSON.stringify(fromExt))).toEqual(JSON.parse(JSON.stringify(app)));
  expect(app.content?.applied).toBe(true);
  // Free in the app (the default until the shell sets Pro) is the baseline.
  expect(estimateFor({ title: 'Problem Set 5', subjectId: 'phys', assignmentId: 105, canvasHost: 'school.instructure.com' }, { history, todos }, snapshots).content).toBeUndefined();
});

test('E: the forecast bundle is built from the same estimator (content included)', () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/estimator.js'), ctx);
  const ext = ctx.somaEstimator as typeof import('../src/lib/estimator');
  expect(typeof ext.extractFeatures).toBe('function');
  expect(ext.METHOD_VERSION).toBe(METHOD_VERSION);
  expect(read('extension/forecast.js')).toContain('your recent ones');
});

// ── F. Privacy and lifecycle ───────────────────────────────────────────────

test('F: a synced snapshot keeps only the counts, never more; the description cut is unchanged', () => {
  const raw = {
    kind: 'canvas', v: 1, host: 'school.instructure.com', syncedAt: '2026-12-06T10:00:00Z',
    courses: [{ id: 7, name: 'Physics', courseCode: 'PHYS', weighted: false }], groups: [],
    assignments: [{ id: 1, courseId: 7, name: 'PS 1', dueAt: null, htmlUrl: '', description: '', pointsPossible: 10, groupId: null,
      submittedAt: null, workflowState: 'unsubmitted', submissionTypes: ['online_upload'],
      features: { v: FEATURE_VERSION, rev: 'abc', problems: 12, rawText: 'secret prompt', html: '<b>x</b>' } }],
    announcements: [],
  };
  const s = normalizeSnapshot(raw)!;
  const a = (s as { assignments: Record<string, unknown>[] }).assignments[0];
  expect(a.features).toEqual({ v: FEATURE_VERSION, rev: 'abc', problems: 12 });
  expect(a.submissionTypes).toEqual(['online_upload']);
  expect(JSON.stringify(a)).not.toContain('secret');
});

test('F: canvas.js keeps derived counts only, reads quizzes only for courses with quizzes, and downloads nothing', () => {
  const src = read('extension/canvas.js');
  expect(src).toContain('...featuresOf(a, quizzes)');
  expect(src).toMatch(/if \(!list\.some\(a => a && a\.quiz_id\)\) return out;/);
  expect(src).not.toMatch(/\/download|\/files\/\$\{/);
  expect(read('extension/offscreen.html')).toMatch(/estimator\.js[\s\S]*canvas\.js/);
});

test('F: the card never writes an estimate because it was shown', () => {
  const src = read('extension/soma-api.js');
  expect(src).not.toContain('keepOriginal');
  expect(src).toContain("action: 'get-subscription'");
});

// ── G. Entitlements stay outside the engine ────────────────────────────────

test('G: content-aware is Pro through the shared table; the pure modules never check a plan', async () => {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(read('extension/entitlements.js'), ctx);
  const { decide } = ctx.somaEntitlements as { decide: (f: string, w: { signedIn: boolean; status?: string }) => string };
  expect(decide('adaptiveEstimates', { signedIn: true, status: 'active' })).toBe('ok');
  expect(decide('adaptiveEstimates', { signedIn: true, status: 'free' })).toBe('pro');
  expect(decide('adaptiveEstimates', { signedIn: true })).toBe('pro');
  expect(decide('adaptiveEstimates', { signedIn: false })).toBe('signin');
  for (const file of ['src/lib/estimator.ts', 'src/lib/estimateContent.ts', 'src/lib/forecast.ts']) {
    expect(read(file), file).not.toMatch(/subscription|somaEntitlements|entitlements'/);
  }
});

// ── H. Regression against range-v2 (Stage 3.1 baseline) ────────────────────

test('H: without content, Free answers match the Stage 3.1 numbers for the same history', () => {
  // Same history and expectations as tests/estimator.spec.ts (range-v2).
  const history = sets([[90], [95], [100], [105], [110]]);
  expect(estimateAssignment(target(), history)).toMatchObject({ lowerMinutes: 90, upperMinutes: 120, source: 'course-group', sampleSize: 5 });
  expect(estimateAssignment({ title: 'Homework 4', subjectId: 'x' }, [])).toMatchObject({ lowerMinutes: 60, upperMinutes: 120, planningMinutes: 105, source: 'typical' });
  expect(estimateAssignment({ title: 'Week 3 check-in', subjectId: 'x' }, [])).toMatchObject({ lowerMinutes: 45, upperMinutes: 75, source: 'generic' });
});

test('H: history classification uses synced Canvas structure (a quiz handed in online is a quiz)', () => {
  const sessions = [1, 2, 3].map(i => ({ id: `s${i}`, todo_id: `t${i}`, duration_seconds: 1800, date: `2026-10-0${i}` }));
  const tasks = [1, 2, 3].map(i => ({ id: `t${i}`, text: `Week ${i} check`, status: 'done', subjectId: 'bio', assignmentId: 200 + i, canvasHost: 'school.instructure.com' }));
  const dir = canvasDirectory([{ kind: 'canvas', host: 'school.instructure.com', groups: [], assignments: [1, 2, 3].map(i => ({ id: 200 + i, courseId: 9, groupId: null, submissionTypes: ['online_quiz'] })) }]);
  const obs = normalizeHistory(sessions, tasks, dir.infoOfTask);
  expect(obs.map(o => o.kind)).toEqual(['quiz', 'quiz', 'quiz']);
});
