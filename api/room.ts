/// <reference types="node" />
import { createClient } from '@supabase/supabase-js';
import { isConnectedAppToken } from './_delegated';
import { isRateLimited } from './_rateLimit';

/**
 * Voice and moving characters in study rooms (2026-12-29). A browser never
 * talks to Cloudflare's API itself: it asks here, and here decides from the
 * database (room_line in room_voice_migration.sql) whether it may be
 * connected and to whom. The database also holds the 800 GB limit; if it can't
 * answer, nobody connects. No key, connection id or Cloudflare error leaves
 * this file, and nothing sent to it is logged.
 *
 * open    a connection for this student; answers with Cloudflare's offer
 * answer  the browser's side of an offer
 * sync    receive everyone who should be received, and nobody else
 * said    it has told the others it's here; give that right back (see sync)
 * mic     the browser added its microphone
 * sweep   close the connections of people who aren't in their room any more
 */
type Line = { may: 'yes' | 'closed' | 'limit'; mine: string | null; others: { username: string; session: string; mic: boolean }[]; apart: string[]; shut: string[] };
type Sdp = { type: 'offer' | 'answer'; sdp: string };
type Track = { location?: string; mid?: string; sessionId?: string; trackName?: string; status?: string; errorCode?: string };
type Channel = { location?: string; id?: number; sessionId?: string; dataChannelName?: string; status?: string; errorCode?: string };
type Reply = { sessionId?: string; sessionDescription?: Sdp; tracks?: Track[]; dataChannels?: Channel[]; errorCode?: string };

/** A face that arrives late is no use, so nothing is sent twice. */
const LOOSE = { ordered: false, maxRetransmits: 0 };
/** The same rule as config/rooms.ts, which this folder can't load once it's built. */
const roomsOn = (env: Record<string, string | undefined>) => env.ROOMS === 'on' || (env.ROOMS !== 'off' && env.VERCEL_ENV !== 'production');
const ACTIONS = ['open', 'answer', 'sync', 'said', 'mic', 'sweep'];

