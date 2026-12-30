import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as api from '../api/room';
import { sendReport } from '../api/_support';
import { USER_TABLES } from '../api/_deleteUserData';
import type { Mate } from '../src/lib/rooms';

/**
 * Real cameras in study rooms, and removing or reporting someone (2026-12-29).
 * What the database allows and counts was run against a throwaway Postgres,
 * and two real browsers showed each other a camera through the real Cloudflare
 * (docs/CHANGES.md). Here: the server's decisions, and what the page does.
 */
const handler = ((api.default as any).default ?? api.default) as (req: object, res: object) => Promise<unknown>;
const MINE = 'aaaa1111aaaa1111aaaa1111', MINA = 'bbbb2222bbbb2222bbbb2222';
type Asked = { method: string; path: string; body: any };

async function server(body: object, opts: { line?: object; plan?: object | 'broken' | null; email?: string; env?: object; cloudflare?: (a: Asked) => object } = {}) {
  const keep = { env: { ...process.env }, fetch: globalThis.fetch, error: console.error }, asked: Asked[] = [], db: any[] = [];
  Object.assign(process.env, { VITE_SUPABASE_URL: 'https://soma-regression.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', CLOUDFLARE_ROOMS_APP_ID: 'app', CLOUDFLARE_ROOMS_APP_SECRET: 's', ...opts.env });
  console.error = () => {};
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input?.url ?? input)), sent = init.body ? JSON.parse(init.body) : undefined;
    if (url.hostname === 'rtc.live.cloudflare.com') { const a = { method: init.method, path: url.pathname.split('/').slice(5).join('/'), body: sent }; asked.push(a); return Response.json(opts.cloudflare?.(a) ?? {}); }
    if (url.pathname.endsWith('/user')) return Response.json({ id: '11111111-1111-4111-8111-111111111111', email: opts.email ?? 's@example.com', aud: 'authenticated' });
    if (url.pathname.endsWith('/subscriptions')) return opts.plan === 'broken' ? Response.json({ code: 'XX000', message: 'no' }, { status: 500 }) : Response.json(opts.plan ? [opts.plan] : []);
    db.push(sent);
    return Response.json({ may: 'yes', mine: MINE, camera: true, cam: false, others: [], apart: [], shut: [], ...opts.line });
  }) as typeof fetch;
  const res = { code: 200, json: null as any };
  try { await handler({ method: 'POST', headers: { authorization: 'Bearer t', 'x-forwarded-for': String(Math.random()) }, body }, { setHeader() {}, status(c: number) { res.code = c; return this; }, json(j: unknown) { res.json = j; return this; } }); }
  finally { globalThis.fetch = keep.fetch; console.error = keep.error; process.env = keep.env; }
  return { ...res, asked, db };
}
const tag = async () => (await server({ action: 'open' }, { cloudflare: a => a.path === 'new' ? { sessionId: MINE } : { sessionDescription: { type: 'offer', sdp: 'v=0' } } })).json.line as string;
const sdp = (kind: string, way = 'sendonly') => `v=0\r\nm=audio 9 UDP\r\na=sendonly\r\nm=${kind} 9 UDP\r\na=${way}\r\n`;
const paid = { status: 'active', stripe_subscription_id: 'sub' };

