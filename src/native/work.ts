/** Tasks, Deadlines and Grades for the iPhone app: the website's own rules (TasksTab, DeadlinesTab, GradesTab), answered as plain JSON. */
import { storage } from '../lib/storage';
import { clearFutureSittings, lastSchedule, setSittingPinned, tasksFrom, type TaskInfo } from '../lib/taskSchedule';
import { raiseTask, rescheduleTasks } from '../lib/reschedule';
import { autoPriority, dueMoment, priorityWhy, rankBetween, type Priority } from '../lib/taskScheduler';
import { deadlineOf, parseLength, type TaskStep } from '../lib/taskDetails';
import { saveTaskDetails } from '../lib/taskSave';
import { estimateFor } from '../lib/estimates';
import { placeTodo, statusOf, tagsOf, undatedRows } from '../lib/taskList';
import { carriedFrom, chainOf } from '../lib/carryOver';
import { recentChanges, subjectForChange, subjectForCourse, canvasCourseOfChange, undatedWork } from '../lib/canvasDeepSync';
import { CHANGE_LABELS, changeDetail } from '../lib/changeWords';
import { checkCanvasLink, connectCanvasLink, disconnectCanvasLink, includeExtras } from '../lib/canvas';
import { currentCourses, feedAssignments, getFeed, leftOut } from '../lib/canvasFeed';
import { CANVAS_SITES } from '../data/canvasSites';
import { deepSyncStatus } from '../lib/canvasExtension';
import { buildGrades, headline, showPercent, showScore, type GradeCourse } from '../lib/grades';
import { byPoints, cachedGradeBooks, categoriesFromGroups, emptyBook, loadGradeBooks, normalizeCategories, NOT_COUNTED, readGrading, saveGradeBook, type GradeBook, type GradeCategory, type ScaleStep } from '../lib/gradeBooks';
import { stillNeeded } from '../lib/gradeMath';
import { getCachedDocuments, listDocuments } from '../lib/documents';
import { localDate, readPlan, setTaskStatus, type Snapshot } from '../components/DashboardV2/liveData';
import { asTodoKind, isSubmittable, type Todo } from '../types';
import { account, expose, say, today } from './bridge';

const COMMITMENTS = 'Personal commitments';
const COLORS = ['#ef5350', '#42a5f5', '#66bb6a', '#ab47bc', '#ffa726', '#26c6da', '#ec407a', '#8d6e63'];
const iso = (d: Date) => d.toISOString();

// ── Tasks ────────────────────────────────────────────────────────────────
const undatedPlace = (t: Todo) => t.priority ? { high: 0, medium: 1, low: 3 }[t.priority] : 2;

