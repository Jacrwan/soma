// Pure, no runtime imports: bundled into extension/estimator.js with the
// estimator (extension/build-estimator.mjs) and loaded by canvas.js at sync.

/**
 * Content-aware estimation, Stage 4A (2026-12-06). Deterministic: no AI, no
 * network, no clock. Canvas content is untrusted page text: it is only read
 * as a string here (never run, never put into a page as HTML) and cut to a
 * fixed size first.
 *
 *   contentText       Canvas HTML (or already-flat text) → plain text with
 *                     lines, list items and headings kept
 *   extractFeatures   plain text + Canvas structured fields → ComplexityFeatures
 *   classify          title, group, user's category, content → kind of work
 *   contentAdjustment target + comparable history → one bounded ratio
 *
 * Only ComplexityFeatures (a few counts) are ever kept; raw text is not.
 */

export const FEATURE_VERSION = 1;

/** Every tunable number for content, in one place. */
export const CONTENT_CONFIG = {
  /** Characters of HTML read at most, and of text kept after conversion. */
  maxHtml: 100_000,
  maxText: 20_000,
  /** A count above this is not believed (a range "1-500" is a page range or a typo). */
  maxProblems: 200,
  maxWords: 20_000,
  maxPages: 400,
  /** Comparable finished work needed before the ratio is used. */
  minComparable: 3,
  maxComparable: 8,
  /** Shrinkage: ratio^(n / (n + k)). k = 3: three comparables move halfway (in log terms). */
  shrinkK: 3,
  minRatio: 0.5,
  maxRatio: 2.5,
  /** Ratios this close to 1 leave the estimate as it is (noise, not a difference). */
  deadBand: 0.1,
} as const;
export type ContentConfig = typeof CONTENT_CONFIG;

// ── Features ────────────────────────────────────────────────────────────────

/**
 * What an assignment's content says, as small numbers. Provenance:
 *   field absent   missing (not stated, or no content to read)
 *   null           unsupported (Canvas doesn't give it here, e.g. New Quizzes)
 *   0              confirmed zero (only from a structured Canvas field)
 *   n > 0          extracted
 * A count found in text is never 0: "no number found" is missing, not zero.
 */
export type ComplexityFeatures = {
  v: number;
  /** Problems/exercises/questions to do (homework-style), deduplicated. */
  problems?: number;
  /** Writing required: words, else pages (midpoint of a stated range). */
  words?: number;
  pages?: number;
  /** Pages to read (a page range or "read N pages"). Never mixed with writing. */
  readingPages?: number;
  /** Quiz metadata (Canvas classic quizzes). Not study time. */
  quizQuestions?: number | null;
  quizMinutes?: number | null;
  /** Weak evidence: kept for explanations and later stages, never a ratio. */
  rubricCriteria?: number;
  attachments?: number;
  /** Deliverables named in the content ("video", "presentation"…): classification only. */
  deliverables?: string[];
  /** Whether there was any description text at all. */
  text?: boolean;
  /** Changes when anything the features were read from changes. */
  rev: string;
};

export type FeatureStatus = 'extracted' | 'confirmed-zero' | 'missing' | 'unsupported';
type NumericFeature = 'problems' | 'words' | 'pages' | 'readingPages' | 'quizQuestions' | 'quizMinutes' | 'rubricCriteria' | 'attachments';
export function featureStatus(f: ComplexityFeatures | undefined, key: NumericFeature): FeatureStatus {
  const v = f?.[key];
  if (v === undefined) return 'missing';
  if (v === null) return 'unsupported';
  return v === 0 ? 'confirmed-zero' : 'extracted';
}

// ── Normalization ───────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * Plain text from Canvas HTML, by string rules only (no DOM, so it runs in a
 * service worker and in tests, and nothing in it can execute). Block ends
 * become line breaks, list items start with "• ", script/style/iframe
 * content is dropped, entities decoded. Already-plain text passes through.
 */
