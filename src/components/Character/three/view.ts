import { Group, Mesh, PerspectiveCamera, Scene, Vector3, type Material } from 'three';
import { write, type Self } from '../../../lib/character';
import { cams, puppet } from '../pose';
import { alert } from './alert';
import { creature, type Creature } from './creature';
import { lch, type RGB } from './forge';
import { screen } from './screen';
import { backdrop, desk, steps } from './sets';
import { portrait, renderer } from './stage';
import { work } from './work';

/** Everything 3D on the page goes through here: one renderer, one loop. */
const oklch = (c: string): RGB => { const [l, k, h] = c.match(/[\d.]+/g)!.map(Number); return lch(l > 1 ? l / 100 : l, k, h); };
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let booth: ReturnType<typeof portrait> | undefined;
const studio = () => { const r = renderer(); return r && (booth ??= portrait(r.env)); };

/** Whether this browser can draw 3D quickly enough to use. */
export const able = () => !!renderer();

type View = { canvas: HTMLCanvasElement; seen: boolean; every: number; draw: (t: number, w: number, h: number) => void };
const views = new Set<View>(); let frame = 0, n = 0, last = 0, pace = 16, skip = 1, rest = 0, heavy = 0, detail = 1;
/** Creatures take a moment to sculpt, so they're made one at a time with room to breathe between. */
let queue: Promise<unknown> = Promise.resolve();
const soon = <T,>(make: () => T): Promise<T> => { const p = queue.then(() => new Promise<T>((done, no) => setTimeout(() => { try { done(make()); } catch (e) { no(e as Error); } }, 0))); queue = p.catch(() => {}); return p; };
const watch = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(list => { for (const e of list) for (const v of views) if (v.canvas === e.target) v.seen = e.isIntersecting; });
function size(c: HTMLCanvasElement, most = 2) { const k = Math.min(most, c.clientWidth < 260 && most > 1 ? 2 : devicePixelRatio * 1.25), w = Math.round(c.clientWidth * k * detail), h = Math.round(c.clientHeight * k * detail); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return [w, h] as const; }
function copy(canvas: HTMLCanvasElement, w: number, h: number) { const c = canvas.getContext('2d')!; c.clearRect(0, 0, w, h); c.drawImage(renderer()!.gl.domElement, 0, 0, w, h, 0, 0, w, h); }
/** The renderer's own canvas only ever grows, so views of different sizes don't fight over it. */
let gw = 0, gh = 0;
function aim(w: number, h: number) { const { gl } = renderer()!; if (w > gw || h > gh) { gw = Math.max(gw, w); gh = Math.max(gh, h); gl.setSize(gw, gh, false); } gl.setViewport(0, gh - h, w, h); gl.setScissor(0, gh - h, w, h); gl.setScissorTest(true); }
function tick(t: number) {
  frame = requestAnimationFrame(tick); if (t < rest) return;
  // A slower computer gets fewer frames, never a page that won't answer a click.
  if (last && t - last < 400) pace += (t - last - pace) * .05; last = t; if (n % 60 === 0) skip = pace > 40 ? Math.min(4, skip + 1) : pace < 22 ? Math.max(1, skip - 1) : skip;
  n++; const from = performance.now();
  for (const v of views) if (v.seen && n % (v.every * skip) === 0) { const [w, h] = size(v.canvas); if (w && h) v.draw(t, w, h); }
  // The first frames of anything new are slow while the graphics chip gets ready, so only a long run of slow ones counts.
  const cost = performance.now() - from; if (cost > 30) rest = performance.now() + Math.min(1000, cost * 2);
  heavy = cost > 45 ? Math.max(0, heavy) + 1 : Math.min(0, heavy) - 1;
  if (heavy === 20) { detail = Math.max(.5, detail - .25); heavy = 0; } if (heavy === -400 && detail < 1) { detail = 1; heavy = 0; }
}
function show(v: View) { views.add(v); watch?.observe(v.canvas); if (views.size === 1) frame = requestAnimationFrame(tick); return () => { views.delete(v); watch?.unobserve(v.canvas); if (!views.size) cancelAnimationFrame(frame); }; }

