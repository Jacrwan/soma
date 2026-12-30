/**
 * Voice, moving characters and real cameras in a study room (2026-12-29).
 *
 * One connection to Cloudflare, set up by Soma's server (api/room.ts), which
 * decides who is on it. Your voice goes out only while your microphone is on,
 * and 17 bytes saying what your face is doing, and whether you're at a phone,
 * a book or a laptop, only while your camera is on or you pull a face. The picture itself goes out only between "Show my camera"
 * and going back to your character, small on purpose: it's what costs money.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { cams, me, others, pack, unpack } from '../components/Character/pose';
import { inRoom, keepSeat, lookAgain, type Mate, type Report } from './rooms';

export type LineState = 'off' | 'connecting' | 'on' | 'limit' | 'moved' | 'failed';
export type MicState = 'off' | 'asking' | 'on' | 'denied' | 'none' | 'failed';
/** plan: it needs a plan they don't have. full: cameras have used their share of the month. */
export type CamState = 'off' | 'starting' | 'on' | 'plan' | 'full' | 'failed';
type Answer = { result?: string; line?: string; sdp?: string; again?: boolean; sweep?: boolean; face?: number; people?: { username: string; face?: number; voice?: string; video?: string }[] };
type Tell = { state: (s: LineState) => void; mic: (m: MicState) => void; cam: (c: CamState) => void; tap: (needed: boolean) => void };

/** Same as the server gives each channel. */
const LOOSE = { negotiated: true, ordered: false, maxRetransmits: 0 };
const FACE_MS = 66, WAIT = [2, 5, 15, 30, 60], TOO_MUCH = 40_000, TOO_MUCH_VIDEO = 60_000;
/** 480 by 360, 15 pictures a second, 25 KB a second at most. The database counts 30. */
const SMALL = { maxBitrate: 200_000, maxFramerate: 15 }, TALL = 360;
const LOOK = new Uint8Array([1]);
class Stopped extends Error { constructor(readonly why: LineState) { super(why); } }

async function server(action: string, more: object = {}): Promise<Answer> {
  const { supabase } = await import('./supabase'), { data: { session } } = await supabase.auth.getSession();
  const res = await fetch('/api/room', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ action, ...more }), signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`room ${action} ${res.status}`);
  return await res.json() as Answer;
}

/** Quiet costs almost nothing, and a voice at most what a phone call does. */
const thrifty = (sdp: string) => sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, '$1;usedtx=1;maxaveragebitrate=24000');