export function contentText(html: string | null | undefined, config: ContentConfig = CONTENT_CONFIG): string {
  if (!html) return '';
  let s = String(html).slice(0, config.maxHtml);
  s = s.replace(/<!--[\s\S]*?(-->|$)/g, ' ')
    .replace(/<(script|style|iframe|noscript|object|embed|svg|math|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/?(p|div|h[1-6]|ul|ol|li|tr|table|section|article|blockquote|pre|header|footer|dd|dt)\b[^>]*>/gi, '\n')
    .replace(/<\/?(td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>?/g, ' ');
  s = decode(s);
  return s.split('\n').map(l => l.replace(/[\t  ​]+/g, ' ').trim()).filter((l, i, all) => l || (i > 0 && all[i - 1]))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, config.maxText);
}

/** Distinct Canvas file links in the HTML (no download, no request). */
export function attachmentCount(html: string | null | undefined): number | undefined {
  if (!html) return undefined;
  const ids = new Set<string>();
  for (const m of String(html).slice(0, CONTENT_CONFIG.maxHtml).matchAll(/\/files\/(\d{1,15})/g)) ids.add(m[1]);
  return ids.size;
}

// ── Extraction ──────────────────────────────────────────────────────────────

const DASH = '(?:-|–|—|to|through|thru|a|al|hasta|~|부터)';
const ITEM = `\\d{1,3}(?![.]\\d)[a-z]?(?:\\s*${DASH}\\s*\\d{1,3}[a-z]?)?`;
// Words that name a set of problems. Korean 문제/문항 (problem/item), Spanish problemas/ejercicios/preguntas.
const PROBLEM_WORD = '(?:problems?|exercises?|questions?|qs?|probs?|exs?|problemas?|ejercicios?|preguntas?|actividades|문제|문항)';
const PARITY = '(?:(odd|even|odd-numbered|even-numbered|impares|pares|홀수|짝수)\\s+(?:numbered\\s+)?)?';
// "problems 1-12, 15, 17", "#1–10", "odd exercises 1-29", "ejercicios 3 a 15", "문제 1-10".
const LIST_RE = new RegExp(`${PARITY}(?:(?<![A-Za-z])${PROBLEM_WORD}\\s*(?:#|nos?\\.?|numbers?|n[uú]meros?)?|#)\\s*:?\\s*(?:\\d{1,2}\\.\\d{1,2}\\s*:?\\s*(?:#\\s*)?)?(${ITEM}(?:\\s*(?:,|and|y|&|및)\\s*(?:#\\s*)?${ITEM})*)(?:\\s*\\(?(odd|even|odds|evens|impares|pares|홀수|짝수)\\)?(?:\\s+only)?)?`, 'giu');
// "12 problems", "complete 10 questions", "10 ejercicios", "문제 10개", "10개 문제".
const QTY_RE = new RegExp(`(?<![\\d.])(\\d{1,3})\\s+(?:short\\s+|practice\\s+|word\\s+|review\\s+)?${PROBLEM_WORD}(?![A-Za-z])|문제\\s*(\\d{1,3})\\s*개|(\\d{1,3})\\s*개(?:의)?\\s*(?:문제|문항)`, 'giu');
// Units that make a number not a problem number.
const NOT_PROBLEMS = /^\s*(?:개|points?|pts?|puntos|점|%|pages?|pp?\.|páginas?|페이지|쪽|minutes?|mins?|hours?|hrs?|days?|minutos|horas|분|시간|words?|palabras)/i;
const MONTHS = /(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)[a-z]*\.?\s*$/i;
const PAGE_BEFORE = /(?:pages?|pp?\.|pgs?\.?|páginas?|pág\.?|페이지|쪽|chapters?|ch\.|cap[ií]tulos?|section|sec\.|§|unit|week|semana|lesson|lecci[oó]n)\s*$/i;

function expand(list: string, parity: string | undefined, max: number): Set<number> {
  const nums = new Set<number>();
  const odd = parity && /^(odd|odds|odd-numbered|impares|홀수)$/i.test(parity);
  const even = parity && /^(even|evens|even-numbered|pares|짝수)$/i.test(parity);
  for (const part of list.split(/\s*(?:,|\band\b|\by\b|&|및)\s*/i)) {
    const m = new RegExp(`^#?\\s*(\\d{1,3})[a-z]?(?:\\s*${DASH}\\s*(\\d{1,3})[a-z]?)?$`, 'i').exec(part.trim());
    if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (b < a || b - a >= max) continue;
    for (let n = a; n <= b; n++) if ((!odd || n % 2 === 1) && (!even || n % 2 === 0)) nums.add(n);
  }
  return nums;
}

/**
 * How many problems the text asks for. Lists and ranges after a problem word
 * ("Problems 1-12, 15"), deduplicated within the list; separate lists add
 * up (each section's "#1-10"), the same list twice counts once. Dates, page
 * and chapter numbers, points and minutes are never counted. Without a list,
 * the largest "N problems". Undefined when the text names none.
 */
export function problemCount(text: string, config: ContentConfig = CONTENT_CONFIG): number | undefined {
  if (!text) return undefined;
  let total = 0;
  const seen = new Set<string>();
  for (const m of text.matchAll(LIST_RE)) {
    const before = text.slice(Math.max(0, m.index! - 24), m.index!);
    if (MONTHS.test(before) || PAGE_BEFORE.test(before)) continue;
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 12);
    if (NOT_PROBLEMS.test(after)) continue;
    // A bare "#" list needs a problem word nearby, else "#3" is an ordinal.
    if (!new RegExp(PROBLEM_WORD, 'iu').test(m[0]) && !new RegExp(PROBLEM_WORD, 'iu').test(text.slice(Math.max(0, m.index! - 40), m.index!))) continue;
    const nums = expand(m[2], m[1] || m[3], config.maxProblems);
    if (!nums.size) continue;
    const key = [...nums].join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    total += nums.size;
  }
  if (total > 0) return Math.min(total, config.maxProblems);
  let best = 0;
  for (const m of text.matchAll(QTY_RE)) {
    const n = Number(m[1] ?? m[2] ?? m[3]);
    if (n > 0 && n <= config.maxProblems) best = Math.max(best, n);
  }
  return best || undefined;
}

