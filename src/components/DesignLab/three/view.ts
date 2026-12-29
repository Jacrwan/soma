import { Group, Scene, PerspectiveCamera, Vector3 } from 'three';
import { write, type Self } from '../character';
import { puppet, type Face } from '../pose';
import { creature, type Creature } from './creature';
import { lch, type RGB } from './forge';
import { backdrop, board, desk } from './sets';
import { portrait, renderer } from './stage';

/** Everything 3D on the page goes through here: one renderer, one loop. */
export type Seat = { self: Self; who: 'me' | 'asleep' | number };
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

/** One character, moving. */
export function live(canvas: HTMLCanvasElement, seat: Seat, school: string) {
  const s = studio(); if (!s) return () => {};
  const p = puppet(seat.who); let c: Creature | undefined, stop = () => {}, over = false;
  void soon(() => { if (over) return; c = creature(seat.self, oklch(school), canvas.clientWidth > 260 ? 1 : 2); stop = show({ canvas, seen: true, every: seat.who === 'me' ? 1 : 2, draw(t, w, h) { if (!c) return; p.step(t, still()); c.pose(p.now, p.swing, still() ? 0 : t / 1000); s.scene.add(c.root); s.frame(c.top, w / h); aim(w, h); const { gl } = renderer()!; gl.setClearColor(0, 0); gl.render(s.scene, s.cam); s.scene.remove(c.root); copy(canvas, w, h); } }); });
  return () => { over = true; stop(); c?.dispose(); };
}

/** Pictures that hold still: friends lists, menus. Each is taken once. */
const taken = new Map<string, Promise<HTMLCanvasElement | null>>();
export function photo(self: Self, school: string, asleep: boolean, px: number, close: boolean) {
  const key = [write(self), self.cloth === 'school' ? school : '', asleep, px, close].join(); let shot = taken.get(key);
  if (!shot) {
    shot = soon(() => {
      const s = studio(); if (!s) return null;
      const c = creature(self, oklch(school), 2), p = puppet(asleep ? 'asleep' : 0), el = document.createElement('canvas'); el.width = el.height = px;
      c.pose({ ...p.now, turn: asleep ? 0 : .12 }, 0, 0); s.scene.add(c.root); s.frame(c.top); if (close) { s.cam.position.z *= .8; s.cam.position.y += .42; }
      aim(px, px); const { gl } = renderer()!; gl.setClearColor(0, 0); gl.render(s.scene, s.cam); s.scene.remove(c.root); copy(el, px, px); c.dispose(); return el;
    }); taken.set(key, shot);
  }
  return shot;
}