test.describe('the server', () => {
  test.describe.configure({ mode: 'serial' });

  test('a real camera is free for everyone unless ROOM_CAMERA is "paid"', async () => {
    const line = await tag(), cam = (env: object) => server({ action: 'cam', line, sdp: sdp('video'), mid: '2' }, { plan: null, env, cloudflare: () => ({ sessionDescription: { type: 'answer', sdp: 'v=0 a' } }) });
    for (const env of [{}, { ROOM_CAMERA: 'free' }, { VERCEL_ENV: 'production', ROOMS: 'on' }]) {
      const yes = await cam(env);
      expect([yes.json, yes.db.at(-1).p_cam], JSON.stringify(env)).toEqual([{ result: 'done', sdp: 'v=0 a' }, true]);
    }
    expect((await cam({ ROOM_CAMERA: 'paid' })).json.result).toBe('plan');
  });

  test('set to paid, a real camera needs a plan, and nothing reaches Cloudflare without one', async () => {
    const line = await tag(), cam = (plan: object | 'broken' | null, more: { email?: string; env?: object } = {}) => server({ action: 'cam', line, sdp: sdp('video'), mid: '2' }, { plan, cloudflare: () => ({ sessionDescription: { type: 'answer', sdp: 'v=0 a' } }), ...more, env: { ROOM_CAMERA: 'paid', ...more.env } });
    for (const plan of [null, { status: 'free' }, { status: 'canceled', stripe_subscription_id: 'sub' }, { status: 'trialing', trial_start: '2026-01-01T00:00:00Z' }]) {
      const no = await cam(plan);
      expect([no.json, no.asked.length, no.db.some(d => d.p_cam)], JSON.stringify(plan)).toEqual([{ result: 'plan' }, 0, false]);
    }
    const broken = await cam('broken');
    expect([broken.code, broken.asked.length]).toEqual([502, 0]);
    for (const plan of [paid, { status: 'trialing', trial_start: new Date().toISOString() }]) {
      const yes = await cam(plan);
      expect(yes.json).toEqual({ result: 'done', sdp: 'v=0 a' });
      expect(yes.asked[0].body.tracks).toEqual([{ location: 'local', mid: '2', trackName: 'cam', kind: 'video' }]);
      expect(yes.db.at(-1).p_cam).toBe(true);
    }
    expect((await cam(null, { email: 'Owner@example.com', env: { DEVELOPER_EMAIL: 'owner@example.com' } })).json.result).toBe('done');
    // Only asking changes nothing.
    const asking = await server({ action: 'cam', line }, { plan: paid, env: { ROOM_CAMERA: 'paid' } });
    expect([asking.json, asking.asked.length, asking.db.some(d => d.p_cam)]).toEqual([{ result: 'done' }, 0, false]);
  });

  test('past the cameras’ share of the month it says so, also to someone with a plan', async () => {
    const out = await server({ action: 'cam', line: await tag(), sdp: sdp('video'), mid: '2' }, { plan: paid, line: { camera: false } });
    expect([out.json, out.asked.length]).toEqual([{ result: 'full' }, 0]);
  });

  test('a picture can’t be slipped in with the mic, but receiving one is fine', async () => {
    const line = await tag(), mic = (way: string, cam = false) => server({ action: 'mic', line, sdp: sdp('video', way), mid: '1' }, { line: { cam }, cloudflare: () => ({ sessionDescription: { sdp: 'v=0' } }) });
    expect((await mic('sendonly')).code).toBe(400);
    expect((await mic('sendrecv')).code).toBe(400);
    expect((await mic('recvonly')).json.result).toBe('done');
    expect((await mic('sendonly', true)).json.result).toBe('done');
    for (const [way, code] of [['recvonly', 200], ['sendonly', 400]] as const) expect((await server({ action: 'answer', line, sdp: sdp('video', way) })).code).toBe(code);
  });

  test('you receive the cameras that are on, and stop when they may not be sent anymore', async () => {
    const line = await tag(), others = (cam: boolean) => [{ username: 'mina', session: MINA, mic: true, cam }];
    const on = await server({ action: 'sync', line }, { line: { others: others(true) }, cloudflare: a => a.method === 'GET' ? { dataChannels: [{ location: 'local', id: 2 }], tracks: [{ location: 'remote', sessionId: MINA, trackName: 'mic', mid: '4' }] }
      : a.path.endsWith('tracks/new') ? { tracks: [{ sessionId: MINA, trackName: 'cam', mid: '6' }], sessionDescription: { type: 'offer', sdp: 'v=0' } } : { dataChannels: [{ sessionId: MINA, id: 9 }] } });
    expect(on.asked.find(a => a.path.endsWith('tracks/new'))!.body.tracks).toEqual([{ location: 'remote', sessionId: MINA, trackName: 'cam', kind: 'video' }]);
    expect(on.json.people).toEqual([{ username: 'mina', face: 9, voice: '4', video: '6' }]);
    const off = await server({ action: 'sync', line }, { line: { others: others(false) }, cloudflare: a => a.method === 'GET' ? { dataChannels: [{ location: 'local', id: 2 }, { location: 'remote', sessionId: MINA, id: 9 }], tracks: [{ location: 'remote', sessionId: MINA, trackName: 'mic', mid: '4' }, { location: 'remote', sessionId: MINA, trackName: 'cam', mid: '6' }] } : {} });
    expect(off.asked.filter(a => a.method === 'PUT').map(a => [a.path, a.body])).toEqual([[`${MINE}/tracks/close`, { force: true, tracks: [{ mid: '6' }] }]]);
    expect(off.json.people).toEqual([{ username: 'mina', face: 9, voice: '4' }]);
  });
});