const NUM = '(\\d{1,2}(?:,\\d{3})|\\d{1,5})';
const WRITE_CUE = /(writ|essay|paper|report|draft|reflection|response|double[- ]spaced|single[- ]spaced|font|mla|apa|ensayo|escrib|redacci|informe|reflexi|에세이|작성|보고서|감상문|글)/i;
const READ_CUE = /(read|reading|textbook|lectura|leer|lee |읽|교과서)/i;
const lastIndex = (s: string, re: RegExp) => { let at = -1; for (const m of s.matchAll(new RegExp(re.source, 'gi'))) at = m.index!; return at; };
const nearestCue = (s: string): 'read' | 'write' | undefined => {
  const r = lastIndex(s, READ_CUE), w = lastIndex(s, WRITE_CUE);
  return r < 0 && w < 0 ? undefined : r > w ? 'read' : 'write';
};
const firstCue = (s: string): 'read' | 'write' | undefined => {
  const r = s.search(READ_CUE), w = s.search(WRITE_CUE);
  return r < 0 && w < 0 ? undefined : r < 0 ? 'write' : w < 0 ? 'read' : r < w ? 'read' : 'write';
};
const num = (s: string) => Number(s.replace(/,/g, ''));
const mid = (a: number, b?: number) => b && b > a ? Math.round((a + b) / 2) : a;

/** Words of writing required ("1,500–2,000 words", "500 palabras", "1000자"): midpoint of a range. */
export function wordRequirement(text: string, config: ContentConfig = CONTENT_CONFIG): number | undefined {
  if (!text) return undefined;
  let best: number | undefined;
  const re = new RegExp(`${NUM}\\s*(?:\\+|or more)?\\s*(?:(?:-|–|—|to|a|~)\\s*${NUM}\\s*)?(?:words?|palabras|단어|글자|자(?![가-힣]))`, 'giu');
  for (const m of text.matchAll(re)) {
    const ctx = text.slice(Math.max(0, m.index! - 30), m.index!);
    if (/(read|lee|읽)/i.test(ctx) && !WRITE_CUE.test(ctx)) continue;
    const n = mid(num(m[1]), m[2] ? num(m[2]) : undefined);
    if (n >= 50 && n <= config.maxWords) best = Math.max(best ?? 0, n);
  }
  return best;
}

/**
 * Pages: writing ("5–7 page paper", "3 páginas") and reading ("read pages
 * 45–60", "pp. 12–30", "read 20 pages") kept apart. A number before "pages"
 * is a length; "pages N–M" is a page range (its span). Which one a length
 * is comes from the words around it, else the kind of work.
 */
