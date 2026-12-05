// Soma's session picker: a three-day calendar of the student's plan where
// they place a task's sessions by hand. Drag a session to move it (across
// days too), drag its bottom edge to change its length, or type the start
// and length; the two stay in step. Split into several sessions, they're
// placed one at a time, with the ones already placed highlighted.
//
// Plain JavaScript with no dependencies, shared by the extension's Canvas card
// (extension/panel.js) and the app's Task details (src/components/Tasks),
// so both work the same. It renders into the element or shadow root it's
// given, with its own styles, and shows everything as text, never as HTML.
//
// mount(root, {
//   days:     [{ date: 'YYYY-MM-DD', window: [openMinute, closeMinute] | null }]   from today on
//   blocks:   [{ start, end, label, kind: 'block' | 'event' }]                     the rest of the plan (ISO times)
//   sessions: [{ id?, start, minutes, title? }]                                    already planned for this task
//   total:    minutes in all, for a new plan
//   dark, busyLabel, onSave(sessions, { split }) → Promise, onCancel()
// })

(() => {
  const g = typeof self !== 'undefined' ? self : globalThis;
  if (g.somaSessionPicker) return;

  const PX = 0.75;           // pixels per minute (45 px an hour)
  const SNAP = 15;
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const dateOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const atMinute = (date, m) => { const d = new Date(`${date}T00:00:00`); d.setMinutes(m); return d; };
  const minuteOf = d => d.getHours() * 60 + d.getMinutes();
  const hm = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const label = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m} min`;
  const snap = m => Math.round(m / SNAP) * SNAP;
  const dayName = date => {
    const d = new Date(`${date}T12:00:00`), t = new Date(); t.setHours(12, 0, 0, 0);
    const diff = Math.round((d - t) / DAY);
    return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  };

  const CSS = `
    .sp { display: block; font: 13.5px/1.45 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--t1);
      --bg: oklch(99% .003 265); --bg2: oklch(97% .004 265); --bg3: oklch(94.5% .005 265); --border: oklch(91% .006 265);
      --t1: oklch(22% .008 265); --t2: oklch(43% .008 265); --t3: oklch(52% .006 265);
      --accent: oklch(55% .22 266); --accent-soft: oklch(93% .045 266); --accent-line: oklch(80% .1 266); --on-accent: oklch(99% .003 265);
      --busy: oklch(92% .006 265); --event: oklch(90% .02 230); --warn: oklch(52% .15 55); }
    .sp.dark { --bg: oklch(27% .008 265); --bg2: oklch(23% .008 265); --bg3: oklch(33% .01 265); --border: oklch(38% .011 265);
      --t1: oklch(95% .004 265); --t2: oklch(78% .008 265); --t3: oklch(68% .008 265);
      --accent: oklch(68% .16 266); --accent-soft: oklch(36% .07 266); --accent-line: oklch(55% .12 266); --on-accent: oklch(18% .01 265);
      --busy: oklch(34% .008 265); --event: oklch(35% .03 230); --warn: oklch(78% .14 70); }
    * { box-sizing: border-box; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
    .split { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--t1); }
    .split label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
    .step { font-weight: 600; font-size: 14px; }
    .calbar { display: flex; justify-content: flex-end; margin: -4px 0 8px; }
    .nav { display: flex; align-items: center; gap: 4px; }
    .nav .range { min-width: 0; color: var(--t2); font-size: 12.5px; margin: 0 4px; }
    button { font: inherit; cursor: pointer; }
    .icon { border: 1px solid var(--border); background: var(--bg); color: var(--t1); border-radius: 8px; width: 30px; height: 30px; display: grid; place-items: center; padding: 0; }
    .icon:hover:not(:disabled) { background: var(--bg3); }
    .icon:disabled { opacity: .4; cursor: default; }
    .cal { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--bg); }
    .heads { display: grid; grid-template-columns: 44px repeat(3, 1fr); border-bottom: 1px solid var(--border); background: var(--bg2); }
    .heads div { padding: 6px 8px; font-size: 12.5px; font-weight: 600; color: var(--t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .scroll { height: 360px; overflow-y: auto; position: relative; }
    .grid { display: grid; grid-template-columns: 44px repeat(3, 1fr); position: relative; }
    .hours { position: relative; }
    .hours span { position: absolute; right: 6px; transform: translateY(-50%); font-size: 11px; color: var(--t3); font-variant-numeric: tabular-nums; }
    .col { position: relative; border-left: 1px solid var(--border); background:
      repeating-linear-gradient(-45deg, var(--bg2) 0 6px, transparent 6px 12px); cursor: copy; touch-action: none; }
    .open { position: absolute; left: 0; right: 0; background: var(--bg); }
    .line { position: absolute; left: 0; right: 0; border-top: 1px solid var(--border); opacity: .6; pointer-events: none; }
    .ev { position: absolute; left: 3px; right: 3px; border-radius: 6px; padding: 2px 6px; font-size: 11.5px; line-height: 1.3; overflow: hidden; color: var(--t2); pointer-events: none; }
    .ev.block { background: var(--busy); }
    .ev.event { background: var(--event); }
    .ev.prev { background: var(--accent-soft); border: 1px solid var(--accent-line); color: var(--t1); }
    .ev b { font-weight: 600; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .me { position: absolute; left: 3px; right: 3px; border-radius: 6px; background: var(--accent); color: var(--on-accent); padding: 3px 7px; font-size: 12px; line-height: 1.3; cursor: grab; touch-action: none; box-shadow: 0 2px 8px oklch(30% .1 266 / .25); overflow: hidden; z-index: 2; }
    .me:active { cursor: grabbing; }
    .me b { font-weight: 600; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .me.short span { display: none; }
    .me.short b::after { content: attr(data-time); font-weight: 400; margin-left: 6px; }
    .me .grip { position: absolute; left: 0; right: 0; bottom: 0; height: 9px; cursor: ns-resize; }
    .me .grip::after { content: ''; position: absolute; left: 50%; bottom: 3px; width: 22px; height: 2px; margin-left: -11px; border-radius: 2px; background: currentColor; opacity: .7; }
    .now { position: absolute; left: 0; right: 0; border-top: 2px solid var(--warn); pointer-events: none; z-index: 1; }
    .fields { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
    .field { display: grid; gap: 4px; font-size: 12.5px; color: var(--t3); }
    .field.grow { flex: 1; min-width: 160px; }
    input, select { font: inherit; font-size: 13.5px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--t1); }
    input[type=number] { width: 88px; }
    input[type=checkbox] { width: 16px; height: 16px; accent-color: var(--accent); margin: 0; }
    .when { color: var(--t2); font-size: 13px; padding-bottom: 8px; }
    .warn { color: var(--warn); font-size: 12.5px; margin-top: 8px; min-height: 1em; }
    .warn:empty { display: none; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    .b { border-radius: 8px; padding: 8px 16px; border: 1px solid var(--border); background: var(--bg); color: var(--t1); font-weight: 500; }
    .b:hover:not(:disabled) { background: var(--bg3); }
    .b.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
    .b.primary:hover:not(:disabled) { background: var(--accent); filter: brightness(1.08); }
    .b:disabled { opacity: .5; cursor: default; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    [hidden] { display: none !important; }
  `;

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids) if (k != null) n.append(k);
    return n;
  }
  const CHEV_L = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
  const CHEV_R = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  const icon = (svg, aria, onclick) => { const b = el('button', { type: 'button', class: 'icon', 'aria-label': aria, onclick }); b.innerHTML = svg; return b; };

  function mount(root, opts) {
    const days = (opts.days || []).filter(d => d && d.date);
    if (!days.length) days.push({ date: dateOf(new Date()), window: [480, 1380] });
    const blocks = (opts.blocks || []).map(b => ({ ...b, s: new Date(b.start), e: new Date(b.end) })).filter(b => +b.e > +b.s);
    const now = new Date();
    const opens = days.map(d => d.window).filter(Boolean);
    const startHour = Math.max(0, Math.min(8, ...opens.map(w => Math.floor(w[0] / 60))) - 1);
    const endHour = Math.min(24, Math.max(22, ...opens.map(w => Math.ceil(w[1] / 60))) + 1);
    const top = startHour * 60;

    // State: the sessions being placed (start Date, minutes, title, id), which one is current, the first day shown.
    const given = (opts.sessions || []).map(s => ({ id: s.id || null, start: new Date(s.start), minutes: Math.max(SNAP, Math.round(s.minutes)), title: s.title || '' }))
      .filter(s => Number.isFinite(+s.start)).sort((a, b) => +a.start - +b.start);
    let split = given.length > 1;
    let total = Math.max(SNAP, Math.round(opts.total || (given.reduce((n, s) => n + s.minutes, 0)) || 60));
    let sessions = given.length ? given : [];
    let idx = 0, view = 0, saving = false, scrolled = null, scrollKey = '';

    const wrap = el('div', { class: `sp${opts.dark ? ' dark' : ''}` });
    root.append(el('style', { text: CSS }), wrap);

    const taken = except => [...blocks.map(b => [+b.s, +b.e, b.kind]), ...sessions.filter(s => s !== except && s.start).map(s => [+s.start, +s.start + s.minutes * 60000, 'mine'])];
    /** The first open study time of this length at or after `after`, in the days shown. */
    function firstOpen(minutes, after, except) {
      const busy = taken(except);
      for (const d of days) {
        if (!d.window) continue;
        for (let m = d.window[0]; m + minutes <= d.window[1]; m += SNAP) {
          const s = atMinute(d.date, m);
          if (+s < +after) continue;
          const e = +s + minutes * 60000;
          if (!busy.some(([a, z]) => a < e && z > +s)) return s;
        }
      }
      return null;
    }
    const roundUp = d => { const x = new Date(d); x.setSeconds(0, 0); x.setMinutes(Math.ceil(x.getMinutes() / SNAP) * SNAP); return x; };
    function placeDefault(s, after) {
      s.start = firstOpen(s.minutes, after || roundUp(now), s) || atMinute(days[0].date, Math.max(minuteOf(roundUp(now)), (days[0].window || [480])[0]));
    }
    function setCount(n) {
      const keep = sessions.slice(0, n);
      const each = Math.max(SNAP, snap(total / n));
      while (keep.length < n) keep.push({ id: null, start: null, minutes: each, title: '' });
      if (n === 1) keep[0].minutes = total;
      else keep.forEach(s => { if (!s.id) s.minutes = each; });
      sessions = keep;
      sessions.forEach((s, i) => { if (!s.start) placeDefault(s, i ? new Date(+sessions[i - 1].start + (sessions[i - 1].minutes + 10) * 60000) : null); });
      idx = Math.min(idx, n - 1);
    }
    if (!sessions.length) setCount(1);
    const cur = () => sessions[idx];
    const showDay = s => { const i = days.findIndex(d => d.date === dateOf(s.start)); if (i >= 0 && (i < view || i > view + 2)) view = Math.max(0, Math.min(days.length - 3, i)); };
    showDay(cur());

    function overlaps(s) {
      const a = +s.start, z = a + s.minutes * 60000;
      return {
        blocks: blocks.filter(b => b.kind !== 'event' && +b.s < z && +b.e > a),
        events: blocks.filter(b => b.kind === 'event' && +b.s < z && +b.e > a),
        mine: sessions.filter(x => x !== s && +x.start < z && +x.start + x.minutes * 60000 > a),
      };
    }

    function render() {
      wrap.replaceChildren();
      const s = cur();
      // Split control and which session this is.
      const count = el('select', { 'aria-label': 'How many sessions', onchange: e => { setCount(Number(e.target.value)); showDay(cur()); render(); } },
        ...[2, 3, 4, 5, 6].map(n => el('option', { value: n, selected: n === sessions.length, text: `${n} sessions` })));
      const totalIn = el('input', { type: 'number', min: 15, max: 1440, step: 15, value: total, 'aria-label': 'How long in all, in minutes', onchange: e => {
        total = Math.max(SNAP, Math.min(1440, snap(Number(e.target.value) || total)));
        setCount(sessions.length); render();
      } });
      const box = el('input', { type: 'checkbox', checked: split, onchange: e => { split = e.target.checked; setCount(split ? Math.max(2, sessions.length) : 1); idx = 0; showDay(cur()); render(); } });
      wrap.append(el('div', { class: 'top' },
        el('div', { class: 'split' }, el('label', {}, box, el('span', { text: 'Split into sessions' })), split ? count : null, split ? el('span', { text: 'In all' }) : null, split ? totalIn : null, split ? el('span', { text: 'min' }) : null),
        el('span', { class: 'step', text: split ? `Session ${idx + 1} of ${sessions.length}` : '' })));

      // The calendar.
      const shown = days.slice(view, view + 3);
      const nav = el('div', { class: 'nav' },
        icon(CHEV_L, 'Earlier days', () => { view = Math.max(0, view - 1); render(); }),
        icon(CHEV_R, 'Later days', () => { view = Math.min(Math.max(0, days.length - 3), view + 1); render(); }));
      nav.firstChild.disabled = view === 0; nav.lastChild.disabled = view >= days.length - 3;
      nav.append(el('span', { class: 'range', text: shown.length > 1 ? `${dayName(shown[0].date)} – ${dayName(shown[shown.length - 1].date)}` : dayName(shown[0].date) }));
      nav.append(nav.children[1]);
      const heads = el('div', { class: 'heads' }, el('div', {}), ...shown.map(d => el('div', { text: dayName(d.date) })));
      const height = (endHour - startHour) * 60 * PX;
      const hours = el('div', { class: 'hours', style: `height:${height}px` });
      for (let h = startHour + 1; h < endHour; h++) hours.append(el('span', { style: `top:${(h * 60 - top) * PX}px`, text: hm(atMinute('2000-01-01', h * 60)).replace(':00', '') }));
      const grid = el('div', { class: 'grid' }, hours);
      const cols = shown.map(d => {
        const col = el('div', { class: 'col', style: `height:${height}px`, 'data-date': d.date });
        if (d.window) col.append(el('div', { class: 'open', style: `top:${(d.window[0] - top) * PX}px;height:${(d.window[1] - d.window[0]) * PX}px` }));
        for (let h = startHour + 1; h < endHour; h++) col.append(el('div', { class: 'line', style: `top:${(h * 60 - top) * PX}px` }));
        const dayStart = +atMinute(d.date, 0), dayEnd = dayStart + DAY;
        const box = (a, z, cls, title, sub) => {
          const from = Math.max(+a, dayStart), to = Math.min(+z, dayEnd);
          if (to <= from) return;
          const y = (minuteOf(new Date(from)) - top) * PX, hgt = Math.max(14, (to - from) / 60000 * PX);
          col.append(el('div', { class: `ev ${cls}`, style: `top:${y}px;height:${hgt}px`, title: `${title} ${sub}` }, el('b', { text: title }), hgt > 30 ? el('span', { text: sub }) : null));
        };
        for (const b of blocks) box(b.s, b.e, b.kind === 'event' ? 'event' : 'block', b.label || opts.busyLabel || 'Busy', `${hm(b.s)}–${hm(b.e)}`);
        sessions.forEach((x, i) => { if (x !== s) box(x.start, new Date(+x.start + x.minutes * 60000), 'prev', x.title || (split ? `Session ${i + 1}` : 'This task'), `${hm(x.start)}–${hm(new Date(+x.start + x.minutes * 60000))}`); });
        if (dateOf(now) === d.date) col.append(el('div', { class: 'now', style: `top:${(minuteOf(now) - top) * PX}px` }));
        if (dateOf(s.start) === d.date) col.append(meBlock(s));
        col.addEventListener('pointerdown', e => { if (e.target === col || e.target.classList.contains('open') || e.target.classList.contains('ev')) moveTo(d.date, yToMinute(e, col)); });
        return col;
      });
      grid.append(...cols);
      const scroll = el('div', { class: 'scroll' }, grid);
      wrap.append(el('div', { class: 'calbar' }, nav), el('div', { class: 'cal' }, heads, scroll));
      // Scroll to the session when it changes; otherwise stay where the student left it.
      const key = `${idx}:${view}:${sessions.length}`;
      const keepAt = scrolled;
      requestAnimationFrame(() => { scroll.scrollTop = key === scrollKey && keepAt != null ? keepAt : Math.max(0, (minuteOf(s.start) - top - 90) * PX); scrollKey = key; });
      scroll.addEventListener('scroll', () => { scrolled = scroll.scrollTop; });

      // Typed time, synced with the block.
      const startIn = el('input', { type: 'time', step: 300, value: `${pad(s.start.getHours())}:${pad(s.start.getMinutes())}`, 'aria-label': 'Start', onchange: e => {
        const [h, m] = e.target.value.split(':').map(Number); if (!Number.isFinite(h)) return;
        s.start = atMinute(dateOf(s.start), h * 60 + m); render();
      } });
      const lenIn = el('input', { type: 'number', min: 15, max: 600, step: 5, value: s.minutes, 'aria-label': 'Length in minutes', onchange: e => {
        s.minutes = Math.max(SNAP, Math.min(600, Math.round(Number(e.target.value) || s.minutes)));
        if (!split) total = s.minutes; render();
      } });
      const end = new Date(+s.start + s.minutes * 60000);
      wrap.append(el('div', { class: 'fields' },
        el('label', { class: 'field' }, el('span', { text: 'Start' }), startIn),
        el('label', { class: 'field' }, el('span', { text: 'Length (min)' }), lenIn),
        el('div', { class: 'when', text: `${dayName(dateOf(s.start))}, ${hm(s.start)}–${hm(end)} · ${label(s.minutes)}` }),
        split ? el('label', { class: 'field grow' }, el('span', { text: 'What this session is for (optional)' }),
          el('input', { type: 'text', maxlength: 80, value: s.title, placeholder: idx === 0 ? 'e.g. Outline' : 'e.g. Draft', oninput: e => { s.title = e.target.value; } })) : null));

      // Problems with where it is.
      const o = overlaps(s);
      const past = +end <= +now;
      const msg = past ? 'That time has passed.' : o.blocks.length ? `On top of ${o.blocks[0].label || 'another block'}. Move it to an open time.` : o.mine.length ? 'On top of another session of this task.' : o.events.length ? `Overlaps ${o.events[0].label || 'a calendar event'} on your calendar.` : '';
      const blocked = past || !!o.blocks.length || !!o.mine.length;
      wrap.append(el('div', { class: 'warn', role: 'status', text: msg }));

      // Back / Next / Save.
      const last = idx === sessions.length - 1;
      const actions = el('div', { class: 'actions' });
      actions.append(el('button', { type: 'button', class: 'b', text: 'Cancel', onclick: () => opts.onCancel && opts.onCancel() }));
      if (split && idx > 0) actions.append(el('button', { type: 'button', class: 'b', text: 'Back', onclick: () => { idx--; showDay(cur()); render(); } }));
      const next = el('button', { type: 'button', class: 'b primary', text: saving ? 'Saving…' : last ? (split ? 'Save sessions' : 'Save') : 'Next session', disabled: blocked || saving, onclick: async () => {
        if (!last) {
          idx++;
          const n = cur();
          // Untouched next session: start it after this one.
          if (!n.id && n.start && +n.start <= +s.start) placeDefault(n, new Date(+s.start + (s.minutes + 10) * 60000));
          showDay(n); render(); return;
        }
        saving = true; render();
        try {
          await opts.onSave(sessions.map(x => ({ id: x.id, start: x.start.toISOString(), minutes: x.minutes, title: x.title.trim() })), { split });
        } catch (err) {
          saving = false; render();
          wrap.querySelector('.warn').textContent = (err && err.message) || 'Couldn’t save. Try again.';
          wrap.querySelector('.warn').hidden = false;
          return;
        }
        saving = false;
      } });
      actions.append(next);
      wrap.append(actions);
    }

    function yToMinute(e, col) {
      const r = col.getBoundingClientRect();
      return Math.max(0, Math.min(1440 - SNAP, snap((e.clientY - r.top) / PX + top)));
    }
    function moveTo(date, minute) {
      const s = cur();
      s.start = atMinute(date, Math.min(minute, 1440 - s.minutes));
      render();
    }

    /** The session being placed: drag to move (across days), drag the bottom edge for length. */
    function meBlock(s) {
      const y = (minuteOf(s.start) - top) * PX, hgt = s.minutes * PX;
      const end = new Date(+s.start + s.minutes * 60000);
      const grip = el('div', { class: 'grip', 'aria-hidden': 'true' });
      // Under an hour: one line, so the resize handle stays clear of the text.
      const me = el('div', { class: `me${s.minutes < 60 ? ' short' : ''}`, style: `top:${y}px;height:${hgt}px`, role: 'button', tabindex: '0', 'aria-label': `${s.title || 'This session'}, ${hm(s.start)} to ${hm(end)}. Arrow keys move it by 15 minutes.` },
        el('b', { text: s.title || (split ? `Session ${idx + 1}` : 'This task'), 'data-time': `${hm(s.start)}–${hm(end)}` }), el('span', { text: `${hm(s.start)}–${hm(end)}` }), grip);
      me.addEventListener('keydown', e => {
        const step = { ArrowUp: -SNAP, ArrowDown: SNAP }[e.key];
        if (step) { e.preventDefault(); s.start = new Date(+s.start + step * 60000); render(); wrap.querySelector('.me')?.focus(); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); s.start = new Date(+s.start + (e.key === 'ArrowLeft' ? -DAY : DAY)); showDay(s); render(); wrap.querySelector('.me')?.focus(); }
      });
      me.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        const resizing = e.target === grip;
        const col0 = me.parentElement;
        const r0 = col0.getBoundingClientRect();
        const grabOffset = e.clientY - r0.top - y;
        me.setPointerCapture(e.pointerId);
        const cols = [...wrap.querySelectorAll('.col')];
        const onMove = ev => {
          if (resizing) {
            const endMin = snap((ev.clientY - r0.top) / PX + top);
            s.minutes = Math.max(SNAP, Math.min(600, endMin - minuteOf(s.start)));
            if (!split) total = s.minutes;
            me.style.height = `${s.minutes * PX}px`;
          } else {
            const col = cols.find(c => { const r = c.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; }) || col0;
            const r = col.getBoundingClientRect();
            const m = Math.max(0, Math.min(1440 - s.minutes, snap((ev.clientY - r.top - grabOffset) / PX + top)));
            s.start = atMinute(col.dataset.date, m);
            if (col !== me.parentElement) col.append(me);
            me.style.top = `${(m - top) * PX}px`;
          }
          const e2 = new Date(+s.start + s.minutes * 60000);
          me.querySelector('span').textContent = `${hm(s.start)}–${hm(e2)}`;
        };
        const onUp = () => { me.removeEventListener('pointermove', onMove); me.removeEventListener('pointerup', onUp); me.removeEventListener('pointercancel', onUp); render(); };
        me.addEventListener('pointermove', onMove); me.addEventListener('pointerup', onUp); me.addEventListener('pointercancel', onUp);
      });
      return me;
    }

    render();
    return { destroy: () => wrap.remove() };
  }

  g.somaSessionPicker = { mount };
})();
