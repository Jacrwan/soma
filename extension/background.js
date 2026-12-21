importScripts('common.js', 'due.js', 'estimate.js', 'estimator.js', 'entitlements.js', 'soma-api.js', 'scheduler.js', 'schedule.js', 'forecast.js', 'forecast-service.js');

// The extension's background worker. Two jobs:
//
// 1. Background sync. Every two hours while Chrome is open, and whenever the
//    student opens Soma (bridge.js asks), it re-reads each site they have
//    synced before, with their own sign-in, so Soma stays current without
//    them visiting Canvas or Gradescope. The readers need a DOM, which a
//    worker lacks, so they run in a hidden offscreen page (offscreen.js).
//    Students can turn this off in the popup; a site they're signed out of
//    records "Sign in…" and keeps its last sync.
//
// 2. Due-soon reminders. The toolbar badge counts work due in the next 48
//    hours that isn't handed in (due.js decides, the popup lists it), and a
//    notification fires once a day before and again three hours before each
//    one. Both can be turned off in the popup.
//
// 3. What changed. Each sync records what's new since the last one (common.js:
//    new work, a moved due date, a grade posted, an announcement); each new
//    change gets one notification, or one summary when a sync brings several.
//
// 4. Turning the extension on for a school whose Canvas has its own domain
// (canvas.emory.edu and the like). The popup asks Chrome for that one site,
// but Chrome's permission prompt closes the popup, so anything the popup
// meant to do after "Allow" never ran. This does it instead, whenever access
// to a site is granted, and again on every start so a grant that was never
// followed through (or an extension reload) still ends up running there.

const FILES = ['common.js', 'canvas.js', 'estimate.js', 'estimator.js', 'canvas-meta.js', 'facts.js', 'session-picker.js', 'panel.js', 'forecast-card.js', 'chips.js'];
const idFor = origin => `canvas-${new URL(origin.replace('/*', '/')).host}`;

async function enable(origins) {
  const sites = origins.filter(o => /^https:\/\/[^/*]+\/\*$/.test(o) && !o.endsWith('.instructure.com/*') && o !== 'https://www.gradescope.com/*' && o !== 'https://www.webassign.net/*');
  if (!sites.length) return;
  const registered = new Set((await chrome.scripting.getRegisteredContentScripts()).map(s => s.id));
  const fresh = sites.filter(o => !registered.has(idFor(o)));
  if (fresh.length) {
    await chrome.scripting.registerContentScripts(fresh.map(o => ({
      id: idFor(o), matches: [o], js: FILES, runAt: 'document_idle', persistAcrossSessions: true,
    })));
  }
  // Tabs already open on the site start now, without a reload. canvas.js
  // checks the page really is Canvas and runs once per tab.
  for (const tab of await chrome.tabs.query({ url: sites })) {
    if (tab.id) chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES }).catch(() => {});
  }
}

async function disable(origins) {
  const ids = origins.map(idFor);
  const registered = new Set((await chrome.scripting.getRegisteredContentScripts()).map(s => s.id));
  const gone = ids.filter(id => registered.has(id));
  if (gone.length) await chrome.scripting.unregisterContentScripts({ ids: gone });
}

chrome.permissions.onAdded.addListener(p => { void enable(p.origins || []); });
chrome.permissions.onRemoved.addListener(p => { void disable(p.origins || []); });

async function catchUp() {
  const { origins = [] } = await chrome.permissions.getAll();
  await enable(origins);
}

// ── Background sync ─────────────────────────────────────────────────────────

const ALARM = 'soma-sync';
const EVERY_MINUTES = 120;
const GRADESCOPE_HOST = 'www.gradescope.com';
const WEBASSIGN_HOST = 'www.webassign.net';

/** Sites the student has synced before and still allows: never a guess at which school. */
async function sites() {
  const [{ status = {} }, { origins = [] }] = await Promise.all([chrome.storage.local.get('status'), chrome.permissions.getAll()]);
  return Object.keys(status).flatMap(host => {
    const origin = `https://${host}`;
    if (host === GRADESCOPE_HOST) return [{ host, kind: 'gradescope', origin }];
    if (host === WEBASSIGN_HOST) return [{ host, kind: 'webassign', origin }];
    if (host.endsWith('.instructure.com') || origins.includes(`${origin}/*`)) return [{ host, kind: 'canvas', origin }];
    return [];
  });
}

let offscreenReady = null;
function ensureOffscreen() {
  offscreenReady = offscreenReady || (async () => {
    if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['DOM_PARSER'],
      justification: 'Read the Canvas and Gradescope pages the student is signed in to, so their coursework stays current in Soma.',
    }).catch(err => { if (!/single offscreen/i.test(String(err))) throw err; });
  })().finally(() => { offscreenReady = null; });
  return offscreenReady;
}

async function readInOffscreen(kind, origin, grades) {
  await ensureOffscreen();
  const reply = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'read', kind, origin, grades });
  if (!reply || reply.error) { const err = new Error((reply && reply.error) || 'no answer'); err.status = reply && reply.status; throw err; }
  return reply.snapshot;
}