export function pageRequirements(text: string, kind: string | undefined, config: ContentConfig = CONTENT_CONFIG): { pages?: number; readingPages?: number } {
  const out: { pages?: number; readingPages?: number } = {};
  if (!text) return out;
  const add = (key: 'pages' | 'readingPages', n: number) => { if (n > 0 && n <= config.maxPages) out[key] = (out[key] ?? 0) + n; };
  // Page ranges: "pages 45-60", "pp. 45–60", "p. 12-20", "páginas 10 a 25", "45-60쪽".
  const ranges = /(?<![A-Za-z])(?:pages?|pp\.?|p\.|pgs?\.?|páginas?|págs?\.?)\s*(\d{1,4})\s*(?:-|–|—|to|a|through)\s*(\d{1,4})|(\d{1,4})\s*(?:-|–|~)\s*(\d{1,4})\s*(?:쪽|페이지)/giu;
  const seen = new Set<string>();
  for (const m of text.matchAll(ranges)) {
    const a = Number(m[1] ?? m[3]), b = Number(m[2] ?? m[4]);
    if (!(b > a)) continue;
    const key = `${a}-${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    add('readingPages', b - a + 1);
  }
  // Lengths: "5-7 page(s)", "3 páginas", "10 pages", "5쪽 분량".
  const lengths = /(\d{1,3})\s*(?:(?:-|–|—|to|a)\s*(\d{1,3})\s*)?(?:full\s+|double[- ]spaced\s+|single[- ]spaced\s+)?(?:pages?|pp\b|páginas?|페이지|쪽)/giu;
  for (const m of text.matchAll(lengths)) {
    const n = mid(Number(m[1]), m[2] ? Number(m[2]) : undefined);
    const before = text.slice(Math.max(0, m.index! - 12), m.index!);
    if (/(pages?|pp\.?|p\.|páginas?)\s*$/i.test(before)) continue; // part of a range already read
    // The nearest cue before it decides ("read pages 10-20, then write a 3 page response"), else one after it.
    const cue = nearestCue(text.slice(Math.max(0, m.index! - 50), m.index!)) ?? firstCue(text.slice(m.index! + m[0].length, m.index! + m[0].length + 40));
    const reading = cue === 'read', writing = cue === 'write';
    if (reading || (!writing && kind === 'reading')) add('readingPages', n);
    else if (writing || kind === 'essay') out.pages = Math.max(out.pages ?? 0, n);
  }
  return out;
}

const DELIVERABLES: [string, RegExp][] = [
  ['video', /\b(videos?|v[ií]deos?|film|filmar|grabar un v[ií]deo)\b|영상|동영상/iu],
  ['presentation', /\b(presentations?|presentaci[oó]n|presentar|slides?|diapositivas|powerpoint|google slides)\b|발표|프레젠테이션/iu],
  ['poster', /\b(posters?|p[oó]ster|cartel|infographic|infograf[ií]a)\b|포스터/iu],
  ['podcast', /\b(podcasts?)\b|팟캐스트/iu],
  ['model', /\b(maqueta|diorama|prototype|prototipo)\b|모형/iu],
  ['website', /\b(website|sitio web|p[aá]gina web)\b|웹사이트/iu],
];
export const deliverablesIn = (text: string) => DELIVERABLES.filter(([, re]) => re.test(text)).map(([k]) => k);

/** Small deterministic hash (FNV-1a, base 36): a content revision, not security. */
export function revisionOf(...parts: unknown[]): string {
  let h = 0x811c9dc5;
  const s = parts.map(p => p === undefined ? '' : typeof p === 'string' ? p : JSON.stringify(p)).join('\u0001');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${FEATURE_VERSION}.${h.toString(36)}`;
}

/** Canvas structured fields the features can use (from the assignments / quizzes API). */
export type ContentInput = {
  title?: string;
  /** Description: HTML from Canvas, or text already flattened. */
  description?: string | null;
  pointsPossible?: number | null;
  /** Canvas `rubric` array, when the response had one; undefined = not given. */
  rubric?: unknown[] | null;
  /** Classic quiz: question_count / time_limit (minutes, null = none). `unsupported` for New Quizzes. */
  quiz?: { questionCount?: number | null; timeLimit?: number | null } | 'unsupported';
  kind?: string;
};

/** Everything content-derived for one assignment. Pure. */
export function extractFeatures(input: ContentInput, config: ContentConfig = CONTENT_CONFIG): ComplexityFeatures {
  const text = contentText(input.description, config);
  const f: ComplexityFeatures = { v: FEATURE_VERSION, rev: '' };
  if (text) {
    f.text = true;
    const problems = problemCount(text, config);
    if (problems) f.problems = problems;
    const words = wordRequirement(text, config);
    if (words) f.words = words;
    const pages = pageRequirements(text, input.kind ?? (input.title ? classify({ title: input.title }) : undefined), config);
    if (pages.pages) f.pages = pages.pages;
    if (pages.readingPages) f.readingPages = pages.readingPages;
    const d = deliverablesIn(`${input.title ?? ''}\n${text}`);
    if (d.length) f.deliverables = d;
  }
  const files = attachmentCount(input.description);
  if (files !== undefined && text) f.attachments = files;
  if (Array.isArray(input.rubric)) f.rubricCriteria = input.rubric.length;
  if (input.quiz === 'unsupported') { f.quizQuestions = null; f.quizMinutes = null; }
  else if (input.quiz) {
    const q = Number(input.quiz.questionCount);
    if (Number.isInteger(q) && q >= 0 && q < 1000) f.quizQuestions = q;
    const t = Number(input.quiz.timeLimit);
    if (input.quiz.timeLimit != null && Number.isFinite(t) && t > 0 && t < 1000) f.quizMinutes = t;
  }
  f.rev = revisionOf(input.title ?? '', text, input.pointsPossible ?? null, f.rubricCriteria ?? null, input.quiz ?? null, f.attachments ?? null);
  return f;
}

/** A features object from storage or a message, checked; undefined if it isn't one. */
export function cleanFeatures(raw: unknown): ComplexityFeatures | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (r.v !== FEATURE_VERSION || typeof r.rev !== 'string' || r.rev.length > 40) return undefined;
  const f: ComplexityFeatures = { v: FEATURE_VERSION, rev: r.rev };
  const n = (k: NumericFeature, max: number, nullable = false) => {
    const v = r[k];
    if (v === null && nullable) (f as Record<string, unknown>)[k] = null;
    else if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max) (f as Record<string, unknown>)[k] = Math.round(v);
  };
  n('problems', CONTENT_CONFIG.maxProblems); n('words', CONTENT_CONFIG.maxWords); n('pages', CONTENT_CONFIG.maxPages); n('readingPages', CONTENT_CONFIG.maxPages);
  n('quizQuestions', 999, true); n('quizMinutes', 999, true); n('rubricCriteria', 200); n('attachments', 200);
  if (Array.isArray(r.deliverables)) {
    const d = r.deliverables.filter((x): x is string => typeof x === 'string' && DELIVERABLES.some(([k]) => k === x));
    if (d.length) f.deliverables = [...new Set(d)];
  }
  if (r.text === true) f.text = true;
  return f;
}

