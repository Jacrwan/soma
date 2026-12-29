import { useEffect, useMemo, useRef } from 'react';
import { SEASON } from '../fixtures';
import { SCHOOLS } from '../schools';
import { useLab } from '../lab';
import { CELLS, PROPOSED, land, movesAt, rough, simulate, tileOf, type Season } from './engine';
import { GRID } from './usTiles';
import styles from './Map.module.css';

const { width: W, height: H } = GRID;
export const TEAMS = [SCHOOLS.berkeley, SCHOOLS.stanford];
export type View = 'follow' | 'bay' | 'california' | 'us';
/** Center and width in tiles, and the height that must fit. */
const box = (a: [number, number], b: [number, number]): Cam => { const [x1, y1] = tileOf(...a), [x2, y2] = tileOf(...b); return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }; };
type Cam = { x: number; y: number; w: number; h: number };
const VIEWS: Record<Exclude<View, 'follow'>, Cam> = {
  bay: box([-123.35, 38.55], [-121.2, 36.9]), california: box([-125.6, 42.2], [-113.2, 32.4]), us: { x: W / 2, y: H / 2, w: W * 1.04, h: H * 1.06 },
};
const PLACES: [string, number, number, number][] = [
  ['San Francisco', -122.45, 37.76, 9], ['San Jose', -121.88, 37.33, 9], ['Sacramento', -121.49, 38.58, 4], ['Los Angeles', -118.24, 34.05, 2], ['Seattle', -122.33, 47.6, 1.4],
  ['Denver', -104.99, 39.74, 1.4], ['Chicago', -87.63, 41.88, 1.4], ['Houston', -95.37, 29.76, 1.4], ['New York', -74, 40.71, 1.4], ['Atlanta', -84.39, 33.75, 1.4],
];

const grain = Uint8Array.from({ length: CELLS }, (_, i) => Math.floor(rough(i) * 4));
/** Room the score card takes on a wide map. */
const leftOf = (el: HTMLCanvasElement, still: boolean) => !still && el.clientWidth > 780 ? 312 : 0;

let usual: Season | null = null;
export const usualSeason = () => usual ??= simulate(TEAMS.map(t => SEASON[t.id]), TEAMS.map(t => t.campus), PROPOSED);

/** Any CSS color as RGB, by painting it. */
function rgb(css: string): [number, number, number] {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]];
}

