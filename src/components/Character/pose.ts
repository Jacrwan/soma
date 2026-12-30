import { useEffect, type RefObject } from 'react';

/** What a face is doing. This is all a room would send: numbers, never a picture. -1 to 1, or 0 to 1 for eyes and mouth. */
export type Face = { turn: number; nod: number; roll: number; left: number; right: number; mouth: number; /** Lips rounded, as in "oh". */ oh: number; /** Below zero the corners turn down. */ smile: number; brow: number; gx: number; gy: number; /** Whole-face expressions, 0 to 1. */ sad: number; wow: number; mad: number; cry: number };
export const REST: Face = { turn: 0, nod: .05, roll: 0, left: 1, right: 1, mouth: 0, oh: 0, smile: .1, brow: 0, gx: 0, gy: 0, sad: 0, wow: 0, mad: 0, cry: 0 };
const ASLEEP: Face = { ...REST, nod: .75, roll: .5, left: 0, right: 0, smile: .3 };
const lim = (n: number, k = 1) => Math.max(-k, Math.min(k, n)), c01 = (n: number) => Math.max(0, Math.min(1, n)), ramp = (a: number, b: number, n: number) => c01((n - a) / (b - a));

/** Everyone else in your room, by username: the last face they sent, what they're doing, when, and how loud they are right now (roomLine.ts). */
export const others = new Map<string, { face: Face | null; doing: Doing | null; at: number; loud: () => number }>();
/** Real cameras on show in your room, by username, 'me' included (roomLine.ts). */
export const cams = new Map<string, HTMLVideoElement>();
/** You. A real camera (tracker.ts) wins; without one the pointer turns your head, the buttons pull faces, and left alone you study. */
export const me = { loud: () => 0, on: true, seen: null as Face | null, /** What the camera sees you doing at your desk, while it can tell (doing.ts). */ doing: null as Doing | null, face: { ...REST }, held: -1e9, turn: 0, nod: 0, act: '' as Act | '', until: 0 };
export type Act = 'talk' | 'smile' | 'wink' | 'gasp' | 'yawn' | 'sad' | 'cry' | 'mad';
export const act = (a: Act) => { me.act = a; me.until = performance.now() + (({ talk: 2600, yawn: 2200, cry: 5000, sad: 2600, mad: 2200 } as Partial<Record<Act, number>>)[a] ?? 1600); };

