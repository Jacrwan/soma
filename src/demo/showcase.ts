/**
 * What the demo adds so every dashboard feature has something to show: moves
 * with reasons, a stuck block an event overlaps, work left from yesterday,
 * missed work, work due today with and without a block, and news from class.
 * Not in `npm run promo`, which stays calm for recordings.
 */
import type { SnapshotChange } from '../lib/canvasDeepSync';
import { CALM, DEMO_USER_ID, SUBJECTS, SHOWCASE_EVENT, SHOWCASE_IDS, atMinute, dateKey, dayAt, type Tables } from './seed';

type Row = Record<string, unknown>;
type Key = keyof typeof SUBJECTS;
let n = 0;
const uuid = () => `5c000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

export function addShowcase(db: Tables) {
  n = 0;
  const u = DEMO_USER_ID, today = dateKey(dayAt(0));
  const iso = (day: number, minute: number) => atMinute(dayAt(day), minute).toISOString();
  const todo = (text: string, key: Key, day: number, minutes: number, extra: Row = {}) => {
    const id = uuid();
    db.todos.push({ id, user_id: u, text, subject_id: SUBJECTS[key].id, status: 'nothing', date: dateKey(dayAt(day)), estimated_minutes: minutes, due_date: null, kind: 'other', notes: null, order: db.todos.length, assignment_id: null, auto_schedule: false, ...extra });
    return id;
  };
  const block = (todoId: string, day: number, start: number, minutes: number, extra: Row = {}) => {
    const id = uuid();
    db.todo_sessions.push({ id, user_id: u, todo_id: todoId, date: dateKey(dayAt(day)), start_time: iso(day, start), end_time: iso(day, start + minutes), ...extra });
    return id;
  };
  const log = (text: string, key: Key, day: number, start: number, minutes: number) => db.timer_sessions.push({
    id: uuid(), user_id: u, subject_id: SUBJECTS[key].id, subject_name: SUBJECTS[key].name, task_text: text,
    start_time: iso(day, start), end_time: iso(day, start + minutes), duration_seconds: minutes * 60, date: dateKey(dayAt(day)),
  });

  // Today's afternoon is this file's; the generator's own later blocks go.
  const drop = new Set(db.todo_sessions.filter(s => s.date === today && new Date(String(s.end_time)) > new Date()).map(s => String(s.todo_id)));
  db.todo_sessions = db.todo_sessions.filter(s => !(s.date === today && drop.has(String(s.todo_id)) && new Date(String(s.end_time)) > new Date()));
  db.todos = db.todos.filter(t => !drop.has(String(t.id)) || db.todo_sessions.some(s => s.todo_id === t.id));
  // The week is as planned: without this the scheduler fills it with dozens of sittings on every load.
  for (const t of db.todos) t.auto_schedule = false;

  // The last thing worked on today is the unfinished reading, so starting Focus on anything else asks about it.
  const last = [...db.timer_sessions].filter(t => t.date === today && /reading: 22/.test(String(t.task_text))).pop();
  if (last) db.timer_sessions = db.timer_sessions.filter(t => t.date !== today || t === last || String(t.start_time) < String(last.start_time));

  // Moved by the student's calendar, and moved because it wasn't started.
  const quiz = todo('Psych Quizlet: Ch. 9 terms', 'psych', 0, 45);
  const quizBlock = block(quiz, 0, 17 * 60, 45, { pinned: !CALM });
  const alberts = todo('Alberts Ch. 12 outline', 'bio', 0, 50);
  const albertsBlock = block(alberts, 0, 18 * 60 + 45, 50, { pinned: !CALM });
  // Stuck: the event sits on its second half, so Soma offers to shorten it.
  const deck = todo('MCAT biochem Anki, deck 12', 'mcat', 0, 90);
  const deckBlock = CALM ? block(deck, 0, SHOWCASE_EVENT.start - 80, 75, { pinned: true }) : block(deck, 0, SHOWCASE_EVENT.start - 45, 90, { pinned: true });
  // Due today: one with time planned, one without (it's in the Daily brief only).
  const lab = todo('Lab 13: RC circuits', 'phys', 0, 60, { due_date: today, kind: 'lab', assignment_id: SHOWCASE_IDS.planned });
  block(lab, 0, 13 * 60 + 15, 60, { pinned: true });

  // Yesterday: worked on and not checked off, worked past its plan, and never started.
  const at = (text: string, key: Key, start: number, planned: number, logged: number) => {
    db.todo_sessions = db.todo_sessions.filter(s => !(s.date === dateKey(dayAt(-1)) && +new Date(String(s.start_time)) < +new Date(iso(-1, start + planned)) && +new Date(String(s.end_time)) > +new Date(iso(-1, start))));
    block(todo(text, key, -1, planned), -1, start, planned);
    if (logged) log(text, key, -1, start, logged);
  };
  at('Calc III written problem set 7', 'calc', 17 * 60 + 15, 60, 35);
  at('Orgo mechanisms flashcards, lectures 34–36', 'orgo', 20 * 60 + 15, 45, 45);
  at('Myers Ch. 10 reading', 'psych', 21 * 60 + 30, 40, 0);

  const move = (minutesAgo: number, title: string, from: [number, number] | null, to: [number, number] | null, trigger: string, reason: string, status: string, session: string, task: string) => db.block_moves.push({
    id: uuid(), user_id: u, title, session_id: session, todo_id: task, trigger, reason, status, created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    from_start: from ? iso(0, from[0]) : null, from_end: from ? iso(0, from[1]) : null, to_start: to ? iso(0, to[0]) : null, to_end: to ? iso(0, to[1]) : null,
  });
  if (CALM) {
    // One sitting of a task a day, so a series is in order.
    const seen = new Set<string>();
    db.todo_sessions = db.todo_sessions.filter(s => { const t = db.todos.find(x => x.id === s.todo_id); const k = `${s.date} ${t?.text}`; if (!/^Orgo Midterm/.test(String(t?.text)) || !seen.has(k)) { seen.add(k); return true; } return false; });
  }
  db.block_moves = [];
  move(20, 'Psych Quizlet: Ch. 9 terms', [SHOWCASE_EVENT.start + 45, SHOWCASE_EVENT.start + 90], [17 * 60, 17 * 60 + 45], 'calendar', `“${SHOWCASE_EVENT.title}” is on that time now\nFirst open time`, 'moved', quizBlock, quiz);
  move(50, 'Alberts Ch. 12 outline', [10 * 60, 10 * 60 + 50], [18 * 60 + 45, 19 * 60 + 35], 'reclaim', 'You hadn’t started it\nNext open time today', 'moved', albertsBlock, alberts);
  if (!CALM) move(19, 'MCAT biochem Anki, deck 12', [SHOWCASE_EVENT.start - 45, SHOWCASE_EVENT.start + 45], null, 'calendar', `“${SHOWCASE_EVENT.title}” is on its time, and you pinned it there. Move it yourself in Edit plan.`, 'needs-you', deckBlock, deck);
}

/** News from class in the last day, of each kind. */
export function showcaseChanges(): SnapshotChange[] {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const due = (day: number, minute: number) => atMinute(dayAt(day), minute).toISOString();
  const c = (hours: number, type: SnapshotChange['type'], key: Key, name: string, rest: Partial<SnapshotChange> = {}): SnapshotChange =>
    ({ at: ago(hours), site: 'canvas', type, name, course: SUBJECTS[key].name, url: 'https://demo.instructure.com', ...rest } as SnapshotChange);
  return [
    c(1, 'announcement', 'orgo', 'Friday’s lecture is on Zoom'),
    c(3, 'graded', 'calc', 'Written Problem Set 6', { score: 27, maxScore: 30 }),
    c(6, 'due_moved', 'bio', 'Paper Summary 2: CRISPR interference screens', { from: due(5, 1439), to: due(6, 1439) }),
    c(9, 'new', 'psych', 'Reflection: sleep and memory', { to: due(4, 1439) }),
  ];
}
