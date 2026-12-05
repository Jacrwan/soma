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
    clock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    warn: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  };

  const host = document.createElement('div');
  host.id = 'soma-panel';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      /* Spacing scale: 4 · 8 · 12 · 16 · 24. The card spans Canvas's content
         column (the same width as the Due/Points rule above it); sections
         are separated by hairlines, never boxes inside the box. */
      :host { all: initial; display: block; margin: 24px 0 28px; }
      :host(.floating) { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 360px; margin: 0; }
      .card {
        --bg: oklch(99% .003 265); --bg3: oklch(94.5% .005 265); --border: oklch(91% .006 265);
        --t1: oklch(22% .008 265); --t2: oklch(43% .008 265); --t3: oklch(52% .006 265);
        --accent: oklch(55% .22 266); --accent-hover: oklch(50% .22 266); --on-accent: oklch(99% .003 265); --success: oklch(50% .16 145); --warn: oklch(52% .15 55);
        font: 14px/1.45 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--t1);
        background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 16px 24px 4px; box-sizing: border-box; width: 100%;
      }
      :host(.floating) .card { box-shadow: 0 8px 28px oklch(15% .01 265 / .16); padding: 16px 20px 4px; }
      .card.dark {
        --bg: oklch(27% .008 265); --bg3: oklch(33% .01 265); --border: oklch(38% .011 265);
        --t1: oklch(95% .004 265); --t2: oklch(78% .008 265); --t3: oklch(68% .008 265);
        --accent: oklch(68% .16 266); --accent-hover: oklch(73% .16 266); --on-accent: oklch(18% .01 265); --success: oklch(72% .15 145); --warn: oklch(78% .14 70);
      }
      * { box-sizing: border-box; }
      .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 28px; }
      .brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 16px; letter-spacing: -.5px; }
      .brand img { width: 18px; height: 18px; border-radius: 4px; }
      .tag { color: var(--t3); font-size: 12.5px; display: flex; align-items: center; gap: 4px; min-width: 0; }
      .tag span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .icon-btn { border: 0; background: none; color: var(--t3); padding: 4px; border-radius: 6px; cursor: pointer; display: grid; place-items: center; }
      .icon-btn:hover { background: var(--bg3); color: var(--t1); }
      .collapsed { padding-bottom: 16px; }
      .collapsed .icon-btn svg { transform: rotate(-90deg); }
      .collapsed .body { display: none; }
      .sec { border-top: 1px solid var(--border); padding: 16px 0; }
      .sec:empty, .sec[hidden] { display: none; }
      .head + .body > .sec:first-child { border-top: 0; padding-top: 16px; }
      .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px 24px; }
      .k { color: var(--t3); font-size: 12.5px; }
      .v { font-size: 24px; font-weight: 600; letter-spacing: -.5px; line-height: 1.25; margin-top: 4px; font-variant-numeric: tabular-nums; }
      .v.muted { color: var(--t3); font-weight: 500; font-size: 18px; line-height: 1.65; }
      .basis { color: var(--t2); font-size: 13px; margin: 8px 0 0; }
      .fit { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 500; margin: 8px 0 0; color: var(--success); }
      .fit.short { color: var(--warn); }
      .fit:empty { display: none; }
      .hint { color: var(--t3); font-size: 12.5px; margin-top: 2px; }
      .hint:empty { display: none; }
      .picker-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
      .picker-head b { font-weight: 600; font-size: 14px; }
      .days { display: grid; gap: 12px; }
      .day { display: grid; grid-template-columns: 96px 1fr; gap: 4px 12px; align-items: start; }
      .day-name { color: var(--t2); font-size: 13px; font-weight: 500; padding-top: 6px; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chip { font: inherit; font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; border: 1px solid var(--border); background: var(--bg); color: var(--t1); border-radius: 999px; padding: 5px 12px; cursor: pointer; }
      .chip:hover { border-color: var(--accent); color: var(--accent); }
      .none { color: var(--t3); font-size: 13px; padding-top: 6px; }
      .busy { grid-column: 2; color: var(--t3); font-size: 12px; }
      .other { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px dashed var(--border); font-size: 13px; color: var(--t2); }
      input[type=date], input[type=time] { font: inherit; font-size: 13px; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--t1); }
      .facts { list-style: none; margin: 0; display: grid; gap: 4px; font-size: 13.5px; color: var(--t2); }
      .facts b { color: var(--t1); font-weight: 600; font-variant-numeric: tabular-nums; }
      .focus { display: flex; align-items: center; justify-content: space-between; gap: 12px 24px; flex-wrap: wrap; }
      .focus-left { display: flex; align-items: baseline; gap: 12px; min-width: 0; flex-wrap: wrap; }
      .clock { font-size: 24px; font-weight: 600; letter-spacing: -.5px; font-variant-numeric: tabular-nums; line-height: 1.25; }
      .clock.idle { color: var(--t3); }
      .sub { color: var(--t2); font-size: 13px; margin: 0; }
      .row { display: flex; gap: 8px; flex-wrap: wrap; }
      button.b, a.b { font: inherit; font-weight: 500; font-size: 13.5px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; white-space: nowrap;
        border-radius: 8px; padding: 8px 16px; cursor: pointer; text-decoration: none; border: 1px solid var(--border); background: var(--bg); color: var(--t1); }
      button.b:hover, a.b:hover { background: var(--bg3); }
      .primary { background: var(--accent) !important; border-color: var(--accent) !important; color: var(--on-accent) !important; }
      .primary:hover { background: var(--accent-hover) !important; border-color: var(--accent-hover) !important; }
      .foot { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding: 8px 0 12px; }
      .foot > :first-child { margin-left: -10px; }
      button.text, a.text { font: inherit; font-size: 13.5px; font-weight: 500; border: 0; background: none; color: var(--t2); cursor: pointer; display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; text-decoration: none; }
      button.text:hover, a.text:hover { background: var(--bg3); color: var(--t1); }
      .done { color: var(--success); display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 500; padding: 6px 10px; }
      .msg { color: var(--t2); font-size: 12.5px; margin: 0 0 12px; }
      .msg:empty { display: none; }
      select { font: inherit; font-size: 13px; padding: 6px 28px 6px 10px; border-radius: 8px; border: 1px solid var(--border); color: var(--t1); appearance: none; -webkit-appearance: none; cursor: pointer;
        background: var(--bg) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238a8f98' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 8px center / 14px; }
      button:disabled { opacity: .55; cursor: default; }
      button:focus-visible, a:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      [hidden] { display: none !important; }
      @media (prefers-reduced-motion: no-preference) { .icon-btn svg { transition: transform .2s cubic-bezier(.22, 1, .36, 1); } }
    </style>
    <section class="card" aria-label="Soma">
      <div class="head">
        <span class="brand"><img alt="" id="logo">soma</span>
        <span class="tag"><span id="tag">Study planner</span><button class="icon-btn" id="fold" aria-expanded="true" aria-label="Collapse Soma">${ICON.chevron}</button></span>
      </div>
      <div class="body">
        <div class="sec">
          <div class="stats">
            <div><div class="k" id="estK">Estimated time</div><div class="v" id="est">…</div></div>
            <div><div class="k" id="nextK">Next sitting</div><div class="v" id="next">…</div><div class="hint" id="nextHint"></div></div>
          </div>
          <p class="basis" id="basis"></p>
          <p class="fit" id="fit"></p>
        </div>
        <ul class="sec facts" id="facts"></ul>
        <div class="sec focus" id="focus">
          <div class="focus-left">
            <div class="clock idle" id="clock" aria-label="Focus time">0:00</div>
            <p class="sub" id="focusSub">Focus session</p>
            <select id="pick" aria-label="Soma course for this focus session" hidden></select>
          </div>
          <div class="row" id="focusActions"></div>
        </div>
        <div class="sec" id="picker" hidden></div>
        <div class="sec foot" id="plan"></div>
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
  const handedIn = () => !!(assignment && facts && facts.isDone(assignment));
  // Done on Canvas, or checked off in Soma: either way there's nothing left to time.
  const done = () => handedIn() || !!(info && info.todo && info.todo.done);

  /** "18/20", "A-", "Excused", "Submitted". */
  function scoreLabel() {
    const s = assignment.submission || {};
    if (!handedIn()) return 'Done in Soma';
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
      // The score in points when Canvas gives the assignment's points ("20/25"), else a percent.
      const P = Number(assignment.points_possible) || 0;
      const step = P > 50 ? 1 : 0.5;
      const score = n => P ? `${Math.min(P, Math.ceil(n.need * P / step - 1e-6) * step)}/${P}` : `${n.percent}%`;
      for (const n of facts.needs(groups, assignmentId, weighted, scale || undefined)) {
        if (n.up) items.push([[score(n), 'b'], [` on this would bring you to ${an(n.letter)}`, '']]);
        else if (n.keep && n.percent === 0) items.push([[`Your ${n.letter} is safe`, 'b'], [' whatever you score on this', '']]);
        else items.push([[n.keep ? `To keep your ${n.letter}` : `To hold ${an(n.letter)}`, ''], [' you need ', ''], [score(n), 'b'], [' on this', '']]);
      }
    }
    $('facts').replaceChildren(...items.map(parts => {
      const li = document.createElement('li');
      for (const [t, tag] of parts) { const el = document.createElement(tag || 'span'); el.textContent = t; li.append(el); }
      return li;
    }));
  }

  /** Not done yet: the estimate and Focus (undoes renderDone). */
  function working() {
    $('estK').textContent = 'Estimated time'; $('nextK').textContent = 'Next sitting';
    $('est').classList.remove('muted'); $('focus').hidden = false;
  }

  /** Handed in: the time it took (Soma's Focus) and the score, no estimate or Focus. */
  function renderDone() {
    $('estK').textContent = 'Time taken';
    const logged = info ? info.logged : 0;
    $('est').textContent = info ? (logged ? label(logged) : 'Not timed') : '—';
    $('est').classList.toggle('muted', !logged);
    $('nextK').textContent = handedIn() && (assignment.submission || {}).workflow_state === 'graded' ? 'Score' : 'Status';
    $('next').textContent = scoreLabel();
    $('next').classList.remove('muted');
    $('basis').textContent = !info ? 'Connect Soma to see how long your work takes.' : logged ? 'From your Focus sessions in Soma.' : 'Time your next one with Focus and Soma learns your pace.';
    const mine = timer && info && timer.task === taskText();
    $('focus').hidden = !mine;
    $('picker').hidden = true; $('fit').replaceChildren(); $('nextHint').textContent = '';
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
    working();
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
    working();
    $('est').textContent = label(info.estimate.minutes);
    $('basis').textContent = info.estimate.basis.charAt(0).toUpperCase() + info.estimate.basis.slice(1) + (info.logged ? `. ${label(info.logged)} focused so far.` : '.');
    $('next').classList.toggle('muted', !info.nextAt);
    $('next').textContent = info.nextAt ? whenLabel(info.nextAt) : info.todo ? (info.todo.done ? 'Done' : 'Planned when Soma opens') : 'Not planned yet';
    renderFit();
    // No Soma course for this Canvas course yet: let the student pick one.
    if (!info.subject && info.subjects.length && !$('pick').options.length) {
      for (const s of info.subjects) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; $('pick').appendChild(o); }
    }
    if (info.todo) {
      const done = document.createElement('span');
      done.className = 'done'; done.append(withIcon(ICON.check, info.todo.done ? 'Done in Soma' : 'In your Soma schedule'));
      $('plan').replaceChildren(done, btn(ICON.clock, 'Pick a time', togglePicker, 'text'), linkTo('', 'Open Soma', `${SOMA}/dashboard`, 'text'));
    } else {
      $('plan').replaceChildren(btn(ICON.cal, 'Add to Soma schedule', add, 'text'), btn(ICON.clock, 'Pick a time', togglePicker, 'text'));
    }
    if (!$('picker').hidden) renderPicker();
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
    const r = await send({ type: 'soma_add', assignmentId, title: assignment.name, dueAt: assignment.due_at || null, subjectId: subjectId() || null, minutes: info ? info.estimate.minutes : null });
    if (!r || !r.ok) return failed(r);
    say(r.nextAt ? `Added. First sitting ${whenLabel(r.nextAt)}.` : assignment.due_at ? 'Added. Soma plans time for it before it’s due.' : 'Added to your Soma tasks.');
    await load();
  }

  // ── Fits before it's due, and Pick a time ─────────────────────────────────
  function renderFit() {
    const sch = info && info.schedule;
    $('nextHint').textContent = '';
    if (!sch) { $('fit').replaceChildren(); return; }
    if (!sch.planned) {
      $('fit').replaceChildren();
      if (sch.reason === 'calendar') $('nextHint').textContent = 'Your calendar couldn’t be read, so nothing moved';
      return;
    }
    if (!info.todo && sch.nextAt) $('nextHint').textContent = `Soma would start ${whenLabel(sch.nextAt)}`;
    $('fit').className = sch.short ? 'fit short' : 'fit';
    $('fit').replaceChildren(withIcon(sch.short ? ICON.warn : ICON.check, sch.short ? `${label(sch.short)} won’t fit in your study hours before it’s due` : 'Fits before it’s due'));
  }

  let pickLength = 0;
  function togglePicker() {
    const open = $('picker').hidden;
    $('picker').hidden = !open;
    if (open) renderPicker();
  }

  /** "Today", "Tomorrow", "Wed, Dec 9". */
  const dayName = date => {
    const d = new Date(`${date}T12:00:00`), t = new Date(); t.setHours(12, 0, 0, 0);
    const diff = Math.round((d - t) / 86400000);
    return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  };
  const hm = iso => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const range = (a, b) => `${hm(a)}–${hm(b)}`;

  function renderPicker() {
    const sch = info && info.schedule;
    const days = sch && sch.days;
    const est = info ? info.estimate.minutes : 60;
    pickLength = pickLength || Math.min(est, (days && days.minutes) || est);
    const head = document.createElement('div');
    head.className = 'picker-head';
    const title = document.createElement('b'); title.textContent = 'Pick a time';
    const len = document.createElement('select');
    len.setAttribute('aria-label', 'Length');
    for (const m of [...new Set([30, 45, 60, 90, 120, 180, pickLength])].sort((a, b) => a - b)) {
      const o = document.createElement('option'); o.value = String(m); o.textContent = label(m); if (m === pickLength) o.selected = true; len.append(o);
    }
    len.addEventListener('change', () => { pickLength = Number(len.value); });
    head.append(title, len);
    const out = [head];
    if (days && days.list) {
      const list = document.createElement('div'); list.className = 'days';
      for (const d of days.list) {
        const row = document.createElement('div'); row.className = 'day';
        const name = document.createElement('div'); name.className = 'day-name'; name.textContent = dayName(d.date);
        const chips = document.createElement('div'); chips.className = 'chips';
        if (!d.gaps.length) { const n = document.createElement('span'); n.className = 'none'; n.textContent = 'No open study time'; chips.append(n); }
        for (const g of d.gaps) {
          const c = document.createElement('button'); c.type = 'button'; c.className = 'chip'; c.textContent = range(g.start, g.end);
          c.setAttribute('aria-label', `${dayName(d.date)}, starting ${hm(g.start)}`);
          c.addEventListener('click', () => void pickAt(g.start, Math.min(pickLength, Math.round((Date.parse(g.end) - Date.parse(g.start)) / 60000))));
          chips.append(c);
        }
        row.append(name, chips);
        if (d.on.length) { const b = document.createElement('div'); b.className = 'busy'; b.textContent = 'Busy: ' + d.on.map(x => `${x.label} ${range(x.start, x.end)}`).join(' · '); row.append(b); }
        list.append(row);
      }
      out.push(list);
    }
    // Any time at all, typed (the same as setting a block's time by hand in Soma).
    const other = document.createElement('div'); other.className = 'other';
    const date = document.createElement('input'); date.type = 'date'; date.setAttribute('aria-label', 'Day');
    const now = new Date(); date.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const time = document.createElement('input'); time.type = 'time'; time.setAttribute('aria-label', 'Start'); time.step = 300;
    const go = btn('', 'Add', () => { if (date.value && time.value) void pickAt(new Date(`${date.value}T${time.value}:00`).toISOString(), pickLength); }, 'b');
    other.append(text(days ? 'Or another time:' : 'Choose a time:'), date, time, go);
    out.push(other);
    $('picker').replaceChildren(...out);
  }

  async function pickAt(startIso, minutes) {
    say('Saving…');
    const r = await send({ type: 'soma_pick', assignmentId, title: assignment.name, dueAt: assignment.due_at || null, subjectId: subjectId() || null, start: startIso, minutes, guess: info ? info.estimate.minutes : null });
    if (!r || !r.ok) return failed(r);
    $('picker').hidden = true;
    say(`Set for ${whenLabel(startIso)}. Soma plans the rest around it.`);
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
    const r = await send({ type: 'soma_info', assignmentId, courseId, courseName: course ? course.name : '', title: assignment.name, groups: groupNames(), dueAt: assignment.due_at || null });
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
