// Soma on a Canvas assignment page: a small panel with how long the work
// will take, Add to Soma, and Soma's Focus timer, so the student doesn't have
// to leave Canvas. It reads the assignment from Canvas's own API on this
// site (same as canvas.js) and asks the background worker for everything
// Soma (soma-api.js); it never sees a Soma token.
//
// Signed out of Soma, it still shows a rough estimate, and Connect opens Soma
// to sign up or sign in and connect the extension (?extension=connect).
//
// Everything Canvas or Soma returns is shown as text, never as HTML.

(() => {
  if (location.protocol !== 'https:' || window.top !== window || window.__somaPanel) return;
  const m = /^\/courses\/(\d+)\/assignments\/(\d+)(?:\/?$|\?)/.exec(location.pathname);
  if (!m) return;
  if (!document.querySelector('#application.ic-app, .ic-app, #application')) return;
  window.__somaPanel = true;

  const courseId = Number(m[1]), assignmentId = Number(m[2]);
  const SOMA = 'https://somastudy.app';
  const CONNECT_URL = `${SOMA}/?ref=extension&extension=connect`;

  const send = msg => { try { return chrome.runtime.sendMessage(msg).catch(() => null); } catch { return Promise.resolve(null); } };
  const label = mins => mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}` : `${mins}m`;
  const clock = s => { const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60; return `${h ? `${h}:` : ''}${String(mm).padStart(h ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`; };
  const roughGuess = title => /\b(exam|examen|midterm|final|test)\b/i.test(title) ? 180 : 60;

  async function canvas(path) {
    const res = await fetch(location.origin + path, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    return JSON.parse((await res.text()).replace(/^while\(1\);/, ''));
  }

  // ── The panel ─────────────────────────────────────────────────────────────
  const host = document.createElement('div');
  host.id = 'soma-panel';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .card { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 280px; box-sizing: border-box;
        font: 13px/1.4 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: #1f2328;
        background: #fff; border: 1px solid #d8dbe0; border-radius: 10px; box-shadow: 0 4px 16px rgba(0,0,0,.12); padding: 12px; }
      .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
      .brand { font-weight: 600; font-size: 12px; letter-spacing: .02em; color: #3b47c4; }
      .x { border: 0; background: none; color: #59606b; cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 4px; border-radius: 4px; }
      .x:hover { background: #f1f2f4; }
      .est { font-size: 15px; font-weight: 600; margin: 0; }
      .basis, .note { color: #59606b; margin: 2px 0 0; font-size: 12px; }
      .row { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; align-items: center; }
      button.b, a.b { font: inherit; font-weight: 500; border-radius: 6px; padding: 6px 10px; cursor: pointer; text-decoration: none;
        border: 1px solid #d8dbe0; background: #fff; color: #1f2328; }
      button.b:hover, a.b:hover { background: #f6f7f8; }
      .primary { background: #3b47c4 !important; border-color: #3b47c4 !important; color: #fff !important; }
      .primary:hover { background: #323ca8 !important; }
      button:disabled { opacity: .6; cursor: default; }
      button:focus-visible, a:focus-visible, select:focus-visible { outline: 2px solid #3b47c4; outline-offset: 2px; }
      .timer { font-variant-numeric: tabular-nums; font-weight: 600; font-size: 15px; }
      .done { color: #1a7f37; font-weight: 500; }
      select { font: inherit; padding: 5px; border-radius: 6px; border: 1px solid #d8dbe0; max-width: 100%; }
      .pill { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; font: 600 12px 'DM Sans', system-ui, sans-serif;
        background: #3b47c4; color: #fff; border: 0; border-radius: 999px; padding: 8px 12px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.15); }
      [hidden] { display: none !important; }
    </style>
    <section class="card" aria-label="Soma">
      <div class="head"><span class="brand">Soma</span><button class="x" id="hide" aria-label="Hide Soma panel" title="Hide">×</button></div>
      <p class="est" id="est">Estimating…</p>
      <p class="basis" id="basis"></p>
      <p class="note" id="logged" hidden></p>
      <div class="row" id="pickRow" hidden><label class="note" for="pick">Course</label><select id="pick"></select></div>
      <div class="row" id="actions"></div>
      <div class="row" id="timerRow" hidden><span class="timer" id="clock" aria-label="Focus time"></span><span class="note" id="timerFor"></span></div>
      <div class="row" id="timerActions" hidden></div>
      <p class="note" id="msg" role="status" aria-live="polite"></p>
    </section>
    <button class="pill" id="show" hidden aria-label="Show Soma panel">Soma</button>`;
  const $ = id => root.getElementById(id);
  document.documentElement.appendChild(host);

  $('hide').addEventListener('click', () => { $('show').hidden = false; root.querySelector('.card').hidden = true; });
  $('show').addEventListener('click', () => { $('show').hidden = true; root.querySelector('.card').hidden = false; });

  const button = (text, onClick, primary = false) => {
    const b = document.createElement('button');
    b.className = `b${primary ? ' primary' : ''}`; b.type = 'button'; b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  };
  const link = (text, href, primary = false) => {
    const a = document.createElement('a');
    a.className = `b${primary ? ' primary' : ''}`; a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  };
  const say = text => { $('msg').textContent = text; };

  // ── State ─────────────────────────────────────────────────────────────────
  let assignment = null, course = null, info = null, timer = null, timerAt = 0;

  const subjectId = () => (info && info.subject && info.subject.id) || $('pick').value || '';
  const subjectName = () => (info && info.subject && info.subject.name) || ($('pick').selectedOptions[0] || {}).textContent || '';
  const taskText = () => (info && info.todo && info.todo.text) || (assignment && assignment.name) || '';

  function renderSignedOut() {
    const mins = roughGuess(assignment ? assignment.name : '');
    $('est').textContent = `About ${label(mins)}`;
    $('basis').textContent = 'A rough guess. Connect Soma and it learns from how long your own work takes.';
    $('logged').hidden = true; $('pickRow').hidden = true; $('timerRow').hidden = true; $('timerActions').hidden = true;
    $('actions').replaceChildren(link('Connect Soma', CONNECT_URL, true));
    say('Add this to your plan and time it from here.');
  }

  function renderInfo() {
    $('est').textContent = `About ${label(info.estimate.minutes)}`;
    $('basis').textContent = info.estimate.basis.charAt(0).toUpperCase() + info.estimate.basis.slice(1) + '.';
    $('logged').hidden = !info.logged;
    $('logged').textContent = info.logged ? `${label(info.logged)} focused on it so far.` : '';
    // No Soma course for this Canvas course yet: let the student pick one.
    const needPick = !info.subject && info.subjects.length > 0;
    $('pickRow').hidden = !needPick;
    if (needPick && !$('pick').options.length) {
      for (const s of info.subjects) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; $('pick').appendChild(o); }
    }
    const actions = [];
    if (info.todo) {
      const done = document.createElement('span');
      done.className = 'done'; done.textContent = info.todo.done ? '✓ Done in Soma' : '✓ In your Soma plan';
      actions.push(done, link('Open Soma', `${SOMA}/dashboard`));
    } else {
      actions.push(button('Add to Soma', add, true));
    }
    $('actions').replaceChildren(...actions);
    renderTimer();
  }

  function renderTimer() {
    const mine = timer && timer.task === taskText();
    $('timerRow').hidden = !timer;
    $('timerActions').hidden = false;
    if (!timer) {
      const canStart = !!subjectId();
      $('timerActions').replaceChildren(button('Start focus', () => void timerDo('start'), !!(info && info.todo)));
      if (!canStart) $('timerActions').firstChild.disabled = true;
      if (!canStart) say('Add a course in Soma to time this.');
      return;
    }
    tick();
    $('timerFor').textContent = mine ? (timer.paused ? 'Paused' : 'Focusing') : `On: ${timer.task || timer.subject || 'another task'}`;
    $('timerActions').replaceChildren(
      ...(mine ? [timer.paused ? button('Resume', () => void timerDo('resume'), true) : button('Pause', () => void timerDo('pause'))] : []),
      button('Stop and save', () => void timerDo('stop')),
    );
  }

  function tick() {
    if (!timer) return;
    const s = timer.paused ? timer.elapsed : timer.elapsed + Math.floor((Date.now() - timerAt) / 1000);
    $('clock').textContent = clock(Math.max(0, s));
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  async function add() {
    if (!assignment) return;
    say('Adding…');
    const r = await send({ type: 'soma_add', assignmentId, title: assignment.name, dueAt: assignment.due_at || null, subjectId: subjectId() || null });
    if (!r || !r.ok) return failed(r);
    say(assignment.due_at ? 'Added. Soma plans time for it before it’s due.' : 'Added to your Soma tasks.');
    await load();
  }

  async function timerDo(action) {
    const r = await send({ type: 'soma_timer', action, subjectId: subjectId(), subjectName: subjectName(), task: taskText() });
    if (!r || !r.ok) return failed(r);
    if (action === 'start' && r.timer && r.timer.task !== taskText()) say('Another Focus session is already running.');
    else if (action === 'stop') say('Saved to Soma.');
    else say('');
    setTimer(r.timer);
    if (action === 'stop') await load();
  }

  function failed(r) {
    if (r && r.signedOut) { renderSignedOut(); return; }
    say((r && r.error) || 'Soma didn’t answer. Try again in a minute.');
  }

  function setTimer(t) { timer = t; timerAt = Date.now(); renderTimer(); }

  async function load() {
    const acct = await send({ type: 'soma_account' });
    if (!acct || !acct.ok || !acct.account) return renderSignedOut();
    const r = await send({ type: 'soma_info', assignmentId, courseId, courseName: course ? course.name : '', title: assignment.name });
    if (!r || !r.ok) return failed(r);
    info = r;
    const t = await send({ type: 'soma_timer', action: 'get' });
    timer = t && t.ok ? t.timer : null; timerAt = Date.now();
    renderInfo();
  }

  // Soma's timer can change elsewhere (the app, a phone): check while this tab is in view.
  async function poll() {
    if (document.hidden || !info) return;
    const t = await send({ type: 'soma_timer', action: 'get' });
    if (t && t.ok) setTimer(t.timer);
    else if (t && t.signedOut) renderSignedOut();
  }

  (async () => {
    try {
      [assignment, course] = await Promise.all([canvas(`/api/v1/courses/${courseId}/assignments/${assignmentId}`), canvas(`/api/v1/courses/${courseId}`).catch(() => null)]);
    } catch { host.remove(); return; }
    if (!assignment || !assignment.name) { host.remove(); return; }
    await load();
    setInterval(tick, 1000);
    setInterval(() => void poll(), 5000);
    document.addEventListener('visibilitychange', () => void poll());
    // Signed in from another tab (Connect in Soma): pick it up without a reload.
    try { chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.somaAuth) void load(); }); } catch { /* reloaded */ }
  })();
})();
