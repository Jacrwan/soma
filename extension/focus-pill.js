/**
 * Soma for Canvas: the floating Focus timer (Stage 5B, approved option D1).
 *
 * A port of the website's Focus pill (src/components/Timer/TimerOverlay.tsx) to every Canvas page: the
 * running session's task, course and time, with Pause/Resume and Stop and save. It reads the account's
 * active_timer through the background's existing soma_timer messages (get / pause / resume / stop), so a
 * session started on the website, the phone or another Canvas tab shows here too.
 *
 * It never starts a session, never writes on its own, and keeps no records: the clock ticks locally from
 * the last read; only the student's own Pause, Resume or Stop goes through the existing timer path (the
 * same one the popup and the assignment card use). It stays out of the way while the assignment card
 * shows the same session on screen (panel.js sets self.somaPanelFocus).
 */
(() => {
  if (window.__somaFocusPill) return;
  window.__somaFocusPill = true;
  const SOMA = 'https://somastudy.app';

  const send = msg => new Promise(resolve => {
    try { chrome.runtime.sendMessage(msg).then(resolve, () => resolve(null)); } catch { resolve(null); }
  });
  // The website's format (TimerOverlay fmtElapsed): 00:12:03.
  const clock = s => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(n => String(n).padStart(2, '0')).join(':');

  // Fixed icons only; never built from page or Soma data.
  const ICON = {
    pause: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  };

  const host = document.createElement('div');
  host.id = 'soma-focus-pill';
  host.hidden = true;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      :host([hidden]) { display: none !important; }
      .pill {
        --bg: oklch(99% .003 265); --bg2: oklch(97% .004 265); --bg3: oklch(93% .005 265); --border: oklch(89% .006 265);
        --t1: oklch(22% .008 265); --t2: oklch(43% .008 265); --live: oklch(55% .16 145); --paused: oklch(62% .14 70); --danger: oklch(55% .20 25);
        position: fixed; right: 20px; bottom: 20px; z-index: 2147482000; display: flex; align-items: stretch; gap: 2px; padding: 6px;
        max-width: min(360px, calc(100vw - 40px)); box-sizing: border-box;
        background: var(--bg); color: var(--t1); border: 1px solid var(--border); border-radius: 12px;
        box-shadow: 0 6px 24px oklch(0% 0 0 / .10), 0 1px 3px oklch(0% 0 0 / .06);
        font: 13.5px/1.3 'Soma DM Sans', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
        animation: in 220ms cubic-bezier(.16, 1, .3, 1) both;
      }
      .pill.dark {
        --bg: oklch(27% .008 265); --bg2: oklch(31% .009 265); --bg3: oklch(35% .01 265); --border: oklch(38% .011 265);
        --t1: oklch(95% .004 265); --t2: oklch(78% .008 265); --live: oklch(72% .15 145); --paused: oklch(78% .14 70); --danger: oklch(72% .16 25);
        box-shadow: 0 6px 24px oklch(0% 0 0 / .4);
      }
      * { box-sizing: border-box; }
      .body { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 6px 8px 6px 10px; border-radius: 8px; color: inherit; text-decoration: none; }
      a.body:hover { background: var(--bg2); }
      a.body:focus-visible, button:focus-visible { outline: 2px solid var(--live); outline-offset: 1px; }
      .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--live); animation: pulse 2s ease-in-out infinite; }
      .dot.paused { background: var(--paused); animation: none; }
      .text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .task { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sub { font-size: 12px; color: var(--t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .clock { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; margin-left: 4px; flex: none; }
      .time { font-size: 15px; font-weight: 500; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
      .state { font-size: 12px; color: var(--t2); }
      .acts { display: flex; align-items: center; gap: 2px; padding-left: 4px; border-left: 1px solid var(--border); }
      button { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; background: none; border-radius: 8px; color: var(--t2); cursor: pointer; font: inherit; }
      button:hover:not(:disabled) { background: var(--bg3); color: var(--t1); }
      button.stop:hover:not(:disabled) { background: oklch(63% .20 25 / .12); color: var(--danger); }
      button:disabled { opacity: .45; cursor: not-allowed; }
      .err { position: absolute; bottom: calc(100% + 8px); right: 0; width: max-content; max-width: min(320px, calc(100vw - 40px)); margin: 0; padding: 8px 10px;
        border-radius: 8px; background: var(--bg); border: 1px solid oklch(63% .20 25 / .35); color: var(--danger); font-size: 12px; line-height: 1.5; }
      .err:empty { display: none; }
      @keyframes in { from { opacity: 0; transform: translateY(10px) scale(.97); } to { opacity: 1; transform: none; } }
      @keyframes pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .55; transform: scale(.85); } }
      @media (prefers-reduced-motion: reduce) { .pill, .dot { animation: none; } }
      @media (max-width: 640px) { .pill { left: 12px; right: 12px; bottom: 12px; max-width: none; } .body { flex: 1; } }
    </style>
    <aside class="pill" aria-label="Focus timer">
      <a class="body" id="body">
        <span class="dot" id="dot" aria-hidden="true"></span>
        <span class="text"><span class="task" id="task"></span><span class="sub" id="sub"></span></span>
        <span class="clock"><span class="time" id="time" role="timer" aria-label="Focus time"></span><span class="state" id="state"></span></span>
      </a>
      <div class="acts">
        <button type="button" id="pr"></button>
        <button type="button" class="stop" id="stop" aria-label="Stop focus and save" title="Stop and save">${ICON.stop}</button>
      </div>
      <p class="err" id="err" role="alert"></p>
    </aside>`;
  const $ = id => root.getElementById(id);

  let timer = null, timerAt = 0, busy = false;

  /** Canvas's own background decides light or dark, as for the assignment card. */
  function theme() {
    const rgb = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    const dark = rgb.length >= 3 && (rgb[3] === undefined || rgb[3] > 0) && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 110;
    root.querySelector('.pill').classList.toggle('dark', dark);
  }

  const elapsed = () => Math.max(0, Math.floor((timer.elapsed || 0) + (timer.paused ? 0 : (Date.now() - timerAt) / 1000)));
  function tick() { if (timer && !host.hidden) $('time').textContent = clock(elapsed()); }

  /** Shown while a session runs, unless the assignment card on this page shows the same one in view. */
  function render() {
    const panelHasIt = typeof self.somaPanelFocus === 'function' && self.somaPanelFocus();
    host.hidden = !timer || panelHasIt;
    if (host.hidden) return;
    if (!host.isConnected) document.body.append(host);
    theme();
    const task = timer.task || timer.subject || 'Focus session';
    $('task').textContent = task;
    $('sub').textContent = timer.task ? (timer.subject || '') : 'Focus session';
    $('sub').hidden = !$('sub').textContent;
    $('dot').className = timer.paused ? 'dot paused' : 'dot';
    $('state').textContent = timer.paused ? 'Paused' : '';
    $('state').hidden = !timer.paused;
    const body = $('body');
    // The assignment on this Canvas site when the task records one; otherwise Soma.
    if (timer.link) { body.href = timer.link; body.removeAttribute('target'); body.removeAttribute('rel'); body.setAttribute('aria-label', `Focus: ${task}. Open the assignment.`); }
    else { body.href = `${SOMA}/dashboard`; body.target = '_blank'; body.rel = 'noopener'; body.setAttribute('aria-label', `Focus: ${task}. Open Soma.`); }
    body.title = timer.link ? 'Open the assignment' : 'Open Soma';
    const pr = $('pr');
    pr.innerHTML = timer.paused ? ICON.play : ICON.pause;
    pr.setAttribute('aria-label', timer.paused ? 'Resume focus' : 'Pause focus');
    pr.title = timer.paused ? 'Resume' : 'Pause';
    pr.disabled = busy; $('stop').disabled = busy;
    // Out of the way of the assignment card when it floats in the same corner.
    const panel = document.getElementById('soma-panel');
    const floating = panel && panel.classList.contains('floating') && panel.style.display !== 'none' && panel.getClientRects().length;
    root.querySelector('.pill').style.bottom = floating ? `${Math.round(panel.getBoundingClientRect().height) + 28}px` : '';
    tick();
  }

  function setTimer(t) { timer = t && typeof t === 'object' ? t : null; timerAt = Date.now(); render(); }

  async function poll() {
    if (document.hidden) return;
    const r = await send({ type: 'soma_timer', action: 'get', link: true });
    if (r && r.ok) setTimer(r.timer);
    else if (r && r.signedOut) setTimer(null);
  }

  async function act(action) {
    if (!timer || busy) return;
    busy = true; $('err').textContent = ''; render();
    const keepLink = timer.link;
    const r = await send({ type: 'soma_timer', action });
    busy = false;
    if (r && r.ok) setTimer(r.timer && keepLink ? { ...r.timer, link: keepLink } : r.timer);
    else if (r && r.signedOut) setTimer(null);
    else { $('err').textContent = (r && r.error) || 'Soma didn’t answer. Try again in a minute.'; render(); }
    // Another Soma tab or the card may hold an older copy; they catch up on their own next read.
  }

  $('pr').addEventListener('click', () => void act(timer && timer.paused ? 'resume' : 'pause'));
  $('stop').addEventListener('click', () => void act('stop'));

  setInterval(tick, 1000);
  setInterval(() => void poll(), 5000);
  document.addEventListener('visibilitychange', () => void poll());
  document.addEventListener('soma-panel-focus', () => render());
  try {
    // Signed in, out, or as someone else: read again (the session itself stays in the background).
    chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.somaSignedIn) { setTimer(null); void poll(); } });
  } catch { /* reloaded */ }
  void poll();
})();