export default function MapView({ sim = usualSeason(), week = 0, view = 'follow', still = false, onMove }: {
  sim?: Season; week?: number; view?: View; still?: boolean; onMove?: () => void;
}) {
  const { mode } = useLab();
  const canvas = useRef<HTMLCanvasElement>(null);
  const st = useRef({ own: new Uint8Array(CELLS), when: new Int32Array(CELLS), n: 0, cam: null as Cam | null, free: null as Cam | null });
  const redraw = useRef<() => void>(() => {});

  // How far each week reaches, for the camera that follows.
  const reach = useMemo(() => {
    let x1 = W, x2 = 0, y1 = H, y2 = 0, i = 0; const [a, b] = TEAMS.map(t => tileOf(...t.campus));
    return sim.fought.map(end => {
      for (; i < end; i++) { const x = sim.cell[i] % W, y = Math.floor(sim.cell[i] / W); x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }
      const pad = Math.max(9, (x2 - x1) * .12);
      return { x: Math.min(W / 2, Math.max((x1 + x2) / 2, (a[0] + b[0]) / 2)), y: (y1 + y2) / 2, w: Math.min(W * 1.04, x2 - x1 + pad * 2), h: Math.min(H * 1.06, y2 - y1 + pad * 2) };
    });
  }, [sim]);

  useEffect(() => { const s = st.current; s.own.fill(0); s.when.fill(0); s.n = 0; }, [sim]);
  useEffect(() => { st.current.free = null; }, [view]);

  useEffect(() => {
    const el = canvas.current!, g = el.getContext('2d')!, s = st.current, map = land(), dark = mode === 'dark';
    const tiles = document.createElement('canvas'); tiles.width = W; tiles.height = H;
    const tg = tiles.getContext('2d')!, img = tg.createImageData(W, H), px = new Uint32Array(img.data.buffer);
    const pack = ([r, gr, b]: number[]) => 255 << 24 | b << 16 | gr << 8 | r;
    const mix = (a: number[], b: number[], k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
    const ground = rgb(dark ? 'oklch(36% .008 250)' : 'oklch(89% .008 250)'), paper = rgb(dark ? 'oklch(24% .012 250)' : 'oklch(96.5% .008 235)');
    const hot = rgb('oklch(97% .06 95)');
    // Eight shades a team, light to settled, so fresh tiles glow and single tiles show.
    const team = TEAMS.map(t => rgb(dark ? t.fill.replace(/\d+%/, m => `${parseInt(m) + 13}%`) : t.fill));
    const shades = team.map(c => Array.from({ length: 4 }, (_, k) => Array.from({ length: 13 }, (_, a) => pack(mix(mix(c, [255, 255, 255], k * .035), hot, a / 12 * .8)))));
    const edge = team.map(c => pack(mix(c, hot, .42))), open = [0, 1, 2, 3].map(k => pack(mix(ground, paper, k * .1)));
    const lines = new Path2D();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, a = map[i]; if (!a) continue; const r = map[i + 1], d = map[i + W]; if (x < W - 1 && r && r !== a) { lines.moveTo(x + 1, y); lines.lineTo(x + 1, y + 1); } if (y < H - 1 && d && d !== a) { lines.moveTo(x, y + 1); lines.lineTo(x + 1, y + 1); } }

    const camera = (): Cam => {
      if (s.free) return s.free;
      if (view !== 'follow') return VIEWS[view];
      const w = Math.min(reach.length - 1, Math.floor(week)), a = w ? reach[w - 1] : VIEWS.bay, b = reach[w], f = Math.min(1, week - w), k = f * f * (3 - 2 * f);
      // Widths grow by multiplying, so zooming out feels even.
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w * (b.w / a.w) ** k, h: a.h * (b.h / a.h) ** k };
    };
    const draw = () => {
      const cw = el.clientWidth, ch = el.clientHeight; if (!cw || !ch) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (el.width !== Math.round(cw * dpr) || el.height !== Math.round(ch * dpr)) { el.width = Math.round(cw * dpr); el.height = Math.round(ch * dpr); }
      const n = movesAt(sim, week);
      if (n < s.n) { s.own.fill(0); s.when.fill(0); s.n = 0; }
      for (; s.n < n; s.n++) { const c = sim.cell[s.n]; s.own[c] = sim.owner[s.n]; s.when[c] = s.n; }
      const w = Math.min(sim.fought.length - 1, Math.floor(week)), fresh = Math.max(14, (sim.fought[w] - (w ? sim.fought[w - 1] : 0)) * .09), moving = !still && week % 1 > 0;
      const { own, when } = s;
      for (let i = 0; i < CELLS; i++) {
        if (!map[i]) { px[i] = 0; continue; }
        const o = own[i], k = grain[i];
        if (!o) { px[i] = open[k]; continue; }
        const l = own[i - 1], r = own[i + 1], u = own[i - W], d = own[i + W];
        const line = (l && l !== o) || (r && r !== o) || (u && u !== o) || (d && d !== o);
        const age = moving ? 1 - (n - when[i]) / fresh : 0;
        px[i] = line ? edge[o - 1] : shades[o - 1][k][age > 0 ? Math.round(age * 12) : 0];
      }
      tg.putImageData(img, 0, 0);
      const cam = s.cam = camera(), left = leftOf(el, still), z = Math.min((cw - left) / cam.w, ch / cam.h), ox = (cw + left) / 2 - cam.x * z, oy = ch / 2 - cam.y * z;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = `rgb(${paper})`; g.fillRect(0, 0, cw, ch);
      g.imageSmoothingEnabled = z < 1; g.drawImage(tiles, ox, oy, W * z, H * z);
      // Gaps between tiles once they're big enough to see.
      if (z > 4) {
        g.strokeStyle = `rgba(${paper},${Math.min(.8, (z - 4) / 6)})`; g.lineWidth = Math.min(2, z * .09); g.beginPath();
        for (let x = Math.max(0, Math.floor(-ox / z)); x <= Math.min(W, (cw - ox) / z); x++) { g.moveTo(ox + x * z, 0); g.lineTo(ox + x * z, ch); }
        for (let y = Math.max(0, Math.floor(-oy / z)); y <= Math.min(H, (ch - oy) / z); y++) { g.moveTo(0, oy + y * z); g.lineTo(cw, oy + y * z); }
        g.stroke();
      }
      g.save(); g.translate(ox, oy); g.scale(z, z); g.strokeStyle = dark ? 'rgba(255,255,255,.34)' : 'rgba(255,255,255,.75)'; g.lineWidth = Math.min(1, 1.1 / z); g.stroke(lines); g.restore();
      const tag = (text: string, x: number, y: number, bold: boolean) => {
        g.font = `${bold ? 600 : 500} ${bold ? 14 : 12}px "DM Sans", sans-serif`; g.textBaseline = 'middle';
        const m = g.measureText(text).width, right = x + m + 14 > cw, tx = right ? x - m - 10 : x + 10;
        g.lineWidth = 3.5; g.lineJoin = 'round'; g.strokeStyle = dark ? 'rgba(20,22,28,.85)' : 'rgba(255,255,255,.9)'; g.strokeText(text, tx, y);
        g.fillStyle = dark ? '#f1f1f4' : '#20222a'; g.fillText(text, tx, y);
      };
      const spot = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = dark ? '#f1f1f4' : '#20222a'; g.fill(); g.lineWidth = 2; g.strokeStyle = dark ? '#20222a' : '#fff'; g.stroke(); };
      for (const [name, lon, lat, min] of PLACES) if (z >= min && z < min * 9) { const [x, y] = tileOf(lon, lat); spot(ox + x * z, oy + y * z, 2.5); tag(name, ox + x * z, oy + y * z, false); }
      if (z > 2.2) TEAMS.forEach(t => { const [x, y] = tileOf(...t.campus); spot(ox + x * z, oy + y * z, 5); tag(t.name, ox + x * z, oy + y * z, true); });
    };
    redraw.current = draw; draw();
    const ro = new ResizeObserver(draw); ro.observe(el);
    void document.fonts?.ready.then(draw);
    return () => ro.disconnect();
  }, [sim, week, view, mode, reach, still]);

  // Drag, pinch, scroll.
  useEffect(() => {
    if (still) return;
    const el = canvas.current!, s = st.current, at = new Map<number, [number, number]>();
    const scale = (c: Cam) => Math.min((el.clientWidth - leftOf(el, still)) / c.w, el.clientHeight / c.h);
    const go = (c: Cam) => { s.free = { ...c, x: Math.max(0, Math.min(W, c.x)), y: Math.max(0, Math.min(H, c.y)) }; redraw.current(); onMove?.(); };
    const zoom = (k: number, px: number, py: number) => {
      const c = s.free ?? s.cam; if (!c) return;
      const left = leftOf(el, still), z = scale(c), wide = (el.clientWidth - left) / z, next = Math.max(16, Math.min(W * 1.3, wide * k)), q = next / wide;
      const dx = (px - (el.clientWidth + left) / 2) / z, dy = (py - el.clientHeight / 2) / z;
      go({ x: c.x + dx * (1 - q), y: c.y + dy * (1 - q), w: next, h: el.clientHeight / z * q });
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(e.deltaY * .0016), e.offsetX, e.offsetY); };
    const down = (e: PointerEvent) => { at.set(e.pointerId, [e.offsetX, e.offsetY]); el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const was = at.get(e.pointerId), c = s.free ?? s.cam; if (!was || !c) return;
      const other = [...at].find(([id]) => id !== e.pointerId)?.[1];
      at.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (other) zoom(Math.hypot(was[0] - other[0], was[1] - other[1]) / Math.max(1, Math.hypot(e.offsetX - other[0], e.offsetY - other[1])), other[0], other[1]);
      else { const z = scale(c); go({ ...c, x: c.x - (e.offsetX - was[0]) / z, y: c.y - (e.offsetY - was[1]) / z }); }
    };
    const up = (e: PointerEvent) => { at.delete(e.pointerId); };
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
  }, [still, onMove]);

  return <canvas ref={canvas} className={styles.canvas} data-still={still || undefined} role="img" aria-label={`Map of the United States: land held by ${TEAMS.map(t => t.name).join(' and ')}`} />;
}