async function cloudflare(method: string, path: string, body?: unknown): Promise<{ status: number; data: Reply }> {
  const app = process.env.CLOUDFLARE_ROOMS_APP_ID, secret = process.env.CLOUDFLARE_ROOMS_APP_SECRET;
  if (!app || !secret) throw new Error('not configured');
  const res = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${app}/sessions/${path}`, {
    method, headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12_000),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) as Reply };
}
async function must(method: string, path: string, body?: unknown): Promise<Reply> {
  const { status, data } = await cloudflare(method, path, body);
  if (status >= 300 || data.errorCode) throw new Error(`cloudflare ${method} ${path.split('/').slice(1).join('/') || path} ${status} ${data.errorCode ?? ''}`);
  return data;
}
const live = <T extends { status?: string }>(list?: T[]) => (list ?? []).filter(x => x.status !== 'inactive');

/** Stops a connection from receiving. With `from`, only what comes from those connections; with 'all', sending too. */
async function cut(session: string, from: string[] | 'all'): Promise<'closed' | 'ended' | 'unknown'> {
  const { status, data } = await cloudflare('GET', session);
  if (status === 410 || status === 404) return 'ended';
  if (status >= 300) return 'unknown';
  const hit = (x: { location?: string; sessionId?: string }) => from === 'all' || (x.location === 'remote' && !!x.sessionId && from.includes(x.sessionId));
  const tracks = live(data.tracks).filter(hit), channels = live(data.dataChannels).filter(hit);
  for (const [what, list] of [['tracks', { force: true, tracks: tracks.map(t => ({ mid: t.mid })) }], ['datachannels', { dataChannels: channels.map(c => ({ id: c.id })) }]] as const) {
    if (!(what === 'tracks' ? tracks : channels).length) continue;
    const done = await cloudflare('PUT', `${session}/${what}/close`, list);
    if (done.status === 410) return 'ended'; // They hung up in the same moment.
    if (done.status >= 300) return 'unknown';
  }
  return 'closed';
}

/** What a browser hands over is only ever audio and data. Pictures aren't carried. */
function sdpOf(raw: unknown, type: Sdp['type']): Sdp | null {
  if (typeof raw !== 'string' || raw.length > 60_000 || !raw.startsWith('v=0')) return null;
  return [...raw.matchAll(/^m=(\S+)/gm)].every(m => m[1] === 'audio' || m[1] === 'application') ? { type, sdp: raw } : null;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!roomsOn(process.env)) return res.status(404).json({ error: 'closed' });
  const auth = req.headers['authorization'] as string | undefined;
  if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'No token' });
  const url = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !process.env.CLOUDFLARE_ROOMS_APP_ID || !process.env.CLOUDFLARE_ROOMS_APP_SECRET) return res.status(503).json({ error: 'failed' });

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>, action = String(body.action ?? '');
  if (!ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action' });
  // A whole dorm can share one address.
  if (isRateLimited(req, 'room', { max: 900 })) return res.status(429).json({ error: 'slow' });

  const token = auth.slice(7), admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  try {
    const { data: { user }, error } = await admin.auth.getUser(token);
    if (error || !user) return res.status(401).json({ error: 'Invalid token' });
    if (isConnectedAppToken(token)) return res.status(403).json({ error: 'not_for_connected_apps' });
    if (isRateLimited({ headers: { 'x-forwarded-for': user.id } }, 'room:person', { max: 90 })) return res.status(429).json({ error: 'slow' });

    const line = async (more: Record<string, unknown> = {}): Promise<Line> => {
      const { data, error: failed } = await admin.rpc('room_line', { p_me: user.id, ...more });
      if (failed || !data) throw new Error(`room_line ${failed?.code ?? 'empty'}`);
      return data as Line;
    };
    const shut = async (sessions: string[]) => {
      await Promise.all(sessions.map(async s => {
        const how = await cut(s, 'all');
        if (how === 'unknown') return;
        const { error: failed } = await admin.rpc('room_shut', { p_session: s, p_was_open: how === 'closed' });
        if (failed) throw new Error(`room_shut ${failed.code}`);
      }));
    };

    if (action === 'sweep') { await shut((await line()).shut); return res.json({ result: 'done' }); }
    const now = await line();
    if (now.may !== 'yes') return res.json({ result: now.may, sweep: now.shut.length > 0 });

    if (action === 'open') {
      const session = (await must('POST', 'new')).sessionId;
      if (!session) throw new Error('no session');
      const offer = (await must('POST', `${session}/datachannels/establish`, { dataChannel: { location: 'remote', dataChannelName: 'server-events' } })).sessionDescription;
      const after = await line({ p_open: session });
      if (after.mine !== session) return res.json({ result: after.may === 'yes' ? 'closed' : after.may });
      return res.json({ result: 'done', line: tag(session), sdp: offer?.sdp, sweep: after.shut.length > 0 });
    }

    const mine = now.mine;
    // Connected again since, in another tab or after a break: that one counts now.
    if (!mine || tag(mine) !== body.line) return res.json({ result: 'moved' });

    if (action === 'answer') {
      const sdp = sdpOf(body.sdp, 'answer');
      if (!sdp) return res.status(400).json({ error: 'bad sdp' });
      await must('PUT', `${mine}/renegotiate`, { sessionDescription: sdp });
      return res.json({ result: 'done' });
    }

    if (action === 'mic') {
      const sdp = sdpOf(body.sdp, 'offer'), mid = String(body.mid ?? '');
      if (!sdp || !/^[\w-]{1,16}$/.test(mid)) return res.status(400).json({ error: 'bad sdp' });
      const out = await must('POST', `${mine}/tracks/new`, { sessionDescription: sdp, tracks: [{ location: 'local', mid, trackName: 'mic', kind: 'audio' }] });
      if (out.tracks?.some(t => t.errorCode)) throw new Error('mic refused');
      await line({ p_mic: true });
      return res.json({ result: 'done', sdp: out.sessionDescription?.sdp });
    }

    if (action === 'said') {
      const from = live((await must('GET', mine)).dataChannels).filter(c => c.location === 'remote');
      if (from.length) await must('PUT', `${mine}/datachannels/update`, { dataChannels: from.map(c => ({ location: 'remote', sessionId: c.sessionId, dataChannelName: 'face', canReply: false })) });
      return res.json({ result: 'done' });
    }

    // sync
    const wanted = now.others.map(o => o.session), state = await must('GET', mine);
    let tracks = live(state.tracks), channels = live(state.dataChannels), again = false;
    const extra = [...new Set([...tracks, ...channels].filter(x => x.location === 'remote' && x.sessionId && !wanted.includes(x.sessionId)).map(x => x.sessionId!))];
    if (extra.length) await cut(mine, extra);
    if (now.apart.length) await Promise.all(now.apart.map(s => cut(s, [mine])));

    if (!channels.some(c => c.location === 'local')) {
      const made = await must('POST', `${mine}/datachannels/new`, { dataChannels: [{ location: 'local', dataChannelName: 'face', ...LOOSE }] });
      channels = [...channels, ...(made.dataChannels ?? []).map(c => ({ location: 'local', ...c }))];
      await line({ p_ready: true });
    }
    const has = (list: { location?: string; sessionId?: string }[], s: string) => list.find(x => x.location === 'remote' && x.sessionId === s);
    const faces = now.others.filter(o => !has(channels, o.session)), voices = now.others.filter(o => o.mic && !has(tracks, o.session));
    if (faces.length) {
      // canReply lets a newcomer say "I'm here" to people who would otherwise notice at their next check-in. One person at a
      // time can hold it, and taking it from someone who has hung up takes Cloudflare 5 seconds, so it's given back ("said").
      const got = (await must('POST', `${mine}/datachannels/new`, { dataChannels: faces.map(o => ({ location: 'remote', sessionId: o.session, dataChannelName: 'face', canReply: true, ...LOOSE })) })).dataChannels ?? [];
      again ||= got.some(c => c.errorCode); channels = [...channels, ...got.filter(c => !c.errorCode).map(c => ({ location: 'remote', ...c }))];
    }
    let offer: string | undefined;
    if (voices.length) {
      const out = await must('POST', `${mine}/tracks/new`, { tracks: voices.map(o => ({ location: 'remote', sessionId: o.session, trackName: 'mic', kind: 'audio' })) }), got = out.tracks ?? [];
      again ||= got.some(t => t.errorCode); tracks = [...tracks, ...got.filter(t => !t.errorCode).map(t => ({ location: 'remote', ...t }))];
      offer = out.sessionDescription?.type === 'offer' ? out.sessionDescription.sdp : undefined;
    }
    // Got up, or was closed, while this was being set up: then it's closed too, so nobody stays on unseen.
    const after = await line();
    if (after.mine !== mine) { await cut(mine, 'all'); return res.json({ result: after.may === 'yes' ? 'moved' : after.may }); }
    return res.json({
      result: 'done', sdp: offer, again, sweep: after.shut.length > 0,
      face: channels.find(c => c.location === 'local')?.id,
      people: now.others.map(o => ({ username: o.username, face: (has(channels, o.session) as Channel | undefined)?.id, voice: (has(tracks, o.session) as Track | undefined)?.mid })),
    });
  } catch (e) {
    // Only which step failed: never a key, a connection id or what was sent.
    console.error('[room]', action, String((e as Error).message).replace(/[0-9a-f]{16,}/gi, '…').slice(0, 120));
    return res.status(502).json({ error: 'failed' });
  }
}

/** Tells one of a student's own connections from another, without giving its id away. */
function tag(session: string): string {
  let h = 5381;
  for (let i = 0; i < session.length; i++) h = (h * 33 ^ session.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