/** Your character, moving with your face. */
export function live(canvas: HTMLCanvasElement, self: Self, school: string) {
  const s = studio(); if (!s) return () => {};
  const p = puppet('me'); let c: Creature | undefined, stop = () => {}, over = false;
  void soon(() => { if (over) return; c = creature(self, oklch(school), canvas.clientWidth > 260 ? 1 : 2); stop = show({ canvas, seen: true, every: 1, draw(t, w, h) { if (!c) return; p.step(t, still()); c.pose(p.now, p.swing, still() ? 0 : t / 1000); s.scene.add(c.root); s.frame(c.top, w / h); aim(w, h); const { gl } = renderer()!; gl.setClearColor(0, 0); gl.render(s.scene, s.cam); s.scene.remove(c.root); copy(canvas, w, h); } }); });
  return () => { over = true; stop(); c?.dispose(); };
}

/** Pictures that hold still, for menus. Each is taken once, and the oldest go once there are many. */
type Photo = { shot: Promise<HTMLCanvasElement | null>; waiting: (() => boolean)[] };
const taken = new Map<string, Photo>(), KEEP = 150;
/** `late` says when whoever asked has moved on: with someone clicking quickly, a picture nobody waits for isn't taken. */
export function photo(self: Self, school: string, px: number, late: () => boolean) {
  const key = [write(self), self.cloth === 'school' ? school : '', px].join(), had = taken.get(key);
  if (had) { had.waiting.push(late); return had.shot; }
  const mine: Photo = { waiting: [late], shot: soon(() => {
    if (mine.waiting.every(l => l())) { taken.delete(key); return null; }
    mine.waiting = [];
    const s = studio(); if (!s) return null;
    const c = creature(self, oklch(school), 2), p = puppet(0), el = document.createElement('canvas'); el.width = el.height = px;
    c.pose({ ...p.now, turn: .12 }, 0, 0); s.scene.add(c.root); s.frame(c.top);
    aim(px, px); const { gl } = renderer()!; gl.setClearColor(0, 0); gl.render(s.scene, s.cam); s.scene.remove(c.root); copy(el, px, px); c.dispose(); return el;
  }) };
  taken.set(key, mine); if (taken.size > KEEP) taken.delete(taken.keys().next().value!);
  return mine.shot;
}

const sets = new Map<Self['scene'], { scene: Scene; cam: PerspectiveCamera }>();
function set(place: Self['scene']) {
  let s = sets.get(place); if (!s) { const b = backdrop(place), scene = new Scene(); scene.environment = renderer()!.env; scene.environmentIntensity = b.env; scene.add(b.group, b.lights); sets.set(place, s = { scene, cam: new PerspectiveCamera(30, 1, .1, 80) }); } return s;
}
/** The empty room, for behind one character. Drawn once; CSS throws it out of focus. */
export function wall(canvas: HTMLCanvasElement, place: Self['scene']) {
  if (!renderer()) return; const [w, h] = size(canvas); if (!w || !h) return;
  const { scene, cam } = set(place); cam.aspect = w / h; cam.fov = 34; cam.position.set(1.2, 2, 8); cam.lookAt(1.2, 1.6, -8); cam.updateProjectionMatrix(); aim(w, h); renderer()!.gl.render(scene, cam); copy(canvas, w, h);
}

/** Someone in a room. `key` stays the same while they're in it; `who` says what moves them (pose.ts). */
export type Seat = { key: string; self: Self; top: string; who: 'me' | 'asleep' | number; /** They show their real camera, when it's there to show. */ cam?: boolean };
type Spot = [x: number, y: number, z: number, turn: number];
/** You at the front desk, five more on the steps behind. On a phone the steps go up instead of out. */
const WIDE: Spot[] = [[0, -.62, 3.2, 0], [-5.35, .1, .2, .3], [5.35, .1, .2, -.3], [-3.1, 1.6, -2.4, .08], [3.1, 1.6, -2.4, -.08], [0, 3.1, -5.2, 0]];
const TALL: Spot[] = [[0, -1.7, 3.2, 0], [-1.8, 1.3, -.2, .1], [1.8, 1.3, -.2, -.1], [-1.8, 4.1, -3.4, .08], [1.8, 4.1, -3.4, -.08], [0, 7.2, -6.6, 0]];
export const SEATS = WIDE.length;
/** High enough for elbows to rest at the desk, and just behind it. */
const SEATED: [number, number, number] = [0, .3, -.25];

