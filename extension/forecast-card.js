// The week's workload on the Canvas Dashboard (Stage 3, 2026-12-05): one
// compact card above the course cards (or the List View), from Soma's
// forecast. Shows; never decides: every number and risk comes from the
// background (forecast-service.js → src/lib/forecast.ts). This file only
// formats what it's given. Changes are made in Soma, never from Canvas.
//
// Run by chips.js's lifecycle (one debounced scan, stale answers dropped,
// Soma's own nodes ignored), so it is placed once per page and follows
// Canvas's client-side navigation. Signed out or switched off: removed.
// Everything shown is text, never HTML.

(() => {
  if (location.protocol !== 'https:' || window.top !== window || self.somaForecastCard) return;
  const ATTR = 'data-soma-chip';   // chips.js's marker: its observer ignores our nodes
  const SOMA = 'https://somastudy.app';
  const asset = p => { try { return chrome.runtime.getURL(p); } catch { return ''; } };

  /** Where it goes: above the course cards, else above the List View or the activity stream. */
  function anchor() {
    if (!document.querySelector('#dashboard, .ic-Dashboard-header')) return null;
    for (const sel of ['#DashboardCard_Container', '#dashboard-planner', '.PlannerApp', '#dashboard-activity']) {
      const el = document.querySelector(sel);
      if (el && el.parentElement) return { el, where: 'beforebegin' };
    }
    const head = document.querySelector('.ic-Dashboard-header');
    return head ? { el: head, where: 'afterend' } : null;
  }

  // ── Formatting only (the website's summary rounding: src/lib/estimator.ts via estimator.js) ──────────
  const E = self.somaEstimator || {};
  const h = m => (E.summaryDuration ? E.summaryDuration(m) : `${Math.round(m)}m`);
  const WDL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const clock = hhmm => { const [H, M] = hhmm.split(':').map(Number); return `${((H + 11) % 12) + 1}${M ? `:${String(M).padStart(2, '0')}` : ''} ${H < 12 ? 'AM' : 'PM'}`; };
  /** "Thu" within the coming week, else "Dec 15", in the account's time zone. */
  const dueDay = (iso, tz) => {
    try {
      const d = new Date(iso);
      return d.getTime() - Date.now() < 6 * 864e5 ? d.toLocaleDateString('en-US', { weekday: 'short', timeZone: tz }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: tz });
    } catch { return ''; }
  };
  const time = (iso, tz) => { try { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).replace(':00', ''); } catch { return ''; } };

  /** One short phrase for Soma's own suggestion (the same recommendations Insights previews and applies). */
  function recPhrase(r, tz) {
    if (!r) return '';
    if (r.kind === 'start-today' && r.slot) return `Starting today at ${time(r.slot.start, tz)} would help`;
    if (r.kind === 'split') return 'More, shorter sittings would help';
    if (r.kind === 'start-earlier') return 'Starting before the day you set would help';
    if (r.kind === 'more-hours' && r.hours && r.previousHours) {
      const later = r.hours.end !== r.previousHours.end;
      return `${later ? `Studying until ${clock(r.hours.end)}` : `Starting at ${clock(r.hours.start)}`} on ${WDL[r.weekday]} would help`;
    }
    return '';
  }

  /**
   * Stage 5B (approved E3): contextual only. Nothing when the week fits and the data is complete; one
   * actionable issue at a time otherwise. Overdue work is backlog (Tasks / Loose Ends), never an alert here.
   * Returns the issues in the order they're shown, each with a fingerprint "Not now" is kept against.
   */
  function issues(f) {
    const out = [];
    const tz = f.timezone;
    for (const r of f.risks || []) {
      if (r.overdue || (r.level !== 'at-risk' && r.level !== 'fits-if-quicker')) continue;
      const rec = (f.recommendations || []).find(x => x.taskTitle === r.title && recPhrase(x, tz)) || null;
      out.push({
        tone: 'warn', title: r.title, url: r.url || null,
        text: r.level === 'fits-if-quicker' ? ` fits before ${dueDay(r.dueAt, tz)} only if it goes quicker` : ` may not fit before ${dueDay(r.dueAt, tz)}`,
        sub: recPhrase(rec, tz), fp: `risk|${r.title}|${r.dueAt}|${r.level}|${Math.round((r.unallocatedMinutes || 0) / 30)}`,
      });
    }
    if (!out.length && f.status === 'over-capacity') {
      const rec = (f.recommendations || []).find(x => recPhrase(x, tz)) || null;
      out.push({ tone: 'warn', title: 'More work than open study time', text: ` this week (about ${h(f.unallocatedMinutes)} short)`, sub: recPhrase(rec, tz), fp: `over|${f.startDate}|${Math.round((f.unallocatedMinutes || 0) / 30)}` });
    }
    if (!out.length && f.data && !f.data.complete) {
      // Proportionate: only gaps that could hide a real risk get a line; small staleness stays silent.
      const d = f.data;
      const gap = d.canvas === 'none' ? 'No Canvas data has synced yet, so Canvas work may be missing from Soma’s week.'
        : d.calendar === 'failed' ? 'Your calendar didn’t load, so open study time may be less than Soma thinks.'
        : d.tasks === 'partial' ? 'Not all of your Soma tasks could be read just now.' : '';
      if (gap) out.push({ tone: 'muted', title: '', text: gap, sub: '', fp: `data|${d.canvas}|${d.calendar}|${d.tasks}|${f.startDate}` });
    }
    return out;
  }

  const CSS = `
    :host { all: initial; display: block; margin: 0 0 16px; }
    .alert {
      --bg: oklch(97.5% .02 70); --border: oklch(87% .05 70); --t1: oklch(22% .008 265); --t2: oklch(43% .008 265);
      --accent: oklch(55% .22 266); --accent-hover: oklch(50% .22 266); --on-accent: oklch(99% .003 265); --dot: oklch(62% .14 60); --hover: oklch(94% .025 70);
      font: 13.5px/1.4 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--t1);
      display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; padding: 8px 8px 8px 14px; min-height: 48px; box-sizing: border-box; width: 100%;
      background: var(--bg); border: 1px solid var(--border); border-radius: 10px;
    }
    .alert.muted { --bg: oklch(98.5% .003 265); --border: oklch(91% .006 265); --dot: oklch(60% .01 265); --hover: oklch(95% .005 265); }
    .alert.dark { --bg: oklch(30% .03 70); --border: oklch(42% .05 70); --t1: oklch(95% .004 265); --t2: oklch(80% .01 265); --accent: oklch(68% .16 266); --accent-hover: oklch(73% .16 266); --on-accent: oklch(18% .01 265); --dot: oklch(78% .14 70); --hover: oklch(35% .035 70); }
    .alert.dark.muted { --bg: oklch(27% .008 265); --border: oklch(38% .011 265); --dot: oklch(68% .01 265); --hover: oklch(32% .01 265); }
    * { box-sizing: border-box; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dot); flex: none; }
    .what { flex: 1 1 260px; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
    .what b { font-weight: 600; }
    .what a { color: inherit; font-weight: 600; text-decoration: none; }
    .what a:hover { text-decoration: underline; }
    .sub { color: var(--t2); font-size: 13px; }
    .more { color: var(--t2); font-size: 12.5px; white-space: nowrap; }
    .acts { display: flex; align-items: center; gap: 4px; margin-left: auto; flex: none; }
    .go { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 8px; background: var(--accent); color: var(--on-accent); font-weight: 500; text-decoration: none; white-space: nowrap; }
    .go:hover { background: var(--accent-hover); }
    .muted .go { background: none; color: var(--accent); padding: 0 8px; }
    .muted .go:hover { background: var(--hover); }
    .later { font: inherit; font-weight: 500; height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--t2); cursor: pointer; white-space: nowrap; }
    .later:hover { background: var(--hover); color: var(--t1); }
    a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  `;

  let host = null, shown = '';
  const isDark = () => {
    const rgb = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    return rgb.length >= 3 && (rgb[3] === undefined || rgb[3] > 0) && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 110;
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // "Not now", per issue: kept in this browser until that risk changes (its fingerprint), at most 30 kept.
  const NOT_NOW = 'forecastNotNow';
  async function notNowList() { try { const v = (await chrome.storage.local.get(NOT_NOW))[NOT_NOW]; return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } }
  async function notNow(fp) { try { const list = (await notNowList()).filter(x => x !== fp); list.push(fp); await chrome.storage.local.set({ [NOT_NOW]: list.slice(-30) }); } catch { /* reloaded */ } }

  /** Draws the one issue (or nothing). Returns whether anything is shown. */
  function render(issue, rest, onLater) {
    const root = host.shadowRoot;
    root.innerHTML = `<style>${CSS}</style>`;
    const box = el('div', `alert${issue.tone === 'muted' ? ' muted' : ''}${isDark() ? ' dark' : ''}`);
    box.setAttribute('role', 'status');
    box.setAttribute('aria-label', 'Soma: this week');
    const dot = el('span', 'dot'); dot.setAttribute('aria-hidden', 'true');
    const what = el('div', 'what');
    const line = el('span');
    if (issue.title) {
      const name = issue.url ? el('a', null, issue.title) : el('b', null, issue.title);
      if (issue.url) name.href = issue.url;
      line.append(name);
    }
    line.append(document.createTextNode(issue.text));
    what.append(line);
    if (issue.sub) what.append(el('span', 'sub', issue.sub));
    if (rest) what.append(el('span', 'more', `+${rest} more in Soma`));
    const acts = el('div', 'acts');
    // Changes are previewed and made in Soma (Insights), never from Canvas.
    const go = el('a', 'go', issue.tone === 'muted' ? 'Open Soma' : 'Review in Soma');
    go.href = `${SOMA}/insights#workload`; go.target = '_blank'; go.rel = 'noopener';
    const later = el('button', 'later', 'Not now'); later.type = 'button';
    later.addEventListener('click', onLater);
    acts.append(go, later);
    box.append(dot, what, acts);
    root.append(box);
  }

  /**
   * Place or refresh the card. `ask` sends the background request; `current`
   * says whether this scan is still the latest (navigation, sign-out).
   */
  async function update(ask, current) {
    const at = anchor();
    if (!at) { clear(); return; }
    const reply = await ask({ type: 'soma_forecast' });
    if (!current()) return;
    if (reply && reply.signedOut) { clear(); return; }
    // Signed out on Soma's side (no forecast): nothing personal stays on the page.
    if (reply && reply.ok && !reply.forecast) { clear(); return; }
    const f = reply && reply.ok ? reply.forecast : null;
    // Couldn't be worked out, or nothing worth a word: no card (the week view lives in Soma).
    const all = f ? issues(f) : [];
    const skipped = new Set(all.length ? await notNowList() : []);
    if (!current()) return;
    const open = all.filter(i => !skipped.has(i.fp));
    const where = anchor();
    if (!open.length || !where) { clear(); return; }
    if (!host || !host.isConnected) {
      host = document.createElement('div');
      host.setAttribute(ATTR, 'forecast');
      host.setAttribute('data-soma-forecast', '');
      host.attachShadow({ mode: 'open' });
    }
    // Keep it where Canvas's layout wants it (idempotent: one card, moved not duplicated).
    if (where.where === 'beforebegin' ? host.nextElementSibling !== where.el : host.previousElementSibling !== where.el) where.el.insertAdjacentElement(where.where, host);
    for (const extra of document.querySelectorAll('[data-soma-forecast]')) if (extra !== host) extra.remove();
    show(open);
  }

  /** The first issue not put off; "Not now" moves to the next real one, or leaves nothing. */
  function show(open) {
    if (!open.length) { clear(); return; }
    // Same answer as on screen: left alone (no flicker, focus kept).
    const key = JSON.stringify([open[0], open.length, isDark()]);
    if (key === shown && host && host.shadowRoot.childNodes.length) return;
    shown = key;
    render(open[0], open.length - 1, async () => { await notNow(open[0].fp); show(open.slice(1)); });
  }

  function clear() {
    for (const n of document.querySelectorAll('[data-soma-forecast]')) n.remove();
    host = null; shown = '';
  }

  self.somaForecastCard = { update, clear, anchor };
})();