test('reporting a person: checked by the database, and Discord doesn’t hear who or what', async () => {
  const calls: any[] = [], posts: string[] = [];
  const admin = (result: object) => ({ rpc: async (fn: string, args: object) => { calls.push([fn, args]); return { data: result, error: null }; } });
  const send = (raw: object, result: object) => sendReport(admin(result), { id: 'me', email: 's@example.com' }, raw, (async (_: string, init: any) => { posts.push(init.body); return new Response(); }) as unknown as typeof fetch, 'https://discord.com/api/webhooks/1/x');
  expect((await send({ place: 'person', who: 'mina', reason: 'mean', said: 'shouted at me' }, { result: 'done', report: 'R7' })).status).toBe(200);
  expect(calls[0]).toEqual(['room_report', { p_me: 'me', p_who: 'mina', p_reason: 'mean', p_said: 'shouted at me' }]);
  expect(posts[0]).toContain('Report R7');
  expect(posts[0]).not.toMatch(/shouted|mina/);
  expect((await send({ place: 'person', who: 'mina', reason: 'mean' }, { result: 'gone' })).status).toBe(404);
  expect((await send({ place: 'person', who: 'mina', reason: 'nope' }, {})).status).toBe(400);
  expect((await send({ place: 'person', who: 7, reason: 'mean' }, {})).status).toBe(400);
  expect(posts).toHaveLength(1);
});

test('the migration: cameras stop at 500 GB, tables and server functions out of reach', () => {
  const sql = readFileSync('room_camera_migration.sql', 'utf8');
  expect(sql).toMatch(/SUM\(u\.bytes\), 0\) < 500000000000 FROM public\.live_room_usage u WHERE u\.day > .*- 32;/);
  expect(sql).toMatch(/REVOKE ALL ON live_room_removed, person_reports FROM anon, authenticated;/);
  expect(sql.match(/ENABLE ROW LEVEL SECURITY/g)).toHaveLength(2);
  const made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  expect([...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort()).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO authenticated/g)].map(m => m[1]).sort()).toEqual(['room_act', 'room_beat', 'room_join', 'rooms_home']);
  expect(USER_TABLES).toContain('live_room_removed');
});

// ── The page ──────────────────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: { full_name: 'Jordan Kim' } };
const mina: Mate = { username: 'mina', name: 'Mina', school: 'berkeley.edu', character: 'cat.ink.amber.wizard.none.stripes.violet.night', away: false, studying: null, cam: false, wire: 'abc' };

