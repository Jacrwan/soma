import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as api from '../api/room';
import { roomsEnabled } from '../config/rooms';
import { REST, pack, unpack } from '../src/components/Character/pose';
import type { Mate } from '../src/lib/rooms';

/**
 * Voice and moving characters in study rooms (2026-12-29). What the database
 * counts and allows was run against a throwaway Postgres, and two real
 * browsers talked through the real Cloudflare (see docs/CHANGES.md). Here:
 * the server's decisions, and what the page does.
 */

const handler = ((api.default as any).default ?? api.default) as (req: object, res: object) => Promise<unknown>;

// ── The server ────────────────────────────────────────────────────────────────
type Line = { may: string; mine: string | null; others: { username: string; session: string; mic: boolean }[]; apart: string[]; shut: string[] };
const MINE = 'aaaa1111aaaa1111aaaa1111', MINA = 'bbbb2222bbbb2222bbbb2222', GONE = 'cccc3333cccc3333cccc3333', SECRET = 'cloudflare-secret-value';
const line = (more: Partial<Line> = {}): Line => ({ may: 'yes', mine: MINE, others: [], apart: [], shut: [], ...more });
type Asked = { method: string; path: string; body: any; auth: string | null };

/** Runs one request with Supabase and Cloudflare played by the test. */
async function server(body: object, opts: { lines?: (Line | 'broken')[]; env?: Record<string, string>; email?: string; token?: string; cloudflare?: (a: Asked) => object | [number, object] | undefined } = {}) {
  const keep = { env: { ...process.env }, fetch: globalThis.fetch, error: console.error }, asked: Asked[] = [], db: { fn: string; args: any }[] = [], logs: string[] = [];
  Object.assign(process.env, { VITE_SUPABASE_URL: 'https://soma-regression.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', CLOUDFLARE_ROOMS_APP_ID: 'app', CLOUDFLARE_ROOMS_APP_SECRET: SECRET, ...opts.env });
  const lines = [...(opts.lines ?? [line()])];
  console.error = (...a: unknown[]) => { logs.push(a.join(' ')); };
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input?.url ?? input)), sent = init.body ? JSON.parse(init.body) : undefined;
    if (url.hostname === 'rtc.live.cloudflare.com') {
      const a = { method: init.method, path: url.pathname.split('/').slice(5).join('/'), body: sent, auth: new Headers(init.headers).get('authorization') };
      asked.push(a);
      const out = opts.cloudflare?.(a) ?? {}, [status, json] = Array.isArray(out) ? out : [200, out];
      return Response.json(json, { status });
    }
    if (url.pathname.endsWith('/user')) return Response.json({ id: '11111111-1111-4111-8111-111111111111', email: opts.email ?? 's@example.com', aud: 'authenticated' });
    const fn = url.pathname.split('/').pop()!; db.push({ fn, args: sent });
    if (fn !== 'room_line') return Response.json(null);
    const next = lines.length > 1 ? lines.shift()! : lines[0];
    return next === 'broken' ? Response.json({ code: '42P01', message: 'secret detail' }, { status: 400 }) : Response.json(next);
  }) as typeof fetch;
  const res = { code: 200, json: null as any, headers: {} as Record<string, string> };
  const answer = { setHeader: (k: string, v: string) => { res.headers[k] = v; }, status(c: number) { res.code = c; return this; }, json(j: unknown) { res.json = j; return this; } };
  try { await handler({ method: 'POST', headers: { authorization: `Bearer ${opts.token ?? 't'}`, 'x-forwarded-for': String(Math.random()) }, body }, answer); }
  finally { globalThis.fetch = keep.fetch; console.error = keep.error; process.env = keep.env; }
  return { ...res, asked, db, logs: logs.join('\n') };
}
/** The tag the server gave this connection. */
const opened = async () => (await server({ action: 'open' }, { lines: [line({ mine: null }), line()], cloudflare: a => a.path === 'new' ? { sessionId: MINE } : { sessionDescription: { type: 'offer', sdp: 'v=0' } } })).json.line as string;