function taskOf(todo: Todo, s: Snapshot, info?: TaskInfo) {
  const subject = s.subjects.find(x => x.id === todo.subjectId), seen = { ...todo, dueDate: deadlineOf(todo) ?? undefined };
  const due = deadlineOf(todo), status = statusOf(todo, s.sessions, s.history), plan = lastSchedule();
  const total = info?.total ?? todo.estimatedMinutes ?? 0, logged = info?.logged ?? 0;
  const mine = s.sessions.filter(x => x.todoId === todo.id && x.startTime && x.endTime);
  const ahead = (info?.sittings ?? mine.map(x => ({ id: x.id, start: new Date(x.startTime!), end: new Date(x.endTime!), done: !!x.doneAt, pinned: !!x.pinned, started: false, stepId: x.stepId })))
    .filter(x => !x.done && +x.end > Date.now()).sort((a, b) => +a.start - +b.start);
  const heads = todo.steps?.length ? [] : mine.filter(x => !carriedFrom(x, mine)).sort((a, b) => a.startTime!.localeCompare(b.startTime!));
  const short = info?.managed ? plan?.atRisk[todo.id] ?? 0 : 0;
  return {
    id: todo.id, title: todo.text, course: subject?.name ?? 'Personal', courseId: todo.subjectId ?? null, color: subject?.color ?? null,
    due: due ? iso(dueMoment(due)) : null, dueHasTime: !!due && due.length > 10, posted: todo.dueDate ? iso(dueMoment(todo.dueDate)) : null, myDue: !!todo.myDue,
    imported: !!todo.assignmentId || !!todo.kind, kind: todo.kind ?? null,
    priority: todo.priority ?? null, autoPriority: autoPriority(seen), why: priorityWhy(seen),
    total, left: info?.left ?? total, logged, basis: info?.basis ?? null, guess: todo.estimatedMinutes === undefined,
    managed: info?.managed ?? false, short, finishBy: short && plan?.finishBy[todo.id] ? iso(plan.finishBy[todo.id]) : null,
    status: status.kind, statusAt: status.kind === 'scheduled' ? iso(status.at) : status.kind === 'missed' ? iso(status.day) : null,
    tags: tagsOf(todo, s.sessions),
    sittings: ahead.map(x => ({ id: x.id, start: iso(x.start), end: iso(x.end), pinned: x.pinned, started: x.started, step: todo.steps?.find(p => p.id === x.stepId)?.title ?? null })),
    steps: (todo.steps ?? []).map(p => ({ id: p.id, title: p.title, minutes: p.minutes, done: !!p.done || mine.some(x => x.stepId === p.id && !!x.doneAt) })),
    parts: heads.length < 2 ? [] : heads.map((h, i) => {
      const chain = chainOf(h, mine);
      return { id: h.id.slice(0, 8), title: `Part ${i + 1}`, sessions: chain.map(x => x.id), minutes: Math.max(5, Math.round(chain.reduce((n, x) => n + (+new Date(x.endTime!) - +new Date(x.startTime!)), 0) / 60000)), done: chain.some(x => !!x.doneAt) };
    }),
    count: todo.sittingCount ?? null, from: todo.workFrom ?? null, until: todo.workUntil ?? null,
  };
}

async function readTasks(userId: string) {
  const s = await readPlan(userId, today(), 0, 1), day = localDate(new Date());
  const dated = tasksFrom(s, userId).filter(t => t.managed || t.todo.dueDate!.slice(0, 10) >= day);
  return { s, dated };
}
function listOf({ s, dated }: Awaited<ReturnType<typeof readTasks>>) {
  return {
    dated: dated.map(t => taskOf(t.todo, s, t)),
    undated: undatedRows(s).sort((a, b) => undatedPlace(a.todo) - undatedPlace(b.todo)).map(r => taskOf(r.todo, s)),
    courses: s.subjects.filter(x => !x.archived && x.name !== COMMITMENTS).map(x => ({ id: x.id, name: x.name, color: x.color })),
  };
}
const tasks = async () => listOf(await readTasks(await account()));

type Act = { do: 'done' | 'undo' | 'priority' | 'total' | 'when' | 'pin' | 'managed' | 'place' | 'move' | 'delete'; id: string; priority?: Priority | null; minutes?: number; sitting?: string; start?: string; on?: boolean; to?: number };
/** One change to one task, then Soma places everything again, as the Tasks page does. Answers with the list as it now stands. */
async function taskAct(a: Act) {
  const userId = await account(), read = await readTasks(userId), { s, dated } = read;
  const info = dated.find(t => t.todo.id === a.id), todo = info?.todo ?? s.todos.find(t => t.id === a.id);
  if (!todo) throw new Error('changed_elsewhere');
  let note = '';
  switch (a.do) {
    case 'done': await setTaskStatus(userId, s, todo, 'done'); await clearFutureSittings(userId, s.sessions.filter(x => x.todoId === todo.id)); break;
    case 'undo': await setTaskStatus(userId, s, todo, 'nothing'); break;
    case 'priority': await storage.saveTodo({ ...todo, priority: a.priority ?? null, ...(todo.rank != null ? { rank: null } : {}) }); if (a.priority === 'high') await raiseTask(userId, todo.id); break;
    case 'total': await storage.saveTodo({ ...todo, estimatedMinutes: Math.max(15, Math.min(1200, Math.round(a.minutes ?? 0))) }); break;
    case 'managed': await storage.saveTodo({ ...todo, autoSchedule: !!a.on }); break;
    case 'pin': await setSittingPinned(userId, a.sitting!, !!a.on); break;
    case 'when': {
      const start = new Date(a.start!), minutes = Math.round(a.minutes ?? 0);
      if (!(+start > Date.now()) || !(minutes >= 5 && minutes <= 600)) throw say('Pick a time that hasn’t passed.');
      await storage.updateTodoSession(a.sitting!, { startTime: iso(start), endTime: iso(new Date(+start + minutes * 60000)) });
      await setSittingPinned(userId, a.sitting!, true).catch(() => undefined);
      break;
    }
    case 'place': {
      const at = await placeTodo(userId, todo, todo.estimatedMinutes ?? guess(s, todo.text, todo.subjectId));
      if (!at) note = 'No open time in the next 7 days fits it. Make it shorter, or free up some time.';
      break;
    }
    case 'move': {
      const rest = dated.filter(t => t.todo.id !== a.id), at = Math.max(0, Math.min(rest.length, a.to ?? 0));
      await storage.saveTodo({ ...todo, rank: rankBetween(rest[at - 1]?.rank, rest[at]?.rank) });
      break;
    }
    case 'delete':
      for (const x of s.sessions.filter(y => y.todoId === todo.id)) await storage.deleteTodoSession(x.id);
      await storage.deleteTodo(todo.id);
      await storage.fetchAllTodos();
  }
  const r = await rescheduleTasks(userId, 'tasks-page');
  window.dispatchEvent(new Event('soma_todos_changed'));
  return { ...listOf(await readTasks(userId)), note: note || r.skipped || null };
}