/** A room with Mina. The camera, the face model and WebRTC are played by the page. */
async function enter(page: Page, opts: { status?: string; server?: string; mine?: boolean } = {}) {
  const state = { camera: true, people: [mina], beats: [] as any[], asked: [] as any[], acts: [] as any[], reports: [] as any[], removed: [] as string[], out: false, blocked: [] as object[] };
  await page.addInitScript(user => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user }));
    const lab = (window as any).lab = { senders: [] as any[], copies: [] as any[], own: null as any, looks: 0 };
    const picture = () => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const x = c.getContext('2d')!; setInterval(() => { x.fillStyle = `hsl(${performance.now() / 10} 60% 50%)`; x.fillRect(0, 0, 64, 48); }, 50); return c.captureStream(20); };
    const clone = MediaStreamTrack.prototype.clone;
    MediaStreamTrack.prototype.clone = function () { const t = clone.call(this); lab.copies.push(t); return t; };
    navigator.mediaDevices.getUserMedia = async () => lab.own = picture();
    (window as any).RTCPeerConnection = class extends EventTarget {
      connectionState = 'new'; iceGatheringState = 'complete'; localDescription: any = null; them = [{ mid: 'v', receiver: { track: picture().getVideoTracks()[0] } }];
      createDataChannel(_: string, o: { id: number }) { const c: any = { id: o.id, readyState: 'open', send: (b: Uint8Array) => { if (b.length === 1 && o.id === 2) lab.looks++; }, close() {} }; setTimeout(() => c.onopen?.()); return c; }
      async setRemoteDescription() {}
      async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
      async createOffer() { return { type: 'offer', sdp: 'v=0' }; }
      async setLocalDescription(d: any) { this.localDescription = d; setTimeout(() => { this.connectionState = 'connected'; this.dispatchEvent(new Event('connectionstatechange')); }); }
      addTransceiver(track: any, how: any) { const sender = { track, how, async replaceTrack(t: any) { this.track = t; } }; lab.senders.push(sender); return { mid: '1', sender }; }
      getTransceivers() { return this.them; }
      async getStats() { return new Map(); }
      close() { this.connectionState = 'closed'; }
    };
  }, account);
  // The real one needs a face and a graphics chip. This one says "on" as soon as there's a picture.
  await page.route('**/three/tracker.ts*', r => r.fulfill({ contentType: 'text/javascript', body: `export function track(video, say) { let s; navigator.mediaDevices.getUserMedia({ video: true }).then(async got => { s = video.srcObject = got; await video.play(); say('on'); }); return { stop() { s?.getTracks().forEach(t => t.stop()); video.srcObject = null; }, center() {} }; }` }));
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), fn = new URL(req.url()).pathname.split('/').pop()!, room = state.out ? null : { id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, mine: opts.mine ?? false, people: state.people, invited: [] };
    const home = { school: 'berkeley.edu', named: true, room, removed: state.removed, invites: [], rooms: [] };
    if (req.url().includes('/auth/v1/')) return route.fulfill({ json: account });
    if (fn === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (fn === 'rooms_home') return route.fulfill({ json: home });
    if (fn === 'room_act') { state.acts.push(req.postDataJSON()); state.people = []; return route.fulfill({ json: { result: 'done', home: { ...home, room: { ...room, people: [] } } } }); }
    if (fn === 'room_beat') { state.beats.push(req.postDataJSON()); return route.fulfill({ json: { result: 'done', room, voice: true, camera: state.camera, removed: state.removed } }); }
    if (fn === 'friends_home' || fn === 'friend_act') { const f = { me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [], asks: [], sent: [], unnamed: 0, blocked: state.blocked }; if (fn === 'friend_act') { state.acts.push(req.postDataJSON()); f.blocked = state.blocked = [{ username: 'mina', name: 'Mina' }]; } return route.fulfill({ json: fn === 'friend_act' ? { result: 'done', home: f } : f }); }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => { const b = r.request().postDataJSON(); if (b.report) state.reports.push(b.report); return r.fulfill({ json: b.report ? { ok: true } : { status: opts.status ?? 'active' } }); });
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.route('**/api/room', r => {
    const body = r.request().postDataJSON(); state.asked.push(body);
    if (body.action === 'cam' && opts.server) return r.fulfill({ json: { result: opts.server } });
    return r.fulfill({ json: { result: 'done', line: 'mine', sdp: 'v=0', ...(body.action === 'sync' ? { sdp: undefined, face: 2, people: state.people.map(p => ({ username: p.username, face: 9, video: p.cam ? 'v' : undefined })) } : {}) } });
  });
  await page.goto('/rooms');
  await expect(button(page, 'Mic off')).toBeEnabled();
  return state;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const lab = <T,>(page: Page, f: (l: any) => T) => page.evaluate(`(${f})(window.lab)`) as Promise<T>;
async function camera(page: Page) { await button(page, 'You').click(); await button(page, 'Turn camera on').click(); await expect(button(page, 'Show my real camera')).toBeEnabled(); }