/** What someone is busy with at their desk, and what their hands need to know: how far along the line, which row, whether the pencil is off the page, how far a page has turned (0 while none does), and whether the right hand is on the trackpad. On a phone, `line` is how far the thumb has pushed. */
export type Doing = 'type' | 'read' | 'write' | 'phone';
export type Hands = { what: Doing; busy: number; up: number; line: number; row: number; lift: number; flip: number; pad: number };
/** How the upper body sits, in radians: leaning over the desk, to one side, turned; and shoulders raised, 0 to 1. */
export type Posture = { lean: number; side: number; twist: number; shrug: number };
const DOING: Doing[] = ['type', 'read', 'write'], SPELL = 4 * 60_000;
/** With no camera on: a few minutes of one, then the next. Never the phone; that's only ever real. Worked out from their name and the clock, so everyone in the room sees the same. */
export function doing(name: string, at = Date.now()): Doing { let h = 7; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0; return DOING[(h + Math.floor((at + h % SPELL) / SPELL)) % 3]; }
/** Always the same number for the same moment, 0 to 1, but no pattern anyone would notice. */
const chance = (n: number, seed: number) => { const x = Math.sin(n * 12.9898 + seed * 78.233 + 4.1) * 43758.5453; return x - Math.floor(x); };
/** How a hand or a body gets from one place to another: off slowly, fastest halfway, and slowly to a stop (minimum jerk, as measured in people). */
export const glide = (n: number) => { const t = c01(n); return t * t * t * (t * (t * 6 - 15) + 10); };
const PAGE = 14, TURN = 2.2, LINES = 6;
/** Where they are in it. Typing comes in bursts with a moment to think, reading line by line down a page, writing word by word. */
export function pace(t: number, seed: number, what: Doing): Hands {
  const s = t / 1000 + seed * 7.3, up = glide(ramp(.7, .8, Math.sin(s * .37 + seed))), h: Hands = { what, busy: 1 - up, up, line: .5, row: 0, lift: 0, flip: 0, pad: 0 };
  if (what === 'type') {
    const n = Math.floor(s / 6.5), q = s / 6.5 - n, stop = .5 + chance(n, seed) * .38, on = Math.min(ramp(0, .03, q), 1 - ramp(stop, stop + .03, q)), l = (s / 2.6) % 1;
    h.busy *= on; h.line = l; if (stop < .68 && chance(n, seed + 9) > .4) h.pad = glide(ramp(stop + .03, stop + .12, q)) * (1 - glide(ramp(.9, .99, q)));
  } else if (what === 'read') {
    const p = s % PAGE, l = p / (PAGE - TURN) * LINES; h.flip = p > PAGE - TURN ? (p - PAGE + TURN) / TURN : 0;
    // Eyes hop along a line and rest between hops; they don't slide.
    h.line = h.flip ? h.flip : Math.floor(l % 1 * 6) / 5; h.row = h.flip ? 1 - glide(h.flip) : Math.floor(l) / LINES;
  } else if (what === 'phone') {
    // A push of the thumb, then a while to look at what came.
    const n = Math.floor(s / 2.3), q = s / 2.3 - n; h.busy = chance(n, seed) > .25 ? 1 : 0; h.line = h.busy * (glide(ramp(.1, .28, q)) - glide(ramp(.4, .8, q)));
  } else {
    const n = s / 4.6, l = n % 1, back = glide(ramp(.86, 1, l)), rows = 7, row = Math.floor(n) % rows, word = l < .86 ? (l / .86 * 5) % 1 : 0;
    h.line = l < .86 ? l / .86 : 1 - back; h.row = (row + back * (row === rows - 1 ? 1 - rows : 1)) / rows; h.lift = Math.max(Math.sin(back * Math.PI), Math.sin(ramp(.8, 1, word) * Math.PI) * .3);
  }
  return h;
}
/** Someone at work: eyes on the screen, the page or the pencil. Eyes do most of the looking; the head only comes along for the big moves, and now and then it looks up. */
function work(t: number, seed: number, h: Hands): Face {
  const f = study(t, seed), s = t / 1000 + seed * 7.3, x = h.line - .5, on = 1 - h.up, yawning = f.mouth;
  // Typing: mostly the screen, with a glance at the keys as a burst starts.
  const keys = h.what === 'type' ? h.busy * ramp(.35, .7, Math.sin(s * .97 + seed * 3)) : 0, slow = Math.sin(s * .31 + seed * 5);
  const [nod, turn, gy, roll] = h.what === 'type' ? [.2 + keys * .26 + h.pad * .05 + Math.sin(s * 7.1) * .012 * h.busy, x * .05 + slow * .05, .16 + keys * .28, slow * .1] : h.what === 'read' ? [.46 + h.row * .14, x * .08 + Math.sin(h.flip * Math.PI) * .1, .26 + h.row * .14, .06 + slow * .12] : [.62 + h.row * .08, -.04 + x * .12, .36, -.24 + slow * .08];
  return { ...f, turn: f.turn * h.up + turn * on, nod: -.05 * h.up + nod * on, roll: roll * on + slow * .15 * h.up, gx: x * (h.what === 'write' ? .4 : .6) * on, gy: gy * on - .1 * h.up, brow: yawning * .6 + h.up * .3 - keys * .1 + (h.what === 'type' && !h.busy ? .08 : 0) };
}
/** Nobody sits perfectly still: every so often the weight goes to another spot, and stays there. */
function settled(t: number, seed: number) { const s = t / 1000 / 9 + seed * .37, n = Math.floor(s), k = glide((s - n) / .16), at = (i: number) => chance(i, seed + 3) * 2 - 1; return at(n - 1) + (at(n) - at(n - 1)) * k; }
/** The upper body for a face and what the hands do. It also carries feelings: shoulders drop when sad, and pull back at a fright. */
function sit(t: number, seed: number, f: Face, h: Hands | null, still: boolean): Posture {
  const on = h ? 1 - h.up : 0, over = h ? { type: .1, read: .09, write: .2, phone: .06 }[h.what] * on - h.up * .04 : 0, sway = still ? 0 : settled(t, seed);
  return { lean: over + (h ? 0 : f.nod * .1) + f.sad * .07 + f.mad * .06 - f.wow * .1 + (still ? 0 : settled(t, seed + 11) * .02), side: -f.roll * .05 + sway * .035, twist: f.turn * .2 + (h?.what === 'write' ? .07 * on : 0) + (h ? -h.pad * .05 : 0) + sway * .03, shrug: c01(f.wow * .5 + (h ? h.busy * (h.what === 'type' ? .12 : 0) : 0) + (still ? 0 : f.cry * Math.max(0, Math.sin(t / 150)) * .4)) - f.sad * .35 };
}
/** Someone reading: eyes down, along a line and back, now and then a look up. */
function study(t: number, seed: number): Face {
  const s = t / 1000 + seed * 7.3, line = (s * .5) % 1, look = Math.sin(s * .37 + seed), up = look > .78, b = (s + seed) % (3.4 + seed % 3 * .7) < .14 ? 0 : 1;
  const y = (s + 5) % 41 - 39, yawn = y > 0 ? Math.sin(y / 2 * Math.PI) : 0, x = -.5 + (line < .88 ? line / .88 : (1 - line) / .12);
  return { ...REST, turn: up ? Math.sin(s * .37 + seed * 2) * .45 : x * .16 + Math.sin(seed * 5) * .1, nod: up ? -.05 : .42 + Math.sin(s * .8) * .05, roll: Math.sin(s * .5) * .2, left: Math.min(b, 1 - yawn), right: Math.min(b, 1 - yawn), mouth: yawn, oh: yawn * .4, smile: up ? .6 : .1, brow: up ? .3 : yawn * .6, gx: up ? 0 : x * .7, gy: up ? -.1 : .55 };
}
/** Someone heard but not seen: the mouth moves with the voice, and they look up from the page. */
function speak(f: Face, loud: number, t: number): Face {
  const open = c01(Math.sqrt(loud) * 2 - .2);
  return open ? { ...f, mouth: Math.max(f.mouth, open), oh: Math.max(0, Math.sin(t / 170)) * open * .6, nod: f.nod * .4, gy: f.gy * .3 } : f;
}
function mine(t: number, still: boolean, hands?: Hands): Face {
  if (!me.on) return REST;
  if (me.seen) return me.seen;
  const free = t - me.held > 3500, b = t % 3700 < 140 ? 0 : 1, f = free ? (still ? { ...REST } : hands ? work(t, 0, hands) : study(t, 0)) : { ...REST, turn: me.turn * .8, nod: me.nod * .7, roll: me.turn * .2, left: b, right: b, gx: me.turn * .5, gy: me.nod * .4 };
  if (t < me.until) {
    if (free) Object.assign(f, { nod: 0, mouth: 0, gy: 0, gx: 0 });
    if (me.act === 'talk') Object.assign(f, { mouth: .12 + Math.abs(Math.sin(t / 95) * Math.sin(t / 210)) * .75, oh: Math.max(0, Math.sin(t / 170)) * .8 });
    if (me.act === 'smile') Object.assign(f, { smile: 1, mouth: .35, brow: .5 });
    if (me.act === 'wink') Object.assign(f, { left: 0, right: 1, smile: 1, roll: -.6 });
    if (me.act === 'gasp') Object.assign(f, { mouth: .85, oh: .8, brow: 1, left: 1.1, right: 1.1, smile: 0, wow: 1 });
    if (me.act === 'sad') Object.assign(f, { sad: 1, smile: -.8, brow: .3, nod: .2, gy: .25 });
    if (me.act === 'cry') Object.assign(f, { sad: 1, cry: 1, smile: -1, brow: .3, nod: .1, mouth: .25 + Math.abs(Math.sin(t / 260)) * .3, left: .6, right: .6 });
    if (me.act === 'mad') Object.assign(f, { mad: 1, smile: -.5, nod: .12 });
    if (me.act === 'yawn') Object.assign(f, { mouth: 1, left: 0, right: 0, nod: -.35, brow: .6 });
  }
  return speak(f, me.loud(), t);
}