test.describe('the server', () => {
  test.describe.configure({ mode: 'serial' });

  test('opens a connection without giving away its id or the key', async () => {
    const out = await server({ action: 'open' }, { lines: [line({ mine: null }), line()], cloudflare: a => a.path === 'new' ? { sessionId: MINE } : { sessionDescription: { type: 'offer', sdp: 'v=0' } } });
    expect(out.json).toMatchObject({ result: 'done', sdp: 'v=0' });
    expect(JSON.stringify(out.json)).not.toContain(MINE);
    expect(JSON.stringify(out.json)).not.toContain(SECRET);
    expect(out.asked.every(a => a.auth === `Bearer ${SECRET}`)).toBe(true);
    expect(out.db.map(d => d.args.p_open)).toEqual([undefined, MINE]);
    expect(out.headers['Cache-Control']).toBe('no-store');
  });

  test('at the limit, out of the room, or with the count unreadable, Cloudflare is never asked', async () => {
    for (const action of ['open', 'sync', 'mic', 'answer']) {
      const limit = await server({ action }, { lines: [line({ may: 'limit', mine: null })] });
      expect([limit.json.result, limit.asked.length]).toEqual(['limit', 0]);
      const closed = await server({ action }, { lines: [line({ may: 'closed', mine: null })] });
      expect([closed.json.result, closed.asked.length]).toEqual(['closed', 0]);
      const broken = await server({ action }, { lines: ['broken'] });
      expect([broken.code, broken.json, broken.asked.length]).toEqual([502, { error: 'failed' }, 0]);
      expect(broken.logs).not.toContain('secret detail');
    }
  });

  test('is closed when rooms are off, to connected apps, and without a sign-in', async () => {
    expect((await server({ action: 'open' }, { env: { ROOMS: 'off' } })).code).toBe(404);
    expect((await server({ action: 'open' }, { env: { VERCEL_ENV: 'production' } })).code).toBe(404);
    const app = `x.${Buffer.from(JSON.stringify({ client_id: 'claude' })).toString('base64url')}.x`;
    const refused = await server({ action: 'open' }, { token: app });
    expect([refused.code, refused.asked.length, refused.db.length]).toEqual([403, 0, 0]);
    expect((await server({ action: 'steal' })).code).toBe(400);
    // The rule is written twice, since api/ can't load config/. They have to agree.
    for (const env of [{}, { ROOMS: 'on' }, { ROOMS: 'off' }, { VERCEL_ENV: 'production' }, { VERCEL_ENV: 'production', ROOMS: 'on' }, { VERCEL_ENV: 'preview' }] as Record<string, string>[])
      expect((await server({ action: 'open' }, { env, lines: [line({ may: 'limit' })] })).code === 200, JSON.stringify(env)).toBe(roomsEnabled(env));
  });

  test('before they open, only Soma’s owner gets in, and ROOMS "off" stops them too', async () => {
    const as = (email: string, env: Record<string, string> = {}) => server({ action: 'open' }, { email, env: { VERCEL_ENV: 'production', DEVELOPER_EMAIL: 'owner@example.com', ...env }, lines: [line({ may: 'limit' })] });
    expect([(await as('Owner@example.com')).code, (await as('s@example.com')).code, (await as('owner@example.com', { ROOMS: 'off' })).code]).toEqual([200, 404, 404]);
    const refused = await as('s@example.com');
    expect([refused.asked.length, refused.db.length]).toEqual([0, 0]);
  });

  test('connects you to the people in your room and lets go of anyone who isn’t', async () => {
    const tag = await opened();
    const out = await server({ action: 'sync', line: tag }, {
      lines: [line({ others: [{ username: 'mina', session: MINA, mic: true }] })],
      cloudflare: a => a.method === 'GET' ? { tracks: [{ location: 'remote', sessionId: GONE, mid: '4', status: 'active' }], dataChannels: [{ location: 'local', id: 2, status: 'active' }, { location: 'remote', sessionId: GONE, id: 7, status: 'active' }] }
        : a.path.endsWith('datachannels/new') ? { dataChannels: [{ location: 'remote', sessionId: MINA, id: 9 }] }
        : a.path.endsWith('tracks/new') ? { tracks: [{ sessionId: MINA, mid: '5' }], sessionDescription: { type: 'offer', sdp: 'v=0' } } : {},
    });
    expect(out.json).toEqual({ result: 'done', sdp: 'v=0', again: false, sweep: false, face: 2, people: [{ username: 'mina', face: 9, voice: '5' }] });
    const did = (end: string) => out.asked.filter(a => a.path === `${MINE}/${end}`).map(a => a.body);
    expect(did('tracks/close')).toEqual([{ force: true, tracks: [{ mid: '4' }] }]);
    expect(did('datachannels/close')).toEqual([{ dataChannels: [{ id: 7 }] }]);
    expect(did('tracks/new')).toEqual([{ tracks: [{ location: 'remote', sessionId: MINA, trackName: 'mic', kind: 'audio' }] }]);
  });

  test('someone you blocked stops receiving you, not only you them', async () => {
    const out = await server({ action: 'sync', line: await opened() }, {
      lines: [line({ apart: [MINA] })],
      cloudflare: a => a.path === MINA ? { tracks: [{ location: 'remote', sessionId: MINE, mid: '3', status: 'active' }, { location: 'remote', sessionId: GONE, mid: '8', status: 'active' }] } : a.method === 'GET' ? { dataChannels: [{ location: 'local', id: 2 }] } : {},
    });
    expect(out.asked.filter(a => a.method === 'PUT')).toMatchObject([{ path: `${MINA}/tracks/close`, body: { tracks: [{ mid: '3' }] } }]);
  });

  test('leaving while it’s being set up closes it again', async () => {
    const got = { tracks: [{ location: 'remote', sessionId: MINA, mid: '5', status: 'active' }], dataChannels: [{ location: 'local', id: 2, status: 'active' }] };
    const out = await server({ action: 'sync', line: await opened() }, { lines: [line({ others: [{ username: 'mina', session: MINA, mic: true }] }), line({ may: 'closed', mine: null })], cloudflare: a => a.method === 'GET' ? got : {} });
    expect(out.json).toEqual({ result: 'closed' });
    expect(out.asked.at(-2)).toMatchObject({ path: `${MINE}/tracks/close`, body: { force: true, tracks: [{ mid: '5' }] } });
  });

  test('a connection whose owner left is closed and counted; one it can’t check is kept for next time', async () => {
    const shut = async (status: number) => (await server({ action: 'sweep' }, { lines: [line({ shut: [GONE] })], cloudflare: a => a.method === 'GET' ? [status, { tracks: [{ location: 'remote', sessionId: MINA, mid: '1' }, { location: 'local', mid: '0' }] }] : {} }));
    const open = await shut(200);
    expect(open.asked[1].body.tracks).toEqual([{ mid: '1' }, { mid: '0' }]);
    expect(open.db.at(-1)).toEqual({ fn: 'room_shut', args: { p_session: GONE, p_was_open: true } });
    expect((await shut(410)).db.at(-1)).toEqual({ fn: 'room_shut', args: { p_session: GONE, p_was_open: false } });
    expect((await shut(503)).db.map(d => d.fn)).toEqual(['room_line']);
  });

  test('another tab’s connection, pictures and nonsense are refused', async () => {
    const tag = await opened(), sdp = (kind: string) => `v=0\r\nm=${kind} 9 UDP\r\n`;
    expect((await server({ action: 'sync', line: 'other' })).json).toEqual({ result: 'moved' });
    for (const bad of [{ sdp: sdp('video'), mid: '1' }, { sdp: sdp('audio'), mid: '../x' }, { sdp: 7, mid: '1' }, { mid: '1' }]) expect((await server({ action: 'mic', line: tag, ...bad })).code).toBe(400);
    const good = await server({ action: 'mic', line: tag, sdp: sdp('audio'), mid: '1' }, { cloudflare: () => ({ sessionDescription: { type: 'answer', sdp: 'v=0' } }) });
    expect(good.json).toEqual({ result: 'done', sdp: 'v=0' });
    expect(good.db.at(-1)!.args.p_mic).toBe(true);
    const failed = await server({ action: 'sync', line: tag }, { cloudflare: () => [500, { errorDescription: `${MINE} ${SECRET}` }] });
    expect([failed.code, failed.json]).toEqual([502, { error: 'failed' }]);
    expect(failed.logs).not.toMatch(new RegExp(`${MINE}|${SECRET}`));
  });
});

