// The extension's own Soma sign-in, and the few things it does with it from a
// Canvas page: estimate an assignment, add it to Soma, and run Soma's Focus
// timer. Loaded by background.js; only the background worker ever holds the
// tokens. Content scripts ask it by message and get answers, never tokens.
//
// Signing in: the student presses Connect in a signed-in Soma tab. Soma asks
// its server (api/_extensionSession.ts) for a one-time sign-in code for that
// same account and hands it to bridge.js, which passes it here. The code is
// exchanged with Supabase for a session of the extension's own (it refreshes
// on its own and never shares the Soma tab's tokens). Everything after that
// goes straight to Supabase with that session, so row-level security keeps it
// to the student's own rows, exactly as in the app.

(() => {
  if (self.somaApi) return;
  const { subjectForCourse } = self.somaEstimate;
  // The app's estimator, bundled (src/lib/estimator.ts → estimator.js): one algorithm for both.
  const E = self.somaEstimator;
  const { kindOf } = E;
  const KEY = 'somaAuth';
  const SUPABASE = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;
  const TODO_KINDS = ['homework', 'lab', 'project', 'exam', 'quiz', 'reading', 'discussion', 'other'];

  const authErr = (message, status = 401) => Object.assign(new Error(message), { status });

  // ── Where the session is kept ─────────────────────────────────────────────
  // In the extension's own IndexedDB, which only extension pages and this
  // worker can open; content scripts run in the Canvas page's origin and
  // can't. chrome.storage.local is readable by content scripts, so it holds
  // only a non-secret marker, `somaSignedIn` = { gen }: a random id per
  // sign-in, so the Canvas card can tell signed out or a different account
  // and drop what it showed. (Until 2026-12-05 the whole session sat in
  // storage.local under `somaAuth`; it is moved on first read.)
  const MARK = 'somaSignedIn';
  const vault = (() => {
    const open = () => new Promise((resolve, reject) => {
      const r = indexedDB.open('soma-auth', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const run = async (mode, fn) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction('kv', mode);
        const req = fn(t.objectStore('kv'));
        t.oncomplete = () => { db.close(); resolve(req.result); };
        t.onerror = () => { db.close(); reject(t.error); };
      });
    };
    return { get: k => run('readonly', st => st.get(k)), set: (k, v) => run('readwrite', st => st.put(v, k)), del: k => run('readwrite', st => st.delete(k)) };
  })();
  async function readAuth() {
    const kept = await vault.get(KEY);
    if (kept) return kept;
    const { [KEY]: legacy } = await chrome.storage.local.get(KEY);
    if (!legacy) return null;
    await vault.set(KEY, legacy);
    await chrome.storage.local.remove(KEY);
    await chrome.storage.local.set({ [MARK]: { gen: crypto.randomUUID() } });
    return legacy;
  }
  /** `fresh`: a new sign-in (a new marker); a refresh keeps the marker. */
  async function writeAuth(auth, fresh) {
    await vault.set(KEY, auth);
    if (fresh && self.somaPlanner && self.somaPlanner.reset) self.somaPlanner.reset();
    if (fresh) dropHistory();
    if (fresh) await chrome.storage.local.set({ [MARK]: { gen: crypto.randomUUID() } });
  }
  async function clearAuth() {
    if (self.somaPlanner && self.somaPlanner.reset) self.somaPlanner.reset();
    dropHistory();
    planCache = null;
    await vault.del(KEY);
    await chrome.storage.local.remove([KEY, MARK]);
  }

  async function call(url, init = {}) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) throw Object.assign(new Error((body && (body.msg || body.message || body.error_description)) || `Soma answered ${res.status}`), { status: res.status });
    return body;
  }

  const sessionFrom = (auth, s) => ({
    url: auth.url, anonKey: auth.anonKey,
    accessToken: s.access_token, refreshToken: s.refresh_token,
    expiresAt: s.expires_at ? s.expires_at * 1000 : Date.now() + (s.expires_in || 3600) * 1000,
    user: { id: s.user && s.user.id, email: s.user && s.user.email },
  });

  /** Exchange Soma's one-time code for the extension's own session. */
  async function connect({ tokenHash, supabaseUrl, anonKey }) {
    if (typeof tokenHash !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(tokenHash)) throw authErr('bad code', 400);
    if (typeof supabaseUrl !== 'string' || !SUPABASE.test(supabaseUrl)) throw authErr('bad address', 400);
    if (typeof anonKey !== 'string' || anonKey.length < 10 || anonKey.length > 1000) throw authErr('bad key', 400);
    const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
    let s;
    // Newer Supabase calls a magic-link code "email"; older ones "magiclink".
    try { s = await call(`${supabaseUrl}/auth/v1/verify`, { method: 'POST', headers, body: JSON.stringify({ type: 'email', token_hash: tokenHash }) }); }
    catch { s = await call(`${supabaseUrl}/auth/v1/verify`, { method: 'POST', headers, body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }) }); }
    if (!s || !s.access_token || !s.refresh_token || !s.user || !s.user.id) throw authErr('no session');
    const auth = sessionFrom({ url: supabaseUrl, anonKey }, s);
    await writeAuth(auth, true);
    return { email: auth.user.email || null };
  }

  async function disconnect() {
    const auth = await readAuth();
    await clearAuth();
    if (auth) {
      // Ends this session on Supabase too. Soma's own tab keeps its own.
      await call(`${auth.url}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: auth.anonKey, Authorization: `Bearer ${auth.accessToken}` } }).catch(() => {});
    }
  }

  async function account() {
    const auth = await readAuth();
    return auth ? { email: auth.user.email || null } : null;
  }

  let refreshing = null;
  /** A session good for at least another minute, refreshed if needed. Signed out → throws 401. */
  async function session() {
    const auth = await readAuth();
    if (!auth) throw authErr('signed out');
    if (auth.expiresAt - Date.now() > 60000) return auth;
    refreshing = refreshing || (async () => {
      try {
        const s = await call(`${auth.url}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST', headers: { apikey: auth.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: auth.refreshToken }),
        });
        const next = sessionFrom(auth, s);
        await writeAuth(next, false);
        return next;
      } catch (err) {
        // Refused (signed out elsewhere, password changed): sign the extension out.
        if (err.status === 400 || err.status === 401) { await clearAuth(); throw authErr('signed out'); }
        throw err;
      }
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  /** A request to Supabase's REST API as the student. */
  async function rest(path, { method = 'GET', body, prefer } = {}) {
    const auth = await session();
    const headers = { apikey: auth.anonKey, Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    try {
      return await call(`${auth.url}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (err) {
      if (err.status === 401) { await clearAuth(); throw authErr('signed out'); }
      throw err;
    }
  }
  const uid = async () => (await session()).user.id;
  const enc = encodeURIComponent;

  const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ── Estimates (Stage 1–2, src/lib/estimator.ts) ────────────────────────
  // Data acquisition only: the rows the estimator learns from, read under
  // the student's own session (RLS). Kept a short while per account so a
  // page, its chips and its schedule don't read them twice; dropped on
  // sign-out or a new account (clearAuth → reset), when Focus stops, a task
  // is added or Canvas data syncs, and when the estimator's method changes.
  // Each drop bumps `somaEstimatesRev` (a counter, nothing personal) so
  // chips already on screen ask again.
  const HISTORY_TTL = 2 * 60 * 1000;
  let historyCache = null; // { userId, method, at, mode, sessions, tasks, subjects, dir, obs, estimates }
  const lastEstimate = new Map(); // `${userId}|${assignmentId}` → the estimate the card showed
  function dropHistory() {
    historyCache = null; lastEstimate.clear();
    try { chrome.storage.local.set({ somaEstimatesRev: Date.now() }); } catch { /* no storage (tests) */ }
  }

  /**
   * The Canvas sites this browser synced that the signed-in account has
   * connected in Soma (its canvas_snapshots rows, read under RLS). The
   * extension belongs to the browser, so it can hold another person's Canvas;
   * the app keeps such a site pending and never saves it, and estimates, chips
   * and the forecast must not count it either. A failed read counts no site,
   * as the app does.
   */
  async function accountSnapshots(userId) {
    const [stored, rows] = await Promise.all([
      chrome.storage.local.get('snapshots').catch(() => ({})),
      rest(`canvas_snapshots?select=host,synced_at,payload&user_id=eq.${userId}`).catch(() => null),
    ]);
    // Host → the Canvas student the account connected there ('' when not known: saved before owners existed).
    const valid = (Array.isArray(rows) ? rows : []).filter(r => r && typeof r.host === 'string');
    const ownerOf = r => (r.payload && typeof r.payload.owner === 'string' ? r.payload.owner : typeof r.owner === 'string' ? r.owner : '');
    const owners = new Map(valid.map(r => [r.host, ownerOf(r)]));
    // Same site, and (when the account knows who it connected) the same Canvas student (Stage 4C): the app's canvasExtension.sameCanvasStudent.
    const local = Object.values((stored && stored.snapshots) || {}).filter(s => s && owners.has(s.host) && (!owners.get(s.host) || (typeof s.owner === 'string' && s.owner === owners.get(s.host))));
    // Stage 5B (B1): the account's own copy of a connected site counts too, so a site synced on another
    // device (or by the website) isn't "no Canvas data" here. Per site, the newer copy wins; the server
    // copy is the account's row for that host, so it is already that account's student. Nothing else is read.
    const at = s => Date.parse(s && s.syncedAt) || 0;
    const best = new Map(local.map(s => [s.host, s]));
    for (const r of valid) {
      const p = r.payload;
      if (!p || typeof p !== 'object' || p.host !== r.host || !at(p)) continue;
      const mine = best.get(r.host);
      if (!mine || at(p) > at(mine)) best.set(r.host, p);
    }
    return [...best.values()];
  }

  /**
   * Stage 4E Phase B: put a site's new snapshot on the account from the
   * extension itself, so other devices have it without a Soma tab open.
   * The same rules the app's bridge saves by (canvasExtension.ts receive):
   * - only a site the account already connected (a conditional PATCH: it
   *   can't create a row, so a site is never connected from here);
   * - only the Canvas student the account connected there, when it knows
   *   (sameCanvasStudent; checked again in the same statement);
   * - only newer than the account's copy (synced_at in the statement; the
   *   database guard in stage4e_dismissal_migration.sql enforces it too);
   * - only what normalizeSnapshot accepts (lockAt, submissionTypes,
   *   features and owner kept, as the app keeps them).
   * Can't read the account's sites: nothing is sent (fail closed).
   */
  async function uploadSnapshots(hosts) {
    let id;
    try { id = (await session()).user.id; } catch { return { skipped: 'signed out' }; }
    const S = self.somaScheduler;
    if (!S || !S.normalizeSnapshot) return { skipped: 'unavailable' };
    let rows;
    try { rows = await rest(`canvas_snapshots?select=host,synced_at,owner:payload->>owner&user_id=eq.${id}`); }
    catch { return { skipped: 'unreadable' }; }
    if (!Array.isArray(rows)) return { skipped: 'unreadable' };
    const { snapshots = {} } = await chrome.storage.local.get('snapshots').catch(() => ({}));
    const results = [];
    for (const host of [...new Set(hosts || [])]) {
      const row = rows.find(r => r && r.host === host);
      const snap = snapshots[host] ? S.normalizeSnapshot(snapshots[host]) : null;
      let result;
      if (!row) result = 'not connected';
      else if (!snap || snap.host !== host) result = 'invalid';
      else if (!S.sameCanvasStudent(typeof row.owner === 'string' && row.owner ? row.owner : undefined, snap)) result = 'other student';
      else if (!(Date.parse(snap.syncedAt) > Date.parse(row.synced_at))) result = 'not newer';
      else if ((await uid().catch(() => null)) !== id) return { skipped: 'account', results };
      else {
        const who = snap.owner ? `&or=(payload->>owner.is.null,payload->>owner.eq.${enc(snap.owner)})` : '&payload->>owner=is.null';
        const done = await rest(`canvas_snapshots?select=host&user_id=eq.${id}&host=eq.${enc(host)}&synced_at=lt.${enc(snap.syncedAt)}${who}`, {
          method: 'PATCH', body: { payload: snap, synced_at: snap.syncedAt, updated_at: new Date().toISOString() }, prefer: 'return=representation',
        }).catch(() => null);
        result = done === null ? 'failed' : Array.isArray(done) && done.length ? 'uploaded' : 'refused';
      }
      results.push({ host, result });
    }
    return { results };
  }

  /**
   * Stage 4E: after a sync, with the website closed, the account's Canvas
   * work is brought in line by the website runner's own rules
   * (canvasLifecycle.ts, bundled): handed-in work checks off its task and its
   * sittings ahead come off (taskSchedule closeHandedIn); newly synced work
   * becomes a task (adoptCanvas) only with the account's "Schedule imported
   * assignments" on, under a course the account already has, never for work
   * linked to any task (a deleted one included). Only connected sites, as the
   * same Canvas student (accountSnapshots). New tasks get the website's
   * deterministic id, so the website and the extension can't both make one.
   * Up to MAX_ADOPT_PLANS of them are planned now by the single-task planner;
   * the rest when their card is opened or the website runs.
   */
  const MAX_ADOPT_PLANS = 10;
  async function reconcileCanvas() {
    const S = self.somaScheduler;
    if (!S || !S.toAdopt) return { skipped: 'unavailable' };
    let id;
    try { id = (await session()).user.id; } catch { return { skipped: 'signed out' }; }
    let todos, subjects, settings;
    try {
      [todos, subjects, settings] = await Promise.all([
        rest(`todos?select=*&user_id=eq.${id}&assignment_id=not.is.null&limit=5000`),
        rest(`subjects?select=id,name,canvas_course_id,archived&user_id=eq.${id}`),
        rest(`settings?select=data&user_id=eq.${id}&limit=1`),
      ]);
    } catch { return { skipped: 'unreadable' }; }
    const record = {};
    for (const s of await accountSnapshots(id)) { const n = S.normalizeSnapshot(s); if (n) record[n.host] = n; }
    if (!Object.keys(record).length) return { closed: 0, adopted: 0 };
    const assignments = S.mergeDeepSync([], record, new Date());
    const tasks = todos.map(t => ({ id: String(t.id), text: t.text || '', status: t.status || 'nothing', assignmentId: t.assignment_id ?? undefined, canvasHost: t.canvas_host || undefined, dismissedAt: t.dismissed_at || undefined }));
    let closed = 0, adopted = 0;
    for (const t of S.handedInToClose(tasks, assignments)) {
      if ((await uid().catch(() => null)) !== id) return { skipped: 'account', closed, adopted };
      const hit = await rest(`todos?select=id&id=eq.${enc(t.id)}&user_id=eq.${id}&status=neq.done`, { method: 'PATCH', body: { status: 'done' }, prefer: 'return=representation' }).catch(() => []);
      if (!hit.length) continue;
      t.status = 'done';
      closed++;
      // As clearFutureSittings: sittings still ahead, not checked off.
      await rest(`todo_sessions?todo_id=eq.${enc(t.id)}&user_id=eq.${id}&done_at=is.null&start_time=gt.${enc(new Date().toISOString())}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => null);
    }
    // The account's setting, as the website's runner reads it; no study hours on the account: unknown, so nothing is adopted.
    const prefs = S.availabilityFrom((settings[0] && settings[0].data) || null);
    const auto = !!prefs && (!prefs.schedule || prefs.schedule.autoImported !== false);
    const subs = subjects.map(s => ({ id: s.id, name: s.name, ...(s.canvas_course_id ? { canvasCourseId: s.canvas_course_id } : {}), archived: !!s.archived }));
    const today = localDate();
    const planned = [];
    for (const { a, subject } of S.toAdopt(assignments, tasks, subs, auto, Date.now())) {
      if ((await uid().catch(() => null)) !== id) return { skipped: 'account', closed, adopted };
      const t = S.adoptedTask(a, subject.id, await S.adoptionIdFor(id, a), today);
      const row = { id: t.id, user_id: id, text: t.text, status: 'nothing', subject_id: t.subjectId, assignment_id: t.assignmentId, due_date: t.dueDate, kind: t.kind, date: t.date,
        ...(t.canvasHost ? { canvas_host: t.canvasHost, ...(t.canvasCourseId ? { canvas_course_id: t.canvasCourseId } : {}) } : {}) };
      const made = await write('todos?on_conflict=id', { method: 'POST', body: row, prefer: 'resolution=ignore-duplicates,return=representation' }).catch(() => []);
      if (Array.isArray(made) && made.length) { adopted++; planned.push(t.id); }
    }
    if (adopted || closed) dropHistory();
    if (self.somaPlanner) for (const todoId of planned.slice(0, MAX_ADOPT_PLANS)) await self.somaPlanner.refresh(todoId, null, { force: true }).catch(() => null);
    return { closed, adopted };
  }

  async function historyRows(userId) {
    const c = historyCache;
    if (c && c.userId === userId && c.method === E.METHOD_VERSION && Date.now() - c.at < HISTORY_TTL) return c;
    // select=* : the link columns exist only after the migration.
    const [sessions, todos, subjects, stored, mode] = await Promise.all([
      rest(`timer_sessions?select=*&user_id=eq.${userId}&order=date.desc&limit=3000`),
      rest(`todos?select=*&user_id=eq.${userId}&limit=5000`),
      rest(`subjects?select=id,name,color,canvas_course_id,archived&user_id=eq.${userId}`),
      accountSnapshots(userId),
      estimateMode(userId),
    ]);
    const tasks = todos.map(t => ({ id: t.id, text: t.text || '', status: t.status, subjectId: t.subject_id || null, assignmentId: t.assignment_id || null, canvasHost: t.canvas_host || null, canvasCourseId: t.canvas_course_id || null, estimatedMinutes: t.estimated_minutes || null, ...originalOf(t) }));
    // Canvas groups and content counts by assignment id, from the synced Canvas data: the same directory the app builds.
    const dir = E.canvasDirectory(stored);
    historyCache = { userId, method: E.METHOD_VERSION, at: Date.now(), mode, sessions, tasks, subjects, dir, obs: E.normalizeHistory(sessions, tasks, dir.infoOfTask), estimates: new Map() };
    return historyCache;
  }

  const allowed = () => !self.somaEntitlements || self.somaEntitlements.decide('estimates', { signedIn: true }) === 'ok';

  // ── Plan (Stage 4A): content-aware estimates are Pro ─────────────────────
  // The same answer the app gets (somastudy.app/api/stripe get-subscription),
  // asked under the student's own session, kept 10 minutes per account in
  // memory. Unknown (offline, an error) is the free estimate: never a guess
  // in the student's favour or against them beyond the Stage 1 baseline.
  const PLAN_TTL = 10 * 60 * 1000;
  let planCache = null; // { userId, at, status }
  async function planStatus(userId) {
    if (planCache && planCache.userId === userId && Date.now() - planCache.at < PLAN_TTL) return planCache.status;
    let status = null;
    try {
      const auth = await session();
      const res = await fetch('https://somastudy.app/api/stripe', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.accessToken}` },
        body: JSON.stringify({ action: 'get-subscription' }),
      });
      if (res.ok) { const data = await res.json(); status = data && typeof data.status === 'string' ? data.status : null; }
    } catch { /* unknown: free */ }
    planCache = { userId, at: Date.now(), status };
    return status;
  }
  /** Which Pro steps this account gets: content-aware (4A) and adaptive (4B). entitlements.js decides, never this file. */
  async function estimateMode(userId) {
    if (!self.somaEntitlements) return { contentAware: false, adaptive: false };
    const status = await planStatus(userId).catch(() => null);
    const who = { signedIn: true, status: status || undefined };
    return { contentAware: self.somaEntitlements.decide('contentEstimates', who) === 'ok', adaptive: self.somaEntitlements.decide('adaptiveEstimates', who) === 'ok' };
  }
  const options = cache => ({ contentAware: !!(cache.mode && cache.mode.contentAware), adaptive: !!(cache.mode && cache.mode.adaptive) });
  /** A todos row's first saved prediction, as the estimator's TaskRow.original (calibration, Stage 4B). */
  const originalOf = r => typeof r.original_estimate_planning_minutes === 'number' ? { original: {
    low: typeof r.original_estimate_low_minutes === 'number' ? r.original_estimate_low_minutes : r.original_estimate_planning_minutes,
    high: typeof r.original_estimate_high_minutes === 'number' ? r.original_estimate_high_minutes : r.original_estimate_planning_minutes,
    planning: r.original_estimate_planning_minutes, method: String(r.estimate_method || ''), at: String(r.estimated_at || ''),
  } } : {};
  /** What the student said is left (Stage 4C, remaining_effort_migration.sql), read the same way as the app's storage.remainingFromRow. */
  const remainingOf = r => {
    const m = r.remaining_minutes, b = r.remaining_basis_minutes, at = r.remaining_set_at;
    if (typeof m !== 'number' || typeof b !== 'number' || typeof at !== 'string') return {};
    if (!Number.isFinite(m) || m < 0 || m > 6000 || !Number.isFinite(b) || b < 0 || Number.isNaN(Date.parse(at))) return {};
    return { remaining: { minutes: Math.round(m), basis: Math.round(b), at } };
  };

  /** The shared estimator on this student's history, for a target from E.targetOf. Signed in only. */
  async function estimateFor(target) {
    const userId = await uid();
    if (!allowed()) return null;
    const cache = await historyRows(userId);
    return E.estimateAssignment(target, cache.obs, undefined, options(cache));
  }

  /** A Soma task's target: its Canvas group from its assignment id (same as the card's when the ids agree). */
  async function estimateForTodo(todo, subject) {
    const userId = await uid();
    const { dir } = await historyRows(userId);
    const info = dir.infoOf(todo.canvas_host, todo.assignment_id) || {};
    const g = info.group;
    return estimateFor({
      taskId: todo.id || null, title: todo.text, subjectId: subject ? subject.id : todo.subject_id || null, subjectName: subject ? subject.name : '',
      ...(g ? { group: g.name, groupKey: g.key } : {}),
      ...(info.features ? { features: info.features } : {}), ...(info.submissionTypes ? { submissionTypes: info.submissionTypes } : {}),
    });
  }

  /** The card's view of an estimate: range and explanation as text, planning length for the scheduler. */
  const estimateView = e => ({
    lower: e.lowerMinutes, upper: e.upperMinutes, minutes: e.planningMinutes,
    range: E.formatRange(e), explanation: e.explanation, source: e.source,
    sampleSize: e.sampleSize, confidence: e.confidence,
  });

  // ── Canonical assignment metadata from a Canvas page (never trusted for identity of the site) ──
  const posInt = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 1e15 ? n : null; };
  const str = (v, max) => typeof v === 'string' ? v.slice(0, max) : undefined;
  const isoish = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null;
  /** A page's assignment record (canvas-meta.js), checked; the site is the sender's tab, never the message. */
  function cleanMeta(raw, site) {
    if (!raw || typeof raw !== 'object') return null;
    const courseId = posInt(raw.courseId), assignmentId = posInt(raw.assignmentId), title = str(raw.title, 300);
    if (!courseId || !assignmentId || !title) return null;
    const groupId = posInt(raw.groupId);
    return {
      host: site || '', courseId, assignmentId, title,
      ...(str(raw.courseName, 200) ? { courseName: str(raw.courseName, 200) } : {}),
      ...(groupId ? { groupId, groupName: str(raw.groupName, 200) || '' } : {}),
      dueAt: isoish(raw.dueAt),
    };
  }

  /** A Soma task for this Canvas assignment: same site, else the assignment id on no other site. */
  /**
   * The task row for a Canvas assignment on this site (Stage 4E H2): ids
   * repeat across Canvas sites, so a task saved for another site isn't it.
   * A legacy row with no site still counts when it's the only candidate.
   */
  function linkedRow(rows, site) {
    const host = site ? String(site).toLowerCase() : null;
    const same = (rows || []).filter(r => !host || !r.canvas_host || String(r.canvas_host).toLowerCase() === host);
    const exact = same.filter(r => host && r.canvas_host && String(r.canvas_host).toLowerCase() === host);
    return exact[0] || (same.length === 1 ? same[0] : null);
  }
  function todoFor(tasks, site, assignmentId) {
    const same = tasks.filter(t => t.assignmentId === assignmentId && (!site || !t.canvasHost || t.canvasHost === site));
    const exact = same.filter(t => t.canvasHost === site);
    return exact.length === 1 ? exact[0] : same.length === 1 ? same[0] : null;
  }

  const MAX_BATCH = 300;
  /**
   * Canvas-wide estimates (Stage 2): one history read for the whole batch,
   * one normalization, each assignment once. Results keyed "course:assignment"
   * (the site is the sender's). An assignment that can't be estimated gets
   * { kind: 'error' } and the rest still come back. Writes nothing: showing
   * an estimate doesn't add the assignment to Soma.
   */
  async function estimateBatch(items, site) {
    const userId = await uid();
    if (!allowed()) return { results: {} };
    const cache = await historyRows(userId);
    const results = {};
    const seen = new Set();
    for (const raw of (Array.isArray(items) ? items : []).slice(0, MAX_BATCH)) {
      const meta = cleanMeta(raw, site);
      if (!meta) continue;
      const key = `${meta.courseId}:${meta.assignmentId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const todo = todoFor(cache.tasks, site, meta.assignmentId);
        const info = cache.dir.infoOf(site, meta.assignmentId) || {};
        // Everything an answer depends on: method, account (the cache is per account), plan, content revision, override.
        const memo = `${E.METHOD_VERSION}|${cache.mode && cache.mode.contentAware ? 'c' : '-'}${cache.mode && cache.mode.adaptive ? 'a' : '-'}|${site}|${key}|${meta.title}|${meta.groupId || ''}|${meta.courseName || ''}|${info.features ? info.features.rev : '-'}|${todo ? `${todo.id}:${todo.estimatedMinutes || ''}` : '-'}`;
        if (cache.estimates.has(memo)) { results[key] = cache.estimates.get(memo); continue; }
        let out;
        if (todo && todo.status === 'done') out = { kind: 'done' };
        else if (todo && todo.estimatedMinutes) out = { kind: 'set', minutes: todo.estimatedMinutes, lower: todo.estimatedMinutes, upper: todo.estimatedMinutes, range: E.minutesLabel(todo.estimatedMinutes), explanation: 'The length you set in Soma' };
        else {
          const subject = (todo && cache.subjects.find(x => x.id === todo.subjectId)) || subjectForCourse(cache.subjects, meta.courseId, meta.courseName) || null;
          const e = E.estimateAssignment(E.targetOf({ ...meta, ...withInfo(info, todo) }, subject), cache.obs, undefined, options(cache));
          out = { kind: 'estimate', ...estimateView(e) };
          delete out.minutes; // chips show the range; the planning length is the scheduler's
        }
        cache.estimates.set(memo, out);
        results[key] = out;
      } catch { results[key] = { kind: 'error' }; }
    }
    return { results, method: E.METHOD_VERSION };
  }

  /** Content counts and hand-in types (synced snapshot), for E.targetOf. */
  const withInfo = (info, todo) => ({
    ...(info && info.features ? { features: info.features } : {}),
    ...(info && info.submissionTypes ? { submissionTypes: info.submissionTypes } : {}),
    ...(todo ? { todoId: todo.id } : {}),
  });

  /** A Canvas site the extension runs on: *.instructure.com, or a school's own domain the student allowed. */
  async function canvasSite(sender) {
    const site = siteOf(sender);
    if (!site || !sender || !sender.tab) return null;
    if (/\.instructure\.com$/.test(site)) return site;
    try { if (chrome.permissions && await chrome.permissions.contains({ origins: [`https://${site}/*`] })) return site; } catch { /* no API */ }
    return null;
  }

  /** What a Canvas assignment page needs: its Soma course, task (if added), and an estimate. */
  async function assignmentInfo({ assignmentId, courseId, courseName, title, meta: rawMeta, dueAt }, site = null) {
    const id = await uid();
    const [subjects, linked] = await Promise.all([
      rest(`subjects?select=id,name,color,canvas_course_id,archived&user_id=eq.${id}`),
      rest(`todos?select=*&user_id=eq.${id}&assignment_id=eq.${enc(assignmentId)}&limit=20`),
    ]);
    // A task the student deleted (Stage 4E D4, dismissed_at) isn't added: the card offers Add again.
    const todo = linkedRow(linked.filter(r => !r.dismissed_at), site);
    const subject = (todo && subjects.find(s => s.id === todo.subject_id)) || subjectForCourse(subjects, courseId, courseName) || null;
    const task = (todo && todo.text) || title;
    // The same canonical record the chips send (canvas-meta.js), on this tab's site.
    const meta = cleanMeta({ courseId, assignmentId, title, courseName, ...(rawMeta || {}) }, site || (todo && todo.canvas_host) || '') || { host: '', courseId: 0, assignmentId: 0, title };
    const cache = allowed() ? await historyRows(id) : null;
    const info = cache && meta.assignmentId ? cache.dir.infoOf(meta.host || null, meta.assignmentId) || {} : {};
    const engine = cache ? E.estimateAssignment(E.targetOf({ ...meta, title: task, ...withInfo(info, todo) }, subject), cache.obs, undefined, options(cache)) : null;
    if (!engine) throw authErr('signed out');
    lastEstimate.set(`${id}|${assignmentId}`, engine);
    // A length the student set wins over any estimate, and is shown as theirs.
    const est = todo && todo.estimated_minutes
      ? { minutes: todo.estimated_minutes, range: E.minutesLabel(todo.estimated_minutes), explanation: 'The length you set in Soma', source: 'set', sampleSize: 0 }
      : estimateView(engine);
    // Viewing writes nothing (Stage 4A): a first estimate is kept only when
    // the task is added (addTask), never because its card was shown.
    const { sessions: hist } = await historyRows(id);
    const mine = hist.filter(h => (todo && h.todo_id === todo.id) || (subject && h.subject_id === subject.id && h.task_text === task));
    const logged = Math.round(mine.reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0) / 60);
    // Its schedule (extension/schedule.js, the app's rules): an added task's
    // missed sittings move before it's due; one not added yet is a preview.
    const planner = self.somaPlanner;
    let schedule = null;
    if (planner && todo && todo.status !== 'done') schedule = await planner.refresh(todo.id, subject, { guess: est.minutes }).catch(() => null);
    else if (planner && !todo && typeof dueAt === 'string' && dueAt) schedule = await planner.preview({ title, dueAt, subject, minutes: est.minutes }).catch(() => null);
    // Without one (the calendar couldn't be read), the next sitting already planned.
    const next = todo && !(schedule && schedule.planned) ? (await rest(`todo_sessions?select=start_time&user_id=eq.${id}&todo_id=eq.${enc(todo.id)}&done_at=is.null&end_time=gt.${enc(new Date().toISOString())}&order=start_time.asc&limit=1`).catch(() => []))[0] : null;
    return {
      subject: subject ? { id: subject.id, name: subject.name } : null,
      subjects: subjects.filter(s => !s.archived).map(s => ({ id: s.id, name: s.name })),
      todo: todo ? { id: todo.id, text: todo.text, done: todo.status === 'done' } : null,
      estimate: est, logged,
      nextAt: todo && schedule && schedule.planned ? schedule.nextAt : next && next.start_time ? next.start_time : null,
      schedule: schedule ? { planned: !!schedule.planned, reason: schedule.reason || null, short: schedule.short || 0, nextAt: schedule.nextAt || null, sittings: schedule.sittings || [], days: schedule.days || null, calendar: schedule.calendar || null, finishBy: schedule.finishBy || null, moved: schedule.moved || 0 } : null,
    };
  }

  /** The first estimate for a task, written once (never over one already kept). */
  const originalColumns = e => ({
    original_estimate_low_minutes: e.lowerMinutes, original_estimate_high_minutes: e.upperMinutes,
    original_estimate_planning_minutes: e.planningMinutes, estimate_method: E.methodOf(e),
    estimated_at: new Date().toISOString(),
  });

  /** Add the assignment as a Soma task that Soma schedules before it's due. */
  // ── Stable links (estimation_foundations_migration.sql) ──────────────────
  // A focus session records its Soma task and Canvas assignment (site +
  // course + id: Canvas ids repeat across schools' sites), by the same rules
  // as the app (src/lib/estimationRecords.ts). Before the migration runs the
  // columns aren't there: write without them, once noticed, for this run.
  const LINK_COLS = ['todo_id', 'canvas_host', 'canvas_course_id', 'canvas_assignment_id', 'original_estimate_low_minutes', 'original_estimate_high_minutes', 'original_estimate_planning_minutes', 'estimate_method', 'estimated_at'];
  let linkColumns = true;
  const missingColumn = err => /column|schema cache/i.test(err && err.message || '') && /todo_id|canvas_host|canvas_course_id|canvas_assignment_id|original_estimate|estimate_method|estimated_at/.test(err && err.message || '');
  const strip = body => Object.fromEntries(Object.entries(body).filter(([k]) => !LINK_COLS.includes(k)));
  async function write(path, init) {
    const body = linkColumns ? init.body : strip(init.body);
    try { return await rest(path, { ...init, body }); }
    catch (err) {
      if (!linkColumns || !missingColumn(err)) throw err;
      linkColumns = false;
      return rest(path, { ...init, body: strip(init.body) });
    }
  }
  /** The page's Canvas site, from the browser's own record of the sender (not anything the page says). */
  function siteOf(sender) {
    try {
      const host = new URL((sender && sender.tab && sender.tab.url) || (sender && sender.url) || '').host;
      return /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(host) ? host.toLowerCase() : null;
    } catch { return null; }
  }
  /** The task a session was for (the one with this course and title, unless the timer knew it) and its Canvas assignment. */
  async function sessionLink(userId, row) {
    let todo = null;
    if (row.todo_id) todo = (await rest(`todos?select=*&user_id=eq.${userId}&id=eq.${enc(row.todo_id)}&limit=1`).catch(() => []))[0] || { id: row.todo_id };
    else if (row.task_text) {
      const same = await rest(`todos?select=*&user_id=eq.${userId}&subject_id=eq.${enc(row.subject_id)}&text=eq.${enc(row.task_text)}&limit=2`).catch(() => []);
      if (same.length === 1) todo = same[0];
    }
    if (!todo) return {};
    return {
      todo_id: todo.id,
      ...(todo.assignment_id && todo.canvas_host ? { canvas_host: todo.canvas_host, canvas_assignment_id: todo.assignment_id, ...(todo.canvas_course_id ? { canvas_course_id: todo.canvas_course_id } : {}) } : {}),
    };
  }

  /** The account's synced settings (study hours, scheduling choices), or null. */
  async function settingsData() {
    const id = await uid();
    const rows = await rest(`settings?select=data&user_id=eq.${id}&limit=1`);
    return (Array.isArray(rows) && rows[0] && rows[0].data) || null;
  }

  async function addTask({ assignmentId, courseId, title, dueAt, subjectId, minutes, plan = true, autoSchedule }, site = null) {
    const id = await uid();
    // Already in Soma for this site (or a legacy task with no site, never copied twice); another school's assignment with this id isn't it.
    const rows = await rest(`todos?select=*&user_id=eq.${id}&assignment_id=eq.${enc(assignmentId)}&limit=20`);
    const host = site ? String(site).toLowerCase() : null;
    const candidates = rows.filter(r => !host || !r.canvas_host || String(r.canvas_host).toLowerCase() === host);
    const open = candidates.filter(r => !r.dismissed_at);
    if (open.length) return { id: (linkedRow(open, site) || open[0]).id, already: true };
    // Deleted earlier (Stage 4E D4): adding it again brings that task back, with its Focus time and estimate, rather than a copy.
    if (candidates.length) {
      const back = linkedRow(candidates, site) || candidates[0];
      const restored = await write(`todos?id=eq.${enc(back.id)}&user_id=eq.${id}&dismissed_at=not.is.null`, { method: 'PATCH', body: { dismissed_at: null }, prefer: 'return=representation' });
      if (!Array.isArray(restored) || !restored.length) return { id: back.id, already: true };
      dropHistory();
      const placed = plan && (back.due_date || dueAt) && self.somaPlanner ? await self.somaPlanner.refresh(back.id, null, { force: true, guess: Number(minutes) || undefined }).catch(() => null) : null;
      return { id: back.id, already: false, restored: true, nextAt: placed && placed.planned ? placed.nextAt : null, short: placed ? placed.short || 0 : 0 };
    }
    const kind = kindOf(title);
    // Stage 5B: the id adoption would give it (canvasLifecycle.adoptionIdFor), so Add, Focus and the
    // sync adopting it, on any device and at once, make one task.
    const S = self.somaScheduler;
    const rowId = S && S.adoptionIdFor && Number(assignmentId) > 0 ? await S.adoptionIdFor(id, { id: Number(assignmentId), host: host || undefined }) : crypto.randomUUID();
    const row = {
      id: rowId, user_id: id, text: title, status: 'nothing',
      subject_id: subjectId || null, assignment_id: assignmentId,
      due_date: dueAt || null, kind: TODO_KINDS.includes(kind) ? kind : 'homework',
      date: localDate(), auto_schedule: autoSchedule === undefined ? !!dueAt : !!dueAt && !!autoSchedule,
      // Which Canvas site and course (ids repeat across sites).
      ...(site ? { canvas_host: site, ...(Number(courseId) > 0 ? { canvas_course_id: Number(courseId) } : {}) } : {}),
      // The estimate the card showed, kept as the task's first prediction.
      ...(lastEstimate.get(`${id}|${assignmentId}`) ? originalColumns(lastEstimate.get(`${id}|${assignmentId}`)) : {}),
    };
    await write('todos?on_conflict=id', { method: 'POST', body: row, prefer: 'resolution=ignore-duplicates,return=minimal' });
    dropHistory();
    // Its sittings now, by the app's rules, so it's on the plan without opening Soma.
    const placed = plan && dueAt && self.somaPlanner ? await self.somaPlanner.refresh(row.id, null, { force: true, guess: Number(minutes) || undefined }).catch(() => null) : null;
    return { id: row.id, already: false, nextAt: placed && placed.planned ? placed.nextAt : null, short: placed ? placed.short || 0 : 0 };
  }

  const COLORS = ['#ef5350', '#42a5f5', '#66bb6a', '#ab47bc', '#ffa726', '#26c6da', '#ec407a', '#8d6e63'];
  /**
   * A Soma course named after the Canvas one, for a Canvas course Soma doesn't
   * have (as subjectColors.nextUnusedColor picks its colour). Not linked by
   * Canvas course id: ids repeat across schools' Canvas sites; the name finds it again.
   */
  async function addCourse({ name }) {
    const id = await uid();
    const clean = String(name || '').trim().slice(0, 100);
    if (!clean) throw Object.assign(new Error('no name'), { status: 400 });
    const subjects = await rest(`subjects?select=id,name,color&user_id=eq.${id}`);
    const same = subjects.find(s => s.name.trim().toLowerCase() === clean.toLowerCase());
    if (same) return { id: same.id, name: same.name };
    const taken = new Set(subjects.map(s => s.color));
    const row = { id: crypto.randomUUID(), user_id: id, name: clean, color: COLORS.find(c => !taken.has(c)) || COLORS[subjects.length % COLORS.length], archived: false, total_time_today: 0 };
    await rest('subjects', { method: 'POST', body: row, prefer: 'return=minimal' });
    return { id: row.id, name: row.name };
  }

  // ── Focus timer ───────────────────────────────────────────────────────────
  // The same shared row Soma's own timer uses (active_timer, one per student).
  // Soma's open tabs check it every few seconds, so a start, pause or stop
  // here shows there, and the other way round. Stopping saves the sitting to
  // timer_sessions under the id Soma would give it, so a stop in both places
  // can't save it twice.

  const TIMER_COLS = 'subject_id,subject_name,task_text,session_start_time,start_time,accumulated_seconds,is_paused';

  async function timerRow() {
    const id = await uid();
    // All columns: todo_id only exists after the migration.
    const rows = await rest(`active_timer?select=*&user_id=eq.${id}&limit=1`);
    if (!rows[0]) return null;
    const keep = [...TIMER_COLS.split(','), 'todo_id', 'updated_at'];
    return Object.fromEntries(Object.entries(rows[0]).filter(([k]) => keep.includes(k)));
  }
  const elapsedOf = (row, now = Date.now()) => row.is_paused ? row.accumulated_seconds
    : row.accumulated_seconds + Math.max(0, Math.floor((now - Date.parse(row.start_time)) / 1000));
  const timerView = row => row ? { subjectId: row.subject_id, subject: row.subject_name, task: row.task_text || '', todoId: row.todo_id || null, paused: row.is_paused, elapsed: elapsedOf(row), sessionStart: row.session_start_time } : null;

  /**
   * Changes the running timer only if nobody else did since it was read
   * (2026-12-05): the app, a phone and this extension all write the same row,
   * and a plain overwrite let the last writer silently undo the others. On a
   * clash it writes nothing and returns null; the caller shows what's there now.
   */
  async function swapTimer(row, next) {
    const id = await uid();
    const body = { ...next, updated_at: new Date().toISOString() };
    if (!row.updated_at) {
      await write('active_timer?on_conflict=user_id', { method: 'POST', body: { user_id: id, ...body }, prefer: 'resolution=merge-duplicates,return=minimal' });
      return body;
    }
    const changed = await write(`active_timer?user_id=eq.${id}&updated_at=eq.${enc(row.updated_at)}`, { method: 'PATCH', body, prefer: 'return=representation' });
    return Array.isArray(changed) && changed.length ? body : null;
  }

  /** todo id → its Canvas link parts (kept per worker; a task's site, course and assignment don't change). */
  const linkParts = new Map();
  async function assignmentLink(todoId, site) {
    const id = await uid();
    const key = `${id}|${todoId}`;
    if (!linkParts.has(key)) {
      const rows = await rest(`todos?select=assignment_id,canvas_host,canvas_course_id&id=eq.${enc(todoId)}&user_id=eq.${id}&limit=1`);
      const r = Array.isArray(rows) && rows[0];
      linkParts.set(key, r ? { host: String(r.canvas_host || '').toLowerCase(), course: Number(r.canvas_course_id), assignment: Number(r.assignment_id) } : null);
    }
    const p = linkParts.get(key);
    if (!p || p.host !== String(site).toLowerCase() || !(p.course > 0) || !(p.assignment > 0) || !Number.isInteger(p.course) || !Number.isInteger(p.assignment)) return null;
    return `https://${p.host}/courses/${p.course}/assignments/${p.assignment}`;
  }

  async function timer(action, args = {}) {
    const row = await timerRow();
    const now = new Date();
    if (action === 'get') {
      const view = timerView(row);
      // The floating Focus timer (Stage 5B D1) links its title to the assignment, only on the same Canvas site
      // as the asking tab and only from the task's own recorded site, course and assignment ids.
      if (view && args.link && row.todo_id && args.site) view.link = await assignmentLink(row.todo_id, args.site).catch(() => null);
      return view;
    }
    if (action === 'start') {
      if (row) return timerView(row);
      if (typeof args.subjectId !== 'string' || !args.subjectId) throw authErr('pick a course', 400);
      // Stage 5B: Focus on a Canvas assignment records that assignment as a Soma task (owner, 2026-12-07):
      // the same Add (one task per site and assignment, a deleted one brought back, never a copy), so the
      // session, its course and later visits all hang on the task. Only this assignment: the site isn't
      // connected and nothing else is imported. It isn't placed now (the student is working on it), and
      // Soma plans it later only if the account schedules imported work.
      let todoId = typeof args.todoId === 'string' && /^[0-9a-f-]{36}$/i.test(args.todoId) ? args.todoId : null;
      if (!todoId && Number(args.assignmentId) > 0) {
        const prefs = self.somaScheduler && self.somaScheduler.availabilityFrom ? self.somaScheduler.availabilityFrom(await settingsData().catch(() => null)) : null;
        const added = await addTask({ assignmentId: Number(args.assignmentId), courseId: args.courseId, title: String(args.task || '').slice(0, 500), dueAt: typeof args.dueAt === 'string' ? args.dueAt : null, subjectId: args.subjectId, minutes: args.minutes, plan: false, autoSchedule: !!prefs && (!prefs.schedule || prefs.schedule.autoImported !== false) }, args.site || null);
        todoId = added && added.id ? added.id : null;
      }
      const next = {
        subject_id: args.subjectId, subject_name: String(args.subjectName || '').slice(0, 200) || null,
        task_text: String(args.task || '').slice(0, 500) || null,
        session_start_time: now.toISOString(), start_time: now.toISOString(), accumulated_seconds: 0, is_paused: false,
        ...(todoId ? { todo_id: todoId } : {}),
      };
      // Only if none is running by now (one started elsewhere meanwhile wins, and is shown).
      const id = await uid();
      await write('active_timer?on_conflict=user_id', { method: 'POST', body: { user_id: id, ...next, updated_at: now.toISOString() }, prefer: 'resolution=ignore-duplicates,return=minimal' });
      return timerView(await timerRow());
    }
    if (!row) return null;
    if (action === 'pause' && !row.is_paused) {
      const next = { ...row, accumulated_seconds: elapsedOf(row), is_paused: true, start_time: now.toISOString() };
      return timerView((await swapTimer(row, next)) || (await timerRow()));
    }
    if (action === 'resume' && row.is_paused) {
      const next = { ...row, is_paused: false, start_time: now.toISOString() };
      return timerView((await swapTimer(row, next)) || (await timerRow()));
    }
    if (action === 'stop') {
      const id = await uid();
      const seconds = elapsedOf(row);
      const start = new Date(row.session_start_time);
      // As TimerContext's finishSession: hold the row paused, save the sitting, then clear the row.
      // Changed elsewhere since it was read (stopped, or another session): leave it, show it.
      if (!(await swapTimer(row, { ...row, accumulated_seconds: seconds, is_paused: true, start_time: now.toISOString() }))) return timerView(await timerRow());
      let link = {};
      if (seconds > 0) {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${row.subject_id}:${start.toISOString()}`)));
        const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
        link = linkColumns ? await sessionLink(id, row) : {};
        await write('timer_sessions?on_conflict=id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`,
            user_id: id, subject_id: row.subject_id, subject_name: row.subject_name, task_text: row.task_text || null,
            start_time: start.toISOString(), end_time: now.toISOString(), duration_seconds: Math.min(seconds, 86400),
            date: localDate(start),
            ...link,
          },
        });
      }
      await rest(`active_timer?user_id=eq.${id}`, { method: 'DELETE', prefer: 'return=minimal' });
      dropHistory();
      // Pro (continuousReplanning), as the app's Focus end (replanNow): the task's plan is brought up to date now,
      // by the single-task planner. Free keeps its existing triggers (the card, Add, the app).
      const todoId = row.todo_id || link.todo_id || null;
      if (todoId && self.somaPlanner && self.somaEntitlements) {
        const status = await planStatus(id).catch(() => null);
        if (self.somaEntitlements.decide('continuousReplanning', { signedIn: true, status: status || undefined }) === 'ok') await self.somaPlanner.refresh(todoId, null, { force: true }).catch(() => null);
      }
      return null;
    }
    return timerView(row);
  }

  /** One entry point for messages from content scripts and the popup. */
  async function handle(msg, sender) {
    try {
      if (msg.type === 'soma_account') return { ok: true, account: await account() };
      if (msg.type === 'soma_info') return { ok: true, ...(await assignmentInfo(msg, siteOf(sender))) };
      if (msg.type === 'soma_estimates') {
        // Canvas-wide chips: only from a Canvas tab's content script.
        const site = await canvasSite(sender);
        if (!site) return { ok: false, error: 'not from Canvas' };
        if (!Array.isArray(msg.items)) return { ok: false, error: 'bad request' };
        return { ok: true, ...(await estimateBatch(msg.items, site)) };
      }
      if (msg.type === 'soma_forecast') {
        // The Canvas dashboard's workload card: only from a Canvas tab; nothing in the message is used.
        const site = await canvasSite(sender);
        if (!site || !self.somaForecastService) return { ok: false, error: 'not from Canvas' };
        if (Object.keys(msg).some(k => k !== 'type')) return { ok: false, error: 'bad request' };
        return { ok: true, forecast: await self.somaForecastService.view(site) };
      }
      if (msg.type === 'soma_add') return { ok: true, ...(await addTask(msg, siteOf(sender))) };
      if (msg.type === 'soma_timer') return { ok: true, timer: await timer(msg.action, { ...msg, site: siteOf(sender) }) };
      if (msg.type === 'soma_sessions' && self.somaPlanner) {
        // Placed by hand in Pick a time: adds the assignment first if it isn't in Soma yet.
        const task = await addTask({ ...msg, plan: false }, siteOf(sender));
        const r = await self.somaPlanner.saveSessions({ todoId: task.id, sessions: msg.sessions, split: !!msg.split });
        return { ok: true, id: task.id, saved: r.saved, nextAt: r.after && r.after.planned ? r.after.nextAt : null };
      }
      if (msg.type === 'soma_course') return { ok: true, ...(await addCourse(msg)) };
      if (msg.type === 'soma_disconnect') { await disconnect(); return { ok: true }; }
      if (msg.type === 'soma_pick' && self.somaPlanner) {
        // Picking a time adds the assignment first if it isn't in Soma yet (planned around the pick, not before it).
        const task = await addTask({ ...msg, plan: false }, siteOf(sender));
        const r = await self.somaPlanner.pick({ todoId: task.id, start: msg.start, minutes: msg.minutes, subject: null, guess: Number(msg.guess) || undefined });
        return { ok: true, id: task.id, nextAt: r.after && r.after.planned ? r.after.nextAt : null };
      }
      return { ok: false, error: 'unknown' };
    } catch (err) {
      return { ok: false, signedOut: err.status === 401, error: err.status === 401 ? 'signed out' : err.say ? err.message : 'Soma didn’t answer. Try again in a minute.' };
    }
  }

  self.somaApi = { connect, disconnect, account, handle, elapsedOf, uploadSnapshots, reconcileCanvas, internals: { rest, uid, session, estimateMode, accountSnapshots, originalOf, remainingOf, estimateFor, estimateForTodo, estimateBatch, cleanMeta, subjectForCourse, readAuth, writeAuth, dropHistory, historyCache: () => historyCache } };
})();