// ── Classification ──────────────────────────────────────────────────────────

/** The kinds Soma knows. A user's own category from this list always wins. */
export const KNOWN_KINDS = ['exam', 'quiz', 'lab', 'project', 'discussion', 'essay', 'homework', 'reading'] as const;

// Review/practice/study-guide words: "Exam Review", "Repaso del examen", "시험 복습" are not exams.
const REVIEW = /\b(review|reviews|repaso|study guide|gu[ií]a de estudio|practice|pr[aá]ctica|prep|preparation|preparaci[oó]n|corrections?|correcciones|wrapper)\b|복습|대비|정리/iu;
// "Final" alone is an exam; "final project/paper/essay/draft/presentation/report" is not.
const FINAL_NOT_EXAM = /\bfinal\s+(projects?|papers?|essays?|drafts?|presentations?|reports?|portfolios?|reflections?|videos?|labs?)\b/i;

/**
 * Title rules, in precedence order (first match wins). Spanish and Korean
 * words beside English ones. `project` before `exam`/`quiz`: "Final Project"
 * and a video project are projects. A bare "video" is not a project (a
 * "video quiz" is a quiz); it takes "project"/"proyecto"/"프로젝트" or a
 * deliverable verb ("create a video").
 */
const TITLE_RULES: [string, RegExp][] = [
  ['project', /\b(projects?|proyectos?|projet|capstone|portfolio|portafolio|presentations?|presentaci[oó]n)\b|프로젝트|발표|\b(create|make|film|record|crear|hacer|grabar)\s+(an?\s+|un\s+|una\s+)?(v[ií]deo|podcast|poster|p[oó]ster)\b/iu],
  ['exam', /\b(exams?|examen|ex[aá]menes|midterms?|finals?|tests?|parcial(es)?|pruebas? (final|parcial))\b|시험|중간고사|기말고사/iu],
  ['quiz', /\b(quiz(zes)?|quizz|cuestionarios?|pruebas?|prueba corta)\b|퀴즈|쪽지시험/iu],
  ['lab', /\b(labs?|laboratorios?|laboratory)\b|실험/iu],
  ['discussion', /\b(discussions?|forums?|discusi[oó]n|foro|debate)\b|토론/iu],
  ['essay', /\b(essays?|papers?|drafts?|reflections?|responses?|reports?|write-?ups?|ensayos?|composici[oó]n|redacci[oó]n|informes?|reflexi[oó]n|borrador)\b|에세이|보고서|감상문|작문|레포트|리포트/iu],
  ['homework', /\b(homework|hw|problem sets?|psets?|worksheets?|tareas?|deberes|ejercicios|hojas? de trabajo|actividad(es)?|assignment sheet)\b|과제|숙제|연습문제|문제지/iu],
  ['reading', /\b(reading|readings|chapters?|lectura|lecturas|leer|cap[ií]tulos?)\b|\bch\.\s*\d|읽기|독서|챕터/iu],
];

