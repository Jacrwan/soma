// Soma time estimates across Canvas (Stage 2, 2026-12-05): a small range
// beside each assignment on the Dashboard To Do list, the Dashboard List View
// (Planner, with each day's total), a course's Assignments page (with the
// next seven days' total) and the Calendar (agenda rows and an event's
// details; the month grid has no room).
//
// Signed in to Soma only. Signed out it does nothing at all: no Canvas
// reads, no chips, no prompts (the Soma card keeps its Connect link).
//
// Who does what:
// - Surfaces (below): find assignment links on the page and say where a chip
//   goes. They never read Soma or work out a length.
// - canvas-meta.js: reads the assignments from Canvas's own API (the page is
//   only used to find which rows are assignments) into the canonical record.
// - The background (soma-api.js estimateBatch): one request per scan, the
//   student's history read at most once, each assignment estimated once by
//   the shared estimator. Only ranges and explanations come back.
// - estimator.js (the app's own, bundled): isOutstanding (which assignments
//   count), workloadTotal (day and week totals), formatRange (the text).
// - The chip renderer: one look everywhere, a button that shows why.
//
// Everything Canvas or Soma returns is shown as text, never as HTML.

(() => {
  if (location.protocol !== 'https:' || window.top !== window || window.__somaChips) return;
  if (!document.querySelector('#application.ic-app, .ic-app, #application')) return;
  const E = self.somaEstimator, M = self.somaCanvasMeta;
  if (!E || !M) return;
  window.__somaChips = true;

  const origin = location.origin;
  const ATTR = 'data-soma-chip';
  const send = msg => { try { return chrome.runtime.sendMessage(msg).catch(() => null); } catch { return Promise.resolve(null); } };

  // ── Surfaces: where assignments are listed, and where a chip goes ─────────
  // Classic and newer Canvas markup. Fixtures: tests/fixtures/canvas/*.html.
  const SURFACES = [
    { name: 'todo', containers: ['.Sidebar__TodoListContainer', '#planner-todosidebar-item-list', '.to-do-list', '[data-testid="ToDoSidebar"]'] },
    { name: 'planner', containers: ['#dashboard-planner', '.PlannerApp'], day: '[class*="Day-styles__root"], .planner-day', heading: 'h2, h3' },
    { name: 'assignments', containers: ['#ag-list', '#assignment_group_list'], summary: true },
    // The month and week grids (.fc-event) are too tight; an event's details and the agenda list have room.
    { name: 'calendar', containers: ['#calendar-app .agenda-wrapper', '.agenda-event__list', '.event-details', '#event-details-trap-focus'], skip: '.fc-event' },
  ];

  /** Assignment links on the page, per surface: [{ surface, anchor, link }]. */
  function collect() {
    const rows = [];
    const seen = new Set();
    for (const s of SURFACES) {
      for (const sel of s.containers) for (const box of document.querySelectorAll(sel)) {
        for (const a of box.querySelectorAll('a[href]')) {
          if (seen.has(a) || a.closest(`[${ATTR}]`) || (s.skip && a.closest(s.skip))) continue;
          const link = M.linkOf(a.getAttribute('href'), origin);
          if (!link) continue;
          seen.add(a);
          rows.push({ surface: s, anchor: a, link });
        }
      }
    }
    return rows;
  }

  // ── The chip (one renderer for every surface) ────────────────────────────
  const CLOCK = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const CSS = `
    :host { all: initial; display: inline-block; position: relative; vertical-align: middle; margin: 0 4px 0 6px; font: 12px/1.3 system-ui, -apple-system, 'Segoe UI', sans-serif; }
    :host(.block) { display: block; margin: 0 0 12px; }
    :host(.under) { display: block; margin: 4px 0 0; }
    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; min-height: 20px; border-radius: 999px;
      border: 1px solid oklch(86% .008 265); background: oklch(97.5% .004 265); color: oklch(38% .01 265); cursor: pointer; white-space: nowrap; font-variant-numeric: tabular-nums; }
    button:hover { background: oklch(94.5% .006 265); }
    button:focus-visible { outline: 2px solid oklch(55% .2 266); outline-offset: 2px; }
    button.set { border-style: dashed; }
    button.total { font-weight: 600; }
    .pop { position: absolute; left: 0; top: calc(100% + 4px); z-index: 2147483000; width: max-content; max-width: 260px; white-space: normal;
      padding: 8px 10px; border-radius: 8px; background: oklch(25% .01 265); color: oklch(97% .004 265); box-shadow: 0 6px 20px oklch(15% .01 265 / .2); font-size: 12px; line-height: 1.4; }
    .pop[hidden] { display: none; }
    .dark button { border-color: oklch(42% .01 265); background: oklch(30% .008 265); color: oklch(88% .006 265); }
    .dark button:hover { background: oklch(34% .01 265); }
    .dark .pop { background: oklch(94% .004 265); color: oklch(22% .008 265); }
  `;
  let dark = null;
  const isDark = () => {
    if (dark !== null) return dark;
    const rgb = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    dark = rgb.length >= 3 && (rgb[3] === undefined || rgb[3] > 0) && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 110;
    return dark;
  };

  /**
   * A chip: `text` on a button, `why` revealed by click, Enter or Space
   * (never hover only), closed by Escape or leaving it. `variant`: '' |
   * 'set' (a length the student set) | 'total'.
   */
  function chip(key, view) {
    const host = document.createElement('span');
    host.setAttribute(ATTR, key);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><span class="wrap"><button type="button" aria-expanded="false"></button><span class="pop" role="note" hidden></span></span>`;
    const btn = root.querySelector('button'), pop = root.querySelector('.pop');
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); const open = pop.hidden; pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
    btn.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    btn.addEventListener('blur', close);
    // Rows that open on click (the Planner) shouldn't open when the chip is pressed.
    for (const t of ['mousedown', 'pointerdown', 'mouseup']) host.addEventListener(t, e => e.stopPropagation());
    update(host, view);
    return host;
  }
  function update(host, view) {
    const root = host.shadowRoot, btn = root.querySelector('button'), pop = root.querySelector('.pop');
    root.querySelector('.wrap').classList.toggle('dark', isDark());
    btn.className = view.variant || '';
    btn.innerHTML = CLOCK;
    const t = document.createElement('span');
    t.textContent = view.text;
    btn.appendChild(t);
    btn.setAttribute('aria-label', view.label);
    pop.textContent = view.why;
    host.dataset.text = view.text;
  }

  /** A row's chip view, from the background's result. */
  function viewOf(res) {
    if (res.kind === 'set') return { variant: 'set', text: `Set ${res.range}`, label: `Your length in Soma: ${res.range}. Show details`, why: 'The length you set in Soma.' };
    const range = E.formatRange({ lowerMinutes: res.lower, upperMinutes: res.upper });
    return { variant: '', text: range, label: `Estimated time ${range}. Show why`, why: `Estimate, not a deadline. ${res.explanation}.` };
  }

  // ── Placing and removing ──────────────────────────────────────────────────
  const placed = new Map(); // anchor → host
  const totals = new Map(); // container element → host

  function put(anchor, key, view) {
    let host = placed.get(anchor);
    if (!host || !host.isConnected || host.previousElementSibling !== anchor) {
      if (host) host.remove();
      // A chip left from an earlier render of this row (same parent): reuse, never a second.
      const stray = anchor.nextElementSibling && anchor.nextElementSibling.getAttribute && anchor.nextElementSibling.getAttribute(ATTR) === key ? anchor.nextElementSibling : null;
      host = stray || chip(key, view);
      if (!stray) anchor.insertAdjacentElement('afterend', host);
      placed.set(anchor, host);
    }
    if (host.dataset.text !== view.text) update(host, view);
    return host;
  }

  function putTotal(container, where, key, view, how) {
    let host = totals.get(container);
    if (!host || !host.isConnected) {
      host = chip(key, { ...view, variant: 'total' });
      if (how === 'block') host.classList.add('block');
      where(host);
      totals.set(container, host);
    }
    if (host.dataset.text !== view.text) update(host, { ...view, variant: 'total' });
    return host;
  }

  function clearAll() {
    for (const h of placed.values()) h.remove();
    for (const h of totals.values()) h.remove();
    placed.clear(); totals.clear();
    for (const h of document.querySelectorAll(`[${ATTR}]:not([data-soma-forecast])`)) h.remove();
  }

  const hours = (lo, hi) => E.formatRange({ lowerMinutes: lo, upperMinutes: hi });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function render(rows, metaOf, results) {
    const now = Date.now();
    const keep = new Set(), keepTotals = new Set();
    const ranged = []; // rows with a range and still to do
    for (const r of rows) {
      const meta = metaOf.get(r);
      const res = meta && results[`${meta.courseId}:${meta.assignmentId}`];
      if (!meta || !res || res.kind === 'error' || res.kind === 'done') continue;
      if (!E.isOutstanding({ ...meta, todoDone: false }, now)) continue;
      keep.add(put(r.anchor, E.assignmentKey(meta), viewOf(res)));
      ranged.push({ r, meta, res });
    }
    const item = ({ meta, res }) => ({ key: E.assignmentKey(meta), lowerMinutes: res.lower, upperMinutes: res.upper, dueAt: meta.dueAt, outstanding: true });

    // Planner: each day's assignments, added up (work due that day, not a plan for it).
    const days = new Map();
    for (const x of ranged) {
      if (x.r.surface.name !== 'planner') continue;
      const day = x.r.anchor.closest(x.r.surface.day);
      if (day) days.set(day, [...(days.get(day) || []), x]);
    }
    for (const [day, list] of days) {
      const t = E.workloadTotal(list.map(item));
      const heading = day.querySelector(list[0].r.surface.heading);
      if (!t.count || !heading) continue;
      const text = `${hours(t.lowerMinutes, t.upperMinutes)} due`;
      keepTotals.add(putTotal(day, h => heading.appendChild(h), `day|${t.count}`, {
        text, label: `About ${hours(t.lowerMinutes, t.upperMinutes)} of estimated work for ${plural(t.count, 'assignment')} due this day. Show details`,
        why: `Estimated work for ${plural(t.count, 'assignment')} due this day, added up. Not a study plan: work can be done earlier.`,
      }));
    }

    // A course's Assignments page: what's due in the next 7 days.
    const list = ranged.filter(x => x.r.surface.name === 'assignments');
    const box = list.length && document.querySelector('#ag-list, #assignment_group_list');
    if (box) {
      const week = now + 7 * 86400000;
      const t = E.workloadTotal(list.map(item), due => { const d = Date.parse(due); return d >= now && d <= week; });
      if (t.count) {
        keepTotals.add(putTotal(box, h => box.insertAdjacentElement('beforebegin', h), 'week', {
          text: `Due in the next 7 days: ${hours(t.lowerMinutes, t.upperMinutes)} of work`,
          label: `Due in the next 7 days: about ${hours(t.lowerMinutes, t.upperMinutes)} of estimated work across ${plural(t.count, 'assignment')}. Show details`,
          why: `Estimated work for ${plural(t.count, 'assignment')} due in the next 7 days, each counted once. It's the work due, not the time you have.`,
        }, 'block'));
      }
    }

    for (const [a, h] of placed) if (!keep.has(h)) { h.remove(); placed.delete(a); }
    for (const [c, h] of totals) if (!keepTotals.has(h)) { h.remove(); totals.delete(c); }
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────
  let gen = 0, timer = 0, running = false, again = false;

  async function run() {
    if (running) { again = true; return; }
    running = true;
    const mine = ++gen;
    try {
      const { somaSignedIn, settings = {} } = await chrome.storage.local.get(['somaSignedIn', 'settings']);
      // The Dashboard's workload card (forecast-card.js): its own switch, same lifecycle.
      const FC = self.somaForecastCard;
      if (FC) {
        if (!somaSignedIn || settings.forecast === false) FC.clear();
        else FC.update(send, () => mine === gen).catch(() => { /* Canvas stays as it was */ });
      }
      // Signed out or turned off: nothing read, nothing shown.
      if (!somaSignedIn || settings.chips === false) { clearAll(); return; }
      const rows = collect();
      if (!rows.length) { render([], new Map(), {}); return; }
      const byCourse = await M.forCourses(origin, rows.map(r => r.link.courseId));
      if (mine !== gen) return;
      const metaOf = new Map(rows.map(r => [r, M.find(byCourse, r.link)]));
      const unique = new Map();
      for (const m of metaOf.values()) if (m) unique.set(`${m.courseId}:${m.assignmentId}`, M.forEstimate(m));
      if (!unique.size) { render(rows, metaOf, {}); return; }
      const reply = await send({ type: 'soma_estimates', items: [...unique.values()] });
      // Navigated, signed out or turned off meanwhile: this answer is stale.
      if (mine !== gen) return;
      if (!reply || !reply.ok) { if (reply && reply.signedOut) clearAll(); return; } // never a made-up length
      render(rows, metaOf, reply.results || {});
    } catch { /* Canvas or Soma unreachable: leave the page as Canvas drew it */ }
    finally {
      running = false;
      if (again) { again = false; schedule(); }
    }
  }

  function schedule(ms = 250) { clearTimeout(timer); timer = setTimeout(run, ms); }
  /** Stop what's in flight (sign-out, account change, setting off): its answer is dropped. */
  const invalidate = () => { gen++; };

  // Our own chips changing the page doesn't count as Canvas changing it.
  const ours = n => n.nodeType === 1 && (n.hasAttribute(ATTR) || !!n.closest?.(`[${ATTR}]`));
  const observer = new MutationObserver(list => {
    for (const m of list) {
      if (ours(m.target)) continue;
      const nodes = [...m.addedNodes, ...m.removedNodes];
      if (nodes.length && nodes.every(n => n.nodeType !== 1 || n.hasAttribute?.(ATTR))) continue;
      dark = null;
      return schedule();
    }
  });
  // The body, not #application: Canvas's client-side pages can replace the app's
  // root. Scans are debounced, ignore Soma's own nodes and only look inside the
  // four surfaces' containers.
  observer.observe(document.body, { childList: true, subtree: true });

  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.somaSignedIn) { invalidate(); M.forget(); clearAll(); if (self.somaForecastCard) self.somaForecastCard.clear(); schedule(0); }
    else if (c.settings || c.somaEstimatesRev) { invalidate(); schedule(0); }
    // Canvas synced: the workload card asks again (the background dropped its forecast); chips keep theirs.
    else if (c.snapshots) schedule(0);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
  window.addEventListener('popstate', () => schedule());
  window.addEventListener('hashchange', () => schedule());

  schedule(0);
  window.__somaChipsApi = { run, collect, clearAll };
})();