function guess(s: Snapshot, title: string, subjectId?: string | null) {
  const subject = s.subjects.find(x => x.id === subjectId);
  return subject && title.trim() ? estimateFor({ title, subjectId: subject.id, subjectName: subject.name }, s).planningMinutes : 60;
}
/** Soma's guess at how long something takes, while it's being typed. */
const taskGuess = async (title: string, subjectId: string | null) => guess(await readPlan(await account(), today(), 0, 1), title, subjectId);

type Draft = { id?: string | null; title: string; courseId?: string | null; due: string; minutes: number; count?: number | null; from?: string | null; until?: string | null; steps: TaskStep[]; keepParts?: boolean; priority?: Priority | null; assignmentId?: number | null; posted?: string | null };
/** Add a task, or change one: the website's Task details, field for field. `due` is "YYYY-MM-DDTHH:MM" on the phone's clock. */
async function taskSave(d: Draft) {
  const userId = await account(), { s } = await readTasks(userId), todo = d.id ? s.todos.find(t => t.id === d.id) : undefined;
  if (d.id && !todo) throw new Error('changed_elsewhere');
  if (!d.title.trim()) throw say('Give it a name.');
  if (d.from && d.until && d.until < d.from) throw say('The last day to work on it is before the first.');
  if (d.until && d.until > d.due.slice(0, 10)) throw say('The last day to work on it is after it’s due.');
  if (d.from && d.from > d.due.slice(0, 10)) throw say('The first day to work on it is after it’s due.');
  if (d.steps.some(x => !x.title.trim())) throw say('Name each step, or remove the empty one.');
  const posted = todo?.dueDate ?? d.posted ?? undefined, imported = !!(todo?.assignmentId ?? d.assignmentId) || !!todo?.kind;
  const parts = todo ? taskOf(todo, s).parts.map(p => ({ id: p.id, sessions: p.sessions })) : [];
  const id = await saveTaskDetails(userId, {
    todo, assignmentId: d.assignmentId ?? undefined, title: d.title, subjectId: d.courseId ?? undefined, due: d.due, imported, posted,
    moved: imported && !!posted && Math.abs(+new Date(d.due) - +dueMoment(posted)) >= 60_000,
    minutes: Math.max(5, Math.min(1440, Math.round(d.minutes))), count: d.count || null, from: d.from ?? '', until: d.until ?? '',
    steps: d.steps, parts: d.steps.length ? parts : [], priority: d.priority ?? null, sessions: s.sessions,
  });
  window.dispatchEvent(new Event('soma_todos_changed'));
  return { ...listOf(await readTasks(userId)), saved: id };
}

