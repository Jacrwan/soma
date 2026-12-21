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
    ADAPTIVE_CONFIG: () => ADAPTIVE_CONFIG,
    ADAPTIVE_VERSION: () => ADAPTIVE_VERSION,
    COMPATIBLE_METHODS: () => COMPATIBLE_METHODS,
    CONTENT_CONFIG: () => CONTENT_CONFIG,
    ESTIMATOR_CONFIG: () => ESTIMATOR_CONFIG,
    FEATURE_VERSION: () => FEATURE_VERSION,
    GENERIC_RANGE: () => GENERIC_RANGE,
    KNOWN_KINDS: () => KNOWN_KINDS,
    METHOD_VERSION: () => METHOD_VERSION,
    TYPICAL_RANGES: () => TYPICAL_RANGES,
    adjustmentLine: () => adjustmentLine,
    assignmentKey: () => assignmentKey,
    attachmentCount: () => attachmentCount,
    calibrationOf: () => calibrationOf,
    canvasDirectory: () => canvasDirectory,
    classify: () => classify,
    cleanFeatures: () => cleanFeatures,
    comparableContext: () => comparableContext,
    contentAdjustment: () => contentAdjustment,
    contentText: () => contentText,
    deliverablesIn: () => deliverablesIn,
    estimateAssignment: () => estimateAssignment,
    estimateLine: () => estimateLine,
    estimateMany: () => estimateMany,
    extractFeatures: () => extractFeatures,
    featureStatus: () => featureStatus,
    formatRange: () => formatRange,
    groupKeyOf: () => groupKeyOf,
    isOutstanding: () => isOutstanding,
    kindOf: () => kindOf,
    measureFor: () => measureFor,
    median: () => median,
    methodOf: () => methodOf,
    minutesLabel: () => minutesLabel,
    normalizeHistory: () => normalizeHistory,
    originalEstimateOf: () => originalEstimateOf,
    paceOf: () => paceOf,
    pageRequirements: () => pageRequirements,
    parseMethod: () => parseMethod,
    problemCount: () => problemCount,
    recencyWeights: () => recencyWeights,
    residualCorrection: () => residualCorrection,
    revisionOf: () => revisionOf,
    shapeRange: () => shapeRange,
    summaryDuration: () => summaryDuration,
    summaryRange: () => summaryRange,
    targetOf: () => targetOf,
    usableSample: () => usableSample,
    weightedPercentile: () => weightedPercentile,
    wordRequirement: () => wordRequirement,
    workloadTotal: () => workloadTotal
  });

  // src/lib/estimateContent.ts
  var FEATURE_VERSION = 1;
  var CONTENT_CONFIG = {
    /** Characters of HTML read at most, and of text kept after conversion. */
    maxHtml: 1e5,
    maxText: 2e4,
    /** A count above this is not believed (a range "1-500" is a page range or a typo). */
    maxProblems: 200,
    maxWords: 2e4,
    maxPages: 400,
    /** Comparable finished work needed before the ratio is used. */
    minComparable: 3,
    maxComparable: 8,
    /** Shrinkage: ratio^(n / (n + k)). k = 3: three comparables move halfway (in log terms). */
    shrinkK: 3,
    minRatio: 0.5,
    maxRatio: 2.5,
    /** Ratios this close to 1 leave the estimate as it is (noise, not a difference). */
    deadBand: 0.1
  };
  function featureStatus(f, key) {
    const v = f?.[key];
    if (v === void 0) return "missing";
    if (v === null) return "unsupported";
    return v === 0 ? "confirmed-zero" : "extracted";
  }
  var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
  function decode(s) {
    return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  }
  function contentText(html, config = CONTENT_CONFIG) {
    if (!html) return "";
    let s = String(html).slice(0, config.maxHtml);
    s = s.replace(/<!--[\s\S]*?(-->|$)/g, " ").replace(/<(script|style|iframe|noscript|object|embed|svg|math|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ").replace(/<li\b[^>]*>/gi, "\n• ").replace(/<(br|hr)\b[^>]*>/gi, "\n").replace(/<\/?(p|div|h[1-6]|ul|ol|li|tr|table|section|article|blockquote|pre|header|footer|dd|dt)\b[^>]*>/gi, "\n").replace(/<\/?(td|th)\b[^>]*>/gi, " ").replace(/<[^>]*>?/g, " ");
    s = decode(s);
    return s.split("\n").map((l) => l.replace(/[\t  ​]+/g, " ").trim()).filter((l, i, all) => l || i > 0 && all[i - 1]).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, config.maxText);
  }
  function attachmentCount(html) {
    if (!html) return void 0;
    const ids = /* @__PURE__ */ new Set();
    for (const m of String(html).slice(0, CONTENT_CONFIG.maxHtml).matchAll(/\/files\/(\d{1,15})/g)) ids.add(m[1]);
    return ids.size;
  }
  var DASH = "(?:-|–|—|to|through|thru|a|al|hasta|~|부터)";
  var ITEM = `\\d{1,3}(?![.]\\d)[a-z]?(?:\\s*${DASH}\\s*\\d{1,3}[a-z]?)?`;
  var PROBLEM_WORD = "(?:problems?|exercises?|questions?|qs?|probs?|exs?|problemas?|ejercicios?|preguntas?|actividades|문제|문항)";
  var PARITY = "(?:(odd|even|odd-numbered|even-numbered|impares|pares|홀수|짝수)\\s+(?:numbered\\s+)?)?";
  var LIST_RE = new RegExp(`${PARITY}(?:(?<![A-Za-z])${PROBLEM_WORD}\\s*(?:#|nos?\\.?|numbers?|n[uú]meros?)?|#)\\s*:?\\s*(?:\\d{1,2}\\.\\d{1,2}\\s*:?\\s*(?:#\\s*)?)?(${ITEM}(?:\\s*(?:,|and|y|&|및)\\s*(?:#\\s*)?${ITEM})*)(?:\\s*\\(?(odd|even|odds|evens|impares|pares|홀수|짝수)\\)?(?:\\s+only)?)?`, "giu");
  var QTY_RE = new RegExp(`(?<![\\d.])(\\d{1,3})\\s+(?:short\\s+|practice\\s+|word\\s+|review\\s+)?${PROBLEM_WORD}(?![A-Za-z])|문제\\s*(\\d{1,3})\\s*개|(\\d{1,3})\\s*개(?:의)?\\s*(?:문제|문항)`, "giu");
  var NOT_PROBLEMS = /^\s*(?:개|points?|pts?|puntos|점|%|pages?|pp?\.|páginas?|페이지|쪽|minutes?|mins?|hours?|hrs?|days?|minutos|horas|분|시간|words?|palabras)/i;
  var MONTHS = /(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)[a-z]*\.?\s*$/i;
  var PAGE_BEFORE = /(?:pages?|pp?\.|pgs?\.?|páginas?|pág\.?|페이지|쪽|chapters?|ch\.|cap[ií]tulos?|section|sec\.|§|unit|week|semana|lesson|lecci[oó]n)\s*$/i;
  function expand(list, parity, max) {
    const nums = /* @__PURE__ */ new Set();
    const odd = parity && /^(odd|odds|odd-numbered|impares|홀수)$/i.test(parity);
    const even = parity && /^(even|evens|even-numbered|pares|짝수)$/i.test(parity);
    for (const part of list.split(/\s*(?:,|\band\b|\by\b|&|및)\s*/i)) {
      const m = new RegExp(`^#?\\s*(\\d{1,3})[a-z]?(?:\\s*${DASH}\\s*(\\d{1,3})[a-z]?)?$`, "i").exec(part.trim());
      if (!m) continue;
      const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
      if (b < a || b - a >= max) continue;
      for (let n = a; n <= b; n++) if ((!odd || n % 2 === 1) && (!even || n % 2 === 0)) nums.add(n);
    }
    return nums;
  }
  function problemCount(text, config = CONTENT_CONFIG) {
    if (!text) return void 0;
    let total = 0;
    const seen = /* @__PURE__ */ new Set();
    for (const m of text.matchAll(LIST_RE)) {
      const before = text.slice(Math.max(0, m.index - 24), m.index);
      if (MONTHS.test(before) || PAGE_BEFORE.test(before)) continue;
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
      if (NOT_PROBLEMS.test(after)) continue;
      if (!new RegExp(PROBLEM_WORD, "iu").test(m[0]) && !new RegExp(PROBLEM_WORD, "iu").test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
      const nums = expand(m[2], m[1] || m[3], config.maxProblems);
      if (!nums.size) continue;
      const key = [...nums].join(",");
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
    return best || void 0;
  }
  var NUM = "(\\d{1,2}(?:,\\d{3})|\\d{1,5})";
  var WRITE_CUE = /(writ|essay|paper|report|draft|reflection|response|double[- ]spaced|single[- ]spaced|font|mla|apa|ensayo|escrib|redacci|informe|reflexi|에세이|작성|보고서|감상문|글)/i;
  var READ_CUE = /(read|reading|textbook|lectura|leer|lee |읽|교과서)/i;
  var lastIndex = (s, re) => {
    let at = -1;
    for (const m of s.matchAll(new RegExp(re.source, "gi"))) at = m.index;
    return at;
  };
  var nearestCue = (s) => {
    const r = lastIndex(s, READ_CUE), w = lastIndex(s, WRITE_CUE);
    return r < 0 && w < 0 ? void 0 : r > w ? "read" : "write";
  };
  var firstCue = (s) => {
    const r = s.search(READ_CUE), w = s.search(WRITE_CUE);
    return r < 0 && w < 0 ? void 0 : r < 0 ? "write" : w < 0 ? "read" : r < w ? "read" : "write";
  };
  var num = (s) => Number(s.replace(/,/g, ""));
  var mid = (a, b) => b && b > a ? Math.round((a + b) / 2) : a;
  function wordRequirement(text, config = CONTENT_CONFIG) {
    if (!text) return void 0;
    let best;
    const re = new RegExp(`${NUM}\\s*(?:\\+|or more)?\\s*(?:(?:-|–|—|to|a|~)\\s*${NUM}\\s*)?(?:words?|palabras|단어|글자|자(?![가-힣]))`, "giu");
    for (const m of text.matchAll(re)) {
      const ctx = text.slice(Math.max(0, m.index - 30), m.index);
      if (/(read|lee|읽)/i.test(ctx) && !WRITE_CUE.test(ctx)) continue;
      const n = mid(num(m[1]), m[2] ? num(m[2]) : void 0);
      if (n >= 50 && n <= config.maxWords) best = Math.max(best ?? 0, n);
    }
    return best;
  }
  function pageRequirements(text, kind, config = CONTENT_CONFIG) {
    const out = {};
    if (!text) return out;
    const add = (key, n) => {
      if (n > 0 && n <= config.maxPages) out[key] = (out[key] ?? 0) + n;
    };
    const ranges = /(?<![A-Za-z])(?:pages?|pp\.?|p\.|pgs?\.?|páginas?|págs?\.?)\s*(\d{1,4})\s*(?:-|–|—|to|a|through)\s*(\d{1,4})|(\d{1,4})\s*(?:-|–|~)\s*(\d{1,4})\s*(?:쪽|페이지)/giu;
    const seen = /* @__PURE__ */ new Set();
    for (const m of text.matchAll(ranges)) {
      const a = Number(m[1] ?? m[3]), b = Number(m[2] ?? m[4]);
      if (!(b > a)) continue;
      const key = `${a}-${b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      add("readingPages", b - a + 1);
    }
    const lengths = /(\d{1,3})\s*(?:(?:-|–|—|to|a)\s*(\d{1,3})\s*)?(?:full\s+|double[- ]spaced\s+|single[- ]spaced\s+)?(?:pages?|pp\b|páginas?|페이지|쪽)/giu;
    for (const m of text.matchAll(lengths)) {
      const n = mid(Number(m[1]), m[2] ? Number(m[2]) : void 0);
      const before = text.slice(Math.max(0, m.index - 12), m.index);
      if (/(pages?|pp\.?|p\.|páginas?)\s*$/i.test(before)) continue;
      const cue = nearestCue(text.slice(Math.max(0, m.index - 50), m.index)) ?? firstCue(text.slice(m.index + m[0].length, m.index + m[0].length + 40));
      const reading = cue === "read", writing = cue === "write";
      if (reading || !writing && kind === "reading") add("readingPages", n);
      else if (writing || kind === "essay") out.pages = Math.max(out.pages ?? 0, n);
    }
    return out;
  }
  var DELIVERABLES = [
    ["video", /\b(videos?|v[ií]deos?|film|filmar|grabar un v[ií]deo)\b|영상|동영상/iu],
    ["presentation", /\b(presentations?|presentaci[oó]n|presentar|slides?|diapositivas|powerpoint|google slides)\b|발표|프레젠테이션/iu],
    ["poster", /\b(posters?|p[oó]ster|cartel|infographic|infograf[ií]a)\b|포스터/iu],
    ["podcast", /\b(podcasts?)\b|팟캐스트/iu],
    ["model", /\b(maqueta|diorama|prototype|prototipo)\b|모형/iu],
    ["website", /\b(website|sitio web|p[aá]gina web)\b|웹사이트/iu]
  ];
  var deliverablesIn = (text) => DELIVERABLES.filter(([, re]) => re.test(text)).map(([k]) => k);
  function revisionOf(...parts) {
    let h = 2166136261;
    const s = parts.map((p) => p === void 0 ? "" : typeof p === "string" ? p : JSON.stringify(p)).join("");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return `${FEATURE_VERSION}.${h.toString(36)}`;
  }
  function extractFeatures(input, config = CONTENT_CONFIG) {
    const text = contentText(input.description, config);
    const f = { v: FEATURE_VERSION, rev: "" };
    if (text) {
      f.text = true;
      const problems = problemCount(text, config);
      if (problems) f.problems = problems;
      const words = wordRequirement(text, config);
      if (words) f.words = words;
      const pages = pageRequirements(text, input.kind ?? (input.title ? classify({ title: input.title }) : void 0), config);
      if (pages.pages) f.pages = pages.pages;
      if (pages.readingPages) f.readingPages = pages.readingPages;
      const d = deliverablesIn(`${input.title ?? ""}
${text}`);
      if (d.length) f.deliverables = d;
    }
    const files = attachmentCount(input.description);
    if (files !== void 0 && text) f.attachments = files;
    if (Array.isArray(input.rubric)) f.rubricCriteria = input.rubric.length;
    if (input.quiz === "unsupported") {
      f.quizQuestions = null;
      f.quizMinutes = null;
    } else if (input.quiz) {
      const q = Number(input.quiz.questionCount);
      if (Number.isInteger(q) && q >= 0 && q < 1e3) f.quizQuestions = q;
      const t = Number(input.quiz.timeLimit);
      if (input.quiz.timeLimit != null && Number.isFinite(t) && t > 0 && t < 1e3) f.quizMinutes = t;
    }
    f.rev = revisionOf(input.title ?? "", text, input.pointsPossible ?? null, f.rubricCriteria ?? null, input.quiz ?? null, f.attachments ?? null);
    return f;
  }
  function cleanFeatures(raw) {
    if (!raw || typeof raw !== "object") return void 0;
    const r = raw;
    if (r.v !== FEATURE_VERSION || typeof r.rev !== "string" || r.rev.length > 40) return void 0;
    const f = { v: FEATURE_VERSION, rev: r.rev };
    const n = (k, max, nullable = false) => {
      const v = r[k];
      if (v === null && nullable) f[k] = null;
      else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max) f[k] = Math.round(v);
    };
    n("problems", CONTENT_CONFIG.maxProblems);
    n("words", CONTENT_CONFIG.maxWords);
    n("pages", CONTENT_CONFIG.maxPages);
    n("readingPages", CONTENT_CONFIG.maxPages);
    n("quizQuestions", 999, true);
    n("quizMinutes", 999, true);
    n("rubricCriteria", 200);
    n("attachments", 200);
    if (Array.isArray(r.deliverables)) {
      const d = r.deliverables.filter((x) => typeof x === "string" && DELIVERABLES.some(([k]) => k === x));
      if (d.length) f.deliverables = [...new Set(d)];
    }
    if (r.text === true) f.text = true;
    return f;
  }
  var KNOWN_KINDS = ["exam", "quiz", "lab", "project", "discussion", "essay", "homework", "reading"];
  var REVIEW = /\b(review|reviews|repaso|study guide|gu[ií]a de estudio|practice|pr[aá]ctica|prep|preparation|preparaci[oó]n|corrections?|correcciones|wrapper)\b|복습|대비|정리/iu;
  var FINAL_NOT_EXAM = /\bfinal\s+(projects?|papers?|essays?|drafts?|presentations?|reports?|portfolios?|reflections?|videos?|labs?)\b/i;
  var TITLE_RULES = [
    ["project", /\b(projects?|proyectos?|projet|capstone|portfolio|portafolio|presentations?|presentaci[oó]n)\b|프로젝트|발표|\b(create|make|film|record|crear|hacer|grabar)\s+(an?\s+|un\s+|una\s+)?(v[ií]deo|podcast|poster|p[oó]ster)\b/iu],
    ["exam", /\b(exams?|examen|ex[aá]menes|midterms?|finals?|tests?|parcial(es)?|pruebas? (final|parcial))\b|시험|중간고사|기말고사/iu],
    ["quiz", /\b(quiz(zes)?|quizz|cuestionarios?|pruebas?|prueba corta)\b|퀴즈|쪽지시험/iu],
    ["lab", /\b(labs?|laboratorios?|laboratory)\b|실험/iu],
    ["discussion", /\b(discussions?|forums?|discusi[oó]n|foro|debate)\b|토론/iu],
    ["essay", /\b(essays?|papers?|drafts?|reflections?|responses?|reports?|write-?ups?|ensayos?|composici[oó]n|redacci[oó]n|informes?|reflexi[oó]n|borrador)\b|에세이|보고서|감상문|작문|레포트|리포트/iu],
    ["homework", /\b(homework|hw|problem sets?|psets?|worksheets?|tareas?|deberes|ejercicios|hojas? de trabajo|actividad(es)?|assignment sheet)\b|과제|숙제|연습문제|문제지/iu],
    ["reading", /\b(reading|readings|chapters?|lectura|lecturas|leer|cap[ií]tulos?)\b|\bch\.\s*\d|읽기|독서|챕터/iu]
  ];
  function fromText(s) {
    if (!s) return void 0;
    for (const [kind, re] of TITLE_RULES) {
      if (!re.test(s)) continue;
      if (kind === "exam") {
        if (REVIEW.test(s) || /쪽지시험/.test(s)) continue;
        const onlyFinal = !/\b(exams?|examen|ex[aá]menes|midterms?|tests?|parcial(es)?|pruebas?)\b|시험|중간고사|기말고사/iu.test(s);
        if (onlyFinal && (FINAL_NOT_EXAM.test(s) || TITLE_RULES.some(([k, r]) => k !== "exam" && r.test(s)))) continue;
      }
      if (kind === "quiz" && REVIEW.test(s) && !/\bquiz/i.test(s)) continue;
      return kind;
    }
    return void 0;
  }
  function fromContent(submissionTypes, f) {
    const types = submissionTypes ?? [];
    if (types.includes("online_quiz")) return "quiz";
    if (types.includes("discussion_topic")) return "discussion";
    if (!f) return void 0;
    const votes = /* @__PURE__ */ new Set();
    if (f.words || f.pages) votes.add("essay");
    if (f.problems) votes.add("homework");
    if (f.readingPages && !f.words && !f.pages && !f.problems) votes.add("reading");
    if (f.deliverables?.some((d) => d !== "presentation") && !f.problems) votes.add("project");
    return votes.size === 1 ? [...votes][0] : void 0;
  }
  function classify(input) {
    const user = input.userKind && KNOWN_KINDS.includes(input.userKind) ? input.userKind : void 0;
    return user ?? fromText(input.title) ?? (input.group ? fromText(input.group) : void 0) ?? fromContent(input.submissionTypes, input.features);
  }
  var MEASURES = {
    homework: ["problems"],
    essay: ["words", "pages"],
    reading: ["readingPages"],
    quiz: ["quizQuestions"],
    lab: ["problems"],
    discussion: ["words"]
  };
  var valueOf = (f, m) => {
    const v = f?.[m];
    return typeof v === "number" && v > 0 ? v : void 0;
  };
  function measureFor(kind, f) {
    for (const m of kind && MEASURES[kind] || ["problems"]) if (valueOf(f, m) !== void 0) return m;
    return void 0;
  }
  function weightedMedian(values, weights) {
    const pts = values.map((v, i) => [v, weights[i]]).sort((a, b) => a[0] - b[0]);
    const total = pts.reduce((n, [, w]) => n + w, 0);
    let cum = 0;
    for (const [v, w] of pts) {
      cum += w;
      if (cum >= total / 2 - 1e-9) return v;
    }
    return pts[pts.length - 1][0];
  }
  function contentAdjustment(target, kind, comparable, recencyDecay, config = CONTENT_CONFIG) {
    const measure = measureFor(kind, target);
    if (!measure) return null;
    const targetValue = valueOf(target, measure);
    const pool = comparable.filter((o) => valueOf(o.features, measure) !== void 0).sort((a, b) => b.lastAt - a.lastAt).slice(0, config.maxComparable);
    if (pool.length < config.minComparable) return null;
    const weights = pool.map((_, i) => recencyDecay ** i);
    const referenceValue = weightedMedian(pool.map((o) => valueOf(o.features, measure)), weights);
    const rawRatio = targetValue / referenceValue;
    const n = pool.length;
    const shrunk = Math.exp(Math.log(rawRatio) * n / (n + config.shrinkK));
    const bounded = Math.min(config.maxRatio, Math.max(config.minRatio, shrunk));
    const applied = Math.abs(bounded - 1) > config.deadBand;
    return { measure, targetValue, referenceValue, comparable: n, rawRatio, ratio: applied ? bounded : 1, applied };
  }
  var UNIT = {
    problems: ["problem", "problems"],
    words: ["word", "words"],
    pages: ["page", "pages"],
    readingPages: ["page to read", "pages to read"],
    quizQuestions: ["question", "questions"]
  };
  var unit = (m, n) => UNIT[m][n === 1 ? 0 : 1];
  var shown = (n) => n >= 1e3 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(Math.round(n));
  var adjustmentLine = (a, scope = "your recent ones") => `${shown(a.targetValue)} ${unit(a.measure, a.targetValue)}; ${scope} had about ${shown(a.referenceValue)}`;

  // src/lib/estimateCalibration.ts
  var ADAPTIVE_VERSION = 1;
  var ADAPTIVE_CONFIG = {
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
    maxRatio: 4
  };
  var COMPATIBLE_METHODS = ["range-v2", "range-v3", "range-v4", "range-v5"];
  var HISTORY_SOURCES = /* @__PURE__ */ new Set(["course-group", "course-type", "course", "type"]);
  function parseMethod(method) {
    const m = /^(range-v\d+):([a-z-]+)((?:\+[a-z]+)*)(?:;pre=(\d{1,4})\/(\d{1,4})\/(\d{1,4}))?$/.exec(String(method ?? ""));
    if (!m) return void 0;
    const flags = m[3].split("+").filter(Boolean);
    return {
      version: m[1],
      source: m[2],
      contentAdjusted: flags.includes("content"),
      adaptiveApplied: flags.includes("adaptive"),
      ...m[4] ? { pre: { lower: Number(m[4]), upper: Number(m[5]), planning: Number(m[6]) } } : {}
    };
  }
  function calibrationOf(t, config = ADAPTIVE_CONFIG) {
    const o = t.original;
    if (!o) return "no-prediction";
    const at = Date.parse(o.at);
    if (![o.low, o.high, o.planning].every((n) => Number.isFinite(n) && n > 0) || o.low > o.high || !Number.isFinite(at)) return "invalid-prediction";
    const parsed = parseMethod(o.method);
    if (!parsed || !COMPATIBLE_METHODS.includes(parsed.version)) return "incompatible-method";
    if (parsed.adaptiveApplied && !parsed.pre) return "incompatible-method";
    if (t.estimatedMinutes && t.estimatedMinutes > 0 && Math.round(t.estimatedMinutes) !== Math.round(o.planning)) return "manual-override";
    if (!(t.actualMinutes > 0) || !Number.isFinite(t.actualMinutes)) return "no-actual";
    if (!t.firstWorkAt) return "unknown-timing";
    if (at > t.firstWorkAt) return "predicted-after-work";
    const pre = parsed.pre ?? { lower: o.low, upper: o.high, planning: o.planning };
    if (!(pre.lower > 0) || pre.lower > pre.upper) return "invalid-prediction";
    const ratio = t.actualMinutes / ((pre.lower + pre.upper) / 2);
    if (ratio < config.minRatio || ratio > config.maxRatio) return "implausible-ratio";
    return {
      assignmentKey: t.assignmentKey ?? t.taskId,
      taskId: t.taskId,
      subjectId: t.subjectId,
      ...t.kind ? { kind: t.kind } : {},
      ...t.groupKey ? { groupKey: t.groupKey } : {},
      predictedLowerMinutes: o.low,
      predictedUpperMinutes: o.high,
      preAdaptiveLowerMinutes: pre.lower,
      preAdaptiveUpperMinutes: pre.upper,
      preAdaptivePlanningMinutes: pre.planning,
      actualCompletedMinutes: t.actualMinutes,
      predictedAt: at,
      firstWorkAt: t.firstWorkAt,
      completedAt: t.completedAt,
      methodologyVersion: parsed.version,
      source: parsed.source,
      contentAdjusted: parsed.contentAdjusted,
      adaptiveApplied: parsed.adaptiveApplied,
      ratio
    };
  }
  var comparableContext = (o, contentAdjusted) => HISTORY_SOURCES.has(o.source) && o.contentAdjusted === contentAdjusted;
  function weightedMedian2(values, weights) {
    const pts = values.map((v, i) => [v, weights[i]]).sort((a, b) => a[0] - b[0]);
    const total = pts.reduce((n, [, w]) => n + w, 0);
    let cum = 0;
    for (let i = 0; i < pts.length; i++) {
      cum += pts[i][1];
      if (Math.abs(cum - total / 2) < 1e-9 && i + 1 < pts.length) return (pts[i][0] + pts[i + 1][0]) / 2;
      if (cum > total / 2) return pts[i][0];
    }
    return pts[pts.length - 1][0];
  }
  function residualCorrection(obs, level, config = ADAPTIVE_CONFIG) {
    const byTask = /* @__PURE__ */ new Map();
    for (const o of obs) if (!byTask.has(o.taskId)) byTask.set(o.taskId, o);
    const pool = [...byTask.values()].sort((a, b) => b.completedAt - a.completedAt || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)).slice(0, config.maxSample);
    if (pool.length < config.minSample) return null;
    const logs = pool.map((o) => Math.log(o.ratio));
    const weights = pool.map((_, i) => config.recencyDecay ** i);
    const med = weightedMedian2(logs, weights);
    const n = pool.length;
    const raw = Math.exp(med * n / (n + config.shrinkK));
    const bounded = Math.min(config.maxFactor, Math.max(config.minFactor, raw));
    const applied = Math.abs(bounded - 1) > config.neutralBand;
    return { version: ADAPTIVE_VERSION, level, sample: n, medianRatio: Math.exp(med), factor: applied ? bounded : 1, applied };
  }

  // src/lib/estimator.ts
  var METHOD_VERSION = "range-v5";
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
    longest: 600
  };
  var kindOf = (title) => classify({ title });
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
  function startOf(s, minutes) {
    const parse = (t) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
    if (s.start_time) {
      const ms = parse(s.start_time);
      if (Number.isFinite(ms)) return ms;
    }
    if (s.end_time) {
      const ms = parse(s.end_time);
      if (Number.isFinite(ms)) return ms - minutes * 6e4;
    }
    return 0;
  }
  function normalizeHistory(sessions, tasks, infoOf, config = ESTIMATOR_CONFIG) {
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
      const start = startOf(s, minutes);
      const cur = sums.get(task.id);
      if (cur) {
        cur.minutes += minutes;
        cur.sessions += 1;
        cur.lastAt = Math.max(cur.lastAt, at);
        cur.firstAt = cur.firstAt && start ? Math.min(cur.firstAt, start) : 0;
      } else sums.set(task.id, { task, minutes, sessions: 1, lastAt: at, firstAt: start });
    }
    const out = [];
    for (const { task, minutes, sessions: n, lastAt, firstAt } of sums.values()) {
      if (task.status !== "done") continue;
      const title = baseTitle(task.text);
      const raw = infoOf?.(task);
      const info = raw && "key" in raw ? { group: raw } : raw;
      const group = info?.group;
      const kind = classify({ title, group: group?.name, userKind: task.kind, submissionTypes: info?.submissionTypes, features: info?.features });
      const cal = calibrationOf({
        taskId: task.id,
        subjectId: task.subjectId ?? null,
        ...kind ? { kind } : {},
        ...group ? { groupKey: group.key } : {},
        ...task.assignmentId && task.canvasHost ? { assignmentKey: `${task.canvasHost.toLowerCase()}|${task.canvasCourseId ?? ""}|${task.assignmentId}` } : {},
        original: task.original,
        estimatedMinutes: task.estimatedMinutes,
        actualMinutes: minutes,
        firstWorkAt: firstAt,
        completedAt: lastAt
      });
      out.push({
        taskId: task.id,
        subjectId: task.subjectId ?? null,
        title,
        kind,
        ...group ? { group: group.name, groupKey: group.key } : {},
        ...info?.features ? { features: info.features } : {},
        minutes,
        sessions: n,
        lastAt,
        ...firstAt ? { firstWorkAt: firstAt } : {},
        ...typeof cal === "string" ? task.original ? { calibrationIssue: cal } : {} : { calibration: cal }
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
      case "course":
        return `Based on your last ${n} assignments${target.subjectName ? ` in ${target.subjectName}` : " in this course"}`;
      case "type":
        return `Based on your last ${n} ${PLURAL[kind] ?? "assignments"} across your courses`;
      case "typical":
        return `Typical for ${article(kind)}; Soma learns your pace`;
      default:
        return "General estimate; Soma learns your pace";
    }
  }
  function estimateAssignment(target, history, config = ESTIMATOR_CONFIG, options = {}) {
    const group = target.groupKey ? target.group || void 0 : void 0;
    const kind = classify({ title: baseTitle(target.title), group: target.group, userKind: target.kind, submissionTypes: target.submissionTypes, features: target.features });
    const pool = history.filter((o) => o.taskId !== target.taskId && Number.isFinite(o.minutes) && o.minutes > 0);
    const inCourse = target.subjectId ? pool.filter((o) => o.subjectId === target.subjectId) : [];
    const levels = [];
    if (group && target.subjectId) levels.push(["course-group", inCourse.filter((o) => o.groupKey === target.groupKey)]);
    if (kind) {
      if (target.subjectId) levels.push(["course-type", inCourse.filter((o) => o.kind === kind)]);
    }
    if (config.courseLevel && target.subjectId) levels.push(["course", inCourse.filter((o) => !o.kind || !kind || o.kind === kind)]);
    if (kind) levels.push(["type", pool.filter((o) => o.kind === kind)]);
    for (const [source2, obs] of levels) {
      const sample = usableSample(obs, config);
      if (!sample) continue;
      const values = sample.map((o) => o.minutes);
      const weights = recencyWeights(sample.length, config.recencyDecay);
      const p25raw = weightedPercentile(values, weights, config.lowerPercentile);
      const p50 = weightedPercentile(values, weights, 0.5);
      const p75raw = weightedPercentile(values, weights, config.upperPercentile);
      const [p25, p75] = config.looWiden ? widened(values, weights, p25raw, p50, p75raw) : [p25raw, p75raw];
      const wide = shapeRange(p25, p75, config);
      const shaped = { ...wide, planningMinutes: Math.min(wide.upperMinutes, Math.max(wide.lowerMinutes, shapeRange(p25raw, p75raw, config).planningMinutes)) };
      const base = {
        ...shaped,
        medianMinutes: p50,
        source: source2,
        sampleSize: sample.length,
        confidence: confidenceOf(source2, sample.length, p50 > 0 ? (p75 - p25) / p50 : Infinity),
        explanation: explain(source2, sample.length, target, kind, group),
        ...kind ? { kind } : {},
        methodologyVersion: METHOD_VERSION
      };
      const withC = options.contentAware ? withContent(base, p25, p75, target, kind, group, levels, config, options.content) : { e: base, lo: p25, hi: p75 };
      return options.adaptive ? withAdaptive(withC.e, withC.lo, withC.hi, target, kind, group, pool, inCourse, config, options.adaptiveConfig) : withC.e;
    }
    const [lo, hi] = kind ? TYPICAL_RANGES[kind] : GENERIC_RANGE;
    const source = kind ? "typical" : "generic";
    const pace = paceOf(pool, config);
    return {
      ...shapeRange(lo * pace, hi * pace, config),
      source,
      sampleSize: 0,
      confidence: "low",
      explanation: explain(source, 0, target, kind, group) + (pace !== 1 ? ", scaled to your pace" : ""),
      ...kind ? { kind } : {},
      methodologyVersion: METHOD_VERSION
    };
  }
  function withContent(base, p25, p75, target, kind, group, levels, config, content = CONTENT_CONFIG) {
    const same = { e: base, lo: p25, hi: p75 };
    if (!target.features) return same;
    for (const [source, obs] of levels) {
      const recent = [...obs].sort(byRecency);
      const m = recent.length ? median(recent.slice(0, config.maxSample).map((o) => o.minutes)) : 0;
      const pool = recent.filter((o) => o.minutes <= config.outlierFactor * m);
      const adj = contentAdjustment(target.features, kind, pool, config.recencyDecay, content);
      if (!adj) continue;
      const baseline = { lowerMinutes: base.lowerMinutes, upperMinutes: base.upperMinutes, planningMinutes: base.planningMinutes };
      if (!adj.applied) return { e: { ...base, baseline, content: adj }, lo: p25, hi: p75 };
      const shaped = shapeRange(p25 * adj.ratio, p75 * adj.ratio, config);
      return { e: { ...base, ...shaped, baseline, content: adj, explanation: adjustmentLine(adj, scopeOf(source, adj.comparable, target, kind, group)) }, lo: p25 * adj.ratio, hi: p75 * adj.ratio };
    }
    return same;
  }
  function withAdaptive(pre, lo, hi, target, kind, group, pool, inCourse, config, adaptive = ADAPTIVE_CONFIG) {
    if (pre.source !== "course-group" && pre.source !== "course-type" && pre.source !== "type") return pre;
    const contentAdjusted = !!pre.content?.applied;
    const usable = (obs) => obs.flatMap((o) => o.calibration && comparableContext(o.calibration, contentAdjusted) ? [o.calibration] : []);
    const levels = [];
    if (group && target.subjectId && target.groupKey) levels.push(["course-group", usable(inCourse.filter((o) => o.groupKey === target.groupKey))]);
    if (kind) {
      if (target.subjectId) levels.push(["course-type", usable(inCourse.filter((o) => o.kind === kind))]);
      levels.push(["type", usable(pool.filter((o) => o.kind === kind))]);
    }
    const preAdaptive = { lowerMinutes: pre.lowerMinutes, upperMinutes: pre.upperMinutes, planningMinutes: pre.planningMinutes };
    for (const [level, obs] of levels) {
      const c = residualCorrection(obs, level, adaptive);
      if (!c) continue;
      if (!c.applied) return { ...pre, preAdaptive, adaptive: c };
      const shaped = shapeRange(lo * c.factor, hi * c.factor, config);
      const changed = shaped.lowerMinutes !== pre.lowerMinutes || shaped.upperMinutes !== pre.upperMinutes || shaped.planningMinutes !== pre.planningMinutes;
      return { ...pre, ...shaped, preAdaptive, adaptive: c, ...changed ? { explanation: `${pre.explanation}; adjusted using your recent completion times` } : {} };
    }
    return pre;
  }
  function scopeOf(source, n, target, kind, group) {
    switch (source) {
      case "course-group":
        return `your last ${n} in ${group}`;
      case "course-type":
        return `your last ${n} ${PLURAL[kind] ?? "assignments"}${target.subjectName ? ` in ${target.subjectName}` : ""}`;
      case "course":
        return `your last ${n} assignments${target.subjectName ? ` in ${target.subjectName}` : ""}`;
      default:
        return `your last ${n} ${PLURAL[kind] ?? "assignments"}`;
    }
  }
  function widened(values, weights, p25, p50, p75) {
    if (values.length < 3 || p50 <= 0) return [p25, p75];
    const dist = values.map((v, i) => Math.abs(Math.log(v / median(values.filter((_, j) => j !== i)))));
    const q = weightedPercentile(dist, weights, 0.5);
    return [Math.min(p25, p50 * Math.exp(-q)), Math.max(p75, p50 * Math.exp(q))];
  }
  function paceOf(pool, config = ESTIMATOR_CONFIG) {
    const recent = [...pool].sort(byRecency).slice(0, config.maxSample);
    if (recent.length < config.paceMinSample) return 1;
    const logs = recent.map((o) => {
      const [lo, hi] = o.kind && TYPICAL_RANGES[o.kind] ? TYPICAL_RANGES[o.kind] : GENERIC_RANGE;
      return Math.log(o.minutes / ((lo + hi) / 2));
    });
    const m = weightedPercentile(logs, recencyWeights(logs.length, config.recencyDecay), 0.5);
    const shrunk = Math.exp(m * recent.length / (recent.length + config.paceShrink));
    return Math.min(config.paceMax, Math.max(config.paceMin, Math.round(shrunk * 100) / 100));
  }
  var estimateMany = (targets, history, config = ESTIMATOR_CONFIG, options = {}) => targets.map((t) => estimateAssignment(t, history, config, options));
  var groupKeyOf = (host, courseId, groupId) => `${host.toLowerCase()}|${courseId}|${groupId}`;
  var assignmentKey = (m) => `${m.host.toLowerCase()}|${m.courseId}|${m.assignmentId}`;
  function targetOf(m, subject) {
    return {
      taskId: m.todoId ?? null,
      title: m.title,
      subjectId: subject?.id ?? null,
      subjectName: subject?.name ?? "",
      ...m.groupName ? { group: m.groupName } : {},
      ...m.groupId ? { groupKey: groupKeyOf(m.host, m.courseId, m.groupId) } : {},
      ...m.kind ? { kind: m.kind } : {},
      ...m.features ? { features: m.features } : {},
      ...m.submissionTypes?.length ? { submissionTypes: m.submissionTypes } : {}
    };
  }
  function canvasDirectory(snapshots) {
    const byId = /* @__PURE__ */ new Map();
    const names = /* @__PURE__ */ new Map();
    for (const s of snapshots) {
      if (s.kind && s.kind !== "canvas") continue;
      const host = s.host.toLowerCase();
      for (const g of s.groups ?? []) names.set(groupKeyOf(host, g.courseId, g.id), g.name ?? "");
      for (const a of s.assignments ?? []) {
        const features = cleanFeatures(a.features);
        const types = Array.isArray(a.submissionTypes) ? a.submissionTypes.filter((t) => typeof t === "string") : void 0;
        byId.set(a.id, [...byId.get(a.id) ?? [], { host, courseId: a.courseId, groupId: a.groupId, ...features ? { features } : {}, ...types?.length ? { submissionTypes: types } : {} }]);
      }
    }
    const hitOf = (host, assignmentId) => {
      if (!assignmentId) return void 0;
      const hits = (byId.get(assignmentId) ?? []).filter((h) => !host || h.host === host.toLowerCase());
      return hits.length === 1 ? hits[0] : void 0;
    };
    const groupOf = (host, assignmentId) => {
      const hit = hitOf(host, assignmentId);
      if (!hit || !hit.groupId) return void 0;
      const key = groupKeyOf(hit.host, hit.courseId, hit.groupId);
      return { key, name: names.get(key) ?? "" };
    };
    const infoOf = (host, assignmentId) => {
      const hit = hitOf(host, assignmentId);
      if (!hit) return void 0;
      const group = groupOf(host, assignmentId);
      return { ...group ? { group } : {}, ...hit.features ? { features: hit.features } : {}, ...hit.submissionTypes ? { submissionTypes: hit.submissionTypes } : {} };
    };
    return { groupOf, infoOf, groupOfTask: (t) => groupOf(t.canvasHost, t.assignmentId), infoOfTask: (t) => infoOf(t.canvasHost, t.assignmentId) };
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
  function summaryDuration(m) {
    const v = Math.max(0, m);
    if (v === 0) return "0h";
    if (v < 30) return `${Math.max(5, Math.round(v / 5) * 5)}m`;
    return `${Math.round(v / 30) / 2}h`;
  }
  function summaryRange(lo, hi) {
    const a = summaryDuration(lo), b = summaryDuration(hi);
    if (a === b) return a;
    return a.endsWith("h") && b.endsWith("h") ? `${a.slice(0, -1)}–${b}` : `${a}–${b}`;
  }
  var estimateLine = (e) => `${formatRange(e)} · ${e.explanation}`;
  var originalEstimateOf = (e, at) => ({
    low: e.lowerMinutes,
    high: e.upperMinutes,
    planning: e.planningMinutes,
    method: methodOf(e),
    at
  });
  var methodOf = (e) => {
    const pre = e.preAdaptive ?? { lowerMinutes: e.lowerMinutes, upperMinutes: e.upperMinutes, planningMinutes: e.planningMinutes };
    return `${e.methodologyVersion}:${e.source}${e.content?.applied ? "+content" : ""}${e.adaptive?.applied ? "+adaptive" : ""};pre=${pre.lowerMinutes}/${pre.upperMinutes}/${pre.planningMinutes}`;
  };
  return __toCommonJS(estimator_exports);
})();