function fromText(s: string): string | undefined {
  if (!s) return undefined;
  for (const [kind, re] of TITLE_RULES) {
    if (!re.test(s)) continue;
    if (kind === 'exam') {
      if (REVIEW.test(s) || /쪽지시험/.test(s)) continue;
      // "Final" as the only exam word, beside another kind ("Final Project", "Ensayo final"): that kind.
      const onlyFinal = !/\b(exams?|examen|ex[aá]menes|midterms?|tests?|parcial(es)?|pruebas?)\b|시험|중간고사|기말고사/iu.test(s);
      if (onlyFinal && (FINAL_NOT_EXAM.test(s) || TITLE_RULES.some(([k, r]) => k !== 'exam' && r.test(s)))) continue;
    }
    if (kind === 'quiz' && REVIEW.test(s) && !/\bquiz/i.test(s)) continue;
    return kind;
  }
  return undefined;
}

/**
 * What content and Canvas's structure say, when they agree on one kind:
 * a Canvas quiz or discussion; a stated word/page requirement (essay); a
 * problem count (homework); only pages to read (reading); a deliverable
 * (project). Two different answers → undefined (the existing fallback).
 */
function fromContent(submissionTypes: string[] | undefined, f: ComplexityFeatures | undefined): string | undefined {
  const types = submissionTypes ?? [];
  if (types.includes('online_quiz')) return 'quiz';
  if (types.includes('discussion_topic')) return 'discussion';
  if (!f) return undefined;
  const votes = new Set<string>();
  if (f.words || f.pages) votes.add('essay');
  if (f.problems) votes.add('homework');
  if (f.readingPages && !f.words && !f.pages && !f.problems) votes.add('reading');
  if (f.deliverables?.some(d => d !== 'presentation') && !f.problems) votes.add('project');
  return votes.size === 1 ? [...votes][0] : undefined;
}

export type ClassifyInput = {
  title: string;
  /** Canvas assignment group name ("Problem Sets"). */
  group?: string;
  /** The student's (or import's) category on the Soma task. */
  userKind?: string | null;
  submissionTypes?: string[];
  features?: ComplexityFeatures;
};

/**
 * The kind of work. Precedence (first that answers):
 *   1. a category the student chose (a known kind; "other" doesn't count).
 *      Not todos.kind: importers write it with a "homework" default, so it
 *      isn't the student's choice; no caller passes one yet.
 *   2. the title, by TITLE_RULES
 *   3. the Canvas group name, by the same rules
 *   4. Canvas structure and content, only when they agree (fromContent)
 *   5. undefined: the estimator's general range
 */
