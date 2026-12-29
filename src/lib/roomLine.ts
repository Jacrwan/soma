/**
 * Voice and moving characters in a study room (2026-12-29).
 *
 * One connection to Cloudflare, set up by Soma's server (api/room.ts), which
 * decides who is on it. Two things go out: your voice, only while your
 * microphone is on, and 16 bytes saying what your face is doing, only while
 * your camera is on or you pull a face. The picture never does.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { me, others, pack, unpack } from '../components/Character/pose';
import { lookAgain, type Mate, type Report } from './rooms';

export type LineState = 'off' | 'connecting' | 'on' | 'limit' | 'moved' | 'failed';
export type MicState = 'off' | 'asking' | 'on' | 'denied' | 'none' | 'failed';
type Answer = { result?: string; line?: string; sdp?: string; again?: boolean; sweep?: boolean; face?: number; people?: { username: string; face?: number; voice?: string }[] };
type Tell = { state: (s: LineState) => void; mic: (m: MicState) => void; tap: (needed: boolean) => void };

/** Same as the server gives each channel. */
const LOOSE = { negotiated: true, ordered: false, maxRetransmits: 0 };
const FACE_MS = 66, WAIT = [2, 5, 15, 30, 60], TOO_MUCH = 40_000;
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

function open(tell: Tell) {
  let pc: RTCPeerConnection | null = null, id = '', over = false, queue: Promise<unknown> = Promise.resolve();
  let sending: RTCDataChannel | null = null, n = 0, last = '', lastAt = 0, seen: unknown = null, tries = 0, received = 0, told = 0, quiet = false, retry = 0;
  let mic: MediaStreamTrack | null = null, wants = false, turn = 0, sender: RTCRtpSender | null = null, sound: AudioContext | null = null, silence: MediaStreamTrack | null = null;
  const people = new Map<string, { chan?: RTCDataChannel; mid?: string; audio?: HTMLAudioElement }>();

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
  const drop = (name: string) => { const x = people.get(name); x?.chan?.close(); if (x?.audio) { x.audio.pause(); x.audio.srcObject = null; } people.delete(name); others.delete(name); };
  const say = () => { if (sending?.readyState === 'open') sending.send(LOOK); };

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
      const had = people.get(x.username) ?? {}, them = others.get(x.username) ?? { face: null, at: 0, loud: () => 0 };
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
          newest = got.n; them.face = got.face; them.at = now;
        };
      }
      if (x.voice !== undefined && had.mid !== x.voice) had.mid = x.voice;
    }
    if (a.sdp) await take(p, a.sdp);
    for (const [name, had] of people) {
      const rx = had.mid === undefined ? undefined : p.getTransceivers().find(t => t.mid === had.mid)?.receiver;
      if (!rx || (had.audio?.srcObject as MediaStream | null)?.getTracks()[0] === rx.track) continue;
      const el = had.audio ??= new Audio(), them = others.get(name)!;
      el.srcObject = new MediaStream([rx.track]); el.muted = quiet; play(el);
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
  }
  function hangUp() {
    for (const name of [...people.keys()]) drop(name);
    sending?.close(); sending = null; sender = null; received = told = 0; pc?.close(); pc = null;
  }
  function failed(e: unknown) {
    if (over || (e instanceof Stopped && e.why === 'off')) { if (!over) tell.state('off'); hangUp(); return; }
    hangUp(); clearTimeout(retry);
    if (e instanceof Stopped) { micOff(); tell.state(e.why); return; }
    if (tries >= WAIT.length) { micOff(); tell.state('failed'); return; }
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
    mic.onended = () => { micOff(); say(); lookAgain(); };
    try { await publish(); } catch (e) { failed(e); }
    if (mic === got) { tell.mic('on'); say(); lookAgain(); }
  }

  const faces = window.setInterval(() => {
    if (sending?.readyState !== 'open' || !people.size) return;
    const now = performance.now(), camera = me.seen && me.seen !== seen; seen = me.seen;
    if (!camera && now >= me.until) return;
    const b = pack(camera ? me.seen! : me.face, 0), same = b.join();
    if (same === last && now - lastAt < 700) return;
    last = same; lastAt = now; b[0] = n = (n + 1) & 255; sending.send(b);
  }, FACE_MS);
  // What this page has received, for the monthly count. Far more than voices and faces can be isn't either of those, so it hangs up.
  const meter = window.setInterval(() => {
    const p = pc; if (p?.connectionState !== 'connected') return;
    void p.getStats().then(all => {
      let line = 0, parts = 0;
      all.forEach((s: { type: string; bytesReceived?: number; headerBytesReceived?: number }) => { if (s.type === 'transport') line += s.bytesReceived ?? 0; if (s.type === 'inbound-rtp' || s.type === 'data-channel') parts += (s.bytesReceived ?? 0) + (s.headerBytesReceived ?? 0); });
      if (p !== pc) return;
      const now = Math.max(line, parts), more = now - received; received = now;
      if (more > TOO_MUCH * 5 * Math.max(1, people.size)) { tries = WAIT.length; failed(new Error('too much')); }
    });
  }, 5000);

  void connect().catch(failed);
  return {
    sync: () => { if (pc?.connectionState === 'connected') void next(() => sync()).catch(failed); },
    mic: (on: boolean) => { if (on) void micOn(); else { micOff(); say(); lookAgain(); } },
    quiet: (q: boolean) => { quiet = q; for (const { audio } of people.values()) if (audio) audio.muted = q; },
    tell: say,
    play: () => { void sound?.resume(); for (const { audio } of people.values()) if (audio) play(audio); },
    report: (): Report | null => { if (!pc || !id) return null; const bytes = received - told; told = received; return { mic: !!mic, bytes: Math.max(0, bytes) }; },
    stop: () => {
      if (over) return; say(); micOff(); over = true;
      clearInterval(faces); clearInterval(meter); clearTimeout(retry); void sound?.close();
      for (const name of [...people.keys()]) drop(name);
      const p = pc; pc = null; window.setTimeout(() => p?.close(), 200); // Long enough for "look again" to get out.
      if (id) void server('sweep').catch(() => {});
    },
  };
}

/** Connects while `may`, and keeps up with who is in the room. */
export function useLine(people: Mate[], may: boolean) {
  const [state, setState] = useState<LineState>('off'), [mic, setMic] = useState<MicState>('off'), [quiet, setQuiet] = useState(false), [tap, setTap] = useState(false), [turn, setTurn] = useState(0);
  const line = useRef<ReturnType<typeof open> | null>(null), wires = people.map(p => `${p.username} ${p.wire ?? ''}`).sort().join();
  useEffect(() => {
    if (!may) { setState('limit'); return; }
    const mine = line.current = open({ state: setState, mic: setMic, tap: setTap });
    return () => { mine.stop(); line.current = null; setState('off'); setTap(false); };
  }, [may, turn]);
  useEffect(() => { if (state === 'on') line.current?.sync(); }, [wires, state]);
  return {
    state, mic, quiet, tap,
    setMic: (on: boolean) => line.current?.mic(on),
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
