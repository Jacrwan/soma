// Workload forecast in the extension (Stage 3, 2026-12-05). Background only:
// loaded by background.js after soma-api.js. The forecast itself is the
// app's (extension/forecast.js = src/lib/forecast.ts bundled, with the shared
// estimator and scheduler); this file only reads what it needs, under the
// student's own Soma session (RLS), and hands the Canvas page a small view.
//
// Reads (one forecast, coalesced, kept 2 minutes per account):
// - todos, todo_sessions (14 days back to 61 ahead), timer_sessions, subjects,
//   the settings row and the running timer, paged in full (a read that hits
//   the row cap is marked partial, never silently cut);
// - Google Calendar through Soma's server (null = couldn't read it all:
//   the forecast says availability is unknown, never free);
// - Canvas: the synced snapshots in chrome.storage.local (every active
//   course, not just the page), with their own completeness markers.
// Nothing is written. Signed out: nothing is read and nothing is returned.
//
// Freshness: dropped when Soma's estimate counter moves (Focus stop, Add to
// Soma, sign-in or sign-out: soma-api.js dropHistory), when Canvas syncs or
// settings change, and after 2 minutes, which bounds how stale a change made
// in the app or on another device can be.

(() => {
  if (self.somaForecastService || !self.somaApi || !self.somaForecast) return;
  const F = self.somaForecast;
  const { rest, uid, session } = self.somaApi.internals;
  const SOMA = 'https://somastudy.app';
  const TTL = 2 * 60 * 1000, PAGE = 1000, MAX_ROWS = 20000, DAY = 86400000;
  const enc = encodeURIComponent;
  const ent = () => !self.somaEntitlements || self.somaEntitlements.decide('workloadForecast', { signedIn: true }) === 'ok';

  /** Every row of a query, page by page (ordered by id so pages don't overlap). */
  async function every(path) {
    const rows = [];
    for (let off = 0; off < MAX_ROWS; off += PAGE) {
      const page = await rest(`${path}&order=id&limit=${PAGE}&offset=${off}`);
      rows.push(...page);
      if (page.length < PAGE) return { rows, complete: true };
    }
    return { rows, complete: false };
  }

  /**
   * The calendar: { events, connected } (connected 0: no calendar, so no
   * events isn't a free week; null: the server didn't say), or null when it
   * couldn't all be read.
   */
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
      return data && !data.incomplete && Array.isArray(data.events) ? { events: data.events, connected: typeof data.connected === 'number' ? data.connected : null } : null;
    } catch { return null; }
  }
  /** The last calendar read that worked, per account, for a few hours (in memory: gone when the worker stops). */
  const STALE_CALENDAR_MS = 6 * 60 * 60 * 1000;
  let lastCalendar = null;   // { userId, at, busy }
  const eventsToBusy = events => events.flatMap(e => {
    const s = e.start && (e.start.dateTime || (e.start.date && `${e.start.date}T00:00:00`)), z = e.end && (e.end.dateTime || (e.end.date && `${e.end.date}T00:00:00`));
    const a = s && new Date(s), b = z && new Date(z);
    return a && b && +b > +a ? [{ start: a.toISOString(), end: b.toISOString(), study: false, label: e.summary || 'Calendar' }] : [];
  });

  const steps = v => Array.isArray(v) ? v.filter(x => x && typeof x.id === 'string' && Number(x.minutes) > 0).map(x => ({ id: x.id, minutes: Number(x.minutes), done: !!x.done })) : null;

  /** Database rows → the forecast's input (as the app's forecastData.ts does from its own reads). */
  function todoOf(r) {
    const due = r.my_due || r.due_date || undefined;
    return {
      id: String(r.id), text: String(r.text || ''), status: r.status || 'nothing', subjectId: r.subject_id || null,
      dueDate: r.due_date || null, myDue: r.my_due || null, kind: r.kind || null,
      assignmentId: r.assignment_id || null, canvasHost: r.canvas_host || null, canvasCourseId: r.canvas_course_id || null,
      estimatedMinutes: r.estimated_minutes || null,
      ...originalOf(r),
      ...self.somaApi.internals.remainingOf(r),
      rank: F.effectiveRank({ rank: r.rank ?? null, priority: r.priority || null, dueDate: due, kind: r.kind || undefined, text: String(r.text || '') }),
      priority: r.priority || null, autoSchedule: typeof r.auto_schedule === 'boolean' ? r.auto_schedule : null,
      workFrom: r.work_from || null, workUntil: r.work_until || null, sittingCount: r.sitting_count || null, steps: steps(r.steps),
      // Deleted while linked to Canvas work (Stage 4E D4): marks the assignment handled.
      ...(r.dismissed_at ? { dismissed: true } : {}),
    };
  }
  /** A row's first saved prediction (calibration), read the same way as soma-api.js. */
  const originalOf = r => self.somaApi.internals.originalOf(r);
  const iso = v => typeof v === 'string' && v ? (/(Z|[+-]\d\d:?\d\d)$/.test(v) ? v : `${v}Z`) : null;

  /** Everything the forecast needs, read once. `window`: the weekly notice's Monday to Sunday. */
  async function sourceOf(now = new Date(), window) {
    const id = await uid();
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const from = new Date(+now - 14 * DAY).toISOString(), to = new Date(+now + 61 * DAY).toISOString();
    const [todos, sessions, history, subjects, settingsRows, events, timer, stored] = await Promise.all([
      every(`todos?select=*&user_id=eq.${id}`),
      every(`todo_sessions?select=id,todo_id,start_time,end_time,done_at,pinned,step_id&user_id=eq.${id}&end_time=gt.${enc(from)}&start_time=lt.${enc(to)}`),
      every(`timer_sessions?select=*&user_id=eq.${id}`),
      rest(`subjects?select=id,name,canvas_course_id,archived&user_id=eq.${id}`),
      // The account's study hours: a failed read fails the forecast rather than assume Soma's default hours.
      rest(`settings?select=data&user_id=eq.${id}&limit=1`),
      calendar(new Date(+now - DAY).toISOString(), to),
      rest(`active_timer?select=*&user_id=eq.${id}&limit=1`).catch(() => []),
      // Only Canvas sites this account connected in Soma (soma-api accountSnapshots).
      self.somaApi.internals.accountSnapshots(id),
    ]);
    // Pro's content-aware and adaptive estimates: the same entitlement answers the card uses (soma-api.js).
    const mode = await self.somaApi.internals.estimateMode(id).catch(() => ({ contentAware: false, adaptive: false }));
    const data = (settingsRows[0] && settingsRows[0].data) || null;
    // The same reading of the settings row as the app's (taskScheduler availabilityFrom).
    const hours = F.availabilityFrom(data);
    const t = timer[0];
    let cal, busy, calendarReadAt;
    if (!events) {
      const last = lastCalendar && lastCalendar.userId === id && +now - lastCalendar.at < STALE_CALENDAR_MS ? lastCalendar : null;
      cal = last ? 'stale' : 'failed'; busy = last ? last.busy : [];
      if (last) calendarReadAt = new Date(last.at).toISOString();
    } else if (events.connected === 0) { cal = 'none'; busy = []; }
    else {
      busy = eventsToBusy(events.events);
      cal = busy.length ? 'ok' : 'empty';
      lastCalendar = { userId: id, at: +now, busy };
    }
    return {
      userId: id,
      source: {
        now: now.toISOString(), timezone, ...(window ? { window } : {}),
        todos: todos.rows.map(todoOf),
        sessions: sessions.rows.map(s => ({ id: String(s.id), todoId: String(s.todo_id), start: iso(s.start_time), end: iso(s.end_time), done: !!s.done_at, pinned: !!s.pinned, stepId: s.step_id || null })),
        history: history.rows,
        subjects: subjects.map(s => ({ id: s.id, name: s.name, canvasCourseId: s.canvas_course_id || null, archived: !!s.archived })),
        canvas: (stored || []).filter(s => s && s.kind === 'canvas'),
        settings: hours,
        availabilitySource: hours ? 'synced' : 'default',
        busy,
        contentAware: !!mode.contentAware, adaptive: !!mode.adaptive,
        calendar: cal,
        ...(calendarReadAt ? { calendarReadAt } : {}),
        live: t && t.session_start_time ? { todoId: t.todo_id || null, subjectId: t.subject_id || null, taskText: t.task_text || '', start: iso(t.session_start_time) } : null,
        complete: { todos: todos.complete, sessions: sessions.complete, history: history.complete },
      },
    };
  }

  let cache = null;      // { userId, at, forecast }
  let inFlight = null;   // { gen, promise }
  let gen = 0;
  const drop = () => { cache = null; inFlight = null; gen++; };

  /** The rolling forecast for the signed-in student, or null signed out. */
  async function current() {
    // Taken before any await: a sign-out or switch while the account is being read makes this answer stale too.
    const mine = gen;
    if (!ent()) return null;
    const userId = await uid();
    if (mine !== gen) return null;
    if (cache && cache.userId === userId && Date.now() - cache.at < TTL) return cache.forecast;
    if (inFlight && inFlight.gen === gen) return inFlight.promise;
    const promise = (async () => {
      const { userId: who, source } = await sourceOf();
      const forecast = F.forecastFrom(source);
      // Signed out, another account, or something changed meanwhile: this answer is stale.
      if (mine !== gen || who !== await uid()) return null;
      cache = { userId: who, at: Date.now(), forecast };
      return forecast;
    })().finally(() => { if (inFlight && inFlight.gen === mine) inFlight = null; });
    inFlight = { gen: mine, promise };
    return promise;
  }

  const sameSite = (url, site) => { try { const u = new URL(url); return u.protocol === 'https:' && u.host === site ? u.href : undefined; } catch { return undefined; } };

  /** What the Canvas card shows, and nothing else: no ids, no history, no tokens. */
  function viewOf(f, site) {
    if (!f) return null;
    return {
      status: f.status, startDate: f.startDate, endDate: f.endDate, timezone: f.timezone,
      workloadRange: f.workloadRange, planningMinutes: f.planningMinutes, availableMinutes: f.availableMinutes,
      scheduledMinutes: f.scheduledMinutes, unallocatedMinutes: f.unallocatedMinutes, laterRisks: f.laterRisks,
      risks: f.taskRisks.slice(0, 5).map(t => ({
        title: t.title, course: t.courseName, dueAt: t.dueAt, dueDate: t.dueDate, level: t.level, overdue: t.overdue, outside: !!t.outside,
        unallocatedMinutes: t.unallocatedMinutes, unallocatedIfQuickerMinutes: t.unallocatedIfQuickerMinutes, remainingRange: t.remainingRange,
        ...(t.url && sameSite(t.url, site) ? { url: sameSite(t.url, site) } : {}),
      })),
      moreRisks: Math.max(0, f.taskRisks.length - 5),
      courses: f.courseBreakdown.slice(0, 6).map(c => ({ name: c.courseName, lowerMinutes: c.lowerMinutes, upperMinutes: c.upperMinutes, windowMinutes: c.windowMinutes })),
      recommendations: f.recommendations.map(r => ({ kind: r.kind, taskTitle: r.taskTitle || null, weekday: r.weekday ?? null, hours: r.hours || null, previousHours: r.previousHours || null, slot: r.slot || null, date: r.date || null, reducedMinutes: r.reducedMinutes })),
      data: { complete: f.dataStatus.complete, canvas: f.dataStatus.canvas.state, calendar: f.dataStatus.calendar, availability: f.dataStatus.availability,
        undated: f.dataStatus.undated.count, needsReview: f.dataStatus.needsReview, overdue: f.dataStatus.overdue.actionable, overdueAmbiguous: f.dataStatus.overdue.ambiguous, carry: f.dataStatus.pendingChanges.carry, history: f.dataStatus.history, tasks: f.dataStatus.tasks },
    };
  }

  // ── Weekly notice (Sunday evening, local) ────────────────────────────────
  // Rides the existing 15-minute reminder alarm (background.js); no loop of
  // its own. Only while Chrome is running: a closed browser gets no notice.
  const WEEKLY_FROM_HOUR = 18;
  // Dedup (Stage 3.1): one record per account + week + notice type, kept in
  // this browser across sign-out and sign-in. The key is a hash: the record
  // holds no account id, course, task or workload, only when it was checked
  // and whether a notice went out. Another browser keeps its own records, so
  // this doesn't stop a second device from sending its own notice.
  const NOTICE_TYPE = 'workload-weekly', KEEP_NOTICES = 12;
  const noticeKey = (userId, week) => {
    const text = `${userId}|${week}|${NOTICE_TYPE}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return `${NOTICE_TYPE}:${h.toString(16).padStart(8, '0')}`;
  };
  async function weekly(now = new Date()) {
    const { somaSignedIn, settings = {}, weeklyNotices = {} } = await chrome.storage.local.get(['somaSignedIn', 'settings', 'weeklyNotices']);
    if (!somaSignedIn || settings.weekly === false || settings.reminders === false || !ent()) return null;
    if (now.getDay() !== 0 || now.getHours() < WEEKLY_FROM_HOUR) return null;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const week = F.nextMonday(timezone, +now);
    const userBefore = await uid();
    const key = noticeKey(userBefore, week);
    const seen = weeklyNotices[key];
    // Sent this week already, or checked within the hour (partial data is checked again later).
    if (seen && (seen.sent || Date.now() - (seen.at || 0) < 60 * 60 * 1000)) return null;
    const { userId, source } = await sourceOf(now, { startDate: week, days: 7 });
    const f = F.forecastFrom(source, { recommendations: false });
    // Signed out or switched meanwhile: nothing about the old account is shown.
    const { somaSignedIn: still } = await chrome.storage.local.get('somaSignedIn');
    if (!still || still.gen !== somaSignedIn.gen || userId !== userBefore) return null;
    const pressure = f.status === 'over-capacity' || f.status === 'deadline-risk';
    // Only a claim the data supports: stale or partial data sends nothing.
    const send = pressure && f.dataStatus.complete;
    if (send) {
      chrome.notifications.create(`somaweek:${week}`, {
        type: 'basic', iconUrl: 'icons/icon-128.png',
        title: f.status === 'over-capacity' ? 'Your upcoming week may be over capacity' : 'Some work next week may not fit before it’s due',
        message: 'Review your workload in Soma.',
        priority: 0,
      });
    }
    const kept = Object.entries({ ...weeklyNotices, [key]: { at: Date.now(), sent: send } }).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, KEEP_NOTICES);
    await chrome.storage.local.set({ weeklyNotices: Object.fromEntries(kept) });
    // The record before Stage 3.1 (keyed by sign-in generation) isn't needed.
    await chrome.storage.local.remove('weeklyNotice').catch(() => undefined);
    return { sent: send, status: f.status };
  }

  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.somaEstimatesRev || c.somaSignedIn || c.snapshots || c.settings) drop();
    if (c.somaSignedIn) lastCalendar = null;
    // A new account: a notice about the old one's week comes off the screen.
    if (c.somaSignedIn) chrome.notifications.getAll(all => { for (const id of Object.keys(all || {})) if (id.startsWith('somaweek:')) chrome.notifications.clear(id); });
  });
  chrome.notifications.onClicked.addListener(id => {
    if (!id.startsWith('somaweek:')) return;
    chrome.tabs.create({ url: `${SOMA}/insights#workload` });
    chrome.notifications.clear(id);
  });

  self.somaForecastService = { current, view: async site => viewOf(await current(), site), weekly, sourceOf, viewOf, drop };
})();
