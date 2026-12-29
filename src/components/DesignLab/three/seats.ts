import type { Self } from '../character';
import type { Shot } from './desk';
import { backdropOf, loop, plankOf, type Headgear } from './view';

/** Puts covered pictures of people studying into one place. */
export type Plan = 'table' | 'own' | 'blur';
export type Person = { shot: () => Shot | null; wears: Headgear; /** Where their desk starts, 0 top to 1 bottom. */ desk: () => number; flip?: boolean };
export type Spot = { x: number; y: number; w: number };

/** Nobody is drawn until the head they wear is ready to go on. */
export const shown = (p: Pick<Person, 'shot' | 'wears'>) => { const s = p.shot(); return s?.head && !p.wears.ready ? null : s; };
const shade = (c: CanvasRenderingContext2D, s: Shot, k: number, ox: number, oy: number, over: GlobalCompositeOperation) => {
  if (!s.head) return; const R = s.head.r * k, X = ox + s.head.x * k, Y = oy + s.head.y * k + R * .95, g = c.createRadialGradient(X, Y, 0, X, Y, R * 1.25); g.addColorStop(0, 'rgba(10,8,12,.42)'); g.addColorStop(1, 'rgba(10,8,12,0)');
  c.globalCompositeOperation = over; c.fillStyle = g; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.globalCompositeOperation = 'source-over';
};
const wear = (c: CanvasRenderingContext2D, s: Shot, p: Person, k: number, ox: number, oy: number, t: number) => { if (s.head) p.wears.paint(c, ox + s.head.x * k, oy + s.head.y * k, s.head.r * k, s.head.face, t, s.dim); };
export function seats(canvas: HTMLCanvasElement, people: Person[], plan: Plan, place: Self['scene'], where: (at: Spot[]) => void) {
  const layer = document.createElement('canvas'), body = document.createElement('canvas'); let shape = '', back: HTMLCanvasElement, plank: HTMLCanvasElement, cols = 1, rows = 1; const size: number[] = [], look: number[] = [], cuts: HTMLCanvasElement[] = [];
  return loop(canvas, (t, w, h) => {
    const c = canvas.getContext('2d')!, n = people.length, now = `${w}x${h}`; c.imageSmoothingQuality = 'high';
    if (now !== shape) {
      shape = now; size.length = look.length = 0; rows = w / h < 1 || plan !== 'table' ? Math.min(2, n) : 1; cols = Math.ceil(n / rows); const H = Math.round(h / rows);
      if (plan === 'table') { back = backdropOf(place, w, H); plank = plankOf(w, Math.round(H * .36)); }
      const cw = canvas.clientWidth / cols, ch = canvas.clientHeight / rows; where(people.map((_, i) => ({ x: (i % cols + .5) * cw, y: (Math.floor(i / cols) + 1) * ch - (plan === 'table' ? ch * .055 : 24), w: cw })));
    }
    const sw = w / cols, sh = h / rows; layer.width = w; layer.height = Math.round(sh);
    for (let row = 0; row < rows; row++) {
      const top = row * sh, line = people.slice(row * cols, (row + 1) * cols);
      if (plan !== 'table') { line.forEach((p, i) => own(c, p, i * sw, top, sw, sh, t)); continue; }
      c.drawImage(back, 0, top); const far = sh * .64, near = far + sh * .36 * .7;
      const fit = line.map((p, i) => {
        const s = shown(p); if (!s) return null; const H = s.pic.height, d = p.desk(), id = row * cols + i;
        // Everyone is about the same size, however close their camera is, and their desk meets the table.
        const want = s.head ? sh * .096 / s.head.r : (near - far) / ((1 - d) * H), k0 = Math.max(want, sw / s.pic.width * .94, (near - far) * .3 / ((1 - d) * H)), k = size[id] = size[id] ? size[id] + (k0 - size[id]) * .06 : k0;
        const half = sw / 2 / k, mid = s.pic.width / 2, want2 = Math.max(Math.min(half, mid), Math.min(Math.max(s.pic.width - half, mid), s.head ? s.head.x : mid)), cx = look[id] = look[id] ? look[id] + (want2 - look[id]) * .06 : want2;
        return { s, k, x: sw / 2 - cx * k, y: far - d * H * k };
      });
      // 1. People, cut out of their own rooms.
      const cut = line.map((p, i) => { const f = fit[i]; if (!f) return null; const { s, k } = f, W = s.pic.width * k, H = s.pic.height * k, el = cuts[i] ??= document.createElement('canvas');
        el.width = Math.ceil(sw); el.height = Math.ceil(sh); const b = el.getContext('2d')!; b.imageSmoothingQuality = 'high'; b.drawImage(s.mask, f.x, f.y, W, H); b.globalCompositeOperation = 'source-in'; b.drawImage(s.pic, f.x, f.y, W, H); shade(b, s, k, f.x, f.y, 'source-atop'); put(c, el, p, i * sw, top, sw); return el; });
      // 2. The shared table in front of them.
      c.drawImage(plank, 0, Math.round(top + far));
      // 3. Their own desks set into it: paper, pencil, hands and all.
      line.forEach((p, i) => { const f = fit[i]; if (!f) return; const { s, k } = f, pad = Math.round(sw * .035), r = pad, up = Math.round(far - sh * .012), low = Math.round(Math.min(near - sh * .012, f.y + s.pic.height * k));
        body.width = Math.ceil(sw); body.height = Math.ceil(sh); const b = body.getContext('2d')!; b.imageSmoothingQuality = 'high'; b.beginPath(); b.roundRect(pad, up, sw - pad * 2, low - up, r); b.save(); b.shadowColor = 'rgba(20,10,4,.5)'; b.shadowBlur = sw * .03; b.shadowOffsetY = sh * .008; b.fillStyle = '#3a2417'; b.fill(); b.restore(); b.save(); b.clip(); b.drawImage(s.pic, f.x, f.y, s.pic.width * k, s.pic.height * k); b.restore();
        // The person again, across the seam, so arms run straight onto the paper.
        b.save(); b.beginPath(); b.rect(pad, 0, Math.round(sw) - pad * 2, up + r); b.clip(); b.drawImage(cut[i]!, 0, 0); b.restore(); put(c, body, p, i * sw, top, sw); });
      // 4. Heads last, in front of everything, and free to reach past the seat.
      line.forEach((p, i) => { const f = fit[i]; if (!f) return; body.width = Math.ceil(sw * 2); body.height = Math.ceil(sh); wear(body.getContext('2d')!, f.s, p, f.k, f.x + sw / 2, f.y, t); put(c, body, p, (i - .5) * sw, top, sw * 2); });
    }
  });
  function put(c: CanvasRenderingContext2D, from: HTMLCanvasElement, p: Person, x: number, y: number, w: number) { c.save(); if (p.flip) { c.translate(x + w, y); c.scale(-1, 1); c.drawImage(from, 0, 0); } else c.drawImage(from, x, y); c.restore(); }
  /** Everybody in their own frame, with their own background, or a blur of it. */
  function own(c: CanvasRenderingContext2D, p: Person, x: number, y: number, w: number, h: number, t: number) {
    const s = shown(p); body.width = Math.ceil(w); body.height = Math.ceil(h); const b = body.getContext('2d')!; b.fillStyle = '#26262c'; b.fillRect(0, 0, w, h);
    if (s) { const k = Math.max(w / s.pic.width, h / s.pic.height), ox = (w - s.pic.width * k) / 2, oy = (h - s.pic.height * k) / 2, W = s.pic.width * k, H = s.pic.height * k; b.imageSmoothingQuality = 'high'; b.drawImage(s.pic, ox, oy, W, H);
      if (plan === 'blur') { const line = p.desk() * H + oy, q = document.createElement('canvas'); q.width = 20; q.height = 12; q.getContext('2d')!.drawImage(s.pic, 0, 0, 20, 12); layer.height = Math.ceil(h); const l = layer.getContext('2d')!; l.imageSmoothingQuality = 'high'; l.drawImage(q, ox, oy, W, H); l.globalCompositeOperation = 'destination-out'; l.drawImage(s.mask, ox, oy, W, H); const g = l.createLinearGradient(0, line - h * .05, 0, line); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); l.fillStyle = g; l.fillRect(0, 0, w, h); l.globalCompositeOperation = 'source-over'; b.drawImage(layer, 0, 0); }
      shade(b, s, k, ox, oy, 'source-over'); wear(b, s, p, k, ox, oy, t); }
    put(c, body, p, x, y, w);
  }
}