export function classify(input: ClassifyInput): string | undefined {
  const user = input.userKind && (KNOWN_KINDS as readonly string[]).includes(input.userKind) ? input.userKind : undefined;
  return user ?? fromText(input.title) ?? (input.group ? fromText(input.group) : undefined) ?? fromContent(input.submissionTypes, input.features);
}

// ── Historical comparison and bounded adjustment ───────────────────────────

/** Which one measure a kind is compared on. One measure only: ratios never multiply. */
export type Measure = 'problems' | 'words' | 'pages' | 'readingPages' | 'quizQuestions';
const MEASURES: Record<string, Measure[]> = {
  homework: ['problems'], essay: ['words', 'pages'], reading: ['readingPages'], quiz: ['quizQuestions'],
  lab: ['problems'], discussion: ['words'],
};
const valueOf = (f: ComplexityFeatures | undefined, m: Measure): number | undefined => {
  const v = f?.[m];
  return typeof v === 'number' && v > 0 ? v : undefined;
};

/** The measure this target is compared on, if its content states one. */
export function measureFor(kind: string | undefined, f: ComplexityFeatures | undefined): Measure | undefined {
  for (const m of (kind && MEASURES[kind]) || ['problems']) if (valueOf(f, m) !== undefined) return m;
  return undefined;
}

export type ComparableObs = { minutes: number; lastAt: number; features?: ComplexityFeatures };

export type ContentAdjustment = {
  measure: Measure;
  targetValue: number;
  /** Recency-weighted median of the measure over the comparable work. */
  referenceValue: number;
  comparable: number;
  rawRatio: number;
  /** After shrinkage and bounds. 1 when within the dead band. */
  ratio: number;
  applied: boolean;
};

function weightedMedian(values: number[], weights: number[]): number {
  const pts = values.map((v, i) => [v, weights[i]] as const).sort((a, b) => a[0] - b[0]);
  const total = pts.reduce((n, [, w]) => n + w, 0);
  let cum = 0;
  for (const [v, w] of pts) { cum += w; if (cum >= total / 2 - 1e-9) return v; }
  return pts[pts.length - 1][0];
}

/**
 * One ratio for the target against comparable finished work: same measure
 * only, the most recent `maxComparable` that state it, at least
 * `minComparable`. ratio = (target / reference)^(n / (n + k)), then bounded.
 * Null when there's nothing to compare (the baseline stands).
 */
export function contentAdjustment(target: ComplexityFeatures | undefined, kind: string | undefined, comparable: ComparableObs[], recencyDecay: number, config: ContentConfig = CONTENT_CONFIG): ContentAdjustment | null {
  const measure = measureFor(kind, target);
  if (!measure) return null;
  const targetValue = valueOf(target, measure)!;
  const pool = comparable.filter(o => valueOf(o.features, measure) !== undefined)
    .sort((a, b) => b.lastAt - a.lastAt).slice(0, config.maxComparable);
  if (pool.length < config.minComparable) return null;
  const weights = pool.map((_, i) => recencyDecay ** i);
  const referenceValue = weightedMedian(pool.map(o => valueOf(o.features, measure)!), weights);
  const rawRatio = targetValue / referenceValue;
  const n = pool.length;
  const shrunk = Math.exp(Math.log(rawRatio) * n / (n + config.shrinkK));
  const bounded = Math.min(config.maxRatio, Math.max(config.minRatio, shrunk));
  const applied = Math.abs(bounded - 1) > config.deadBand;
  return { measure, targetValue, referenceValue, comparable: n, rawRatio, ratio: applied ? bounded : 1, applied };
}

const UNIT: Record<Measure, [string, string]> = {
  problems: ['problem', 'problems'], words: ['word', 'words'], pages: ['page', 'pages'],
  readingPages: ['page to read', 'pages to read'], quizQuestions: ['question', 'questions'],
};
const unit = (m: Measure, n: number) => UNIT[m][n === 1 ? 0 : 1];
const shown = (n: number) => n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(Math.round(n));

/** "12 problems; your last 5 in Problem Sets had about 6". */
export const adjustmentLine = (a: ContentAdjustment, scope = 'your recent ones') =>
  `${shown(a.targetValue)} ${unit(a.measure, a.targetValue)}; ${scope} had about ${shown(a.referenceValue)}`;