/** A head on its own, to wear over a real one. `r` is half the height of the head it has to hide; `dim` 0 to 1 matches it to the light in the picture. */
export function headgear(self: Self, school: string) {
  const s = studio(), p = puppet('me'); let c: Creature | undefined, over = false;
  void soon(() => { if (!over && s) c = creature(self, oklch(school), 2, false); });
  return {
    get ready() { return !!c; },
    paint(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, face: Face, t: number, dim: number, sharp = 1) {
      if (!c || !s) return;
      p.wear(face, t); c.pose(p.now, p.swing, still() ? 0 : t / 1000);
      // One unit in 3D is `u` pixels here. The smallest head is .8 tall and .95 wide each way, so this always covers.
      const u = r * 1.32, up = Math.max(0, 1.1 * r - c.crown * u), lo = -1.5, hi = c.top + .35, tall = Math.max(hi - lo, 3.7), px = Math.min(900, Math.round(tall * u * sharp)), mid = (lo + hi) / 2, { gl } = renderer()!;
      s.cam.aspect = 1; s.cam.position.set(0, mid, tall / 2 / Math.tan(11 * Math.PI / 180)); s.cam.lookAt(0, mid, 0); s.cam.updateProjectionMatrix();
      s.scene.add(c.root); aim(px, px); gl.setClearColor(0, 0); const was = gl.toneMappingExposure; gl.toneMappingExposure = was * (.5 + .55 * dim); gl.render(s.scene, s.cam); gl.toneMappingExposure = was; s.scene.remove(c.root);
      const w = tall * u; ctx.drawImage(gl.domElement, 2, 2, px - 4, px - 4, x - w / 2 * (1 - 4 / px), y - up + mid * -u - w / 2 * (1 - 4 / px), w * (1 - 4 / px), w * (1 - 4 / px));
    },
    dispose() { over = true; c?.dispose(); },
  };
}
export type Headgear = ReturnType<typeof headgear>;
/** Your own drawing, on the page's one loop. */
export const loop = (canvas: HTMLCanvasElement, draw: View['draw']) => show({ canvas, seen: true, every: 1, draw });
/** The empty room, and the long table on its own, as pictures to build a scene from. */
export function backdropOf(place: Self['scene'], w: number, h: number) {
  const el = document.createElement('canvas'); el.width = w; el.height = h; const { scene, cam } = set(place); cam.aspect = w / h; cam.fov = 26; cam.position.set(0, 2.6, 12); cam.lookAt(0, 2.2, -8); cam.updateProjectionMatrix(); aim(w, h); renderer()!.gl.render(scene, cam); copy(el, w, h); return el;
}
export function plankOf(w: number, h: number) {
  const s = studio()!, el = document.createElement('canvas'), top = board([]), cam = new PerspectiveCamera(20, w / h, .1, 90); el.width = w; el.height = h;
  top.fit([{ position: new Vector3() } as Group], false); cam.position.set(0, 15, 24); cam.lookAt(0, -2, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  // Move the picture so the back edge of the table is the top of it and the front edge sits at 70%.
  const back = new Vector3(0, -1.94, .1).project(cam), front = new Vector3(0, -1.94, 2.05).project(cam), k = 1.4 / (back.y - front.y); const m = cam.projectionMatrix.elements; for (let i = 0; i < 4; i++) { m[i * 4 + 1] = m[i * 4 + 1] * k + m[i * 4 + 3] * (1 - back.y * k); m[i * 4] *= 1.25 * k * h / w * (w / h) * Math.max(1, .28); }
  s.scene.add(top.group); aim(w, h); const { gl } = renderer()!; gl.setClearColor(0, 0); gl.render(s.scene, cam); s.scene.remove(top.group); copy(el, w, h); return el;
}

const sets = new Map<Self['scene'], { scene: Scene; cam: PerspectiveCamera }>();
function set(place: Self['scene']) {
  let s = sets.get(place); if (!s) { const b = backdrop(place), scene = new Scene(); scene.environment = renderer()!.env; scene.environmentIntensity = b.env; scene.add(b.group, b.lights); sets.set(place, s = { scene, cam: new PerspectiveCamera(30, 1, .1, 80) }); } return s;
}
/** The empty room, for behind one character. Drawn once; CSS throws it out of focus. */
export function wall(canvas: HTMLCanvasElement, place: Self['scene']) {
  if (!renderer()) return; const [w, h] = size(canvas, 1); if (!w || !h) return;
  const { scene, cam } = set(place); cam.aspect = w / h; cam.fov = 34; cam.position.set(1.2, 2, 8); cam.lookAt(1.2, 1.6, -8); cam.updateProjectionMatrix(); aim(w, h); renderer()!.gl.render(scene, cam); copy(canvas, w, h);
}

type Spot = [x: number, y: number, z: number, turn: number];
/** You at the front desk, everyone else on the steps behind. */
const HALL = (i: number, tall: boolean): Spot => !i ? [0, tall ? -2.15 : -.62, 3.2, 0] : tall
  ? ([[-1.8, 1.75, -.2, .1], [1.8, 5.1, -3.4, -.08], [1.8, 1.75, -.2, -.1], [-1.8, 5.1, -3.4, .08]] as Spot[])[(i - 1) % 4]
  : ([[-5.35, .3, .2, .3], [2.8, 1.75, -1.9, -.08], [5.35, .3, .2, -.3], [-2.8, 1.75, -1.9, .08]] as Spot[])[(i - 1) % 4];
/** Side by side along one table. On a phone, two at a time on three steps. */
const TABLE = (i: number, tall: boolean): Spot => tall ? [i % 2 ? 1.8 : -1.8, Math.floor(i / 2) * 3.7 - .5, 2.6 - Math.floor(i / 2) * 2.9, i % 2 ? -.08 : .08] : [(i - 2.5) * 3.45, 0, Math.abs(i - 2.5) * -.12, (2.5 - i) * .07];

/** People in one place. A missing seat is an empty chair. `label` says where each seat is on screen, 0 to 1. */
export function room(canvas: HTMLCanvasElement, seats: (Seat | null)[], place: Self['scene'], school: string, plan: 'hall' | 'table', label: (at: { x: number; y: number }[]) => void) {
  if (!renderer()) return { stop() {}, be() {} };
  const { scene } = set(place), cam = new PerspectiveCamera(27, 1, .1, 80), all = new Group(), cast = seats.map(s => ({ p: puppet(s?.who ?? 0), g: new Group(), c: null as Creature | null })), top = plan === 'table' ? board(seats.map(Boolean)) : null;
  let shape = '', over = false, left = seats.filter(Boolean).length; const redo = canvas.dataset.drawn === 'yes';
  if (top) all.add(top.group);
  seats.forEach((s, i) => {
    const { g } = cast[i]; all.add(g);
    if (plan === 'hall') { const d = desk(i ? 3.1 : 4.4, i + 3, !i); d.position.set(0, -2.02, 1.15); g.add(d); if (place === 'studio') d.traverse(o => { if (o.type === 'PointLight') o.visible = false; }); }
    if (s) void soon(() => { if (over) return; g.add((cast[i].c = creature(s.self, oklch(school), i || plan === 'table' ? 2 : 1)).root); left--; });
  });
  const at = new Vector3();
  const stop = show({ canvas, seen: true, every: 1, draw(t, w, h) {
    if (redo && left) return; // Changing something: keep the old picture until everyone is ready.
    canvas.dataset.drawn = 'yes'; const tall = w / h < 1, now = `${w}x${h}`;
    if (now !== shape) {
      shape = now; cast.forEach(({ g }, i) => { const [x, y, z, r] = (plan === 'hall' ? HALL : TABLE)(i, tall); g.position.set(x, y, z); g.rotation.y = r; });
      top?.fit(cast.map(({ g }) => g), tall);
      const wide = (deg: number, fits: number) => Math.min(48, 2 * Math.atan(Math.tan(deg * Math.PI / 360) * Math.max(1, fits / (w / h))) * 180 / Math.PI);
      cam.aspect = w / h;
      if (plan === 'table') { if (tall) { cam.position.set(0, 3.8, 22); cam.fov = 36.5; cam.lookAt(0, 1.7, 0); } else { cam.position.set(0, 2.4, 25); cam.fov = wide(18.5, 2.6); cam.lookAt(0, .1, 0); } }
      else if (tall) { cam.position.set(0, 3, 22); cam.fov = 33.5; cam.lookAt(0, 1.75, 0); } else { cam.position.set(0, 2.1, 19.5); cam.fov = wide(25.5, 1.62); cam.lookAt(0, .75, 0); }
      cam.updateProjectionMatrix(); cam.updateMatrixWorld(); all.updateMatrixWorld(true);
      label(cast.map(({ g }, i) => { if (plan === 'table') at.set(0, seats[i] ? -2.62 : -.7, seats[i] ? 2.3 : 0); else at.set(0, -2.5, 2.05); g.localToWorld(at); at.project(cam); return { x: (at.x + 1) / 2, y: (1 - at.y) / 2 }; }));
    }
    cast.forEach(({ c, p }, i) => { if (!c) return; p.step(t, still()); c.pose(p.now, p.swing, still() ? 0 : t / 1000 + i * 1.7); });
    scene.add(all); aim(w, h); renderer()!.gl.render(scene, cam); scene.remove(all); copy(canvas, w, h);
  } });
  return { stop() { over = true; stop(); cast.forEach(x => x.c?.dispose()); }, be(i: number, who: Seat['who']) { cast[i].p.be(who); } };
}
