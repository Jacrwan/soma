// Soma for Canvas: runs on Soma's own pages. It hands what canvas.js synced to
// the Soma tab with window.postMessage; the app saves it under the signed-in
// student's account (src/lib/canvasExtension.ts). It also carries the
// one-time code that signs the extension in to Soma (Connect, in Soma's
// Settings), so the Canvas panel can add work and run Focus (soma-api.js).
// It never passes a Soma token back to the page.

(() => {
  if (window.top !== window) return;
  const VERSION = chrome.runtime.getManifest().version;
  const post = msg => window.postMessage({ source: 'soma-extension', ...msg }, location.origin);

  // Reloading or updating the extension cuts off copies of this script
  // already running in open tabs: every chrome.* call then throws "Extension
  // context invalidated". Such a copy goes quiet; the reloaded page gets a
  // fresh one.
  const alive = () => { try { return !!chrome.runtime.id; } catch { return false; } };
  const send = msg => { try { return chrome.runtime.sendMessage(msg).catch(() => undefined); } catch { return Promise.resolve(undefined); } };

  /** Who the extension is signed in to Soma as: { email } or null. */
  async function account() {
    const r = await send({ type: 'soma_account' });
    return r && r.ok && r.account ? { email: typeof r.account.email === 'string' ? r.account.email : null } : null;
  }

  async function deliver(hosts) {
    const { snapshots = {} } = await chrome.storage.local.get('snapshots');
    for (const host of hosts || Object.keys(snapshots)) {
      if (snapshots[host]) post({ type: 'canvas_snapshot', snapshot: snapshots[host] });
    }
  }

  async function onMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== 'soma-app') return;
    if (!alive()) { window.removeEventListener('message', onMessage); return; }
    try { await handle(msg); } catch { /* cut off mid-way by a reload */ }
  }
  window.addEventListener('message', onMessage);

  async function handle(msg) {
    // The app may start listening after this script ran, so it says hello.
    if (msg.type === 'hello') { post({ type: 'present', version: VERSION, account: await account() }); await deliver(); return; }
    // Connect: sign the extension in as the student signed in here.
    if (msg.type === 'connect') {
      const r = await send({ type: 'soma_connect', tokenHash: msg.tokenHash, supabaseUrl: msg.supabaseUrl, anonKey: msg.anonKey });
      post({ type: 'connected', ok: !!(r && r.ok), account: r && r.ok ? r.account : await account(), error: r && !r.ok ? r.error : null });
      return;
    }
    if (msg.type === 'disconnect') { await send({ type: 'soma_disconnect' }); post({ type: 'account', account: null }); return; }
    // Settings → Sync now in Soma: refresh every site now.
    if (msg.type === 'sync_request') {
      const results = await send({ type: 'sync_all', force: true });
      post({ type: 'sync_done', results: (results || []).map(r => ({ host: r.host, ok: !!r.ok, error: r.error || null })) });
      return;
    }
    if (msg.type === 'snapshot_saved' && typeof msg.host === 'string') {
      const { status = {} } = await chrome.storage.local.get('status');
      if (status[msg.host] && status[msg.host].syncedAt === msg.syncedAt) {
        status[msg.host] = { ...status[msg.host], deliveredAt: new Date().toISOString() };
        await chrome.storage.local.set({ status });
      }
      return;
    }
    // The student removed synced data in Soma: the extension forgets it too.
    if (msg.type === 'forget') await chrome.storage.local.remove(['snapshots', 'status']);
  }

  // A sync that finishes while Soma is open arrives without a reload.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.somaSignedIn && alive()) account().then(a => post({ type: 'account', account: a })).catch(() => {});
    if (area !== 'local' || !changes.snapshots) return;
    const before = changes.snapshots.oldValue || {}, after = changes.snapshots.newValue || {};
    const changed = Object.keys(after).filter(h => !before[h] || before[h].syncedAt !== after[h].syncedAt);
    if (changed.length && alive()) deliver(changed).catch(() => {});
  });

  account().then(a => post({ type: 'present', version: VERSION, account: a }), () => post({ type: 'present', version: VERSION, account: null }));
  // Opening Soma refreshes whatever is out of date, so a student who only
  // ever opens Soma still sees what they handed in.
  void send({ type: 'sync_all' });
})();