test('your picture goes nowhere until you say yes, and one tap brings your character back', async ({ page }) => {
  const state = await enter(page);
  await camera(page);
  await expect(page.getByText('The picture never leaves this device.')).toBeVisible();
  await button(page, 'Show my real camera').click();
  await expect(page.getByText('Everyone here, and anyone who joins, sees you and what’s behind you until you switch back.')).toBeVisible();
  expect([state.asked.some(a => a.action === 'cam'), await lab(page, l => l.copies.length)]).toEqual([false, 0]);
  await button(page, 'Keep my character').click();
  expect(await lab(page, l => l.copies.length)).toBe(0);

  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  await button(page, 'What others see').click();
  await expect(page.getByText('They can’t see your tasks')).toBeVisible();
  await expect.poll(() => state.beats.at(-1).p_cam).toBe(true);
  // Small on purpose: the size and speed are what it costs.
  expect(await lab(page, l => l.senders[0].how.sendEncodings[0])).toMatchObject({ maxBitrate: 200_000, maxFramerate: 15 });
  expect(await lab(page, l => l.senders[0].track === l.copies[0])).toBe(true);
  // Others look again only after Soma knows.
  await expect.poll(() => lab(page, l => l.looks)).toBeGreaterThan(0);

  await button(page, 'Back to my character').first().click();
  await expect(page.getByText('Everyone here sees your real camera.')).toHaveCount(0);
  expect(await lab(page, l => [l.senders[0].track, l.copies[0].readyState, l.own.getTracks()[0].readyState])).toEqual([null, 'ended', 'live']);
  await expect.poll(() => state.beats.at(-1).p_cam).toBe(false);
});

