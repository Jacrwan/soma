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

  // ── Formatting only ──────────────────────────────────────────────────────
  const h = m => { m = Math.max(0, Math.round(m)); if (m < 60) return `${Math.max(5, Math.round(m / 5) * 5)}m`; const r = Math.round(m / 15) * 15; return `${Math.floor(r / 60)}h${r % 60 ? ` ${r % 60}m` : ''}`; };
  const range = (lo, hi) => { const a = h(lo), b = h(hi); return a === b ? a : `${a}–${b}`; };
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WDL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const dayOf = ymd => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const monthDay = ymd => dayOf(ymd).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const span = (a, b) => { const x = monthDay(a), y = monthDay(b); return x.split(' ')[0] === y.split(' ')[0] ? `${x}–${y.split(' ')[1]}` : `${x}–${y}`; };
  const clock = hhmm => { const [H, M] = hhmm.split(':').map(Number); return `${((H + 11) % 12) + 1}${M ? `:${String(M).padStart(2, '0')}` : ''} ${H < 12 ? 'AM' : 'PM'}`; };
  const when = (iso, tz) => { try { const d = new Date(iso); return `${d.toLocaleDateString('en-US', { weekday: 'short', timeZone: tz })} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz })}`; } catch { return ''; } };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function statusLine(f) {
    const n = f.risks.filter(r => !r.overdue && (r.level === 'at-risk' || r.level === 'fits-if-quicker')).length;
    if (f.status === 'over-capacity') return { tone: 'warn', text: 'More work than open study time' };
    if (f.status === 'deadline-risk') return { tone: 'warn', text: n ? `${plural(n, 'assignment')} may not fit before ${n === 1 ? 'it’s' : 'they’re'} due` : 'Some work is overdue' };
    if (f.status === 'incomplete') return { tone: 'muted', text: 'Based on partial information' };
    if (f.status === 'empty') return { tone: 'ok', text: 'Nothing due this week' };
    return { tone: 'ok', text: 'Fits in your study time' };
  }
  function riskLine(r, tz) {
    const due = when(r.dueAt, tz);
    if (r.level === 'overdue') return `Overdue · about ${range(r.remainingRange.lowerMinutes, r.remainingRange.upperMinutes)} left${r.outside ? ' · not in this week’s total' : ''}`;
    if (r.level === 'not-planned') return `Not on Soma’s plan · about ${range(r.remainingRange.lowerMinutes, r.remainingRange.upperMinutes)}, due ${due}`;
    if (r.level === 'needs-review') return 'Past its estimate and still open: check how much is left';
    if (r.level === 'self-planned') return `You plan this one · about ${h(r.unallocatedMinutes)} not planned before ${due}`;
    if (r.level === 'fits-if-quicker') return `Fits before ${due} only if it goes quicker than planned`;
    return `About ${h(r.unallocatedMinutes)} can’t be planned before ${due}`;
  }
  function recLine(r) {
    const gain = `could free about ${h(r.reducedMinutes)} before deadlines`;
    if (r.kind === 'start-today' && r.slot) return `Start ${r.taskTitle} today at ${new Date(r.slot.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}: ${gain}`;
    if (r.kind === 'split') return `Let Soma split ${r.taskTitle} into more sittings: ${gain}`;
    if (r.kind === 'start-earlier') return `Let ${r.taskTitle} start before the day you set: ${gain}`;
    if (r.kind === 'more-hours' && r.hours && r.previousHours) {
      const later = r.hours.end !== r.previousHours.end;
      return `${later ? `Study until ${clock(r.hours.end)}` : `Start at ${clock(r.hours.start)}`} on ${WDL[r.weekday]} (now ${later ? clock(r.previousHours.end) : clock(r.previousHours.start)}): ${gain}`;
    }
    return '';
  }
  function notes(d) {
    const out = [];
    if (d.calendar === 'failed') out.push('Your calendar didn’t load, so open time is a best case.');
    if (d.calendar === 'stale') out.push('Your calendar didn’t load just now: its last read is used.');
    if (d.calendar === 'none') out.push('No calendar connected: events outside Soma aren’t included.');
    if (d.canvas === 'partial') out.push('Some Canvas courses couldn’t be read in full.');
    if (d.canvas === 'stale') out.push('Canvas data is out of date: it refreshes as you browse Canvas.');
    if (d.canvas === 'none') out.push('No Canvas data synced yet: only your Soma tasks are counted.');
    if (d.tasks === 'partial' || d.history === 'partial') out.push('Not all of your Soma data could be read.');
    if (d.availability === 'assumed') out.push('Using Soma’s default study hours (8 AM–11 PM). Set yours in Soma.');
    if (d.needsReview) out.push(`${plural(d.needsReview, 'task')} past ${d.needsReview === 1 ? 'its' : 'their'} estimate ${d.needsReview === 1 ? 'isn’t' : 'aren’t'} counted until you check what’s left.`);
    if (d.overdue) out.push(`${plural(d.overdue, 'overdue item')} Soma doesn’t plan ${d.overdue === 1 ? 'isn’t' : 'aren’t'} in this week’s total${d.overdueAmbiguous ? ` (${d.overdueAmbiguous} may be closed on Canvas)` : ''}.`);
    if (d.carry) out.push('Unfinished work from earlier blocks is included; Soma plans it again when the app next opens.');
    if (d.undated) out.push(`${plural(d.undated, 'item')} with no due date ${d.undated === 1 ? 'isn’t' : 'aren’t'} counted.`);
    return out;
  }

  const CSS = `
    :host { all: initial; display: block; margin: 0 0 20px; }
    .card {
      --bg: oklch(99% .003 265); --bg3: oklch(95.5% .005 265); --border: oklch(91% .006 265);
      --t1: oklch(22% .008 265); --t2: oklch(43% .008 265); --t3: oklch(52% .006 265);
      --accent: oklch(55% .22 266); --warn: oklch(52% .15 55); --warn-bg: oklch(95% .035 70); --ok: oklch(50% .16 145);
      font: 14px/1.45 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--t1);
      background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 14px 20px; box-sizing: border-box; width: 100%;
    }
    .card.dark {
      --bg: oklch(27% .008 265); --bg3: oklch(32% .01 265); --border: oklch(38% .011 265);
      --t1: oklch(95% .004 265); --t2: oklch(78% .008 265); --t3: oklch(68% .008 265);
      --accent: oklch(68% .16 266); --warn: oklch(78% .14 70); --warn-bg: oklch(33% .04 70); --ok: oklch(72% .15 145);
    }
    * { box-sizing: border-box; }
    .top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
    .title { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 15px; letter-spacing: -.3px; }
    .title img { width: 16px; height: 16px; border-radius: 4px; align-self: center; }
    .dates { color: var(--t3); font-size: 13px; font-weight: 400; }
    .status { margin-left: auto; font-size: 13px; font-weight: 600; }
    .status.warn { color: var(--warn); } .status.ok { color: var(--ok); } .status.muted { color: var(--t2); }
    .figures { display: flex; flex-wrap: wrap; gap: 4px 20px; margin: 8px 0 0; color: var(--t2); font-size: 13px; }
    .figures b { color: var(--t1); font-weight: 600; font-variant-numeric: tabular-nums; }
    .bar { position: relative; height: 6px; border-radius: 3px; background: var(--bg3); margin: 10px 0 2px; overflow: hidden; }
    .bar i { position: absolute; top: 0; bottom: 0; left: 0; background: var(--accent); border-radius: 3px; }
    .bar i.over { background: var(--warn); }
    .legend { color: var(--t3); font-size: 12px; }
    .more { all: unset; display: inline-flex; align-items: center; gap: 4px; margin-top: 8px; color: var(--accent); font-size: 13px; font-weight: 600; cursor: pointer; border-radius: 4px; }
    .more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .more svg { transition: transform .2s cubic-bezier(.22, 1, .36, 1); }
    .more[aria-expanded="true"] svg { transform: rotate(180deg); }
    .details[hidden] { display: none; }
    .details { margin-top: 4px; }
    h3 { all: unset; display: block; margin: 14px 0 6px; font-size: 12px; font-weight: 600; color: var(--t3); text-transform: uppercase; letter-spacing: .4px; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { padding: 6px 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: 0; }
    .name { font-weight: 600; color: var(--t1); text-decoration: none; }
    a.name:hover { text-decoration: underline; }
    a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
    .sub { display: block; color: var(--t2); font-size: 13px; }
    .course { color: var(--t3); font-weight: 400; }
    .courses li { display: flex; justify-content: space-between; gap: 12px; }
    .courses span:last-child { font-variant-numeric: tabular-nums; color: var(--t2); white-space: nowrap; }
    .note { color: var(--t2); font-size: 12px; margin: 8px 0 0; }
    .fine { color: var(--t3); font-size: 12px; margin: 12px 0 0; }
    .soma { color: var(--accent); font-weight: 600; text-decoration: none; }
    .soma:hover { text-decoration: underline; }
    @media (max-width: 640px) { .card { padding: 12px 14px; } .status { margin-left: 0; width: 100%; } }
    @media (prefers-reduced-motion: reduce) { .more svg { transition: none; } }
  `;
  const CHEVRON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

  let host = null, open = false, shown = '';
  const isDark = () => {
    const rgb = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    return rgb.length >= 3 && (rgb[3] === undefined || rgb[3] > 0) && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 110;
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function render(f) {
    const root = host.shadowRoot;
    root.innerHTML = `<style>${CSS}</style>`;
    const card = el('section', `card${isDark() ? ' dark' : ''}`);
    card.setAttribute('aria-label', 'Your workload this week, from Soma');
    const top = el('div', 'top');
    const title = el('div', 'title');
    const icon = asset('icons/icon-32.png');
    if (icon) { const img = el('img'); img.src = icon; img.alt = ''; title.append(img); }
    title.append(el('span', null, 'This week'));
    if (f) title.append(el('span', 'dates', span(f.startDate, f.endDate)));
    top.append(title);
    card.append(top);
    if (!f) {
      // Couldn't be worked out: said plainly, not shown as "nothing due".
      top.append(el('span', 'status muted', 'Couldn’t load your workload'));
      card.append(el('p', 'note', 'Soma didn’t answer just now. This card tries again as you use Canvas.'));
      root.append(card);
      return;
    }
    const s = statusLine(f);
    const st = el('span', `status ${s.tone}`, s.text);
    st.setAttribute('role', 'status');
    top.append(st);

    const figs = el('div', 'figures');
    const fig = (label, value) => { const p = el('span'); p.append(document.createTextNode(`${label} `), el('b', null, value)); return p; };
    figs.append(fig('Work', f.planningMinutes ? `about ${range(f.workloadRange.lowerMinutes, f.workloadRange.upperMinutes)}` : 'none'));
    figs.append(fig('Open study time', f.data.calendar === 'failed' ? `up to ${h(f.availableMinutes)}` : h(f.availableMinutes)));
    if (f.unallocatedMinutes) figs.append(fig('Can’t be planned before due', `about ${h(f.unallocatedMinutes)}`));
    card.append(figs);

    if (f.planningMinutes) {
      // Planned work against open time; a second colour for what doesn't fit before its deadline.
      const cap = Math.max(f.availableMinutes, f.planningMinutes, 1);
      const bar = el('div', 'bar');
      bar.setAttribute('aria-hidden', 'true');
      const a = el('i'); a.style.width = `${(f.scheduledMinutes / cap) * 100}%`; bar.append(a);
      if (f.unallocatedMinutes) { const b = el('i', 'over'); b.style.left = `${(f.scheduledMinutes / cap) * 100}%`; b.style.width = `${(f.unallocatedMinutes / cap) * 100}%`; bar.append(b); }
      card.append(bar);
      card.append(el('div', 'legend', `${h(f.scheduledMinutes)} planned of ${h(f.availableMinutes)} open${f.unallocatedMinutes ? ` · ${h(f.unallocatedMinutes)} doesn’t fit` : ''}`));
    }
    const shortNotes = notes(f.data);
    if (!f.data.complete && shortNotes.length) card.append(el('p', 'note', shortNotes[0]));

    const more = el('button', 'more');
    more.type = 'button';
    const details = el('div', 'details');
    details.id = 'soma-forecast-details';
    more.setAttribute('aria-controls', details.id);
    more.setAttribute('aria-expanded', String(open));
    more.append(el('span', null, open ? 'Hide details' : 'Details'));
    more.insertAdjacentHTML('beforeend', CHEVRON);
    details.hidden = !open;
    more.addEventListener('click', () => {
      open = !open; details.hidden = !open; more.setAttribute('aria-expanded', String(open));
      more.firstChild.textContent = open ? 'Hide details' : 'Details';
    });
    card.append(more);

    if (f.risks.length) {
      details.append(el('h3', null, 'May not fit'));
      const ul = el('ul');
      for (const r of f.risks) {
        const li = el('li');
        const name = r.url ? el('a', 'name', r.title) : el('span', 'name', r.title);
        if (r.url) name.href = r.url;
        li.append(name);
        if (r.course) li.append(el('span', 'course', ` · ${r.course}`));
        li.append(el('span', 'sub', riskLine(r, f.timezone)));
        ul.append(li);
      }
      details.append(ul);
      if (f.moreRisks) details.append(el('p', 'note', `And ${f.moreRisks} more in Soma.`));
    }
    if (f.laterRisks) details.append(el('p', 'note', `${plural(f.laterRisks, 'assignment')} due after this week may not fit before ${f.laterRisks === 1 ? 'its' : 'their'} deadline${f.laterRisks === 1 ? '' : 's'}.`));
    if (f.courses.length) {
      details.append(el('h3', null, 'By course'));
      const ul = el('ul', 'courses');
      for (const c of f.courses) { const li = el('li'); li.append(el('span', null, c.name || 'Other tasks'), el('span', null, range(c.lowerMinutes, c.upperMinutes))); ul.append(li); }
      details.append(ul);
    }
    if (f.recommendations.length) {
      details.append(el('h3', null, 'Changes that could help'));
      const ul = el('ul');
      for (const r of f.recommendations) { const t = recLine(r); if (t) ul.append(el('li', null, t)); }
      details.append(ul);
      const p = el('p', 'note');
      const a = el('a', 'soma', 'Review and make a change in Soma');
      a.href = `${SOMA}/insights#workload`; a.target = '_blank'; a.rel = 'noopener';
      p.append(a);
      details.append(p);
    }
    for (const n of notes(f.data)) details.append(el('p', 'note', n));
    details.append(el('p', 'fine', 'Estimates, not guarantees: ranges are added up as they are, not a calibrated prediction. Planned with your study hours, calendar and Soma plan.'));
    card.append(details);
    root.append(card);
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
    const where = anchor();
    if (!where) { clear(); return; }
    if (!host || !host.isConnected) {
      host = document.createElement('div');
      host.setAttribute(ATTR, 'forecast');
      host.setAttribute('data-soma-forecast', '');
      host.attachShadow({ mode: 'open' });
    }
    // Keep it where Canvas's layout wants it (idempotent: one card, moved not duplicated).
    if (where.where === 'beforebegin' ? host.nextElementSibling !== where.el : host.previousElementSibling !== where.el) where.el.insertAdjacentElement(where.where, host);
    for (const extra of document.querySelectorAll('[data-soma-forecast]')) if (extra !== host) extra.remove();
    const f = reply && reply.ok ? reply.forecast : null;
    // Same answer as on screen: left alone (no flicker, focus and the open details kept).
    const key = JSON.stringify([f, isDark()]);
    if (key === shown && host.shadowRoot.childNodes.length) return;
    shown = key;
    render(f);
  }

  function clear() {
    for (const n of document.querySelectorAll('[data-soma-forecast]')) n.remove();
    host = null; shown = '';
  }

  self.somaForecastCard = { update, clear, anchor };
})();
