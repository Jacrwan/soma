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
  // The website's Focus clock format (TimerOverlay fmtElapsed), as in the floating timer: 00:12:03.
  const clock = s => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(n => String(n).padStart(2, '0')).join(':');
  const facts = self.somaFacts;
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
  // Stage 5B (approved option B): one toolbar strip under Canvas's own title and due line, with one
  // drawer of details. Canvas already shows the title, due date and points, so the strip never repeats them.
  root.innerHTML = `
    <style>
      :host { all: initial; display: block; margin: 16px 0 20px; }
      :host(.floating) { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 380px; margin: 0; }
      .card {
        --bg: oklch(99% .003 265); --bg3: oklch(94.5% .005 265); --border: oklch(91% .006 265);
        --t1: oklch(22% .008 265); --t2: oklch(43% .008 265); --t3: oklch(52% .006 265);
        --accent: oklch(55% .22 266); --accent-hover: oklch(50% .22 266); --on-accent: oklch(99% .003 265); --success: oklch(50% .16 145); --warn: oklch(52% .15 55);
        font: 13.5px/1.4 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--t1);
        background: var(--bg); border: 1px solid var(--border); border-radius: 10px; box-sizing: border-box; width: 100%; container-type: inline-size;
      }
      :host(.floating) .card { box-shadow: 0 8px 28px oklch(15% .01 265 / .16); }
      .card.dark {
        --bg: oklch(27% .008 265); --bg3: oklch(33% .01 265); --border: oklch(38% .011 265);
        --t1: oklch(95% .004 265); --t2: oklch(78% .008 265); --t3: oklch(68% .008 265);
        --accent: oklch(68% .16 266); --accent-hover: oklch(73% .16 266); --on-accent: oklch(18% .01 265); --success: oklch(72% .15 145); --warn: oklch(78% .14 70);
      }
      * { box-sizing: border-box; }
      .strip { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; min-height: 46px; padding: 6px 8px 6px 12px; }
      .lead { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 auto; }
      .mark { width: 16px; height: 16px; border-radius: 4px; flex: none; }
      .est { font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .est.risk { color: var(--warn); }
      .sep { width: 1px; height: 18px; background: var(--border); flex: none; }
      .next { color: var(--t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
      .muted { color: var(--t3); }
      .ok { color: var(--success); display: inline-flex; align-items: center; gap: 6px; font-weight: 500; white-space: nowrap; }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--success); flex: none; }
      .dot.paused { background: var(--warn); }
      .clock { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .acts { display: flex; align-items: center; gap: 6px; margin-left: auto; flex: none; }
      button.b, a.b { font: inherit; font-weight: 500; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;
        border-radius: 8px; height: 32px; padding: 0 12px; cursor: pointer; text-decoration: none; border: 1px solid var(--border); background: var(--bg); color: var(--t1); }
      button.b:hover, a.b:hover { background: var(--bg3); }
      button.ico { width: 32px; padding: 0; color: var(--t2); }
      .primary { background: var(--accent) !important; border-color: var(--accent) !important; color: var(--on-accent) !important; }
      .primary:hover { background: var(--accent-hover) !important; border-color: var(--accent-hover) !important; }
      button.text, a.text { font: inherit; font-weight: 500; border: 0; background: none; color: var(--accent); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 4px 6px; margin: 0 -6px; border-radius: 6px; text-decoration: none; }
      button.text:hover, a.text:hover { background: var(--bg3); }
      select { font: inherit; font-size: 13px; height: 30px; max-width: 220px; padding: 0 26px 0 8px; border-radius: 7px; border: 1px dashed var(--warn); color: var(--t1); appearance: none; -webkit-appearance: none; cursor: pointer;
        background: var(--bg) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238a8f98' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 6px center / 14px; }
      .chev svg { transition: none; }
      .chev[aria-expanded="true"] svg { transform: rotate(180deg); }
      .drawer { border-top: 1px solid var(--border); padding: 10px 12px 12px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 20px; font-size: 12.5px; color: var(--t2); }
      .drawer b, .drawer .h { color: var(--t1); font-weight: 600; }
      .drawer .h { display: block; margin-bottom: 2px; }
      .drawer .h.risk { color: var(--warn); }
      .drawer p { margin: 0 0 4px; }
      .facts { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
      .facts .aim { font: inherit; font-weight: 600; width: 3.2em; text-align: center; padding: 1px 4px; margin: 0 2px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--t1); }
      .row { display: flex; gap: 4px 14px; flex-wrap: wrap; margin-top: 4px; }
      .picker { border-top: 1px solid var(--border); padding: 12px; }
      .out { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 6px 8px 6px 12px; min-height: 46px; }
      .out p { margin: 0; color: var(--t2); flex: 1 1 220px; }
      .msg { color: var(--t2); font-size: 12.5px; margin: 0; padding: 0 12px 10px; }
      .msg:empty { display: none; }
      .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      button:disabled { opacity: .5; cursor: default; }
      button:focus-visible, a:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      [hidden] { display: none !important; }
      /* Narrow column: the next sitting moves into the drawer, actions take their own row, the drawer stacks. */
      @container (max-width: 480px) {
        .wide { display: none !important; }
        .acts { margin-left: 0; width: 100%; }
        .acts > .grow { flex: 1; }
        .drawer { grid-template-columns: minmax(0, 1fr); }
      }
      @media (prefers-reduced-motion: no-preference) { .chev svg { transition: transform .2s cubic-bezier(.22, 1, .36, 1); } }
    </style>
    <section class="card" aria-label="Soma">
      <div class="out" id="out" hidden>
        <img class="mark" alt="" data-logo>
        <p>Plan this with your own study time: estimates, a Focus timer and your schedule.</p>
        <span class="acts" id="outActions"></span>
      </div>
      <div id="body">
        <div class="strip">
          <div class="lead" id="lead"></div>
          <div class="acts" id="acts"></div>
        </div>
        <div class="drawer" id="drawer" hidden>
          <div id="dPlan"></div>
          <div id="dGrade"><ul class="facts" id="facts"></ul></div>
          <div id="dWhy"></div>
        </div>
        <div class="picker" id="picker" hidden></div>
        <p class="msg" id="msg" role="status" aria-live="polite"></p>
        <span class="sr" id="live" aria-live="polite"></span>
      </div>
    </section>`;
  const $ = id => root.getElementById(id);
  const logo = asset('icons/icon-32.png');
  const mark = () => { const i = document.createElement('img'); i.className = 'mark'; i.alt = ''; if (logo) i.src = logo; else i.hidden = true; return i; };
  for (const i of root.querySelectorAll('[data-logo]')) { if (logo) i.src = logo; else i.hidden = true; }
  // A <select> needs a node to live in across renders (its value is the student's choice until it's saved with the task).
  const pick = document.createElement('select');
  pick.id = 'pick'; pick.setAttribute('aria-label', 'Which Soma course is this?');

  /**
   * In the page, under the assignment's title and due date: Canvas's classic
   * assignment page, or the newer student view (Assignment Enhancements, as
   * many K-12 schools run it), found by its heading. Returns false until one
   * of them is on the page.
   */
  function anchorFor() {
    const classic = document.querySelector('#assignment_show .student-assignment-overview') || document.querySelector('#assignment_show .assignment-title');
    if (classic) return { el: classic, where: 'afterend' };
    const scope = document.querySelector('#content') || document.querySelector('main') || document.querySelector('#application');
    if (!scope) return null;
    // Signed out the assignment isn't read from Canvas: the tab's title starts with its name.
    const name = (assignment && assignment.name || document.title.split(/:\s/)[0] || '').trim().toLowerCase();
    const heading = [...scope.querySelectorAll('h1, h2, [data-testid="title"]')].find(h => h.textContent.trim().toLowerCase() === name)
      || [...scope.querySelectorAll('h1, h2')].find(h => name && h.textContent.trim().toLowerCase().startsWith(name.slice(0, 30)));
    if (heading) {
      // The header around the title: the nearest block that also holds the due date or points.
      let el = heading;
      for (let up = heading.parentElement, i = 0; up && up !== scope && i < 5; up = up.parentElement, i++) {
        if (/\b(due|points? possible)\b/i.test(up.textContent) && up.textContent.length < 600) el = up;
      }
      return { el, where: 'afterend' };
    }
    return document.querySelector('#assignment_show') ? { el: document.querySelector('#assignment_show'), where: 'afterbegin' } : null;
  }

  let gone = false;   // put away (Not now, or nothing to prepare): stays out
  function place() {
    const a = anchorFor();
    if (!a) return false;
    host.classList.remove('floating');
    if (a.el.nextElementSibling !== host || a.where !== 'afterend') a.el.insertAdjacentElement(a.where, host);
    return true;
  }

  /** The newer view draws itself after load: wait for it, and come back if it redraws over the card. */
  function placeWhenReady() {
    if (place()) { keepPlaced(); return; }
    const t0 = Date.now();
    const obs = new MutationObserver(() => {
      if (place()) { obs.disconnect(); keepPlaced(); }
      else if (Date.now() - t0 > 10000) { obs.disconnect(); if (info) { host.classList.add('floating'); document.documentElement.appendChild(host); } }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }
  let kept = false;
  function keepPlaced() {
    if (kept) return;
    kept = true;
    new MutationObserver(() => { if (!host.isConnected && !gone) place(); }).observe(document.body, { childList: true, subtree: true });
  }

  /** Dark if the page around it is dark (Canvas's dark themes, Dark Reader). */
  function theme() {
    const rgb = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    const dark = rgb.length >= 3 && (rgb[3] === undefined || rgb[3] > 0) && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 110;
    root.querySelector('.card').classList.toggle('dark', dark);
  }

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
  let aim = '';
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
      const t = facts.targets(groups, assignmentId, weighted, scale || undefined);
      if (t && t.letters.length) {
        // The next grade up by default (B to B+); the student can pick any grade above, or keeping this one.
        const ups = t.letters.slice(1);
        if (!aim || !(t.all || t.letters).some(l => l.letter === aim)) aim = (ups[0] || t.letters[0]).letter;
        const all = t.all || t.letters;
        const chosen = all.find(l => l.letter === aim) || t.letters.find(l => l.letter === aim);
        const keep = chosen.letter === t.current;
        const below = all.indexOf(chosen) < all.findIndex(l => l.letter === t.current);
        // Type a letter; one that isn't on the scale goes back to what it was.
        const sel = document.createElement('input');
        sel.type = 'text'; sel.className = 'aim'; sel.value = aim; sel.maxLength = 3;
        sel.setAttribute('aria-label', 'Grade to aim for'); sel.setAttribute('autocomplete', 'off'); sel.spellcheck = false;
        sel.title = `Type a grade: ${all.map(l => l.letter).join(', ')}`;
        const commit = () => {
          const typed = sel.value.trim().toUpperCase().replace(/\s+/g, '').replace(/[–—−]/g, '-');
          const hit = all.find(l => l.letter.toUpperCase() === typed);
          if (hit && hit.letter !== aim) { aim = hit.letter; renderFacts(); const again = $('facts').querySelector('.aim'); if (again) again.focus(); }
          else sel.value = aim;
        };
        sel.addEventListener('change', commit);
        sel.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { sel.value = aim; sel.blur(); } });
        sel.addEventListener('focus', () => sel.select());
        // The score in points when Canvas gives the assignment's points ("20/25"), else a percent.
        const P = Number(assignment.points_possible) || 0;
        const step = P > 50 ? 1 : 0.5;
        const score = need => P ? `${Math.ceil(need * P / step - 1e-6) * step}/${P}` : `${Math.ceil(need * 100 - 1e-6)}%`;
        const line = [[keep ? 'To keep your ' : below ? 'To keep at least ' : 'To get ', ''], sel];
        if (chosen.need <= 0) line.push([keep || below ? ' you’re safe whatever you score on this' : ' you’re there whatever you score on this', '']);
        else if (chosen.need > 1) line.push([' you’d need ', ''], [score(chosen.need), 'b'], [' on this: more than full marks, so not on this one alone', '']);
        else line.push([' you need ', ''], [score(chosen.need), 'b'], [' on this', '']);
        items.push(line);
      }
    }
    $('facts').replaceChildren(...items.map(parts => {
      const li = document.createElement('li');
      for (const part of parts) {
        if (part instanceof Element) { li.append(part); continue; }
        const [t, tag] = part; const el = document.createElement(tag || 'span'); el.textContent = t; li.append(el);
      }
      return li;
    }));
  }

  /** The strip's left side. */
  function lead(...nodes) { $('lead').replaceChildren(mark(), ...nodes.filter(Boolean)); }
  const span = (cls, t) => { const s = document.createElement('span'); if (cls) s.className = cls; s.textContent = t; return s; };
  const sep = () => { const s = document.createElement('span'); s.className = 'sep wide'; s.setAttribute('aria-hidden', 'true'); return s; };
  let drawerOpen = false, drawerAuto = false;
  /** Details chevron: one drawer, closed by default (and on every new page). */
  function chevron() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'b ico chev'; b.innerHTML = ICON.chevron;
    b.setAttribute('aria-label', 'Details'); b.setAttribute('aria-controls', 'drawer'); b.setAttribute('aria-expanded', String(drawerOpen)); b.title = 'Details';
    b.addEventListener('click', () => { drawerOpen = !drawerOpen; $('drawer').hidden = !drawerOpen; b.setAttribute('aria-expanded', String(drawerOpen)); });
    return b;
  }
  const iconBtn = (icon, name, onClick) => { const b = btn(icon, '', onClick, 'b ico'); b.setAttribute('aria-label', name); b.title = name; return b; };
  const block = (head, lines, risk = false) => {
    const f = document.createDocumentFragment();
    const h = span(risk ? 'h risk' : 'h', head); f.append(h);
    for (const l of lines.filter(Boolean)) { if (l instanceof Node) f.append(l); else { const p = document.createElement('p'); p.textContent = l; f.append(p); } }
    return f;
  };

  /** Signed out (2026-12-05 rule): one Connect strip, no reads; "Not now" puts it away for two weeks on every page. */
  const SNOOZE = 'somaConnectSnoozedUntil';
  function renderSignedOut() {
    info = null; aim = '';
    $('body').hidden = true;
    $('out').hidden = false;
    $('outActions').replaceChildren(
      linkTo('', 'Connect Soma', CONNECT_URL, 'b primary'),
      btn('', 'Not now', async () => {
        try { await chrome.storage.local.set({ [SNOOZE]: Date.now() + 14 * 86400000 }); } catch { /* reloaded */ }
        gone = true; host.remove();
      }, 'b'),
    );
  }
  function showBody() { $('out').hidden = true; $('body').hidden = false; }

  /** "Today 4 PM". */
  const shortWhen = iso => whenLabel(iso).replace(', ', ' ');

  function renderInfo() {
    showBody();
    if (done()) return renderDone();
    const sch = info.schedule || null;
    const short = sch && sch.planned ? sch.short || 0 : 0;
    // A real deadline risk is never hidden behind the closed drawer: the range turns amber and the drawer opens once.
    if (short && !drawerAuto) { drawerAuto = true; drawerOpen = true; }
    renderDrawer(sch, short);
    infoGen++;
    renderTimer();
    if (!$('picker').hidden) renderPicker();
    announce();
  }

  /** The drawer: when it fits and its sittings · what it is worth · why this estimate. */
  function renderDrawer(sch, short) {
    const plan = [];
    if (info.todo) plan.push(info.nextAt ? `Next sitting ${whenLabel(info.nextAt)}` : info.todo.done ? 'Done in Soma' : 'In your Soma tasks; planned when Soma opens');
    else if (sch && sch.planned && sch.nextAt) plan.push(`Soma would start ${whenLabel(sch.nextAt)}`);
    else plan.push('Not planned yet');
    if (sch && sch.reason === 'calendar') plan.push('Your calendar couldn’t be read, so nothing moved.');
    const head = !sch || !sch.planned ? (info.todo ? 'In your Soma schedule' : 'Not in Soma yet') : short ? `${label(short)} won’t fit before it’s due` : 'Fits before it’s due';
    const actions = document.createElement('div'); actions.className = 'row';
    // Pick a time lives on the strip only (one control, one name).
    if (!info.todo) actions.append(btn('', 'Add to Soma schedule', add, 'text'));
    $('dPlan').replaceChildren(block(head, [...plan, actions.childNodes.length ? actions : null], !!short));
    renderFacts();
    const why = [(info.estimate.explanation || '') + (info.logged ? `. ${label(info.logged)} focused so far.` : '.'), linkTo('', 'Open Soma', `${SOMA}/dashboard`, 'text')];
    $('dWhy').replaceChildren(block(`Why ${info.estimate.range || label(info.estimate.minutes)}`, why));
    $('drawer').hidden = !drawerOpen;
  }

  // No Soma course for this Canvas course: the student says which (never a silent first pick).
  // Stage 5B (A): a Focus session running on this assignment already knows its course (active_timer), so
  // coming back to the page mid-session doesn't ask again; an added task knows it from todos.subject_id.
  const timerSubject = () => (isMine() && timer.subjectId ? { id: timer.subjectId, name: timer.subject || '' } : null);
  const picked = () => (pick.value && pick.value !== NEW ? { id: pick.value, name: (pick.selectedOptions[0] || {}).textContent || '' } : null);
  const courseOf = () => (info && info.subject) || timerSubject() || picked();
  const subjectId = () => (courseOf() || {}).id || '';
  const subjectName = () => (courseOf() || {}).name || '';
  const taskText = () => (info && info.todo && info.todo.text) || (assignment && assignment.name) || '';
  /** The running session is this assignment's: its task (stable id), or for an older session with no task, the same title. */
  const isMine = () => !!timer && (timer.todoId && info && info.todo ? timer.todoId === info.todo.id : timer.task === taskText());

  // The floating Focus timer (focus-pill.js) stays out of the way while this card shows the same session in view.
  let inView = true;
  self.somaPanelFocus = () => !!(info && timer && isMine() && host.isConnected && host.style.display !== 'none' && !$('body').hidden && inView);
  const announce = () => { try { document.dispatchEvent(new Event('soma-panel-focus')); } catch { /* old page */ } };
  try { new IntersectionObserver(es => { for (const e of es) inView = e.isIntersecting; announce(); }).observe(host); } catch { /* no observer: always counts as in view */ }

  const NEW = '__new';
  /** The compact course choice (Stage 5B option B), only when nothing knows the course yet. */
  function courseNeeded() {
    if (!info || info.subject || timerSubject()) return null;
    if (!pick.options.length) {
      const opt = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o; };
      pick.append(opt('', 'Course?'), ...info.subjects.map(s => opt(s.id, s.name)));
      const canvasName = course && course.name ? String(course.name).slice(0, 100) : '';
      if (canvasName) pick.append(opt(NEW, `New course: ${canvasName}`));
      pick.addEventListener('change', async () => {
        if (pick.value === NEW) {
          say('Adding the course…');
          const r = await send({ type: 'soma_course', name: canvasName });
          if (!r || !r.ok) { pick.value = ''; return failed(r); }
          const o = opt(r.id, r.name); pick.insertBefore(o, pick.lastChild); pick.value = r.id;
          say(`Added ${r.name} to your Soma courses.`);
        } else say('');
        // Choosing a course starts nothing by itself.
      });
    }
    return pick;
  }
  /** Course chosen, or ask for one. */
  const needCourse = () => { if (subjectId()) return false; say('Choose which Soma course this is first.'); pick.focus(); return true; };

  /** The strip: estimate · next sitting | Focus · Pick a time · Details — or, focusing, the clock and its controls. */
  // The 5-second poll re-renders only when something on the strip changed, so a button being clicked or
  // holding keyboard focus is never swapped out from under the student.
  let infoGen = 0, stripSig = '';
  function renderTimer() {
    if (!info) return;
    if (done()) return renderDone();
    const mine = isMine();
    const sig = JSON.stringify([infoGen, mine, !!timer, timer && timer.paused, timer && (timer.todoId || timer.task || timer.subject)]);
    if (sig === stripSig && $('acts').childNodes.length) { tick(); return; }
    stripSig = sig;
    const sch = info.schedule || null;
    const short = sch && sch.planned ? sch.short || 0 : 0;
    if (mine) {
      const d = document.createElement('span'); d.className = timer.paused ? 'dot paused' : 'dot'; d.setAttribute('aria-hidden', 'true');
      const c = span('clock', ''); c.id = 'clock'; c.setAttribute('role', 'timer'); c.setAttribute('aria-label', 'Focus time');
      lead(d, c, span('next', timer.paused ? 'Paused' : 'Focusing'));
      tick();
      const pr = timer.paused ? btn(ICON.play, 'Resume', () => void timerDo('resume'), 'b primary') : btn('', 'Pause', () => void timerDo('pause'));
      const stop = btn('', 'Stop and save', () => void timerDo('stop'));
      pr.classList.add('grow'); stop.classList.add('grow');
      $('acts').replaceChildren(pr, stop, chevron());
      $('live').textContent = timer.paused ? 'Focus paused' : 'Focusing';
      return;
    }
    const est = span(short ? 'est risk' : 'est', info.estimate.range || label(info.estimate.minutes));
    if (short) est.title = `${label(short)} won’t fit before it’s due`;
    const next = info.nextAt ? span('next wide', shortWhen(info.nextAt)) : null;
    lead(est, next && sep(), next, courseNeeded());
    // Another session is running (here or in Soma): it shows in the floating Focus timer, with its own controls.
    const focus = btn(ICON.play, 'Focus', () => { if (!needCourse()) void timerDo('start'); }, 'b primary grow');
    focus.setAttribute('aria-label', 'Start focusing');
    if (timer) { focus.disabled = true; focus.title = `Focus is running on ${timer.task || timer.subject || 'another task'}`; }
    $('acts').replaceChildren(focus, iconBtn(ICON.cal, 'Pick a time', togglePicker), chevron());
    $('live').textContent = '';
  }

  /** Handed in or done in Soma: the time it took and the score; no estimate or Focus. */
  function renderDone() {
    showBody();
    const logged = info ? info.logged : 0;
    const graded = handedIn() && (assignment.submission || {}).workflow_state === 'graded';
    const ok = span('ok', ''); ok.append(withIcon(ICON.check, 'Done'));
    lead(ok, sep(), span('next', `${logged ? `Took ${label(logged)}` : 'Not timed'}`), sep(), span('next', graded ? `Score ${scoreLabel()}` : scoreLabel()));
    $('acts').replaceChildren(...(isMine() ? [btn('', 'Stop and save', () => void timerDo('stop'))] : []), info ? linkTo('', 'Open Soma', `${SOMA}/dashboard`, 'b') : linkTo('', 'Connect Soma', CONNECT_URL, 'b'));
    $('drawer').hidden = true; $('picker').hidden = true;
    renderFacts();
  }

  function tick() {
    if (!timer || !$('clock')) return;
    const s = timer.paused ? timer.elapsed : timer.elapsed + Math.floor((Date.now() - timerAt) / 1000);
    $('clock').textContent = clock(Math.max(0, s));
  }

  async function add() {
    if (!assignment || needCourse()) return;
    say('Adding…');
    const r = await send({ type: 'soma_add', assignmentId, courseId, title: assignment.name, dueAt: assignment.due_at || null, subjectId: subjectId() || null, minutes: info ? info.estimate.minutes : null });
    if (!r || !r.ok) return failed(r);
    say(r.nextAt ? `Added. First sitting ${whenLabel(r.nextAt)}.` : assignment.due_at ? 'Added. Soma plans time for it before it’s due.' : 'Added to your Soma tasks.');
    await load();
  }

  // ── Pick a time ──────────────────────────────────────────────────────────
  function togglePicker() {
    if ($('picker').hidden && needCourse()) return;
    const open = $('picker').hidden;
    $('picker').hidden = !open;
    if (open) renderPicker();
  }

  /**
   * Pick a time: the shared three-day calendar (session-picker.js) with the
   * student's blocks and events, where they place this assignment's sessions.
   */
  function renderPicker() {
    const sch = info && info.schedule, cal = sch && sch.calendar;
    $('picker').replaceChildren();
    if (!self.somaSessionPicker) return;
    if (!cal) {
      const p = document.createElement('p'); p.className = 'msg';
      p.textContent = sch && sch.reason === 'calendar' ? 'Your calendar couldn’t be read, so your events aren’t shown here.' : 'Your other blocks couldn’t be loaded, so they aren’t shown here.';
      $('picker').append(p);
    }
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = cal ? cal.days : Array.from({ length: 14 }, (_, i) => { const d = new Date(+today + i * 86400000); return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, window: [480, 1380] }; });
    self.somaSessionPicker.mount($('picker'), {
      days, blocks: cal ? cal.blocks : [], sessions: cal ? cal.sessions : [],
      total: info ? info.estimate.minutes : 60,
      dark: root.querySelector('.card').classList.contains('dark'),
      onCancel: () => { $('picker').hidden = true; },
      onSave: async (sessions, { split }) => {
        const r = await send({ type: 'soma_sessions', assignmentId, courseId, title: assignment.name, dueAt: assignment.due_at || null, subjectId: subjectId() || null, sessions, split });
        if (!r || !r.ok) throw new Error((r && r.error) || 'Soma didn’t answer. Try again in a minute.');
        $('picker').hidden = true;
        say(sessions.length > 1 ? `${sessions.length} sessions set. First ${whenLabel(sessions[0].start)}.` : `Set for ${whenLabel(sessions[0].start)}.`);
        await load();
      },
    });
  }

  async function timerDo(action) {
    // Starting Focus records this assignment as a Soma task when it isn't one yet (Stage 5B, in the background's Add).
    const r = await send({ type: 'soma_timer', action, subjectId: subjectId(), subjectName: subjectName(), task: taskText(), ...(info && info.todo ? { todoId: info.todo.id } : { assignmentId, courseId, dueAt: assignment.due_at || null, minutes: info ? info.estimate.minutes : null }) });
    if (!r || !r.ok) return failed(r);
    if (action === 'start' && r.timer && r.timer.task !== taskText()) say('Another Focus session is already running.');
    else if (action === 'stop') say('Saved to Soma.');
    else say('');
    setTimer(r.timer);
    if (action === 'stop' || (action === 'start' && info && !info.todo)) await load();
  }

  /** This assignment as the canonical record every estimate path uses (canvas-meta.js). */
  const metaOf = () => {
    const grp = (groups || []).find(x => x && x.id === assignment.assignment_group_id);
    const M = self.somaCanvasMeta;
    return M ? M.forEstimate(M.fromApi(assignment, { host: location.host.toLowerCase(), courseId, courseName: course ? course.name : '', groupName: grp ? grp.name : '' })) : null;
  };

  function failed(r) {
    if (r && r.signedOut) { renderSignedOut(); return; }
    say((r && r.error) || 'Soma didn’t answer. Try again in a minute.');
  }

  function setTimer(t) { timer = t; timerAt = Date.now(); renderTimer(); announce(); }

  async function load() {
    const acct = await send({ type: 'soma_account' });
    if (!acct || !acct.ok || !acct.account) { forget(); return renderSignedOut(); }
    const r = await send({ type: 'soma_info', assignmentId, courseId, courseName: course ? course.name : '', title: assignment.name, meta: metaOf(), dueAt: assignment.due_at || null });
    if (!r || !r.ok) return failed(r);
    info = r;
    const t = await send({ type: 'soma_timer', action: 'get' });
    timer = t && t.ok ? t.timer : null; timerAt = Date.now();
    renderInfo();
  }

  // Soma's timer can change elsewhere (the app, a phone): check while this tab is in view.
  async function poll() {
    if (document.hidden || !info || host.style.display === 'none') return;
    const t = await send({ type: 'soma_timer', action: 'get' });
    if (t && t.ok) setTimer(t.timer);
    else if (t && t.signedOut) { forget(); renderSignedOut(); }
  }

  /** Signed in: read the assignment and course from Canvas, and fill the card. */
  let started = false;
  async function start() {
    if (started) return;
    started = true;
    try {
      [assignment, course, groups] = await Promise.all([
        canvas(`/api/v1/courses/${courseId}/assignments/${assignmentId}?include[]=submission`),
        canvas(`/api/v1/courses/${courseId}`).catch(() => null),
        canvas(`/api/v1/courses/${courseId}/assignment_groups?include[]=assignments&include[]=submission&per_page=100`).catch(() => null),
      ]);
    } catch { started = false; return; }
    if (!assignment || !assignment.name) return;
    // Nothing to prepare (participation, attendance): no card.
    if (facts && facts.noPrep(assignment)) { gone = true; host.remove(); return; }
    if (!Array.isArray(groups)) groups = null;
    // The course's own letter scale, if Canvas shares it with students.
    if (facts && course && course.grading_standard_id) {
      try {
        const all = await canvas(`/api/v1/courses/${courseId}/grading_standards`);
        const mine = Array.isArray(all) && all.find(s => s.id === course.grading_standard_id);
        if (mine) scale = facts.scaleFrom(mine.grading_scheme);
      } catch { /* Canvas's default scale */ }
    }
    if (!host.isConnected) placeWhenReady();
    await load();
  }

  /** Signed out, or another account: drop everything the card held for the last one. */
  function forget() {
    started = false;
    assignment = null; course = null; groups = null; scale = null; info = null; timer = null;
    pick.replaceChildren(); drawerOpen = false; drawerAuto = false; stripSig = '';
    $('picker').hidden = true; $('picker').replaceChildren();
    $('facts').replaceChildren();
    say('');
    announce();
  }

  (async () => {
    try {
      const { settings = {} } = await chrome.storage.local.get('settings');
      // Settings → "Soma card on assignment pages": on unless turned off.
      const show = on => { host.style.display = on ? '' : 'none'; announce(); };
      show(settings.card !== false);
      chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.settings) show((c.settings.newValue || {}).card !== false); });
    } catch { /* reloaded */ }
    theme();
    const acct = await send({ type: 'soma_account' });
    if (acct && acct.ok && acct.account) await start();
    else {
      let snoozed = false;
      try { snoozed = ((await chrome.storage.local.get(SNOOZE))[SNOOZE] || 0) > Date.now(); } catch { /* reloaded */ }
      if (!snoozed) { renderSignedOut(); placeWhenReady(); }
    }
    setInterval(tick, 1000);
    setInterval(() => void poll(), 5000);
    document.addEventListener('visibilitychange', () => void poll());
    // Signed in from another tab (Connect in Soma), signed out, or a different
    // account: the marker changes (soma-api.js keeps the session itself out of
    // reach of this script).
    try {
      chrome.storage.onChanged.addListener((c, area) => {
        if (area !== 'local' || !c.somaSignedIn) return;
        forget();
        if (c.somaSignedIn.newValue) { gone = false; void start(); }
        else { renderSignedOut(); if (!host.isConnected) placeWhenReady(); }
      });
    } catch { /* reloaded */ }
  })();
})();