// ── Deadlines ────────────────────────────────────────────────────────────
type Status = 'not_started' | 'in_progress' | 'done';
const EXAM_NAME = /\b(exam|midterm|final|test)\b/i;
const ofTodo: Record<Todo['status'], Status> = { nothing: 'not_started', in_progress: 'in_progress', done: 'done' };
const toTodo: Record<Status, Todo['status']> = { not_started: 'nothing', in_progress: 'in_progress', done: 'done' };
const PLATFORM = { gradescope: 'Gradescope', webassign: 'WebAssign' } as const;

export function deadlineList(todos: Todo[]) {
  const subjects = storage.getSubjects(), byId = new Map(subjects.map(s => [s.id, s])), marks = storage.getAssignmentStatus(), cleared = storage.getClearedAssignments();
  const all = storage.getCachedIcalAssignments(), courseOf = (a: { courseId: number; courseName: string }) => subjectForCourse(subjects, a.courseId, a.courseName);
  const shown = [...all, ...undatedWork().filter(a => !all.some(x => x.id === a.id))].filter(a => !courseOf(a)?.archived);
  const courseIds = [...new Set(shown.filter(a => a.courseId && a.courseName).map(a => a.courseId))];
  const canvas = shown.map(a => {
    const course = courseOf(a), status = (marks[a.id] ?? a.status ?? 'not_started') as Status;
    return {
      key: `canvas-${a.id}`, assignmentId: a.id as number | null, taskId: todos.find(t => t.assignmentId === a.id)?.id ?? null, title: a.name, course: course?.name ?? a.courseName, courseId: course?.id ?? null,
      color: course?.color ?? COLORS[Math.max(0, courseIds.indexOf(a.courseId)) % COLORS.length], due: a.dueAt ? iso(new Date(a.dueAt)) : null, allDay: false,
      status: cleared[a.id] ? 'done' as Status : status, url: /^https:\/\//.test(a.htmlUrl) ? a.htmlUrl : null,
      from: a.platform ? PLATFORM[a.platform] : 'Canvas', progress: status !== 'done' ? a.progress ?? null : null, exam: EXAM_NAME.test(a.name), unsorted: false, minutes: null as number | null,
    };
  });
  const onCanvas = new Set(all.map(a => a.id));
  const mine = todos.filter(t => t.dueDate && !(t.assignmentId && onCanvas.has(t.assignmentId)) && !byId.get(t.subjectId ?? '')?.archived)
    .filter(t => isSubmittable(t.kind) || !!t.assignmentId || (!t.kind && t.status !== 'done'))
    .map(t => {
      const course = byId.get(t.subjectId ?? ''), due = deadlineOf(t)!;
      return {
        key: `task-${t.id}`, assignmentId: null as number | null, taskId: t.id as string | null, title: t.text, course: course?.name ?? 'No course', courseId: course?.id ?? null, color: course?.color ?? null,
        due: iso(dueMoment(due)), allDay: due.length <= 10, status: ofTodo[t.status], url: null, from: null, progress: null, exam: t.kind === 'exam' || EXAM_NAME.test(t.text), unsorted: !t.kind && !t.assignmentId, minutes: t.estimatedMinutes ?? null,
      };
    });
  return [...canvas, ...mine].sort((a, b) => (a.due ?? '~').localeCompare(b.due ?? '~') || a.title.localeCompare(b.title));
}
async function deadlines() {
  await account();
  await storage.whenTokensLoaded();
  const todos = await storage.fetchAllTodos(), subjects = storage.getSubjects();
  const readAt = [deepSyncStatus()[0]?.syncedAt, getFeed()?.readAt].filter((x): x is string => !!x).sort().pop() ?? null;
  return {
    items: deadlineList(todos), canvas: !!storage.getCanvasFeedLink() || deepSyncStatus().length > 0, linked: !!storage.getCanvasFeedLink(), readAt, problem: getFeed()?.problem ?? null,
    changes: recentChanges().map(c => {
      const subject = subjectForChange(subjects, c);
      return { id: `${c.site}-${c.type}-${c.assignmentId ?? c.name}-${c.at}`, title: c.name, course: subject?.name ?? canvasCourseOfChange(c)?.name ?? c.course ?? '', color: subject?.color ?? null, what: CHANGE_LABELS[c.type], detail: changeDetail(c) || null, url: c.url && /^https:\/\//.test(c.url) ? c.url : null };
    }),
  };
}
/** Read Canvas now. */
async function readCanvas() { await account(); await checkCanvasLink(true); return deadlines(); }

async function deadlineStatus(key: string, status: Status) {
  const userId = await account(), todos = storage.getTodos().length ? storage.getTodos() : await storage.fetchAllTodos();
  if (key.startsWith('task-')) {
    const todo = todos.find(t => t.id === key.slice(5));
    if (!todo) throw new Error('changed_elsewhere');
    await storage.saveTodo({ ...todo, status: toTodo[status] });
  } else {
    const id = Number(key.slice(7)), cleared = { ...storage.getClearedAssignments() };
    storage.setAssignmentStatus({ ...storage.getAssignmentStatus(), [String(id)]: status });
    if (status === 'done') cleared[id] = true; else delete cleared[id];
    storage.setClearedAssignments(cleared);
    for (const t of todos.filter(x => x.assignmentId === id && x.status !== toTodo[status])) await storage.saveTodo({ ...t, status: toTodo[status] });
  }
  window.dispatchEvent(new Event('soma_todos_changed'));
  void rescheduleTasks(userId, 'tasks-page').catch(() => undefined);
  return deadlines();
}
/** "To hand in" keeps a task here; "just work" takes it off this list. */
async function sortDeadline(taskId: string, handIn: boolean) {
  await account();
  const todo = (await storage.fetchAllTodos()).find(t => t.id === taskId);
  if (!todo) throw new Error('changed_elsewhere');
  const t = todo.text, kind = !handIn ? 'other' : EXAM_NAME.test(t) ? 'exam' : /\bquiz/i.test(t) ? 'quiz' : /\blabs?\b/i.test(t) ? 'lab' : /\bproj(ect)?s?\b/i.test(t) ? 'project' : 'homework';
  await storage.saveTodo({ ...todo, kind: asTodoKind(kind) });
  return deadlines();
}

// ── Grades ───────────────────────────────────────────────────────────────
function splitName(name: string): { code: string; title: string } {
  const [head, ...rest] = name.split(':');
  return rest.length && head.trim().length <= 16 ? { code: head.trim(), title: rest.join(':').trim() } : { code: '', title: name };
}
const round2 = (n: number) => Math.round(n * 100) / 100;
function gradeOf(c: GradeCourse) {
  const h = headline(c), w = c.weighted, points = w?.mode === 'points', need = stillNeeded(w, c.book?.scale ?? null), notes: string[] = [];
  if (w && !points && w.total !== 100) notes.push(`The weights add up to ${round2(w.total)}%, not 100%.`);
  if (w && !points && w.percent !== null && w.counted < w.total) notes.push(`Counting ${round2(w.counted)}% of the grade so far. The rest isn’t graded yet.`);
  if (w && points) notes.push(`${showScore(round2(w.earned))} of ${showScore(round2(w.counted))} points graded so far, out of ${showScore(w.total)} in the course.`);
  if (w && w.uncategorized > 0) notes.push(`${w.uncategorized} score${w.uncategorized === 1 ? ' isn’t' : 's aren’t'} in a category and ${w.uncategorized === 1 ? 'doesn’t' : 'don’t'} count yet.`);
  return {
    key: c.key, ...splitName(c.name), name: c.name, color: c.color, starred: !!c.book?.starred, big: h.big, small: h.small, kind: h.kind, count: c.items.length,
    percent: w?.percent ?? c.percent ?? c.points?.percent ?? null, points, canvasWeights: c.canvasGroups.length > 0,
    categories: (w?.categories ?? []).map(r => ({
      id: r.category.id, name: r.category.name, covers: r.category.covers, amount: points ? r.category.points ?? 0 : r.category.weight, drop: r.category.drop,
      percent: r.percent, detail: !r.count ? 'Nothing yet' : points ? `${showScore(r.earned)} of ${showScore(r.possible)} points` : `${r.count} score${r.count === 1 ? '' : 's'}${r.dropped ? `, ${r.dropped} dropped` : ''}`,
    })),
    scale: (c.book?.scale ?? []).map(s => ({ letter: s.letter, min: s.min })), notes, ungraded: need?.ungraded ?? [], needs: need?.needs ?? [],
    items: c.items.map(i => ({
      key: i.key, name: i.name, score: showScore(i.score), max: i.max === null ? null : showScore(i.max), percent: i.percent === null ? null : showPercent(i.percent), low: i.percent !== null && i.percent < 70,
      grade: i.grade, late: i.late, due: i.dueAt ? iso(new Date(i.dueAt)) : null, mine: i.source === 'manual', from: i.source === 'manual' ? 'Typed in' : i.source === 'canvas' ? 'Canvas' : 'Gradescope', categoryId: i.categoryId, picked: i.picked,
    })),
  };
}
async function grades() {
  const userId = await account();
  await Promise.allSettled([loadGradeBooks(userId), storage.fetchSubjects()]);
  return buildGrades().map(gradeOf);
}
type Grading = { id?: string; name: string; covers: string; amount: number; drop: number };
type GradeAct =
  | { do: 'star'; key: string } | { do: 'score'; key: string; id?: string | null; name: string; score: number; max: number; categoryId: string | null; date?: string | null }
  | { do: 'removeScore'; key: string; id: string } | { do: 'category'; key: string; item: string; categoryId: string | null }
  | { do: 'grading'; key: string; points: boolean; categories: Grading[]; scale: ScaleStep[] };
/** One at a time, each on the book the last one saved. */
let queue: Promise<unknown> = Promise.resolve();
async function gradeAct(a: GradeAct) {
  const userId = await account();
  const run = queue.catch(() => undefined).then(async () => {
    const course = buildGrades().find(c => c.key === a.key);
    if (!course) throw new Error('changed_elsewhere');
    const b: GradeBook = cachedGradeBooks().find(x => course.aliases.includes(x.courseKey)) ?? course.book ?? emptyBook(course.key);
    const save = (next: GradeBook) => saveGradeBook(userId, next);
    if (a.do === 'star') return save({ ...b, starred: !b.starred });
    if (a.do === 'score') {
      if (!a.name.trim()) throw say('Give the score a name.');
      if (!(a.max > 0) || !(a.score >= 0)) throw say('Type the score and what it’s out of.');
      const e = { id: a.id ?? crypto.randomUUID(), name: a.name.trim().slice(0, 120), score: a.score, max: a.max, categoryId: a.categoryId, date: a.date ?? null };
      const { [`manual:${e.id}`]: _, ...picks } = b.picks;
      return save({ ...b, picks, entries: b.entries.some(x => x.id === e.id) ? b.entries.map(x => x.id === e.id ? { ...e, date: a.date ?? x.date } : x) : [...b.entries, e] });
    }
    if (a.do === 'removeScore') return save({ ...b, entries: b.entries.filter(e => e.id !== a.id) });
    if (a.do === 'category') return save({ ...b, picks: { ...b.picks, [a.item]: a.categoryId ?? NOT_COUNTED } });
    const filled = a.categories.filter(c => c.name.trim() || c.amount);
    if (filled.some(c => !c.name.trim() || !(c.amount >= 0 && c.amount <= (a.points ? 100000 : 100)))) throw say(a.points ? 'Each category needs a name and its points.' : 'Each category needs a name and a weight from 0 to 100.');
    const next: GradeCategory[] = normalizeCategories(filled.map(c => ({
      id: c.id ?? crypto.randomUUID(), name: c.name.trim().slice(0, 60), covers: c.covers.trim().slice(0, 200), weight: a.points ? 0 : round2(c.amount), points: a.points ? round2(c.amount) : null,
      drop: Math.max(0, Math.min(20, Math.floor(c.drop) || 0)), match: b.categories.find(x => x.id === c.id)?.match ?? found.get(c.id ?? '')?.match ?? [],
    }))), ids = new Set(next.map(c => c.id));
    return save({
      ...b, categories: next, scale: a.scale.length ? [...a.scale].sort((x, y) => y.min - x.min) : null,
      picks: Object.fromEntries(Object.entries(b.picks).filter(([, v]) => v === NOT_COUNTED || ids.has(v))),
      entries: b.entries.map(e => e.categoryId && e.categoryId !== NOT_COUNTED && !ids.has(e.categoryId) ? { ...e, categoryId: null } : e),
    });
  });
  queue = run;
  await run;
  return buildGrades().map(gradeOf);
}
/** What a syllabus says, waiting to be checked: the words that sort its assignments aren't shown, but are kept. */
const found = new Map<string, GradeCategory>();
const draftOf = (categories: GradeCategory[], scale: ScaleStep[] | null) => {
  for (const c of categories) found.set(c.id, c);
  const points = byPoints(categories);
  return { points, categories: categories.map(c => ({ id: c.id, name: c.name, covers: c.covers, amount: points ? c.points ?? 0 : c.weight, drop: c.drop })), scale: scale ?? [] };
};
/** The course's documents Soma has read, its syllabus first. */
async function syllabi(key: string) {
  await account();
  const subjectId = buildGrades().find(c => c.key === key)?.subjectId ?? null;
  const docs = await listDocuments().catch(() => getCachedDocuments()), rank = (d: { subjectId: string | null; docType: string }) => (d.subjectId === subjectId && subjectId ? 0 : 2) + (d.docType === 'syllabus' ? 0 : 1);
  return docs.filter(d => d.extractionStatus === 'done' && d.extractedText?.trim() && ((subjectId && d.subjectId === subjectId) || d.docType === 'syllabus')).sort((a, b) => rank(a) - rank(b)).map(d => ({ id: d.id, name: d.fileName }));
}
async function gradingFrom(key: string, from: { document?: string; text?: string; canvas?: boolean }) {
  await account();
  const course = buildGrades().find(c => c.key === key);
  if (!course) throw new Error('changed_elsewhere');
  if (from.canvas) return draftOf(categoriesFromGroups(course.canvasGroups), null);
  const text = from.text ?? getCachedDocuments().find(d => d.id === from.document)?.extractedText;
  if (!text?.trim()) throw say('There’s nothing to read there. Paste the part that says how you’re graded.');
  const { categories, scale } = await readGrading(text, course.name);
  return draftOf(categories, scale);
}

expose({ tasks, taskAct, taskGuess, taskSave, deadlines, readCanvas, deadlineStatus, sortDeadline, grades, gradeAct, syllabi, gradingFrom, length: (text: string) => parseLength(text) });


// ── Canvas ───────────────────────────────────────────────────────────────
/** Where Canvas stands: what's connected, what came in, and where to find the link. */
async function canvas(university?: string | null) {
  await account();
  await storage.whenTokensLoaded();
  const site = CANVAS_SITES[university ?? storage.getSomaSettings().university?.name ?? ''], linked = !!storage.getCanvasFeedLink(), feed = linked ? getFeed() : null, subjects = storage.getSubjects();
  const courses = feed ? currentCourses(feed) : [], work = feed ? feedAssignments(feed).filter(a => Date.parse(a.dueAt) > Date.now()) : [];
  return {
    linked, name: site?.name ?? 'Canvas', site: site ? `https://${site.host}/calendar` : null, readAt: feed?.readAt ?? null, problem: feed?.problem ?? null, ahead: work.length,
    courses: courses.map(c => { const s = subjectForCourse(subjects, c.id, c.name); return { id: String(c.id), name: s?.name ?? c.name, color: s?.color ?? null }; }), leftOut: feed ? leftOut(feed).map(c => c.name) : [],
    sites: deepSyncStatus().map(s => ({ host: s.host, readAt: s.syncedAt })),
  };
}
async function connectCanvas(link: string) { const userId = await account(); await connectCanvasLink(link); void rescheduleTasks(userId, 'canvas').catch(() => undefined); return canvas(); }
async function disconnectCanvas() { await account(); await disconnectCanvasLink(); return canvas(); }
async function canvasExtras() { await account(); await includeExtras(); return canvas(); }
expose({ canvas, connectCanvas, disconnectCanvas, canvasExtras });