/** A study room: six desks, empty until someone sits down. `label` says where each desk is on screen, 0 to 1. */
export function room(canvas: HTMLCanvasElement, label: (at: { x: number; y: number }[]) => void) {
  const cam = new PerspectiveCamera(27, 1, .1, 80), all = new Group(), at = new Vector3();
  let place: Self['scene'] = 'library', shape = '', over = false;
  const floor = steps(3); all.add(floor.root); floor.look(place);
  const seats = WIDE.map((_, i) => {
    const g = new Group(), wide = i ? 3.1 : 4.4, d = desk(wide), own = work(wide, i), mark = alert(); own.root.visible = false; g.add(own.root, mark.root); d.position.set(0, -2.02, 1.15); g.add(d); all.add(g);
    return { g, own, mark, p: puppet(i, true), c: null as Creature | null, look: '', cam: '', tv: null as ReturnType<typeof screen> | null };
  });
  const stop = show({ canvas, seen: true, every: 1, draw(t, w, h) {
    const tall = w / h < .85, now = `${w}x${h}`;
    if (now !== shape) {
      const spots = tall ? TALL : WIDE; floor.lay(spots.filter(([, y], i) => y > 0 && spots.findIndex(s => s[1] === y) === i).map(([, y, z]) => ({ y, z })));
      shape = now; seats.forEach(({ g }, i) => { const [x, y, z, r] = spots[i]; g.position.set(x, y, z); g.rotation.y = r; });
      cam.aspect = w / h;
      if (tall) { cam.position.set(0, 7.6, 22); cam.fov = 38; cam.lookAt(0, 1.75, 0); }
      else { cam.position.set(0, 5.2, 19.5); cam.fov = Math.min(48, 2 * Math.atan(Math.tan(27 * Math.PI / 360) * Math.max(1, 1.62 / (w / h))) * 180 / Math.PI); cam.lookAt(0, .35, 0); }
      cam.updateProjectionMatrix(); cam.updateMatrixWorld(); all.updateMatrixWorld(true);
      label(seats.map(({ g }) => { g.localToWorld(at.set(0, -2.5, 2.05)).project(cam); return { x: (at.x + 1) / 2, y: (1 - at.y) / 2 }; }));
    }
    seats.forEach(s => {
      const video = s.cam ? cams.get(s.cam) : undefined;
      if (s.tv && s.tv.video !== video) { s.g.remove(s.tv.root); s.tv.dispose(); s.tv = null; }
      if (video && !s.tv) s.g.add((s.tv = screen(video, s.cam === 'me')).root);
      const real = !!s.tv?.on(t); if (s.tv) s.tv.root.visible = real; if (s.c) s.c.root.visible = !real; s.own.root.visible = !!s.c && !real;
    });
    seats.forEach(({ c, p, own, mark }, i) => { if (!own.root.visible) { mark.root.visible = false; return; } p.step(t, still()); if (!c) return; c.pose(p.now, p.swing, still() ? 0 : t / 1000 + i * 1.7, { ...p.posture, lean: p.posture.lean + own.lean }); own.step(t, p.hands, c.reach, still()); mark.step(t, own.phone > .7, SEATED[1] + c.top, cam, w < h * .85, still()); });
    const { scene } = set(place); scene.add(all); aim(w, h); renderer()!.gl.render(scene, cam); scene.remove(all); copy(canvas, w, h);
  } });
  return {
    /** Who sits where; you're first. Only someone new, or in new clothes, is made again. */
    sit(who: (Seat | null)[]) {
      seats.forEach((s, i) => {
        const x = who[i], look = x ? [x.key, write(x.self), x.top].join() : '';
        if (x) s.p.be(x.who, x.key);
        s.cam = x?.cam ? x.key : '';
        if (look === s.look) return;
        const same = s.look.split(',')[0] === x?.key; s.look = look;
        const clear = () => { if (s.c) { s.g.remove(s.c.root); s.c.dispose(); s.c = null; } };
        if (!same) { clear(); s.own.fresh(); } // Someone else's seat now. A change of clothes keeps the old ones on until the new are ready.
        if (x) void soon(() => { if (over || s.look !== look) return; const c = creature(x.self, oklch(x.top), i ? 2 : 1, true); clear(); s.c = c; c.root.position.set(...SEATED); s.g.add(c.root); });
      });
    },
    at(to: Self['scene']) { place = to; floor.look(to); },
    stop() {
      over = true; stop(); for (const s of seats) { s.tv?.dispose(); if (s.c) { s.g.remove(s.c.root); s.c.dispose(); } }
      all.traverse(o => { if (o instanceof Mesh) { o.geometry.dispose(); for (const m of [o.material].flat() as Material[]) m.dispose(); } });
    },
  };
}