test('the migration: 800 GB in 31 days, tables and server functions out of reach', () => {
  const sql = readFileSync('room_voice_migration.sql', 'utf8');
  expect(sql).toMatch(/SUM\(u\.bytes\), 0\) < 800000000000 FROM public\.live_room_usage u WHERE u\.day > .*- 32;/);
  expect(sql).toMatch(/REVOKE ALL ON live_room_lines, live_room_usage FROM anon, authenticated;/);
  expect(sql.match(/ENABLE ROW LEVEL SECURITY/g)).toHaveLength(2);
  const made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  expect([...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort()).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO authenticated/g)].map(m => m[1])).toEqual(['room_beat']);
});

test('a face travels as 17 small numbers and nothing else, the last for what they’re doing', () => {
  const face = { ...REST, turn: -.8, mouth: .5, smile: 9, cry: 1 }, sent = pack(face, 300, 'phone');
  expect(sent.byteLength).toBe(17);
  const got = unpack(sent.buffer)!;
  expect(got.n).toBe(300 & 255);
  expect(got.face.turn).toBeCloseTo(-.8, 1);
  expect(got.face.mouth).toBeCloseTo(.5, 1);
  expect(got.face.smile).toBe(1.5);
  expect(got.doing).toBe('phone');
  expect(unpack(pack(face, 1).buffer)!.doing).toBeNull();
  // Anything unknown is no telling, never a guess.
  const odd = pack(face, 1); odd[16] = 90; expect(unpack(odd.buffer)!.doing).toBeNull();
  expect(unpack(new ArrayBuffer(1))).toBeNull();
  expect(unpack(new ArrayBuffer(5000))).toBeNull();
});

