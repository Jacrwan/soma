// Soma on a Canvas assignment page: a card in the page, under the
// assignment's title and due date, with how long the work will take, the next
// sitting Soma planned for it, Soma's Focus timer, and Add to Soma schedule,
// so the student doesn't have to leave Canvas. It reads the assignment from
// Canvas's own API on this site (same as canvas.js) and asks the background
// worker for everything Soma (soma-api.js); it never sees a Soma token.
//
// From Canvas alone (extension/facts.js) it also shows what the assignment is
// worth and the score that keeps the current letter, hides itself on work with
// nothing to prepare (participation, attendance), and once the work is handed
// in shows the time it took and the score instead of an estimate.
//
// Signed out of Soma, it still shows a rough estimate, and Connect opens Soma
// to sign up or sign in and connect the extension (?extension=connect).
//
// Everything Canvas or Soma returns is shown as text, never as HTML.

(() => {
  if (location.protocol !== 'https:' || window.top !== window || window.__somaPanel) return;
  const m = /^\/courses\/(\d+)\/assignments\/(\d+)\/?$/.exec(location.pathname);
  if (!m) return;
  if (!document.querySelector('#application.ic-app, .ic-app, #application')) return;
  window.__somaPanel = true;

  const courseId = Number(m[1]), assignmentId = Number(m[2]);
  const SOMA = 'https://somastudy.app';
  const CONNECT_URL = `${SOMA}/?ref=extension&extension=connect`;

  const send = msg => { try { return chrome.runtime.sendMessage(msg).catch(() => null); } catch { return Promise.resolve(null); } };
  const label = mins => mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}` : `${mins} min`;
  const clock = s => { const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60; return `${h ? `${h}:` : ''}${String(mm).padStart(h ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`; };
  const roughGuess = title => { const e = self.somaEstimate; return e ? e.estimate({ title, subject: '', subjectId: null }, []).minutes : 60; };
  const facts = self.somaFacts;
  const an = letter => /^[AEF]/.test(letter) ? `an ${letter}` : `a ${letter}`;
  const pct = share => share < 0.01 ? 'under 1%' : share < 0.095 ? `${Math.round(share * 1000) / 10}%` : `${Math.round(share * 100)}%`;
  const asset = p => { try { return chrome.runtime.getURL(p); } catch { return ''; } };

  /** "Today, 4 PM", "Tomorrow, 9:30 AM", "Wed, 2 PM". */
  function whenLabel(iso) {
    const d = new Date(iso), now = new Date();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((day - today) / 86400000);
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined });
    const name = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff > 1 && diff < 7 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `${name}, ${time}`;
  }

  async function canvas(path) {
    const res = await fetch(location.origin + path, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    return JSON.parse((await res.text()).replace(/^while\(1\);/, ''));
  }

  // Soma's font, from the extension (Canvas doesn't load it). Fonts added to
  // the document are usable inside the panel's shadow root.
  try {
    const url = asset('fonts/dm-sans.woff2');
    if (url) {
      const face = new FontFace('Soma DM Sans', `url(${url}) format('woff2')`, { weight: '400 700' });
      document.fonts.add(face);
      face.load().catch(() => {});
    }
  } catch { /* system font instead */ }

  // ── The card ──────────────────────────────────────────────────────────────
  // Fixed icons only; never built from page or Soma data.
  const ICON = {
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z" fill="currentColor"/></svg>',
    cal: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  };

  const host = document.createElement('div');
  host.id = 'soma-panel';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; display: block; margin: 16px 0 20px; }
      :host(.floating) { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 340px; margin: 0; }
      .card {
        --bg: oklch(99% .003 265); --bg2: oklch(97.5% .004 265); --bg3: oklch(93% .005 265); --border: oklch(91% .006 265);
        --t1: oklch(22% .008 265); --t2: oklch(43% .008 265); --t3: oklch(50% .006 265);
        --accent: oklch(55% .22 266); --accent-hover: oklch(50% .22 266); --on-accent: #fff; --success: oklch(50% .16 145);
        font: 14px/1.45 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--t1);
        background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; box-sizing: border-box;
        max-width: 720px;
      }
      :host(.floating) .card { box-shadow: 0 8px 28px oklch(15% .01 265 / .16); }
      .card.dark {
        --bg: oklch(27% .008 265); --bg2: oklch(23% .008 265); --bg3: oklch(33% .01 265); --border: oklch(38% .011 265);
        --t1: oklch(95% .004 265); --t2: oklch(78% .008 265); --t3: oklch(68% .008 265);
        --accent: oklch(68% .16 266); --accent-hover: oklch(73% .16 266); --on-accent: oklch(18% .01 265); --success: oklch(72% .15 145);
      }
      * { box-sizing: border-box; }
      .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 17px; letter-spacing: -.6px; }
      .brand img { width: 18px; height: 18px; border-radius: 4px; }
      .tag { color: var(--t3); font-size: 12.5px; display: flex; align-items: center; gap: 6px; }
      .icon-btn { border: 0; background: none; color: var(--t3); padding: 4px; border-radius: 6px; cursor: pointer; display: grid; place-items: center; }
      .icon-btn:hover { background: var(--bg3); color: var(--t1); }
      .collapsed .icon-btn svg { transform: rotate(-90deg); }
      .collapsed .body { display: none; }
      .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 14px; }
      .k { color: var(--t3); font-size: 12.5px; }
      .v { font-size: 26px; font-weight: 600; letter-spacing: -.5px; line-height: 1.2; margin-top: 2px; font-variant-numeric: tabular-nums; }
      .v.small { font-size: 18px; letter-spacing: -.2px; margin-top: 7px; }
      .v.muted { color: var(--t3); font-weight: 500; }
      .basis { color: var(--t2); font-size: 13px; margin: 10px 0 0; }
      .facts { list-style: none; margin: 12px 0 0; padding: 10px 0 0; border-top: 1px solid var(--border); display: grid; gap: 4px; font-size: 13.5px; color: var(--t2); }
      .facts:empty { display: none; }
      .facts b { color: var(--t1); font-weight: 600; }
      .focus { margin-top: 14px; background: var(--bg2); border: 1px solid var(--border); border-radius: 10px; padding: 16px; text-align: center; }
      .clock { font-size: 34px; font-weight: 600; letter-spacing: -.5px; font-variant-numeric: tabular-nums; line-height: 1.1; }
      .clock.idle { color: var(--t3); }
      .sub { color: var(--t2); font-size: 13px; margin: 6px 0 12px; }
      .row { display: flex; gap: 8px; }
      .row > * { flex: 1; }
      button.b, a.b { font: inherit; font-weight: 500; font-size: 14px; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
        border-radius: 8px; padding: 10px 14px; cursor: pointer; text-decoration: none; border: 1px solid var(--border); background: var(--bg); color: var(--t1); width: 100%; }
      button.b:hover, a.b:hover { background: var(--bg3); }
      .primary { background: var(--accent) !important; border-color: var(--accent) !important; color: var(--on-accent) !important; }
      .primary:hover { background: var(--accent-hover) !important; }
      .link { margin-top: 12px; display: flex; justify-content: center; align-items: center; gap: 4px; }
      button.text, a.text { font: inherit; font-size: 13.5px; font-weight: 500; border: 0; background: none; color: var(--t2); cursor: pointer; display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; text-decoration: none; }
      button.text:hover, a.text:hover { background: var(--bg3); color: var(--t1); }
      .done { color: var(--success); display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 500; }
      .msg { color: var(--t2); font-size: 12.5px; margin: 8px 0 0; text-align: center; }
      .msg:empty { display: none; }
      select { font: inherit; font-size: 13px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--t1); margin: 0 0 12px; width: 100%; }
      button:disabled { opacity: .55; cursor: default; }
      button:focus-visible, a:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      [hidden] { display: none !important; }
      @media (prefers-reduced-motion: no-preference) { .icon-btn svg { transition: transform .15s; } }
    </style>
    <section class="card" aria-label="Soma">
      <div class="head">
        <span class="brand"><img alt="" id="logo">soma</span>
        <span class="tag"><span id="tag">Study planner</span><button class="icon-btn" id="fold" aria-expanded="true" aria-label="Collapse Soma">${ICON.chevron}</button></span>
      </div>
      <div class="body">
        <div class="stats">
          <div><div class="k" id="estK">Estimated time</div><div class="v" id="est">…</div></div>
          <div><div class="k" id="nextK">Next sitting</div><div class="v small" id="next">…</div></div>
        </div>
        <p class="basis" id="basis"></p>
        <ul class="facts" id="facts"></ul>
        <div class="focus" id="focus">
          <div class="clock idle" id="clock" aria-label="Focus time">0:00</div>
          <p class="sub" id="focusSub">Focus session</p>
          <select id="pick" aria-label="Soma course for this focus session" hidden></select>
          <div class="row" id="focusActions"></div>
        </div>
        <div class="link" id="plan"></div>
        <p class="msg" id="msg" role="status" aria-live="polite"></p>
      </div>
    </section>`;
  const $ = id => root.getElementById(id);
  const logo = asset('icons/icon-32.png');
  if (logo) $('logo').src = logo; else $('logo').hidden = true;

  /** Under the title and due date; floating bottom-right if this Canvas lays the page out differently. */
  function place() {
    const anchor = document.querySelector('#assignment_show .student-assignment-overview')
      || document.querySelector('#assignment_show .assignment-title');
    if (anchor) anchor.insertAdjacentElement('afterend', host);
    else if (document.querySelector('#assignment_show')) document.querySelector('#assignment_show').prepend(host);
    else { host.classList.add('floating'); document.documentElement.appendChild(host); }
  }

  /** Dark if the page around it is dark (Canvas's dark themes, Dark Reader). */
  function theme() {
    const rgb = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    const dark = rgb.length >= 3 && (rgb[3] === undefined || rgb[3] > 0) && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 110;
    root.querySelector('.card').classList.toggle('dark', dark);
  }

  const fold = collapsed => {
    root.querySelector('.card').classList.toggle('collapsed', collapsed);
    $('fold').setAttribute('aria-expanded', String(!collapsed));
    $('fold').setAttribute('aria-label', collapsed ? 'Expand Soma' : 'Collapse Soma');
  };
  $('fold').addEventListener('click', () => {
    const collapsed = !root.querySelector('.card').classList.contains('collapsed');
    fold(collapsed);
    try { chrome.storage.local.set({ panelCollapsed: collapsed }); } catch { /* reloaded */ }
  });

  const text = t => { const s = document.createElement('span'); s.textContent = t; return s; };
  const withIcon = (icon, t) => {
    const f = document.createDocumentFragment();
    if (icon) { const i = document.createElement('span'); i.innerHTML = icon; i.style.display = 'contents'; f.append(i); }
    f.append(text(t));
    return f;
  };
  const btn = (icon, t, onClick, cls = 'b') => {
    const b = document.createElement('button');
    b.className = cls; b.type = 'button'; b.append(withIcon(icon, t));
    b.addEventListener('click', onClick);
    return b;
  };
  const linkTo = (icon, t, href, cls) => { const a = document.createElement('a'); a.className = cls; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.append(withIcon(icon, t)); return a; };
  const say = t => { $('msg').textContent = t; };

  // ── State ─────────────────────────────────────────────────────────────────
  let assignment = null, course = null, groups = null, scale = null, info = null, timer = null, timerAt = 0;
  const done = () => !!(assignment && facts && facts.isDone(assignment));

  /** "18/20", "A-", "Excused", "Submitted". */
  function scoreLabel() {
    const s = assignment.submission || {};
    if (s.excused) return 'Excused';
    if (typeof s.score === 'number' && s.workflow_state === 'graded') return assignment.points_possible ? `${Math.round(s.score * 100) / 100}/${assignment.points_possible}` : String(s.grade || s.score);
    return s.workflow_state === 'graded' && s.grade ? String(s.grade) : 'Submitted';
  }

  /** Worth X% of your grade; what it needs for the current letter (and the next up). */
  function renderFacts() {
    const items = [];
    const weighted = !!(course && course.apply_assignment_group_weights);
    const share = facts && groups ? facts.worth(groups, assignmentId, weighted) : null;
    if (share) items.push([['Worth ', ''], [pct(share), 'b'], [' of your grade', '']]);
    if (!done() && facts && groups) {
      for (const n of facts.needs(groups, assignmentId, weighted, scale || undefined)) {
        if (n.up) items.push([[`${n.percent}%`, 'b'], [` on this would bring you to ${an(n.letter)}`, '']]);
        else if (n.keep && n.percent === 0) items.push([[`Your ${n.letter} is safe`, 'b'], [' whatever you score on this', '']]);
        else items.push([[n.keep ? `To keep your ${n.letter}` : `To hold ${an(n.letter)}`, ''], [' you need ', ''], [`${n.percent}%`, 'b'], [' on this', '']]);
      }
    }
    $('facts').replaceChildren(...items.map(parts => {
      const li = document.createElement('li');
      for (const [t, tag] of parts) { const el = document.createElement(tag || 'span'); el.textContent = t; li.append(el); }
      return li;
    }));
  }

  /** Handed in: the time it took (Soma's Focus) and the score, no estimate or Focus. */
  function renderDone() {
    $('estK').textContent = 'Time taken';
    const logged = info ? info.logged : 0;
    $('est').textContent = info ? (logged ? label(logged) : 'Not timed') : '—';
    $('est').classList.toggle('muted', !logged);
    $('nextK').textContent = (assignment.submission || {}).workflow_state === 'graded' ? 'Score' : 'Status';
    $('next').textContent = scoreLabel();
    $('next').classList.remove('muted');
    $('basis').textContent = !info ? 'Connect Soma to see how long your work takes.' : logged ? 'From your Focus sessions in Soma.' : 'Time your next one with Focus and Soma learns your pace.';
    const mine = timer && info && timer.task === taskText();
    $('focus').hidden = !mine;
    const chip = document.createElement('span');
    chip.className = 'done'; chip.append(withIcon(ICON.check, 'Done'));
    $('plan').replaceChildren(chip, info ? linkTo('', 'Open Soma', `${SOMA}/dashboard`, 'text') : linkTo('', 'Connect Soma', CONNECT_URL, 'text'));
    renderFacts();
  }

  const subjectId = () => (info && info.subject && info.subject.id) || $('pick').value || '';
  const subjectName = () => (info && info.subject && info.subject.name) || ($('pick').selectedOptions[0] || {}).textContent || '';
  const taskText = () => (info && info.todo && info.todo.text) || (assignment && assignment.name) || '';

  function renderSignedOut() {
    info = null;
    $('tag').textContent = 'Study planner';
    if (done()) { renderDone(); say(''); return; }
    $('est').textContent = label(roughGuess(assignment ? assignment.name : ''));
    $('next').textContent = 'Connect to plan';
    $('next').classList.add('muted');
    $('basis').textContent = 'A rough guess. Connect Soma and it learns from how long your own work takes.';
    $('clock').textContent = '0:00'; $('clock').classList.add('idle');
    $('focusSub').textContent = 'Plan and time this in Soma without leaving Canvas';
    $('pick').hidden = true;
    $('focusActions').replaceChildren(linkTo('', 'Connect Soma', CONNECT_URL, 'b primary'));
    $('plan').replaceChildren();
    renderFacts();
    say('');
  }

  function renderInfo() {
    $('tag').textContent = info.subject ? info.subject.name : 'Study planner';
    if (done()) { renderDone(); renderTimer(); return; }
    $('est').textContent = label(info.estimate.minutes);
    $('basis').textContent = info.estimate.basis.charAt(0).toUpperCase() + info.estimate.basis.slice(1) + (info.logged ? `. ${label(info.logged)} focused so far.` : '.');
    $('next').classList.toggle('muted', !info.nextAt);
    $('next').textContent = info.nextAt ? whenLabel(info.nextAt) : info.todo ? (info.todo.done ? 'Done' : 'Planned when Soma opens') : 'Not planned yet';
    // No Soma course for this Canvas course yet: let the student pick one.
    if (!info.subject && info.subjects.length && !$('pick').options.length) {
      for (const s of info.subjects) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; $('pick').appendChild(o); }
    }
    if (info.todo) {
      const done = document.createElement('span');
      done.className = 'done'; done.append(withIcon(ICON.check, info.todo.done ? 'Done in Soma' : 'In your Soma schedule'));
      $('plan').replaceChildren(done, linkTo('', 'Open Soma', `${SOMA}/dashboard`, 'text'));
    } else {
      $('plan').replaceChildren(btn(ICON.cal, 'Add to Soma schedule', add, 'text'));
    }
    renderFacts();
    renderTimer();
  }

  function renderTimer() {
    if (!info) return;
    const mine = timer && timer.task === taskText();
    if (!timer) {
      $('clock').textContent = '0:00'; $('clock').classList.add('idle');
      $('focusSub').textContent = 'Focus session · syncs with Soma';
      $('pick').hidden = !!(info.subject || !info.subjects.length);
      const start = btn(ICON.play, 'Start focusing', () => void timerDo('start'), 'b primary');
      start.disabled = !subjectId();
      $('focusActions').replaceChildren(start);
      if (!subjectId()) say('Add a course in Soma to time this.');
      return;
    }
    $('pick').hidden = true;
    $('clock').classList.remove('idle');
    tick();
    $('focusSub').textContent = mine ? (timer.paused ? 'Paused' : 'Focusing · syncs with Soma') : `Running on ${timer.task || timer.subject || 'another task'}`;
    $('focusActions').replaceChildren(
      ...(mine ? [timer.paused ? btn(ICON.play, 'Resume', () => void timerDo('resume'), 'b primary') : btn('', 'Pause', () => void timerDo('pause'))] : []),
      btn('', 'Stop and save', () => void timerDo('stop')),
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

  /** The course's assignment names (lowercased) → their Canvas group, for the estimate. */
  const groupNames = () => {
    const out = {};
    for (const grp of groups || []) for (const x of grp.assignments || []) if (x.name && grp.name) out[x.name.trim().toLowerCase()] = grp.name;
    return out;
  };

  function failed(r) {
    if (r && r.signedOut) { renderSignedOut(); return; }
    say((r && r.error) || 'Soma didn’t answer. Try again in a minute.');
  }

  function setTimer(t) { timer = t; timerAt = Date.now(); renderTimer(); }

  async function load() {
    const acct = await send({ type: 'soma_account' });
    if (!acct || !acct.ok || !acct.account) return renderSignedOut();
    const r = await send({ type: 'soma_info', assignmentId, courseId, courseName: course ? course.name : '', title: assignment.name, groups: groupNames() });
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
      [assignment, course, groups] = await Promise.all([
        canvas(`/api/v1/courses/${courseId}/assignments/${assignmentId}?include[]=submission`),
        canvas(`/api/v1/courses/${courseId}`).catch(() => null),
        canvas(`/api/v1/courses/${courseId}/assignment_groups?include[]=assignments&include[]=submission&per_page=100`).catch(() => null),
      ]);
    } catch { return; }
    if (!assignment || !assignment.name) return;
    // Nothing to prepare (participation, attendance): no card.
    if (facts && facts.noPrep(assignment)) return;
    if (!Array.isArray(groups)) groups = null;
    // The course's own letter scale, if Canvas shares it with students.
    if (facts && course && course.grading_standard_id) {
      try {
        const all = await canvas(`/api/v1/courses/${courseId}/grading_standards`);
        const mine = Array.isArray(all) && all.find(s => s.id === course.grading_standard_id);
        if (mine) scale = facts.scaleFrom(mine.grading_scheme);
      } catch { /* Canvas's default scale */ }
    }
    place();
    theme();
    try { const { panelCollapsed } = await chrome.storage.local.get('panelCollapsed'); fold(!!panelCollapsed); } catch { /* reloaded */ }
    await load();
    setInterval(tick, 1000);
    setInterval(() => void poll(), 5000);
    document.addEventListener('visibilitychange', () => void poll());
    // Signed in from another tab (Connect in Soma): pick it up without a reload.
    try { chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.somaAuth) void load(); }); } catch { /* reloaded */ }
  })();
})();