/** Re-read every known site that wasn't tried in the last `minGapMs`. One at a time, to be gentle. */
async function syncAll(minGapMs) {
  const { settings = {} } = await chrome.storage.local.get('settings');
  if (settings.background === false && minGapMs > 0) return [];
  const results = [];
  for (const s of await sites()) {
    const signedOutMessage = `Sign in to ${{ gradescope: 'Gradescope', webassign: 'WebAssign' }[s.kind] || 'Canvas'}, then sync again.`;
    results.push({ host: s.host, ...(await self.somaSync.runSync(s.host, st => readInOffscreen(s.kind, s.origin, st.grades), { minGapMs, signedOutMessage })) });
  }
  return results;
}

chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === ALARM) void syncAll(60 * 60 * 1000); });

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.target === 'offscreen') return false;
  // Opening Soma refreshes anything older than 20 minutes; Sync everything
  // (popup, or Soma's Settings) refreshes it all now.
  if (msg.type === 'sync_all') { syncAll(msg.force ? 0 : 20 * 60 * 1000).then(reply, () => reply([])); return true; }
  // Soma sign-in code from a Soma tab (bridge.js), and only from one.
  if (msg.type === 'soma_connect') {
    if (!fromSoma(_sender)) { reply({ ok: false, error: 'not from Soma' }); return false; }
    self.somaApi.connect(msg).then(a => reply({ ok: true, account: a }), () => reply({ ok: false, error: 'That sign-in code didn’t work. Try Connect again.' }));
    return true;
  }
  // Estimate, add, Focus timer, account: from the Canvas panel and the popup (soma-api.js).
  if (typeof msg.type === 'string' && msg.type.startsWith('soma_')) { self.somaApi.handle(msg, _sender).then(reply); return true; }
  return false;
});

// Soma's own pages, as bridge.js's matches in manifest.json list them.
function fromSoma(sender) {
  const allowed = (chrome.runtime.getManifest().content_scripts || []).find(c => c.js.includes('bridge.js'));
  if (!sender || !sender.url || !allowed) return false;
  const origin = new URL(sender.url).origin;
  return allowed.matches.some(m => m.replace(/\/\*$/, '') === origin);
}

// ── Due-soon reminders ──────────────────────────────────────────────────────

const REMIND = 'soma-remind';
const { dueSoon, when, HOUR } = self.somaDue;

/** Update the badge, and notify about anything that just came within a day or three hours. */
async function remind() {
  const { snapshots = {}, settings = {}, reminded = {} } = await chrome.storage.local.get(['snapshots', 'settings', 'reminded']);
  const now = Date.now();
  const soon = dueSoon(snapshots, now, 48);
  await chrome.action.setBadgeBackgroundColor({ color: '#3b47c4' });
  await chrome.action.setBadgeText({ text: settings.badge !== false && soon.length ? String(soon.length) : '' });

  // Only what's still due soon is remembered, so the list can't grow forever.
  const next = {};
  for (const w of soon) {
    const left = Date.parse(w.dueAt) - now;
    const stage = left <= 3 * HOUR ? 'hours' : left <= 24 * HOUR ? 'day' : null;
    const before = reminded[w.key];
    next[w.key] = { stage: before ? before.stage : null, url: w.url };
    if (!stage || settings.reminders === false) continue;
    if (before && (before.stage === stage || before.stage === 'hours')) continue;
    next[w.key].stage = stage;
    chrome.notifications.create(`soma:${w.key}`, {
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: `${w.name} is due ${when(w.dueAt)}`,
      message: `${w.course ? `${w.course} · ` : ''}${w.note || 'Not handed in yet'}`,
      priority: stage === 'hours' ? 2 : 0,
    });
  }
  await chrome.storage.local.set({ reminded: next });
}

// ── What changed ──────────────────────────────────────────────────────────

const SOMA_DEADLINES = 'https://somastudy.app/deadlines';
const changeKey = (host, c) => `${host}|${c.type}|${c.assignmentId ?? c.name}|${c.at}`;