/** How you look doing nothing: how you hold your head, and how your own brows and mouth sit. Expressions are measured from there. */
export type Level = { nod: number; turn: number; rest?: Record<string, number> };
const SITS = ['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'browDownLeft', 'browDownRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthShrugLower'], CORNERS = -.035;
/** Learns your resting face over the first readings, `n` counting from 1. Capped, so starting mid-frown doesn't make frowning normal. */
export function settle(level: Level, shapes: Record<string, number>, n: number) {
  const r = level.rest ??= { corners: CORNERS }, k = 1 / n;
  for (const s of SITS) r[s] = (r[s] ?? 0) + (Math.min(.3, shapes[s] ?? 0) - (r[s] ?? 0)) * k;
  r.corners += (Math.max(-.065, Math.min(.02, shapes.corners ?? CORNERS)) - r.corners) * k;
}
/** How far the corners of the mouth sit above its middle, in mouth widths. The model's own "frown" barely moves on people who are clearly frowning; this does. */
export function corners(l: { x: number; y: number; z: number }[], w: number, h: number) {
  const p = (i: number) => [l[i].x * w, l[i].y * h, l[i].z * w], a = p(61), b = p(291), t = p(13), u = p(14), top = p(10), chin = p(152), up = top.map((n, i) => n - chin[i]);
  return up.reduce((s, n, i) => s + n * ((a[i] + b[i]) / 2 - (t[i] + u[i]) / 2), 0) / (Math.hypot(...up) || 1) / (Math.hypot(...a.map((n, i) => n - b[i])) || 1);
}

/** Turns the model's readings into a face, mirrored, as you'd see yourself. */
export function read(shapes: Record<string, number>, m: ArrayLike<number>, level: Level): Face & { raw: { nod: number; turn: number } } {
  const s = (k: string) => shapes[k] ?? 0, k = Math.hypot(m[8], m[9], m[10]) || 1, turn = -Math.asin(lim(m[8] / k)) / .78, nod = Math.asin(lim(-m[9] / k)) / .42, roll = Math.atan2(m[1], m[0]) / .42;
  // A wink moves both eyes a little; count the difference more than the average. With the head down or turned one eye is half hidden and only looks shut, so there both eyes do the same.
  const l0 = s('eyeBlinkLeft'), r0 = s('eyeBlinkRight'), sure = (1 - ramp(.3, .7, Math.max(nod, Math.abs(nod - level.nod)))) * (1 - ramp(.45, .9, Math.abs(turn))), avg = Math.min(l0, r0) * .6 + Math.max(l0, r0) * .4;
  const l = avg + (l0 - avg) * sure, r = avg + (r0 - avg) * sure, d = (l - r) * .5, wide = (s('eyeWideLeft') + s('eyeWideRight')) * .12, down = c01((s('eyeLookDownLeft') + s('eyeLookDownRight')) / 2);
  const shut = (n: number) => 1 - ramp(.3 + down * .2, .62 + down * .12, n) + wide;
  // Cartoon mouths have to do more than yours. Everyday talking barely drops the jaw, so small openings count for a lot, and lips that part with the teeth together count too.
  const lips = ((s('mouthLowerDownLeft') + s('mouthLowerDownRight')) * .5 + (s('mouthUpperUpLeft') + s('mouthUpperUpRight')) * .35) * (1 - s('mouthClose')), mouth = Math.max(ramp(.025, .5, s('jawOpen')) ** .7, ramp(.12, .9, lips) * .55), oh = ramp(.12, .75, s('mouthFunnel') + s('mouthPucker') * .75);
  // Expressions take the whole face, so one raised brow or an open mouth isn't one. Measured with the head up: bent over a book, brows and mouth look angry or sad when they aren't.
  const rest = level.rest, q = (n: string) => Math.max(0, s(n) - (rest?.[n] ?? 0)), two = (n: string) => (q(`${n}Left`) + q(`${n}Right`)) / 2, grin = c01((s('mouthSmileLeft') + s('mouthSmileRight')) * .75), clear = (1 - ramp(.65, 1.15, nod - level.nod)) * (1 - ramp(.8, 1.2, Math.abs(turn - level.turn)));
  const inner = q('browInnerUp'), outer = two('browOuterUp'), stare = (s('eyeWideLeft') + s('eyeWideRight')) / 2, pucker = s('mouthPucker');
  const drop = Math.max(ramp(.015, .06, (rest?.corners ?? CORNERS) - (shapes.corners ?? CORNERS)), ramp(.06, .25, two('mouthFrown')), ramp(.4, .9, q('mouthShrugLower')) * .7 * (1 - c01(pucker * 1.5)));
  const wow = ramp(.22, .52, (inner + outer) / 2) * Math.max(ramp(.1, .35, s('jawOpen')), ramp(.05, .18, stare)) * (1 - grin * .4) * clear;
  const mad = ramp(.2, .5, two('browDown')) * (1 - grin) * (1 - wow) * clear, sad = c01(drop * .95 + ramp(.25, .7, inner - outer * .6) * .5) * (1 - grin) * (1 - wow) * (1 - mad * .8) * clear;
  return {
    sad, wow, mad, cry: 0,
    raw: { nod, turn }, turn: lim(turn - level.turn, 1.15), nod: lim(nod - level.nod, 1.1), roll: lim(roll, 1.2), left: shut(l + d), right: shut(r - d), mouth, oh,
    smile: lim((s('mouthSmileLeft') + s('mouthSmileRight')) * .65 - drop * clear * (1 - grin)), brow: lim(s('browInnerUp') * .8 + (s('browOuterUpLeft') + s('browOuterUpRight')) * .4 - (s('browDownLeft') + s('browDownRight')) * .4),
    gx: lim((s('eyeLookInLeft') + s('eyeLookOutRight') - s('eyeLookOutLeft') - s('eyeLookInRight')) * .7), gy: lim(down * 1.1 - (s('eyeLookUpLeft') + s('eyeLookUpRight')) * .6),
  };
}

const KEYS = (Object.keys(REST) as (keyof Face)[]).filter(k => k !== 'cry');
/** Follows a face smoothly. Ears, gills and hats trail behind the head and swing past it: `swing`. `desk`: they sit at one, with their hands on something. */
export function puppet(who: 'me' | 'asleep' | number, desk = false) {
  const rest = (what: Doing): Hands => ({ what, busy: 0, up: 0, line: .5, row: 0, lift: 0, flip: 0, pad: 0 }); let hands = rest('type');
  const posture: Posture = { lean: 0, side: 0, twist: 0, shrug: 0 };
  const now: Face = { ...(who === 'asleep' ? ASLEEP : REST) }; let is = who, name = '', lag = 0, v = 0, last = 0, low = 0;
  // A camera can't see tears. Staying clearly sad for a moment brings them, and they dry when the face lets go.
  const well = (f: Face, dt: number) => { low = Math.max(0, Math.min(150, low + (f.sad > .55 ? dt : -dt * 2))); now.cry += (Math.max(f.cry, ramp(70, 130, low)) - now.cry) * Math.min(1, .05 * dt); };
  return { now, posture, be(w: typeof who, key = '') { is = w; name = key; }, get swing() { return now.turn - lag; }, get hands() { return hands; }, step(t: number, still: boolean) {
    const dt = Math.min(60, t - last || 16) / 16.7; last = t;
    // A face that stopped coming a moment ago isn't theirs any more: their camera is off, or they're in another tab. They go back to reading.
    const them = typeof is === 'number' ? others.get(name) : undefined, sent = them?.face && t - them.at < 1500 ? them.face : null;
    // With a camera on, they do what it sees. When it can't tell, the hands rest at the laptop.
    const live = sent ? them!.doing ?? null : is === 'me' && me.seen ? me.doing : undefined, real = is === 'asleep' ? null : live, what = real ?? doing(name), seed = typeof is === 'number' ? is : 0;
    if (desk) hands = real === null ? rest('type') : still ? rest(what) : pace(t, seed, what);
    if (is === 'me') me.face = mine(t, still, desk ? hands : undefined);
    const want = is === 'me' ? me.face : is === 'asleep' ? ASLEEP : still ? REST : sent ?? speak(desk ? work(t, is, hands) : study(t, is), them?.loud() ?? 0, t), seen = is === 'me' && !!me.seen, quick = seen ? .45 : sent ? .3 : .11;
    for (const k of KEYS) now[k] += (want[k] - now[k]) * Math.min(1, (k === 'left' || k === 'right' || k === 'mouth' || k === 'oh' ? .75 : k === 'gx' || k === 'gy' ? Math.max(.42, quick) : quick) * dt);
    // Eyes go first, the head follows, and the body last and least.
    const to = sit(t, seed, now, desk && real !== null ? hands : null, still || is === 'asleep'); for (const k of ['lean', 'side', 'twist', 'shrug'] as const) posture[k] += (to[k] - posture[k]) * Math.min(1, (sent || seen ? .12 : .055) * dt);
    well(want, dt); v = (v + (now.turn - lag) * .09 * dt) * .84 ** dt; lag += v * dt;
  } };
}
/** The pointer stands in for your head, measured from the middle of `stage`. */
export function usePointerFace(stage: RefObject<HTMLElement | null>, on = true) {
  useEffect(() => {
    me.on = on;
    const move = (e: PointerEvent) => {
      const b = stage.current?.getBoundingClientRect(); if (!b) return;
      me.held = performance.now(); me.turn = lim((e.clientX - b.left - b.width / 2) / (b.width / 2)); me.nod = lim((e.clientY - b.top - b.height / 2) / (b.height / 2));
    };
    window.addEventListener('pointermove', move);
    return () => { window.removeEventListener('pointermove', move); me.on = true; };
  }, [stage, on]);
}

/** A face as 17 bytes, to send. The first only counts up, so an older one that arrives late is dropped. The last says what they're doing at their desk, 0 when there's no telling. */
const SENT = Object.keys(REST) as (keyof Face)[], STEP = 80, BUSY: (Doing | null)[] = [null, 'type', 'read', 'write', 'phone'];
export const pack = (f: Face, n: number, doing: Doing | null = null) => new Int8Array([n, ...SENT.map(k => Math.round(lim(f[k], 1.5) * STEP)), BUSY.indexOf(doing)]);
export function unpack(b: ArrayBuffer): { n: number; face: Face; doing: Doing | null } | null {
  if (b.byteLength !== SENT.length + 2) return null;
  const v = new Int8Array(b);
  return { n: v[0] & 255, face: Object.fromEntries(SENT.map((k, i) => [k, lim(v[i + 1] / STEP, 1.5)])) as Face, doing: BUSY[v[SENT.length + 1]] ?? null };
}
