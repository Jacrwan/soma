// Soma's scheduling, from the extension, for students who never open the app.
// Loaded by background.js after soma-api.js; only the background worker runs it.
//
// The rules are the app's own: extension/scheduler.js is src/lib/taskScheduler.ts
// bundled as it is (build-scheduler.mjs). What this file adds is the reading
// and writing the app's runner (src/lib/taskSchedule.ts) does for one task:
//
// - Its sittings go in open study time before it's due (Settings → Study
//   hours and Scheduling, read from the student's synced settings row), around
//   every other block on their plan and their Google Calendar events.
// - The next sitting is held: it's a real todo_sessions row, so the app, the
//   calendar and Insights see it. A sitting that passes without Focus moves to
//   the next open time before the due date, the next time the card loads.
// - Everything else on the plan stays where it is. The app, when opened,
//   schedules every task together and leaves sittings that are fine alone.
// - Picking a time is the student setting it: that sitting is pinned.
// - If Google Calendar can't be read in full, nothing is placed (the app's
//   rule: half a calendar would read as open time and put work over classes).

(() => {
  if (self.somaPlanner || !self.somaApi || !self.somaScheduler) return;
  const S = self.somaScheduler;
  const { rest, uid, session, estimateForTodo, subjectForCourse } = self.somaApi.internals;
  const DAY = 86400000, MAX_DAYS = 60, SOMA = 'https://somastudy.app';
  const enc = encodeURIComponent;
  const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const utc = s => (typeof s === 'string' && !/(Z|[+-]\d\d:?\d\d)$/.test(s) ? `${s}Z` : s);
  const DEFAULT_WINDOW = { start: '08:00', end: '23:00' };

  /** The student's Soma settings that scheduling reads (synced to the settings row). */
  // Read as the app reads it (taskScheduler availabilityFrom). A failed read fails the plan: it never
  // falls back to Soma's default hours in place of the student's (Stage 3.1).
  async function settingsOf(id) {
    const rows = await rest(`settings?select=data&user_id=eq.${id}&limit=1`);
    return S.availabilityFrom((rows[0] && rows[0].data) || null) || { studyWindow: DEFAULT_WINDOW };
  }

  /** Google Calendar events from Soma's server, or null when they can't all be read. */
  async function calendar(timeMin, timeMax) {
    try {
      const auth = await session();
      const res = await fetch(`${SOMA}/api/google-calendar-events`, {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.accessToken}` },
        body: JSON.stringify({ timeMin, timeMax }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data && !data.incomplete && Array.isArray(data.events) ? data.events : null;
    } catch { return null; }
  }

  /**
   * Everything one task's schedule needs, read once: the plan around it, its
   * own sittings and logged time, and the study hours.
   */
  async function read(todo, due, now) {
    const id = await uid();
    const origin = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.min(MAX_DAYS, Math.max(7, Math.ceil((+due - +origin) / DAY) + 1));
    const end = new Date(+origin + days * DAY);
    const from = new Date(+origin - 14 * DAY);
    const [settings, sessions, history, events, holds, timers] = await Promise.all([
      settingsOf(id),
      rest(`todo_sessions?select=id,todo_id,date,start_time,end_time,done_at,pinned,step_id&user_id=eq.${id}&end_time=gt.${enc(from.toISOString())}&start_time=lt.${enc(end.toISOString())}`),
      logsOf(id, todo),
      calendar(origin.toISOString(), end.toISOString()),
      holdsOf(id),
      // The Focus session running now (the shared active_timer row; the app reads its local mirror of it).
      rest(`active_timer?select=*&user_id=eq.${id}&limit=1`).catch(() => []),
    ]);
    const live = liveOf(timers && timers[0]);
    // The other blocks' names, for the calendar in Pick a time.
    const others = [...new Set(sessions.filter(s => !todo || s.todo_id !== todo.id).map(s => s.todo_id))].slice(0, 150);
    const names = others.length ? await rest(`todos?select=id,text&user_id=eq.${id}&id=in.(${others.map(enc).join(',')})`).catch(() => []) : [];
    return { id, origin, days, settings, sessions, history, events, holds, live, names: new Map(names.map(n => [n.id, n.text])) };
  }

  /**
   * Focus logged on a task, read the way the app's runner reads it
   * (planPrep.loggedFor, Stage 4E D6): its own sessions by task id, older
   * ones (no task id) by course and title. So a renamed task keeps its time.
   * Before estimation_foundations_migration.sql there is no todo_id column:
   * course and title only, as before.
   */
  async function logsOf(id, todo) {
    if (!todo || (!todo.subject_id && !todo.id)) return [];
    const cols = 'subject_id,task_text,start_time,end_time,duration_seconds';
    const by = [todo.subject_id ? `subject_id.eq.${todo.subject_id}` : null, todo.id ? `todo_id.eq.${todo.id}` : null].filter(Boolean).join(',');
    try {
      return await rest(`timer_sessions?select=${cols},todo_id&user_id=eq.${id}&or=${enc(`(${by})`)}&limit=2000`);
    } catch (err) {
      if (!todo.subject_id || !/todo_id|column/i.test(String(err && err.message))) throw err;
      return rest(`timer_sessions?select=${cols}&user_id=eq.${id}&subject_id=eq.${enc(todo.subject_id)}&limit=2000`);
    }
  }

  /**
   * The account's pins and day holds (user_marks kind 'pin', Stage 4E D2):
   * the keys the app's pin list keeps (pinKeys.ts). A sitting they hold is
   * never moved, and a day-held one never leaves its day. No such table yet
   * (block_moves_migration.sql not run): there are none. Any other failure:
   * null, and the plan is worked out but nothing is written.
   */
  async function holdsOf(id) {
    try {
      const rows = await rest(`user_marks?select=key&user_id=eq.${id}&kind=eq.pin&on_date=gte.${localDate()}`);
      return new Set((Array.isArray(rows) ? rows : []).map(r => r && r.key).filter(k => typeof k === 'string'));
    } catch (err) {
      return err && err.status === 404 ? new Set() : null;
    }
  }
  const hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const rowsOf = sessions => sessions.map(s => ({ id: s.id, todoId: s.todo_id, date: s.date, startTime: s.start_time, endTime: s.end_time, doneAt: s.done_at, pinned: !!s.pinned, ...(s.step_id ? { stepId: s.step_id } : {}) }));

  const absOf = origin => d => Math.round((+d - +origin) / 60000);

  /** Other blocks and calendar events, as the scheduler's busy time. */
  function busyOf(ctx, todoId) {
    const abs = absOf(ctx.origin);
    const out = [];
    for (const s of ctx.sessions) {
      if (s.todo_id === todoId || !s.start_time || !s.end_time) continue;
      out.push({ start: abs(new Date(utc(s.start_time))), end: abs(new Date(utc(s.end_time))), study: true, label: (ctx.names && ctx.names.get(s.todo_id)) || 'Study block', kind: 'block' });
    }
    for (const e of ctx.events || []) {
      const start = new Date(e.start && (e.start.dateTime || `${e.start.date}T00:00:00`));
      const end = new Date(e.end && (e.end.dateTime || `${e.end.date}T00:00:00`));
      if (!(+end > +start)) continue;
      out.push({ start: abs(start), end: abs(end), study: false, label: e.summary || 'Calendar', kind: 'event' });
    }
    return out;
  }

  /**
   * This task's sittings, as the app's sittingsOf reads them (planPrep.prepSittings):
   * done, pinned on the row or held by the account's pins and day holds, Focus ran.
   * The row as read is kept (`row`): writes are conditional on it (Stage 4E D1).
   */
  /**
   * A running Focus session as the app's liveFocus gives it (Stage 4E): the
   * sitting being focused on past its end isn't read as missed and moved away.
   * Saved only when it stops, so until then history doesn't have it.
   */
  function liveOf(row) {
    if (!row || !row.session_start_time) return null;
    const start = Date.parse(row.session_start_time);
    return Number.isFinite(start) ? { todoId: row.todo_id || null, subjectId: row.subject_id || null, task: row.task_text || '', start } : null;
  }

  function sittingsOf(ctx, todo) {
    const t = { id: todo.id, text: todo.text, status: todo.status, subjectId: todo.subject_id || null };
    const holds = ctx.holds || new Set();
    const raw = new Map(ctx.sessions.map(s => [s.id, s]));
    return S.prepSittings(t, rowsOf(ctx.sessions), ctx.history, { at: ms => ms, now: Date.now(), live: ctx.live || null, held: s => S.heldOn(holds, todo.id, s.date, hm(new Date(utc(s.startTime)))) })
      .map(s => ({ id: s.id, start: new Date(s.startMs), end: new Date(s.endMs), done: s.done, pinned: s.pinned, started: s.started, ...(s.stepId ? { stepId: s.stepId } : {}), row: raw.get(s.id) }));
  }

  /** How long it takes in all, as the app's totalFor: the length set, else the estimate or what's planned. */
  function totalOf(ctx, todo, subject, sittings, guessed) {
    const logged = S.loggedFor({ id: todo.id, text: todo.text, subjectId: todo.subject_id || null }, ctx.history);
    if (todo.estimated_minutes) return { total: todo.estimated_minutes, logged };
    const guess = guessed || 60;
    return { total: Math.max(guess, S.plannedOn(sittings, logged)), logged };
  }

  /**
   * Run the app's scheduler for one task. `write` false only works it out.
   * Returns where its sittings are, whether it fits before it's due, and the
   * open times around it (for Pick a time).
   */
  async function plan(todo, { subject, guess, write = true, now = new Date() } = {}) {
    const dueStr = todo.my_due || todo.due_date;
    if (!dueStr) return { planned: false, reason: 'no-due' };
    const due = S.dueMoment(dueStr);
    const ctx = await read(todo.id ? todo : null, due, now);
    if (!ctx.events) return { planned: false, reason: 'calendar' };
    const abs = absOf(ctx.origin);
    const moment = m => new Date(+ctx.origin + m * 60000);
    const sittings = todo.id ? sittingsOf(ctx, todo) : [];
    // No length set and none passed in: the shared estimator's planning length.
    if (!guess && !todo.estimated_minutes) guess = (await estimateForTodo(todo, subject).catch(() => null) || {}).planningMinutes;
    const { total, logged } = totalOf(ctx, todo, subject, sittings, guess);
    const steps = Array.isArray(todo.steps) && todo.steps.length ? todo.steps : null;
    // Work in steps is the app's to place (each step its own sitting, in order).
    if (steps) return { planned: false, reason: 'steps', ...summary(sittings, null, now) };
    const prefs = S.resolvePrefs(ctx.settings);
    const taskId = todo.id || 'new';
    const task = {
      id: taskId, label: todo.text, rank: 0, total, logged, due: abs(due),
      sittings: sittings.map(s => ({ id: s.id, start: abs(s.start), end: abs(s.end), done: s.done, pinned: s.pinned, started: s.started })),
      ...(todo.sitting_count > 0 ? { count: todo.sitting_count } : {}),
      ...(todo.priority === 'high' ? { high: true } : {}),
      // What the student said is left (Stage 4C): the same reading as the app (soma-api remainingOf).
      ...((r => r.remaining ? { explicit: r.remaining } : {})(self.somaApi.internals.remainingOf(todo))),
      ...(todo.work_from ? { from: abs(new Date(`${String(todo.work_from).slice(0, 10)}T00:00:00`)) } : {}),
      ...(todo.work_until ? { until: abs(new Date(`${String(todo.work_until).slice(0, 10)}T00:00:00`)) + 1440 } : {}),
    };
    const busy = busyOf(ctx, todo.id);
    const result = S.schedule({ tasks: [task], busy, prefs, now: abs(now), days: ctx.days, weekday0: ctx.origin.getDay() });
    const short = (result.atRisk.find(r => r.taskId === taskId) || {}).short || 0;

    // Where its sittings end up.
    const removed = new Set(result.remove.map(r => r.id));
    const after = sittings.filter(s => !removed.has(s.id)).map(s => ({ ...s }));
    for (const p of result.place) {
      const at = after.find(s => s.id && s.id === p.id);
      if (at) { at.start = moment(p.start); at.end = moment(p.end); at.moved = true; }
      else after.push({ id: null, start: moment(p.start), end: moment(p.end), done: false, pinned: false, started: false, fresh: true });
    }
    after.sort((a, b) => +a.start - +b.start);

    // Writes as the app's runner makes them (Stage 4C, here since 4E D1): each
    // only if the row is still as it was read (same start, not checked off),
    // new sittings under the runner's deterministic id with ignore-duplicates,
    // and only for the account the plan was read for. Unknown holds (the
    // account's pins couldn't be read): worked out, nothing written.
    let stale = 0, wrote = false, skipped = null;
    const changes = result.remove.length || result.place.length;
    if (write && todo.id && changes && !ctx.holds) skipped = 'holds';
    else if (write && todo.id && changes && await uid().catch(() => null) !== ctx.id) skipped = 'account';
    else if (write && todo.id && changes) {
      wrote = true;
      const refused = rows => Array.isArray(rows) && rows.length === 0;
      const was = id => sittings.find(s => s.id === id);
      const still = s => `&done_at=is.null${s && s.row && s.row.start_time ? `&start_time=eq.${enc(s.row.start_time)}` : ''}`;
      for (const r of result.remove) {
        const gone = await rest(`todo_sessions?id=eq.${enc(r.id)}&user_id=eq.${ctx.id}${still(was(r.id))}`, { method: 'DELETE', prefer: 'return=representation' });
        if (refused(gone)) { stale++; const w = was(r.id); if (w && !after.some(x => x.id === r.id)) after.push({ ...w }); }
      }
      const basis = S.basisOfRows(rowsOf(ctx.sessions), todo.id);
      for (const p of result.place) {
        const start = moment(p.start), end = moment(p.end);
        const row = { date: localDate(start), start_time: start.toISOString(), end_time: end.toISOString() };
        if (p.id) {
          const hit = await rest(`todo_sessions?id=eq.${enc(p.id)}&user_id=eq.${ctx.id}${still(was(p.id))}`, { method: 'PATCH', body: row, prefer: 'return=representation' });
          if (refused(hit)) { stale++; const s = after.find(x => x.id === p.id), w = was(p.id); if (s && w) { s.start = w.start; s.end = w.end; s.moved = false; } }
        } else {
          const id = await S.sittingIdFor(ctx.id, todo.id, basis, row.start_time, row.end_time);
          const added = await rest('todo_sessions?on_conflict=id', { method: 'POST', body: { id, user_id: ctx.id, todo_id: todo.id, ...row }, prefer: 'resolution=ignore-duplicates,return=representation' });
          const s = after.find(x => x.fresh && !x.id && +x.start === +start);
          if (s) s.id = id;
          // Already saved by another client planning from the same rows: one row, not two.
          if (refused(added)) stale++;
        }
      }
      after.sort((a, b) => +a.start - +b.start);
    }
    return {
      planned: true, wrote, stale, ...(skipped ? { skipped } : {}),
      moved: result.place.filter(p => p.id).length, total, logged, short,
      finishBy: result.finishBy[taskId] != null ? moment(result.finishBy[taskId]).toISOString() : null,
      ...summary(after, ctx, now, { busy, prefs, minutes: Math.max(prefs.shortest, Math.min(prefs.longest, total - logged || prefs.usual)), dueAbs: abs(due) }),
    };
  }

  /** The next sitting, every upcoming one, and (with ctx) the open times for Pick a time. */
  function summary(sittings, ctx, now, open) {
    const upcoming = sittings.filter(s => !s.done && +s.end > +now);
    const out = {
      nextAt: upcoming[0] ? upcoming[0].start.toISOString() : null,
      sittings: upcoming.slice(0, 8).map(s => ({ start: s.start.toISOString(), end: s.end.toISOString(), pinned: !!s.pinned })),
    };
    if (ctx && open) { out.days = openDays(ctx, now, sittings, open); out.calendar = calendarOf(ctx, now, sittings, open); }
    return out;
  }

  /**
   * The next seven days' open study time, for Pick a time: each day's gaps
   * inside study hours, around every block, event and this task's own
   * sittings, plus what's on it (titles of events are the student's own).
   */
  function openDays(ctx, now, sittings, { busy, prefs, minutes, dueAbs }) {
    const abs = absOf(ctx.origin);
    const taken = [...busy, ...sittings.filter(s => !s.done).map(s => ({ start: abs(s.start), end: abs(s.end), study: true, label: 'This assignment' }))]
      .sort((a, b) => a.start - b.start);
    const nowAbs = abs(now);
    const out = [];
    for (let day = 0; day < Math.min(7, ctx.days); day++) {
      const date = new Date(+ctx.origin + day * DAY);
      const w = prefs.windowFor(date.getDay());
      const base = day * 1440;
      const gaps = [];
      if (w) {
        let cursor = Math.max(base + w[0], day === 0 ? Math.ceil(nowAbs / 15) * 15 : 0);
        const close = Math.min(base + w[1], dueAbs);
        for (const b of taken) {
          if (b.end <= cursor || b.start >= close) continue;
          if (b.start - cursor >= Math.min(30, minutes)) gaps.push([cursor, b.start]);
          cursor = Math.max(cursor, b.end + (b.study ? prefs.brk : 0));
        }
        if (close - cursor >= Math.min(30, minutes)) gaps.push([cursor, close]);
      }
      const on = taken.filter(b => b.end > base && b.start < base + 1440 && b.label).slice(0, 4).map(b => ({ label: String(b.label).slice(0, 80), start: new Date(+ctx.origin + b.start * 60000).toISOString(), end: new Date(+ctx.origin + b.end * 60000).toISOString() }));
      out.push({
        date: localDate(date),
        gaps: gaps.slice(0, 4).map(([a, z]) => ({ start: new Date(+ctx.origin + a * 60000).toISOString(), end: new Date(+ctx.origin + z * 60000).toISOString() })),
        on,
      });
    }
    return { minutes, list: out };
  }

  /**
   * The plan for Pick a time's calendar: two weeks of days with their study
   * hours, every other block and event by name, and this task's own
   * upcoming sittings (its sessions to edit).
   */
  function calendarOf(ctx, now, sittings, { busy, prefs }) {
    const iso = m => new Date(+ctx.origin + m * 60000).toISOString();
    const span = Math.max(14, Math.min(ctx.days, 21));
    const days = Array.from({ length: span }, (_, day) => {
      const date = new Date(+ctx.origin + day * DAY);
      return { date: localDate(date), window: prefs.windowFor(date.getDay()) };
    });
    const last = span * 1440;
    return {
      days,
      blocks: busy.filter(b => b.end > 0 && b.start < last).slice(0, 400).map(b => ({ start: iso(b.start), end: iso(b.end), label: String(b.label || '').slice(0, 80), kind: b.kind || 'block' })),
      sessions: sittings.filter(s => !s.done && +s.end > +now).map(s => ({ id: s.id || null, start: s.start.toISOString(), minutes: Math.round((+s.end - +s.start) / 60000) })),
    };
  }

  async function todoById(id, todoId) {
    const rows = await rest(`todos?select=*&user_id=eq.${id}&id=eq.${enc(todoId)}&limit=1`).catch(() =>
      // Before task_details_migration.sql, the detail columns don't exist.
      rest(`todos?select=id,text,status,subject_id,due_date,estimated_minutes,auto_schedule,kind,assignment_id&user_id=eq.${id}&id=eq.${enc(todoId)}&limit=1`));
    return rows[0] || null;
  }

  // Each task is planned at most this often from page loads (a moved sitting is still caught next time).
  const lastRun = new Map();

  /** Keep a task's schedule current (missed sittings move), then say where it stands. */
  async function refresh(todoId, subject, { force = false, guess } = {}) {
    const id = await uid();
    const todo = await todoById(id, todoId);
    // Deleted by the student (Stage 4E D4): not planned.
    if (!todo || todo.status === 'done' || todo.dismissed_at) return null;
    const managed = S.isManaged({ status: todo.status, dueDate: todo.my_due || todo.due_date || undefined, kind: todo.kind || undefined, autoSchedule: todo.auto_schedule == null ? undefined : todo.auto_schedule }, true, localDate());
    const recent = Date.now() - (lastRun.get(todoId) || 0) < 60000;
    const write = managed && (force || !recent);
    if (write) lastRun.set(todoId, Date.now());
    return plan(todo, { subject, guess, write });
  }

  /** Where it would go if added now (nothing written). */
  const preview = ({ title, dueAt, subject, minutes }) =>
    plan({ id: null, text: title, status: 'nothing', subject_id: subject ? subject.id : null, due_date: dueAt, estimated_minutes: minutes || null }, { subject, write: false });

  /** The student chose a time: a pinned sitting there, and the rest planned around it. */
  async function pick({ todoId, start, minutes, subject, guess }) {
    const id = await uid();
    const at = new Date(start);
    const len = Math.round(Number(minutes));
    if (!Number.isFinite(+at) || !(len >= 5 && len <= 600)) throw Object.assign(new Error('bad time'), { status: 400 });
    if (+at + len * 60000 < Date.now()) throw Object.assign(new Error('That time has passed.'), { status: 400, say: true });
    const end = new Date(+at + len * 60000);
    // Never on top of another block (placementRules: nothing overlaps).
    const clash = await rest(`todo_sessions?select=id&user_id=eq.${id}&start_time=lt.${enc(end.toISOString())}&end_time=gt.${enc(at.toISOString())}&limit=1`);
    if (clash.length) throw Object.assign(new Error('Something else is planned then.'), { status: 409, say: true });
    // The same pick sent twice (a retry, two clicks) is one sitting: a deterministic id, kept once (Stage 4E D1).
    const sid = await S.sittingIdFor(id, todoId, 'pick', at.toISOString(), end.toISOString());
    await rest('todo_sessions?on_conflict=id', { method: 'POST', body: { id: sid, user_id: id, todo_id: todoId, date: localDate(at), start_time: at.toISOString(), end_time: end.toISOString(), pinned: true }, prefer: 'resolution=ignore-duplicates,return=minimal' });
    lastRun.delete(todoId);
    return { id: sid, after: await refresh(todoId, subject, { force: true, guess }).catch(() => null) };
  }

  /**
   * The student placed every session by hand (Pick a time): those are the
   * plan. Each is pinned at its time; upcoming sittings not among them go;
   * the length in all becomes what's logged plus the sessions; split with
   * names, the names become the task's steps.
   */
  async function saveSessions({ todoId, sessions, split }) {
    const bad = () => Object.assign(new Error('bad sessions'), { status: 400 });
    if (!Array.isArray(sessions) || !sessions.length || sessions.length > 8) throw bad();
    const id = await uid();
    const list = sessions.map(s => {
      const start = new Date(s.start), minutes = Math.round(Number(s.minutes));
      if (!Number.isFinite(+start) || !(minutes >= 5 && minutes <= 600)) throw bad();
      return { id: typeof s.id === 'string' ? s.id : null, start, end: new Date(+start + minutes * 60000), minutes, title: String(s.title || '').trim().slice(0, 80) };
    }).sort((a, b) => +a.start - +b.start);
    const say = m => Object.assign(new Error(m), { status: 409, say: true });
    if (list.some(s => +s.end <= Date.now())) throw say('One of the sessions is in the past.');
    if (list.some((s, i) => i && +s.start < +list[i - 1].end)) throw say('Two sessions overlap.');
    const first = list[0].start, last = list[list.length - 1].end;
    const around = await rest(`todo_sessions?select=id,todo_id,start_time,end_time,done_at&user_id=eq.${id}&start_time=lt.${enc(last.toISOString())}&end_time=gt.${enc(first.toISOString())}`);
    const mineNow = await rest(`todo_sessions?select=id,start_time,end_time,done_at&user_id=eq.${id}&todo_id=eq.${enc(todoId)}&end_time=gt.${enc(new Date().toISOString())}`);
    // Never on top of another block (placementRules: nothing overlaps).
    for (const s of list) {
      if (around.some(o => o.todo_id !== todoId && +new Date(utc(o.start_time)) < +s.end && +new Date(utc(o.end_time)) > +s.start)) throw say('Something else is planned then.');
    }
    const todo = await todoById(id, todoId);
    const history = todo ? await logsOf(id, todo).catch(() => []) : [];
    const logged = todo ? S.loggedFor({ id: todo.id, text: todo.text, subjectId: todo.subject_id || null }, history) : 0;
    const named = split && list.some(s => s.title);
    const steps = named ? list.map((s, i) => ({ id: crypto.randomUUID(), title: s.title || `Session ${i + 1}`, minutes: s.minutes })) : null;
    const patch = { estimated_minutes: logged + list.reduce((n, s) => n + s.minutes, 0), sitting_count: list.length, steps };
    await rest(`todos?id=eq.${enc(todoId)}&user_id=eq.${id}`, { method: 'PATCH', body: patch, prefer: 'return=minimal' })
      // Before task_details_migration.sql there are no sitting_count / steps columns.
      .catch(() => rest(`todos?id=eq.${enc(todoId)}&user_id=eq.${id}`, { method: 'PATCH', body: { estimated_minutes: patch.estimated_minutes }, prefer: 'return=minimal' }));
    const keep = new Set(list.map(s => s.id).filter(Boolean));
    // Only sittings still as read and not checked off since (Stage 4E D1): one
    // finished on another device meanwhile stays, and is never moved.
    const still = s => `&done_at=is.null${s.start_time ? `&start_time=eq.${enc(s.start_time)}` : ''}`;
    for (const s of mineNow) if (!s.done_at && !keep.has(s.id)) await rest(`todo_sessions?id=eq.${enc(s.id)}&user_id=eq.${id}${still(s)}`, { method: 'DELETE', prefer: 'return=minimal' });
    for (const [i, s] of list.entries()) {
      const row = { date: localDate(s.start), start_time: s.start.toISOString(), end_time: s.end.toISOString(), pinned: true, ...(steps ? { step_id: steps[i].id } : {}) };
      const mine = s.id && mineNow.find(m => m.id === s.id);
      if (mine) await rest(`todo_sessions?id=eq.${enc(s.id)}&user_id=eq.${id}${still(mine)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' });
      else {
        const sid = await S.sittingIdFor(id, todoId, `sessions:${i}`, row.start_time, row.end_time);
        await rest('todo_sessions?on_conflict=id', { method: 'POST', body: { id: sid, user_id: id, todo_id: todoId, ...row }, prefer: 'resolution=ignore-duplicates,return=minimal' });
      }
    }
    lastRun.delete(todoId);
    return { saved: list.length, after: await refresh(todoId, null, { force: true }).catch(() => null) };
  }

  /** Signed out or another account: nothing kept from the last one. */
  const reset = () => lastRun.clear();

  // One plan write at a time in this browser (Stage 4E): two tasks planned at
  // once (a card and a sync, two tabs) each read the other's time as free and
  // took the same slot. Each now reads what the one before it wrote. Another
  // device can still overlap for a moment; the next plan of either task moves
  // its sitting off the other's (the scheduler moves a sitting that isn't free).
  let queue = Promise.resolve();
  const serial = fn => (...args) => { const run = queue.then(() => fn(...args)); queue = run.catch(() => null); return run; };
  self.somaPlanner = { plan: serial(plan), refresh: serial(refresh), preview, pick: serial(pick), saveSessions: serial(saveSessions), subjectForCourse, reset };
})();