function open(first: Tell) {
  // Whoever is on screen hears; the page can close and open again while this goes on.
  let page = first, now: LineState = 'off', away = false;
  const tell: Tell = { state: s => { now = s; page.state(s); }, mic: m => page.mic(m), cam: c => page.cam(c), tap: t => page.tap(t) };
  let pc: RTCPeerConnection | null = null, id = '', over = false, queue: Promise<unknown> = Promise.resolve();
  let sending: RTCDataChannel | null = null, n = 0, last = '', lastAt = 0, seen: unknown = null, tries = 0, received = 0, told = 0, quiet = false, retry = 0;
  let mic: MediaStreamTrack | null = null, wants = false, turn = 0, sender: RTCRtpSender | null = null, sound: AudioContext | null = null, silence: MediaStreamTrack | null = null;
  let cam: MediaStreamTrack | null = null, camTurn = 0, camSender: RTCRtpSender | null = null;
  const people = new Map<string, { chan?: RTCDataChannel; mid?: string; audio?: HTMLAudioElement; vmid?: string; video?: HTMLVideoElement }>();

  /** Cloudflare takes one change at a time. */
  const next = <T,>(work: () => Promise<T>): Promise<T> => { const p = queue.then(() => { if (over) throw new Stopped('off'); return work(); }); queue = p.catch(() => {}); return p; };
  const ask = async (action: string, more: object = {}) => {
    const a = await server(action, { line: id, ...more });
    if (over) throw new Stopped('off');
    if (a.sweep) void server('sweep').catch(() => {});
    if (a.result === 'limit' || a.result === 'moved') throw new Stopped(a.result);
    if (a.result === 'closed') { lookAgain(); throw new Stopped('off'); }
    return a;
  };
  /** Finds the ways this computer can be reached, but doesn't wait long for them. */
  const gathered = (p: RTCPeerConnection) => new Promise<string>(done => {
    const end = () => { clearTimeout(t); p.removeEventListener('icegatheringstatechange', check); done(p.localDescription!.sdp); }, check = () => { if (p.iceGatheringState === 'complete') end(); }, t = setTimeout(end, 1500);
    p.addEventListener('icegatheringstatechange', check); check();
  });
  const take = async (p: RTCPeerConnection, sdp: string) => {
    await p.setRemoteDescription({ type: 'offer', sdp });
    await p.setLocalDescription(await p.createAnswer());
    await ask('answer', { sdp: await gathered(p) });
  };
  const drop = (name: string) => { const x = people.get(name); x?.chan?.close(); if (x?.audio) { x.audio.pause(); x.audio.srcObject = null; } if (x?.video) x.video.srcObject = null; people.delete(name); others.delete(name); cams.delete(name); };
  const say = () => { if (sending?.readyState === 'open') sending.send(LOOK); };
  /** Something of yours changed. The others look once Soma knows, or they'd see the old way until their next check-in. */
  const changed = () => void lookAgain().then(say);

  async function sync(tryAgain = 0): Promise<void> {
    const p = pc; if (!p) return; // Hung up while this waited its turn. Connecting again asks for everyone anyway.
    const a = await ask('sync'), list = a.people ?? []; let greeted = false;
    for (const name of [...people.keys()]) if (!list.some(x => x.username === name)) drop(name);
    if (a.face !== undefined && !sending) {
      sending = p.createDataChannel('face', { ...LOOSE, id: a.face });
      // Nobody can send a face back on this; someone who just connected says so here.
      sending.onmessage = () => lookAgain();
    }
    for (const x of list) {
      const had = people.get(x.username) ?? {}, them = others.get(x.username) ?? { face: null, doing: null, at: 0, loud: () => 0 };
      people.set(x.username, had); others.set(x.username, them);
      if (x.face !== undefined && had.chan?.id !== x.face) {
        had.chan?.close(); greeted = true;
        const c = had.chan = p.createDataChannel('face', { ...LOOSE, id: x.face }); let newest = -1;
        c.binaryType = 'arraybuffer';
        c.onopen = () => c.send(LOOK);
        c.onmessage = e => {
          const b = e.data as ArrayBuffer;
          if (b.byteLength === 1) { lookAgain(); return; }
          const got = unpack(b); if (!got) return;
          const now = performance.now();
          if (newest >= 0 && now - them.at < 1000 && ((got.n - newest) & 255) > 128) return;
          newest = got.n; them.face = got.face; them.doing = got.doing; them.at = now;
        };
      }
      if (x.voice !== undefined) had.mid = x.voice;
      had.vmid = x.video;
    }
    if (a.sdp) await take(p, a.sdp);
    const from = (mid?: string) => mid === undefined ? undefined : p.getTransceivers().find(t => t.mid === mid)?.receiver;
    for (const [name, had] of people) {
      const see = from(had.vmid)?.track;
      if (!see) { if (had.video) had.video.srcObject = null; had.video = undefined; cams.delete(name); }
      else if ((had.video?.srcObject as MediaStream | null)?.getTracks()[0] !== see) {
        const el = had.video ??= document.createElement('video');
        el.muted = el.playsInline = true; el.srcObject = new MediaStream([see]); void el.play().catch(() => {}); cams.set(name, el);
      }
      const rx = from(had.mid);
      if (!rx || (had.audio?.srcObject as MediaStream | null)?.getTracks()[0] === rx.track) continue;
      const el = had.audio ??= new Audio(), them = others.get(name)!;
      el.srcObject = new MediaStream([rx.track]); el.muted = quiet || away; play(el);
      them.loud = ear(rx.track);
    }
    if (greeted) window.setTimeout(() => void next(() => ask('said')).catch(() => {}), 500);
    if (a.again && tryAgain < 5) window.setTimeout(() => void next(() => sync(tryAgain + 1)).catch(failed), 1500);
  }
  const play = (el: HTMLAudioElement) => void el.play().then(() => tell.tap(false), e => { if ((e as Error).name === 'NotAllowedError') tell.tap(true); });

  async function connect() {
    tell.state('connecting');
    await next(async () => {
      id = '';
      const a = await ask('open'); id = a.line ?? '';
      const p = pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
      await take(p, a.sdp ?? '');
      await new Promise<void>((done, no) => {
        const t = setTimeout(() => no(new Error('timed out')), 12_000), check = () => { if (p.connectionState === 'connected') { clearTimeout(t); done(); } else if (p.connectionState === 'failed') { clearTimeout(t); no(new Error('no way through')); } };
        p.addEventListener('connectionstatechange', check); check();
      });
      let gone = 0;
      p.addEventListener('connectionstatechange', () => {
        clearTimeout(gone); if (p !== pc) return;
        if (p.connectionState === 'failed') failed(new Error('lost'));
        if (p.connectionState === 'disconnected') gone = window.setTimeout(() => { if (p === pc) failed(new Error('lost')); }, 8000);
      });
    });
    tell.state('on'); // The page then asks for everyone who's here (useLine).
    if (wants) await publish();
    if (cam) await publishCam();
  }
  function hangUp() {
    for (const name of [...people.keys()]) drop(name);
    sending?.close(); sending = null; sender = camSender = null; received = told = 0; pc?.close(); pc = null;
  }
  function failed(e: unknown) {
    if (over || (e instanceof Stopped && e.why === 'off')) { if (!over) tell.state('off'); hangUp(); return; }
    hangUp(); clearTimeout(retry);
    if (e instanceof Stopped) { micOff(); camOff(); tell.state(e.why); return; }
    if (tries >= WAIT.length) { micOff(); camOff(); tell.state('failed'); return; }
    tell.state('connecting');
    retry = window.setTimeout(() => { void connect().then(() => { window.setTimeout(() => { tries = 0; }, 60_000); }, failed); }, WAIT[tries++] * 1000);
  }

  /** How loud a voice is right now, 0 to 1. */
  function ear(track: MediaStreamTrack) {
    sound ??= new AudioContext(); void sound.resume();
    const at = sound.createAnalyser(), wave = new Float32Array(at.fftSize = 512);
    sound.createMediaStreamSource(new MediaStream([track])).connect(at);
    return () => { at.getFloatTimeDomainData(wave); return Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length); };
  }

  // Your microphone. Off means the browser has let go of it, not that Soma ignores it.
  function micOff() {
    turn++; wants = false; me.loud = () => 0;
    if (mic) { mic.onended = null; void sender?.replaceTrack(silence).catch(() => {}); mic.stop(); mic = null; }
    tell.mic('off');
  }
  async function publish() {
    if (!mic || !pc) return;
    if (sender) return sender.replaceTrack(mic);
    await next(async () => {
      const p = pc, track = mic; if (!p || !track || sender) return;
      const tx = p.addTransceiver(track, { direction: 'sendonly', sendEncodings: [{ maxBitrate: 24_000 }] });
      await p.setLocalDescription(await p.createOffer());
      const sdp = await gathered(p), a = await ask('mic', { sdp, mid: tx.mid });
      await p.setRemoteDescription({ type: 'answer', sdp: thrifty(a.sdp ?? '') });
      sender = tx.sender;
      if (mic !== track) await sender.replaceTrack(mic ?? silence); // Changed their mind meanwhile.
    });
  }
  async function micOn() {
    const mine = ++turn; tell.mic('asking');
    if (!navigator.mediaDevices?.getUserMedia) return tell.mic('none');
    let got: MediaStreamTrack;
    try { got = (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })).getAudioTracks()[0]; }
    catch (e) { const why = (e as Error).name; if (mine === turn) tell.mic(why === 'NotAllowedError' ? 'denied' : why === 'NotFoundError' ? 'none' : 'failed'); return; }
    if (over || mine !== turn) return got.stop();
    me.loud = ear(got);
    silence ??= sound!.createMediaStreamDestination().stream.getAudioTracks()[0];
    mic = got; wants = true;
    // Unplugged, or stopped from the browser's own button.
    mic.onended = () => { micOff(); changed(); };
    try { await publish(); } catch (e) { failed(e); }
    if (mic === got) { tell.mic('on'); changed(); }
  }

  // Your real camera. The track sent is a copy of the one your character follows, so ending it leaves that one on.
  function camOff(to: CamState = 'off') {
    camTurn++;
    if (cam) { cam.onended = null; void camSender?.replaceTrack(null).catch(() => {}); cam.stop(); cam = null; }
    tell.cam(to);
  }
  /** Asked before anything is set up, so a no leaves the voices as they are. */
  async function allowed() {
    const { result } = await ask('cam');
    if (result !== 'done') camOff(result === 'plan' ? 'plan' : 'full');
    return result === 'done';
  }
  async function publishCam() {
    if (!cam || !pc) return;
    if (camSender) return camSender.replaceTrack(cam);
    await next(async () => {
      if (!cam || !await allowed()) return;
      const p = pc, track = cam; if (!p || !track || camSender) return;
      const tx = p.addTransceiver(track, { direction: 'sendonly', sendEncodings: [{ ...SMALL, scaleResolutionDownBy: Math.max(1, Math.min(track.getSettings().height ?? TALL, track.getSettings().width ?? TALL) / TALL) }] });
      await p.setLocalDescription(await p.createOffer());
      const sdp = await gathered(p), a = await ask('cam', { sdp, mid: tx.mid });
      if (a.result !== 'done') throw new Error('camera refused');
      await p.setRemoteDescription({ type: 'answer', sdp: thrifty(a.sdp ?? '') });
      camSender = tx.sender;
      if (cam !== track) await camSender.replaceTrack(cam); // Changed their mind meanwhile.
    });
  }
  async function camOn(from: MediaStreamTrack) {
    camOff('starting');
    const mine = camTurn, copy = cam = from.clone(); copy.onended = () => { camOff(); changed(); };
    try { await publishCam(); } catch (e) { if (mine === camTurn) camOff('failed'); failed(e); return; }
    if (cam === copy) { tell.cam('on'); changed(); }
  }

  const faces = window.setInterval(() => {
    if (sending?.readyState !== 'open' || !people.size) return;
    const now = performance.now(), camera = me.seen && me.seen !== seen; seen = me.seen;
    if (!camera && now >= me.until) return;
    const b = pack(camera ? me.seen! : me.face, 0, camera ? me.doing : null), same = b.join();
    if (same === last && now - lastAt < 700) return;
    last = same; lastAt = now; b[0] = n = (n + 1) & 255; sending.send(b);
  }, FACE_MS);
  // What this page has received, for the monthly count. Far more than voices, faces and small pictures can be isn't any of those, so it hangs up.
  const meter = window.setInterval(() => {
    const p = pc; if (p?.connectionState !== 'connected') return;
    void p.getStats().then(all => {
      let line = 0, parts = 0;
      all.forEach((s: { type: string; bytesReceived?: number; headerBytesReceived?: number }) => { if (s.type === 'transport') line += s.bytesReceived ?? 0; if (s.type === 'inbound-rtp' || s.type === 'data-channel') parts += (s.bytesReceived ?? 0) + (s.headerBytesReceived ?? 0); });
      if (p !== pc) return;
      const now = Math.max(line, parts), more = now - received; received = now;
      if (more > 5 * (TOO_MUCH * Math.max(1, people.size) + TOO_MUCH_VIDEO * [...people.values()].filter(x => x.vmid !== undefined).length)) { tries = WAIT.length; failed(new Error('too much')); }
    });
  }, 5000);

  const hush = () => { for (const { audio } of people.values()) if (audio) audio.muted = quiet || away; };

  void connect().catch(failed);
  return {
    sync: () => { if (pc?.connectionState === 'connected') void next(() => sync()).catch(failed); },
    mic: (on: boolean) => { if (on) void micOn(); else { micOff(); changed(); } },
    cam: (from: MediaStreamTrack | null, why?: CamState) => { if (from) void camOn(from); else if (cam) { camOff(why); changed(); } else if (!why) tell.cam('off'); },
    quiet: (q: boolean) => { quiet = q; hush(); },
    /** The page closed. Your mic and camera are let go of and you hear nobody, but it stays connected. False if there's nothing to keep. */
    hold: (): { mic: boolean; cam: boolean } | false => {
      if (over || (now !== 'on' && now !== 'connecting')) return false;
      const was = { mic: wants, cam: !!cam };
      page = { state() {}, mic() {}, cam() {}, tap() {} }; away = true; hush(); micOff(); camOff();
      return was;
    },
    /** And open again. */
    back: (next: Tell) => { page = next; away = false; hush(); page.state(now); },
    tell: say,
    play: () => { void sound?.resume(); for (const { audio } of people.values()) if (audio) play(audio); },
    report: (): Report | null => { if (!pc || !id) return null; const bytes = received - told; told = received; return { mic: !!mic, cam: !!cam && !!camSender, bytes: Math.max(0, bytes) }; },
    stop: () => {
      if (over) return; say(); micOff(); camOff(); over = true;
      clearInterval(faces); clearInterval(meter); clearTimeout(retry); void sound?.close();
      for (const name of [...people.keys()]) drop(name);
      const p = pc; pc = null; window.setTimeout(() => p?.close(), 200); // Long enough for "look again" to get out.
      if (id) void server('sweep').catch(() => {});
    },
  };
}