// ── The page ──────────────────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: { full_name: 'Jordan Kim' } };
const mina: Mate = { username: 'mina', name: 'Mina', school: 'berkeley.edu', character: 'cat.ink.amber.wizard.none.stripes.violet.night', away: false, studying: null, mic: true, wire: 'abc+' };
const room = { id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, people: [mina], invited: [] };

/** A room with Mina in it, where WebRTC and the microphone are played by the page. `window.lab` sees what went out. */
async function enter(page: Page, opts: { answer?: (action: string) => object | undefined } = {}) {
  const state = { voice: true, beats: [] as any[], asked: [] as any[], people: [mina] };
  await page.addInitScript(user => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user }));
    const lab = (window as any).lab = { sent: [] as number[][], chans: {} as Record<number, any>, pcs: [] as any[], mics: [] as any[], senders: [] as any[], deny: '', voice: 0 };
    const tone = () => { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination(); g.gain.value = .4; o.connect(g).connect(d); o.start(); return d.stream.getAudioTracks()[0]; };
    (window as any).RTCPeerConnection = class extends EventTarget {
      connectionState = 'new'; iceGatheringState = 'complete'; localDescription: any = null; them: any[] = [];
      constructor() { super(); lab.pcs.push(this); }
      createDataChannel(_: string, o: { id: number }) { const c: any = { id: o.id, readyState: 'open', send: (b: Int8Array) => lab.sent.push([o.id, ...b]), close() { this.readyState = 'closed'; } }; lab.chans[o.id] = c; setTimeout(() => c.onopen?.()); return c; }
      async setRemoteDescription(d: any) { if (/voice/.test(d.sdp) && !this.them.length) this.them = [{ mid: '5', receiver: { track: tone() } }]; }
      async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
      async createOffer() { return { type: 'offer', sdp: 'v=0' }; }
      async setLocalDescription(d: any) { this.localDescription = d; setTimeout(() => { this.connectionState = 'connected'; this.dispatchEvent(new Event('connectionstatechange')); }); }
      addTransceiver(track: any) { const sender = { track, async replaceTrack(t: any) { this.track = t; } }; lab.senders.push(sender); return { mid: '1', sender }; }
      getTransceivers() { return this.them; }
      async getStats() { return new Map([['t', { type: 'transport', bytesReceived: lab.voice }]]); }
      close() { this.connectionState = 'closed'; }
    };
    navigator.mediaDevices.getUserMedia = async () => { if (lab.deny) throw new DOMException('no', lab.deny); const t = tone(); lab.mics.push(t); return new MediaStream([t]); };
  }, account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), fn = url.pathname.split('/').pop()!, now = { ...room, people: state.people };
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (fn === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (fn === 'rooms_home' || fn === 'room_act') return route.fulfill({ json: fn === 'rooms_home' ? { school: 'berkeley.edu', named: true, room: now, invites: [], rooms: [] } : { result: 'done', home: { school: 'berkeley.edu', named: true, room: null, invites: [], rooms: [] } } });
    if (fn === 'friends_home') return route.fulfill({ json: { me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [], asks: [], sent: [], unnamed: 0, blocked: [] } });
    if (fn === 'room_beat') { state.beats.push(req.postDataJSON()); return route.fulfill({ json: { result: 'done', room: now, voice: state.voice } }); }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.route('**/api/room', r => {
    const body = r.request().postDataJSON(); state.asked.push(body);
    return r.fulfill({ json: opts.answer?.(body.action) ?? { result: 'done', line: 'mine', sdp: body.action === 'sync' ? 'v=0 voice' : 'v=0', ...(body.action === 'sync' ? { face: 2, people: state.people.map(p => ({ username: p.username, face: 9, voice: '5' })) } : {}) } });
  });
  await page.goto('/rooms');
  await expect(page.getByRole('heading', { name: 'CS 61A midterm' })).toBeVisible();
  return state;
}
const mic = (page: Page) => page.getByRole('button', { name: /^Mic o/ });
const lab = <T,>(page: Page, f: (l: any) => T) => page.evaluate(`(${f})(window.lab)`) as Promise<T>;