test('turning the camera off or leaving stops the picture too', async ({ page }) => {
  await enter(page);
  await camera(page);
  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  await button(page, 'Camera on').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toHaveCount(0);
  expect(await lab(page, l => [l.copies[0].readyState, l.own.getTracks()[0].readyState])).toEqual(['ended', 'ended']);
  await button(page, 'Turn camera on').click();
  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  await page.getByRole('group', { name: 'Together' }).getByRole('button', { name: 'Friends' }).click();
  await expect(page.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible();
  expect(await lab(page, l => [l.copies.length, l.copies.every((t: any) => t.readyState === 'ended')])).toEqual([2, true]);
});

const friends = (page: Page, name = 'Friends') => page.getByRole('group', { name: 'Together' }).getByRole('button', { name }).click();
test('back from another page your real camera is as you left it; after you turn it off it asks again', async ({ page }) => {
  const state = await enter(page);
  await camera(page);
  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  await friends(page);
  await expect(page.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible();
  await expect.poll(() => state.beats.at(-1).p_cam).toBe(false);
  expect(await lab(page, l => [l.own.getTracks()[0].readyState, l.senders[0].track])).toEqual(['ended', null]);

  await friends(page, 'Study rooms');
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  await expect.poll(() => state.beats.at(-1).p_cam).toBe(true);
  expect([state.asked.filter(a => a.action === 'open').length, await lab(page, l => l.copies.at(-1).readyState)]).toEqual([1, 'live']);

  await button(page, 'Camera on').click();
  await button(page, 'You').click();
  await button(page, 'Turn camera on').click();
  await expect(button(page, 'Show my real camera')).toBeEnabled();
  await page.waitForTimeout(300);
  await expect(page.getByText('Everyone here sees your real camera.')).toHaveCount(0);
  expect(await lab(page, l => l.copies.at(-1).readyState)).toBe('ended');
});

test('back from another page as your character, your face isn’t shown', async ({ page }) => {
  const state = await enter(page);
  await camera(page);
  await friends(page);
  await expect(page.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible();
  await friends(page, 'Study rooms');
  await expect(button(page, 'Camera on')).toBeVisible();
  await button(page, 'You').click();
  await expect(button(page, 'Show my real camera')).toBeEnabled();
  await page.waitForTimeout(300);
  expect([state.asked.some(a => a.action === 'cam'), await lab(page, l => l.copies.length)]).toEqual([false, 0]);
});

test('someone on the free plan can show their real camera', async ({ page }) => {
  await enter(page, { status: 'free' });
  await camera(page);
  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  await expect(page.getByText('Soma Premium')).toHaveCount(0);
});

test('when it needs a plan: it says what is free, the copy is let go of, the voices aren’t touched', async ({ page }) => {
  const state = await enter(page, { status: 'free', server: 'plan' });
  await camera(page);
  const opens = state.asked.filter(a => a.action === 'open').length;
  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Your real camera is part of Soma Premium. Your character and your voice are free.')).toBeVisible();
  expect(await lab(page, l => [l.senders.length, l.copies.every((t: any) => t.readyState === 'ended')])).toEqual([0, true]);
  expect(state.asked.filter(a => a.action === 'open')).toHaveLength(opens);
  await expect(button(page, 'Mic off')).toBeEnabled();
  await button(page, 'See plans').click();
  await expect(page).toHaveURL(/pricing/);
});

test('at the cameras’ limit yours stops by itself and voice goes on', async ({ page }) => {
  const state = await enter(page);
  await camera(page);
  await button(page, 'Show my real camera').click();
  await button(page, 'Show my camera').click();
  await expect(page.getByText('Everyone here sees your real camera.')).toBeVisible();
  state.camera = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Real cameras are paused for now, so everyone is their character. Voices still work.')).toBeVisible();
  expect(await lab(page, l => l.copies[0].readyState)).toBe('ended');
  await expect(button(page, 'Mic off')).toBeEnabled();
});

test('someone else’s real camera shows, with a sign beside their name, until they switch back', async ({ page }) => {
  const state = await enter(page), again = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const desk = page.locator('p', { hasText: 'Mina' });
  await expect(desk).toBeVisible();
  await expect(desk.locator('video')).toHaveCount(0);
  state.people = [{ ...mina, cam: true, wire: 'abc*' }];
  await again();
  await expect(desk.getByLabel('Real camera on')).toBeVisible();
  await expect.poll(() => desk.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(64);
  state.people = [{ ...mina, wire: 'abc*' }];
  await again();
  await expect(desk.getByLabel('Real camera on')).toHaveCount(0);
  await expect(desk.locator('video')).toHaveCount(0);
});

test('the leader can remove someone, and still report them after', async ({ page }) => {
  const state = await enter(page, { mine: true });
  await button(page, 'People').click();
  await button(page, 'More for Mina').click();
  await page.getByRole('menuitem', { name: 'Remove from room' }).click();
  await expect(page.getByText('They can’t come back to this room unless you invite them again.')).toBeVisible();
  expect(state.acts).toEqual([]);
  await button(page, 'Remove').click();
  await expect(page.getByText('Nobody else yet.')).toBeVisible();
  expect(state.acts).toEqual([{ p_action: 'remove', p_who: 'mina' }]);
  const gone = page.getByRole('region', { name: 'Were here' });
  await gone.getByRole('button', { name: 'More for Mina' }).click();
  await gone.getByRole('menuitem', { name: 'Report' }).click();
  await gone.getByLabel('What happened?').fill('Shouted at everyone');
  await gone.getByRole('button', { name: 'Bullying or threats' }).click();
  await expect(gone.getByText('Reported. We read every report. Mina isn’t told.')).toBeVisible();
  expect(state.reports).toEqual([{ place: 'person', who: 'mina', reason: 'mean', said: 'Shouted at everyone' }]);
});

test('anyone can block or report; only the leader can remove', async ({ page }) => {
  const state = await enter(page);
  await button(page, 'People').click();
  await button(page, 'More for Mina').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Report', 'Block']);
  await page.getByRole('menuitem', { name: 'Block' }).click();
  expect(state.acts).toEqual([]);
  await button(page, 'Block').click();
  await expect(page.getByText('Blocked', { exact: true })).toBeVisible();
  // The list stays open behind the question, and there's nothing left to block.
  await button(page, 'More for Mina').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Report']);
  expect(state.acts).toHaveLength(1);
  expect(state.acts[0]).toMatchObject({ p_action: 'block' });
});

test('removed from a room: you’re told, and not that you were away', async ({ page }) => {
  const state = await enter(page);
  // Coming back to the tab asks for the list and checks in at once: either may answer first.
  state.out = true; state.removed = ['r1'];
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('You were removed from CS 61A midterm by its leader.')).toBeVisible();
  await expect(page.getByText('You were away')).toHaveCount(0);
});

test('it fits a phone, with the way back in reach', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, { mine: true });
  await camera(page);
  await button(page, 'Show my real camera').click();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await wide()).toBeLessThanOrEqual(0);
  await button(page, 'Show my camera').click();
  await expect(button(page, 'Back to my character')).toHaveCount(2);
  expect(await wide()).toBeLessThanOrEqual(0);
  await button(page, 'People').click();
  await button(page, 'More for Mina').click();
  await page.getByRole('menuitem', { name: 'Report' }).click();
  expect(await wide()).toBeLessThanOrEqual(0);
});