function describe(c) {
  const course = c.course ? `${c.course} · ` : '';
  if (c.type === 'new') return { title: `New: ${c.name}`, message: `${course}${c.to ? `due ${when(c.to)}` : 'no due date'}` };
  if (c.type === 'due_moved') return { title: `Due date moved: ${c.name}`, message: `${course}now ${when(c.to)}${c.from ? ` (was ${when(c.from)})` : ''}` };
  if (c.type === 'graded') return { title: `Graded: ${c.name}`, message: `${course}${c.score != null && c.maxScore ? `${c.score} / ${c.maxScore}` : 'grade posted'}` };
  return { title: `Announcement: ${c.name}`, message: c.course || 'New announcement' };
}

/** Notify about changes not told yet. Several at once become one summary. */
async function announceChanges() {
  const { snapshots = {}, settings = {}, told = {} } = await chrome.storage.local.get(['snapshots', 'settings', 'told']);
  const current = Object.entries(snapshots).flatMap(([host, s]) => (s.changes || []).map(c => ({ key: changeKey(host, c), c })));
  const fresh = current.filter(x => !told[x.key]);
  // Remember only changes still on a snapshot, so this can't grow forever.
  const next = Object.fromEntries(current.map(x => [x.key, told[x.key] || { url: x.c.url }]));
  if (fresh.length && settings.changes !== false) {
    if (fresh.length <= 3) {
      for (const { key, c } of fresh) chrome.notifications.create(`somachg:${key}`, { type: 'basic', iconUrl: 'icons/icon-128.png', priority: c.type === 'due_moved' ? 1 : 0, ...describe(c) });
    } else {
      const counts = {};
      for (const { c } of fresh) counts[c.type] = (counts[c.type] || 0) + 1;
      const label = (t, n) => t === 'announcement' ? (n > 1 ? 'announcements' : 'announcement') : { new: 'new', due_moved: 'moved', graded: 'graded' }[t];
      chrome.notifications.create('somachg:summary', {
        type: 'basic', iconUrl: 'icons/icon-128.png',
        title: `${fresh.length} things changed`,
        message: Object.entries(counts).map(([t, n]) => `${n} ${label(t, n)}`).join(' · '),
      });
      next['somachg:summary'] = { url: SOMA_DEADLINES };
    }
  }
  await chrome.storage.local.set({ told: next });
}

chrome.notifications.onClicked.addListener(async id => {
  let url;
  if (id.startsWith('soma:')) {
    const { reminded = {} } = await chrome.storage.local.get('reminded');
    url = reminded[id.slice(5)] && reminded[id.slice(5)].url;
  } else if (id.startsWith('somachg:')) {
    const { told = {} } = await chrome.storage.local.get('told');
    url = id === 'somachg:summary' ? SOMA_DEADLINES : told[id.slice(8)] && told[id.slice(8)].url;
  } else return;
  if (url && /^https:\/\//.test(url)) await chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});

// A finished sync, or a changed setting, can change what's due and what's new.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.snapshots || changes.settings) void remind();
  if (changes.snapshots) void announceChanges();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== REMIND) return;
  void remind();
  // Sunday evening: the coming week's workload, once (forecast-service.js).
  if (self.somaForecastService) self.somaForecastService.weekly().catch(() => {});
});

function schedule() {
  chrome.alarms.create(ALARM, { periodInMinutes: EVERY_MINUTES, delayInMinutes: 1 });
  // Time passing is enough to cross "a day before" or "three hours before".
  chrome.alarms.create(REMIND, { periodInMinutes: 15, delayInMinutes: 0.5 });
}

chrome.runtime.onInstalled.addListener(() => { void catchUp(); schedule(); void remind(); });
chrome.runtime.onStartup.addListener(() => { void catchUp(); schedule(); void remind(); });

// Stage 4E Phase B: a site's new snapshot goes to the account straight from
// here (soma-api uploadSnapshots: connected sites only, the same Canvas
// student, newer only), whichever tab or alarm synced it. Coalesced: a burst
// of syncs is one upload a few seconds later. Nothing runs while Chrome is closed.
const pendingUploads = new Set();
let uploadTimer = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.snapshots) return;
  const before = changes.snapshots.oldValue || {}, after = changes.snapshots.newValue || {};
  for (const host of Object.keys(after)) if (!before[host] || (after[host] && after[host].syncedAt !== before[host].syncedAt)) pendingUploads.add(host);
  if (!pendingUploads.size || uploadTimer) return;
  uploadTimer = setTimeout(() => {
    uploadTimer = null;
    const hosts = [...pendingUploads];
    pendingUploads.clear();
    // Then the account's Canvas work by the website's rules: handed-in work closed, new work adopted (Stage 4E).
    self.somaApi.uploadSnapshots(hosts).catch(() => null).then(() => self.somaApi.reconcileCanvas()).catch(() => null);
  }, 3000);
});