test('the mic is off, and not even asked for, until you press it; pressing again lets go of it', async ({ page }) => {
  const state = await enter(page);
  await expect(mic(page)).toBeEnabled();
  await expect(mic(page)).toHaveText('Mic off');
  expect(await lab(page, l => l.mics.length)).toBe(0);
  expect(state.asked.map(a => a.action)).toEqual(expect.arrayContaining(['open', 'answer', 'sync']));
  expect(state.asked.some(a => a.action === 'mic')).toBe(false);

  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => state.beats.at(-1).p_mic).toBe(true);
  expect(await lab(page, l => l.senders[0].track === l.mics[0])).toBe(true);
  // Your own name lights up, so you can tell it's working.
  await expect(page.locator('p[data-talking]', { hasText: 'You' })).toBeVisible();

  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic off');
  expect(await lab(page, l => [l.mics[0].readyState, l.senders[0].track === l.mics[0]])).toEqual(['ended', false]);
  await expect.poll(() => state.beats.at(-1).p_mic).toBe(false);
  // On again without setting anything up again.
  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  expect(state.asked.filter(a => a.action === 'mic')).toHaveLength(1);
});

test('a blocked microphone says what to do', async ({ page }) => {
  await enter(page);
  await expect(mic(page)).toBeEnabled();
  await lab(page, l => { l.deny = 'NotAllowedError'; });
  await mic(page).click();
  await expect(page.getByText('The microphone is blocked. Allow it from the icon in the address bar')).toBeVisible();
  await expect(mic(page)).toHaveText('Mic off');
});