/** What was on when they went to another page. `face`: the camera their character follows. */
export type Was = { mic: boolean; cam: boolean; face: boolean };
/** The room they're still connected to from another page, for two minutes. */
let kept: { room: string; line: ReturnType<typeof open>; was: Was; release: () => void } | null = null;
function keep(line: ReturnType<typeof open>, room: string, face: boolean) {
  const was = inRoom(room) && line.hold();
  if (!was) { line.stop(); return; }
  kept = { room, line, was: { ...was, face }, release: keepSeat(room, line.report, line.tell, () => { kept = null; line.stop(); }) };
}

/** Connects while `may`, and keeps up with who is in the room. `face`: their camera is on. */
export function useLine(room: string, people: Mate[], may: boolean, face: boolean) {
  const [state, setState] = useState<LineState>('off'), [mic, setMic] = useState<MicState>('off'), [cam, setCam] = useState<CamState>('off'), [quiet, setQuiet] = useState(false), [tap, setTap] = useState(false), [turn, setTurn] = useState(0), [was, setWas] = useState<Was | null>(null);
  const line = useRef<ReturnType<typeof open> | null>(null), wires = people.map(p => `${p.username} ${p.wire ?? ''}`).sort().join();
  // Before the next one, so it's known by then whether the page is closing.
  const closing = useRef(false), facing = useRef(face);
  useEffect(() => { closing.current = false; return () => { closing.current = true; }; }, []);
  useEffect(() => { facing.current = face; }, [face]);
  useEffect(() => {
    const from = kept?.room === room && may ? kept : null, tells = { state: setState, mic: setMic, cam: setCam, tap: setTap };
    if (kept) { kept.release(); if (!from) kept.line.stop(); kept = null; }
    if (!may) { setState('limit'); return; }
    const mine = line.current = from?.line ?? open(tells);
    if (from) { mine.back(tells); setWas(from.was); if (from.was.mic) mine.mic(true); }
    return () => { line.current = null; if (closing.current) keep(mine, room, facing.current); else mine.stop(); setState('off'); setTap(false); };
  }, [room, may, turn]);
  useEffect(() => { if (state === 'on') line.current?.sync(); }, [wires, state]);
  return {
    state, mic, cam, quiet, tap,
    /** Back from another page: what was on when they went. */
    was,
    setMic: (on: boolean) => line.current?.mic(on),
    /** Sends a copy of this camera, or nothing. */
    setCam: useCallback((from: MediaStreamTrack | null, why?: CamState) => line.current?.cam(from, why), []),
    setQuiet: (q: boolean) => { setQuiet(q); line.current?.quiet(q); },
    play: () => line.current?.play(),
    /** Tells the others' pages to look now: something was written. */
    tell: useCallback(() => line.current?.tell(), []),
    again: () => setTurn(t => t + 1),
    report: useCallback(() => line.current?.report() ?? null, []),
  };
}

/** Who can be heard right now, "me" included. */
export function useTalking(): string {
  const [who, setWho] = useState(''), until = useRef(new Map<string, number>());
  useEffect(() => {
    const t = window.setInterval(() => {
      const now = performance.now(), hear = (name: string, loud: number) => { if (loud > .015) until.current.set(name, now + 600); };
      hear('me', me.loud()); others.forEach((o, name) => hear(name, o.loud()));
      setWho([...until.current].filter(([, u]) => u > now).map(([name]) => name).sort().join());
    }, 150);
    return () => clearInterval(t);
  }, []);
  return who;
}

/** Who is on their phone right now, "me" included. Only a camera can tell. */
export function useOnPhone(): string {
  const [who, setWho] = useState('');
  useEffect(() => {
    const t = window.setInterval(() => {
      const now = performance.now(), on = [...others].filter(([, o]) => o.face && o.doing === 'phone' && now - o.at < 1500).map(([name]) => name);
      if (me.seen && me.doing === 'phone') on.push('me');
      setWho(on.sort().join());
    }, 400);
    return () => clearInterval(t);
  }, []);
  return who;
}