test('the others: who is talking, and the sound off', async ({ page }) => {
  await enter(page);
  const name = page.locator('p', { hasText: 'Mina' }).filter({ has: page.getByLabel('Mic on') });
  await expect(name).toBeVisible();
  // Reading a voice's loudness needs a click on the page first, as any sound does.
  await page.getByRole('button', { name: 'Sound on' }).click();
  await expect(page.getByRole('button', { name: 'Sound off' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Sound off' }).click();
});

test('only a face you make goes out: nothing by itself, 17 bytes when you pull one', async ({ page }) => {
  await enter(page);
  await expect(mic(page)).toBeEnabled();
  await expect.poll(() => lab(page, l => l.sent.length)).toBeGreaterThan(0);
  // "I'm here", one byte to each person.
  expect(await lab(page, l => l.sent)).toEqual([[9, 1]]);
  await page.mouse.move(400, 300); await page.mouse.move(700, 400);
  await page.waitForTimeout(400);
  expect(await lab(page, l => l.sent.length)).toBe(1);
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.getByRole('button', { name: 'Smile' }).click();
  await expect.poll(() => lab(page, l => l.sent.filter((s: number[]) => s[0] === 2 && s.length === 18).length)).toBeGreaterThan(0);
});

test('someone new is connected to at once, and someone who left is let go of', async ({ page }) => {
  const state = await enter(page);
  await expect(mic(page)).toBeEnabled();
  await expect.poll(() => state.asked.filter(a => a.action === 'said').length).toBe(1);
  const syncs = () => state.asked.filter(a => a.action === 'sync').length, before = syncs();
  state.people = [];
  await lab(page, l => l.chans[2].onmessage({ data: new Uint8Array([1]).buffer }));
  await expect(page.getByText('1 of 6 here.')).toBeVisible();
  await expect.poll(syncs).toBe(before + 1);
  await expect.poll(() => lab(page, l => l.chans[9].readyState)).toBe('closed');
});

test('at the monthly limit voice stops by itself, the room stays, and it comes back by itself', async ({ page }) => {
  await page.clock.install();
  const state = await enter(page);
  await page.clock.runFor(2000);
  await expect(mic(page)).toBeEnabled();
  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  state.voice = false;
  await page.clock.runFor(16_000);
  await expect(page.getByText('Voice and moving characters are paused for now.')).toBeVisible();
  await expect(mic(page)).toBeDisabled();
  await page.clock.runFor(1000);
  expect(await lab(page, l => [l.mics[0].readyState, l.pcs.every((p: any) => p.connectionState === 'closed')])).toEqual(['ended', true]);
  await expect(page.getByText('2 of 6 here.')).toBeVisible();
  const opens = () => state.asked.filter(a => a.action === 'open').length, was = opens();
  await page.clock.runFor(60_000);
  expect(opens()).toBe(was);
  state.voice = true;
  await page.clock.runFor(16_000);
  await expect.poll(opens).toBe(was + 1);
});

test('two minutes without the count getting through, and it hangs up', async ({ page }) => {
  await page.clock.install();
  await enter(page);
  await page.clock.runFor(2000);
  await expect(mic(page)).toBeEnabled();
  await page.route('**/rpc/room_beat', r => r.fulfill({ status: 500, json: {} }));
  for (let i = 0; i < 10; i++) { await page.clock.fastForward(15_000); await page.waitForTimeout(30); }
  await expect(mic(page)).toBeDisabled();
  await page.clock.runFor(1000);
  expect(await lab(page, l => l.pcs.every((p: any) => p.connectionState === 'closed'))).toBe(true);
});

test('far more data than voices can be, and it hangs up; what came in is reported', async ({ page }) => {
  await page.clock.install();
  const state = await enter(page);
  await page.clock.runFor(2000);
  await expect(mic(page)).toBeEnabled();
  await lab(page, l => { l.voice = 60_000; });
  await page.clock.runFor(16_000);
  await expect.poll(() => state.beats.reduce((n, b) => n + b.p_bytes, 0)).toBe(60_000);
  await lab(page, l => { l.voice = 9_000_000; });
  await page.clock.runFor(6000);
  await expect(page.getByText('Couldn’t connect voice.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a dropped connection comes back by itself, with the mic still on', async ({ page }) => {
  await page.clock.install();
  let hold = false, again = false;
  const state = await enter(page, { answer: a => a !== 'sync' ? undefined : hold ? { result: 'moved' } : again ? { result: 'done', again: true, face: 2, people: [] } : undefined });
  await page.clock.runFor(2000);
  await expect(mic(page)).toBeEnabled();
  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  const count = (action: string) => state.asked.filter(a => a.action === action).length;
  expect([count('open'), count('mic')]).toEqual([1, 1]);
  // It drops while a second try at reaching someone is waiting: that try has to be forgotten, not sent for a connection that's gone.
  state.people = [];
  again = true;
  await lab(page, l => l.chans[2].onmessage({ data: new Uint8Array([1]).buffer }));
  await expect(page.getByText('1 of 6 here.')).toBeVisible();
  await expect.poll(() => count('sync')).toBeGreaterThan(1);
  await page.waitForTimeout(100);
  again = false; hold = true;
  await lab(page, l => { const p = l.pcs.at(-1); p.connectionState = 'failed'; p.dispatchEvent(new Event('connectionstatechange')); });
  await page.clock.runFor(1700);
  await expect(page.getByText('Connecting you to the others…')).toBeVisible();
  hold = false;
  await page.clock.runFor(3000);
  await expect(mic(page)).toBeEnabled();
  await expect(mic(page)).toHaveText('Mic on');
  await expect.poll(() => [count('open'), count('mic')]).toEqual([2, 2]);
  expect(await lab(page, l => l.mics[0].readyState)).toBe('live');
});

test('in another tab, or refused at the start: it says so, and the room still works', async ({ page }) => {
  let result = 'limit';
  await enter(page, { answer: a => a === 'open' ? { result } : undefined });
  await expect(page.getByText('Voice and moving characters are paused for now.')).toBeVisible();
  await expect(page.getByText('2 of 6 here.')).toBeVisible();
  result = 'moved';
  await page.reload();
  await expect(page.getByRole('button', { name: 'Use it here' })).toBeVisible();
});

// ── Changing your character, and other pages, without dropping out (2026-12-29) ──
const go = (page: Page, name: string) => page.getByRole('group', { name: 'Together' }).getByRole('button', { name }).click();
const count = (state: { asked: any[] }, action: string) => state.asked.filter(a => a.action === action).length;
const closed = (page: Page) => lab(page, l => l.pcs.every((p: any) => p.connectionState === 'closed'));

test('you change your character beside the room: nobody drops out, and the others get the one you settle on', async ({ page }) => {
  const state = await enter(page);
  await expect(mic(page)).toBeEnabled();
  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.getByRole('button', { name: 'Change your character' }).click();
  await expect(page).toHaveURL(/\/rooms$/);
  const panel = page.getByRole('region', { name: 'Change your character' });
  await expect(panel.getByRole('heading', { name: 'Your character' })).toBeFocused();
  // The room's own places are on the room itself.
  await expect(panel.getByRole('button', { name: 'Scene' })).toHaveCount(0);
  const before = state.beats.length;
  await panel.getByRole('button', { name: 'Duck' }).click();
  await panel.getByRole('button', { name: 'Robot' }).click();
  await expect(panel.getByRole('button', { name: 'Robot' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => state.beats.at(-1).p_character).toMatch(/^robot\./);
  expect(state.beats.slice(before).some(b => b.p_character.startsWith('duck.'))).toBe(false);
  // Nothing in the panel is cut off at its edge.
  const edge = (await page.getByRole('region', { name: 'You', exact: true }).boundingBox())!, dice = (await panel.getByRole('button', { name: 'Surprise me' }).boundingBox())!;
  expect(dice.x + dice.width).toBeLessThanOrEqual(edge.x + edge.width - 16);
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Change your character' })).toBeVisible();
  await expect(mic(page)).toHaveText('Mic on');
  expect([count(state, 'open'), await lab(page, l => l.pcs.at(-1).connectionState), await lab(page, l => l.mics[0].readyState)]).toEqual([1, 'connected', 'live']);
});

test('another page and back: still connected, nobody hears you there, and the mic is on again when you return', async ({ page }) => {
  const state = await enter(page);
  await expect(mic(page)).toBeEnabled();
  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  await go(page, 'Friends');
  await expect(page.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible();
  await expect.poll(() => state.beats.at(-1).p_mic).toBe(false);
  expect(await lab(page, l => [l.mics[0].readyState, l.senders[0].track === l.mics[0], l.pcs.at(-1).connectionState])).toEqual(['ended', false, 'connected']);
  await go(page, 'Study rooms');
  await expect(mic(page)).toHaveText('Mic on');
  await expect.poll(() => state.beats.at(-1).p_mic).toBe(true);
  expect([count(state, 'open'), count(state, 'mic'), await lab(page, l => l.mics.at(-1).readyState)]).toEqual([1, 1, 'live']);
});

test('check-ins go one after the other, so an old "mic off" never lands on top of "mic on"', async ({ page }) => {
  const state = await enter(page);
  await expect(mic(page)).toBeEnabled();
  let now = 0, most = 0;
  await page.route('**/rpc/room_beat', async r => { most = Math.max(most, ++now); await new Promise(done => setTimeout(done, 250)); now--; await r.fallback(); });
  await page.evaluate(() => { for (let i = 0; i < 3; i++) document.dispatchEvent(new Event('visibilitychange')); });
  await mic(page).click();
  await expect(mic(page)).toHaveText('Mic on');
  await expect.poll(() => state.beats.at(-1).p_mic).toBe(true);
  await page.waitForTimeout(600);
  expect([state.beats.at(-1).p_mic, most]).toEqual([true, 1]);
});

test('a mic that was off stays off when you come back', async ({ page }) => {
  await enter(page);
  await expect(mic(page)).toBeEnabled();
  await go(page, 'Friends');
  await expect(page.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible();
  await go(page, 'Study rooms');
  await expect(mic(page)).toBeEnabled();
  await page.waitForTimeout(300);
  await expect(mic(page)).toHaveText('Mic off');
  expect(await lab(page, l => l.mics.length)).toBe(0);
});

test('away for longer than two minutes, it hangs up and stops saying you’re there', async ({ page }) => {
  await page.clock.install();
  const state = await enter(page);
  await page.clock.runFor(2000);
  await expect(mic(page)).toBeEnabled();
  await go(page, 'Friends');
  await page.clock.runFor(60_000);
  expect(await closed(page)).toBe(false);
  await page.clock.runFor(62_000);
  await expect.poll(() => closed(page)).toBe(true);
  const said = state.beats.length;
  await page.clock.runFor(60_000);
  expect(state.beats.length).toBe(said);
});

test('leaving hangs up at once, also when voice may not be used while you’re on another page', async ({ page }) => {
  await page.clock.install();
  const state = await enter(page);
  await page.clock.runFor(2000);
  await expect(mic(page)).toBeEnabled();
  await go(page, 'Friends');
  await page.clock.runFor(1000);
  expect(await closed(page)).toBe(false);
  state.voice = false;
  await page.clock.runFor(16_000);
  await expect.poll(() => closed(page)).toBe(true);
  state.voice = true;
  await go(page, 'Study rooms');
  await page.clock.runFor(16_000);
  await expect(mic(page)).toBeEnabled();
  expect(await closed(page)).toBe(false);
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.clock.runFor(1000);
  await expect.poll(() => closed(page)).toBe(true);
});

test('logging out from another page hangs up', async ({ page }) => {
  await enter(page);
  await expect(mic(page)).toBeEnabled();
  await go(page, 'Friends');
  await expect(page.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible();
  expect(await closed(page)).toBe(false);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect.poll(() => closed(page).catch(() => true)).toBe(true);
});
