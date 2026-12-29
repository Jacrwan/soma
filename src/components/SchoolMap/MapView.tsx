import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { GRID } from '../../data/usTiles';
import { SCHOOL_COLORS } from '../../lib/schoolColors';
import { CELLS, land, movesAt, rough, tileOf, type MapSeason, type Season } from '../../lib/schoolMap';
import { schoolName } from '../../lib/schoolTeam';
import styles from './SchoolMap.module.css';

const { width: W, height: H } = GRID;
/** Center and size in tiles; both have to fit. */
type Cam = { x: number; y: number; w: number; h: number };
export type View = 'follow' | 'bay' | 'california' | 'us' | 'moved';
const box = (a: [number, number], b: [number, number]): Cam => { const [x1, y1] = tileOf(...a), [x2, y2] = tileOf(...b); return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }; };
const US: Cam = { x: W / 2, y: H / 2, w: W * 1.04, h: H * 1.06 };
const REGIONS = { bay: box([-123.35, 38.55], [-121.2, 36.9]), california: box([-125.6, 42.2], [-113.2, 32.4]), us: US };
/** The places worth a button: the US, and those both campuses are in. */
export const viewsFor = (campuses: [number, number][]) => ([['follow', 'Follow'], ['bay', 'Bay Area'], ['california', 'California'], ['us', 'US']] as [View, string][])
  .filter(([id]) => id === 'follow' || campuses.every(c => { const [x, y] = tileOf(...c), r = REGIONS[id as keyof typeof REGIONS]; return Math.abs(x - r.x) < r.w / 2 && Math.abs(y - r.y) < r.h / 2; }));

/** Name, place, how big a tile has to be on screen for it to show, and whether the name goes on the left. */
const PLACES: [string, number, number, number, boolean?][] = [
  ['San Francisco', -122.45, 37.76, 9, true], ['San Jose', -121.88, 37.33, 9], ['Sacramento', -121.49, 38.58, 4], ['Los Angeles', -118.24, 34.05, 2], ['Seattle', -122.33, 47.6, 1.4],
  ['Denver', -104.99, 39.74, 1.4], ['Chicago', -87.63, 41.88, 1.4], ['Houston', -95.37, 29.76, 1.4], ['New York', -74, 40.71, 1.4], ['Atlanta', -84.39, 33.75, 1.4],
];
/** Room the score card takes on a wide map. */
const leftOf = (el: HTMLElement) => el.clientWidth > 780 ? 312 : 0;

/** Any CSS color as RGB, by painting it. */
function rgb(css: string): number[] {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
  return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
}
const pack = ([r, g, b]: number[]) => 255 << 24 | b << 16 | g << 8 | r;
const mix = (a: number[], b: number[], k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

/** What stays the same from frame to frame: colors, state lines, and the picture the tiles are painted on. */
function paints(schools: MapSeason['schools'], dark: boolean) {
  const map = land(), tiles = document.createElement('canvas'); tiles.width = W; tiles.height = H;
  const ctx = tiles.getContext('2d')!, img = ctx.createImageData(W, H);
  const ground = rgb(dark ? 'oklch(36% .008 250)' : 'oklch(89% .008 250)'), paper = rgb(dark ? 'oklch(24% .012 250)' : 'oklch(96.5% .008 235)'), hot = rgb('oklch(97% .06 95)');
  const team = schools.map(x => rgb(SCHOOL_COLORS[x].fill[dark ? 1 : 0]));
  const lines = new Path2D();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = map[i]; if (!a) continue;
    const r = map[i + 1], d = map[i + W];
    if (x < W - 1 && r && r !== a) { lines.moveTo(x + 1, y); lines.lineTo(x + 1, y + 1); }
    if (y < H - 1 && d && d !== a) { lines.moveTo(x, y + 1); lines.lineTo(x + 1, y + 1); }
  }
  return {
    map, tiles, ctx, img, px: new Uint32Array(img.data.buffer), lines, paper: paper.join(),
    grain: Uint8Array.from({ length: CELLS }, (_, i) => Math.floor(rough(i) * 4)),
    // Each school in four grains, and thirteen steps from just taken to settled, so new tiles glow.
    shades: team.map(c => Array.from({ length: 4 }, (_, k) => Array.from({ length: 13 }, (_, a) => pack(mix(mix(c, [255, 255, 255], k * .035), hot, a / 12 * .8))))),
    edge: team.map(c => pack(mix(c, hot, .42))),
    open: [0, 1, 2, 3].map(k => pack(mix(ground, paper, k * .1))),
  };
}

/** Light or dark, as it is on the page now. */
function useDark() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    const look = () => setDark(document.documentElement.dataset.theme === 'dark'), seen = new MutationObserver(look);
    look(); seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => seen.disconnect();
  }, []);
  return dark;
}

/** The map itself. `week` runs from 0 (campuses only) to the number of weeks so far. */
export default function MapView({ season, sim, week, view, label, onMoved }: {
  season: MapSeason; sim: Season; week: number; view: View; label: string; onMoved: () => void;
}) {
  const dark = useDark(), canvas = useRef<HTMLCanvasElement>(null), redraw = useRef(() => {}), zoomBy = useRef((_: number) => {});
  const st = useRef({ sim: null as Season | null, own: new Uint8Array(CELLS), when: new Int32Array(CELLS), n: 0, cam: null as Cam | null, free: null as Cam | null });
  const { schools, campuses } = season, key = schools.join();
  const paint = useMemo(() => paints(key.split(',') as MapSeason['schools'], dark), [key, dark]);

  // How far the land reaches at the start and after each week, for the camera that follows.
  const reach = useMemo(() => {
    const home = campuses.map(c => tileOf(...c)), close = viewsFor(campuses).some(([id]) => id === 'bay') ? REGIONS.bay : null;
    let x1 = Math.min(...home.map(p => p[0])), x2 = Math.max(...home.map(p => p[0])), y1 = Math.min(...home.map(p => p[1])), y2 = Math.max(...home.map(p => p[1])), i = 0;
    const around = (): Cam => { const pad = Math.max(9, (x2 - x1) * .12); return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: Math.min(US.w, x2 - x1 + pad * 2), h: Math.min(US.h, y2 - y1 + pad * 2) }; };
    const first = close ?? around();
    return [first, ...sim.fought.map(end => {
      for (; i < end; i++) { const x = sim.cell[i] % W, y = Math.floor(sim.cell[i] / W); x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }
      const c = around(); return c.w < first.w && c.h < first.h ? first : c;
    })];
  }, [sim, campuses]);

  useEffect(() => {
    const el = canvas.current!, g = el.getContext('2d')!, s = st.current;
    if (view !== 'moved') s.free = null;
    if (s.sim !== sim) { s.sim = sim; s.own.fill(0); s.when.fill(0); s.n = 0; }
    const camera = (): Cam => {
      if (s.free) return s.free;
      if (view !== 'follow' && view !== 'moved') return REGIONS[view];
      const w = Math.min(Math.max(0, reach.length - 2), Math.floor(week)), a = reach[w], b = reach[w + 1] ?? a, f = Math.min(1, week - w), k = f * f * (3 - 2 * f);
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
      const w = Math.min(sim.fought.length - 1, Math.floor(week)), moving = week % 1 > 0, fresh = Math.max(14, (sim.fought[w] - (w ? sim.fought[w - 1] : sim.start)) * .09);
      const { own, when } = s, { map, px, grain, shades, edge, open } = paint;
      for (let i = 0; i < CELLS; i++) {
        if (!map[i]) { px[i] = 0; continue; }
        const o = own[i], k = grain[i];
        if (!o) { px[i] = open[k]; continue; }
        const l = own[i - 1], r = own[i + 1], u = own[i - W], d = own[i + W];
        const line = (l && l !== o) || (r && r !== o) || (u && u !== o) || (d && d !== o);
        const age = moving ? 1 - (n - when[i]) / fresh : 0;
        px[i] = line ? edge[o - 1] : shades[o - 1][k][age > 0 ? Math.round(age * 12) : 0];
      }
      paint.ctx.putImageData(paint.img, 0, 0);
      const cam = s.cam = camera(), left = leftOf(el), z = Math.min((cw - left) / cam.w, ch / cam.h), ox = (cw + left) / 2 - cam.x * z, oy = ch / 2 - cam.y * z;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = `rgb(${paint.paper})`; g.fillRect(0, 0, cw, ch);
      g.imageSmoothingEnabled = z < 1; g.drawImage(paint.tiles, ox, oy, W * z, H * z);
      // Gaps between tiles once they're big enough to see.
      if (z > 4) {
        g.strokeStyle = `rgba(${paint.paper},${Math.min(.8, (z - 4) / 6)})`; g.lineWidth = Math.min(2, z * .09); g.beginPath();
        for (let x = Math.max(0, Math.floor(-ox / z)); x <= Math.min(W, (cw - ox) / z); x++) { g.moveTo(ox + x * z, 0); g.lineTo(ox + x * z, ch); }
        for (let y = Math.max(0, Math.floor(-oy / z)); y <= Math.min(H, (ch - oy) / z); y++) { g.moveTo(0, oy + y * z); g.lineTo(cw, oy + y * z); }
        g.stroke();
      }
      g.save(); g.translate(ox, oy); g.scale(z, z); g.strokeStyle = dark ? 'rgba(255,255,255,.34)' : 'rgba(255,255,255,.75)'; g.lineWidth = Math.min(1, 1.1 / z); g.stroke(paint.lines); g.restore();
      const words = dark ? '#f1f1f4' : '#20222a', halo = dark ? 'rgba(20,22,28,.85)' : 'rgba(255,255,255,.9)';
      const pin = (name: string, lon: number, lat: number, big: boolean, left = false) => {
        const [tx, ty] = tileOf(lon, lat), x = ox + tx * z, y = oy + ty * z;
        g.beginPath(); g.arc(x, y, big ? 5 : 2.5, 0, 7); g.fillStyle = words; g.fill(); g.lineWidth = 2; g.strokeStyle = halo; g.stroke();
        g.font = `${big ? '600 14' : '500 12'}px "DM Sans", sans-serif`; g.textBaseline = 'middle';
        const m = g.measureText(name).width, at = left || x + m + 14 > cw ? x - m - 10 : x + 10;
        g.lineWidth = 3.5; g.lineJoin = 'round'; g.strokeText(name, at, y); g.fillText(name, at, y);
      };
      for (const [name, lon, lat, min, onLeft] of PLACES) if (z >= min && z < min * 9) pin(name, lon, lat, false, onLeft);
      if (z > 2.2) campuses.forEach((c, i) => pin(schoolName(schools[i]), ...c, true));
    };
    redraw.current = draw; draw();
    const size = new ResizeObserver(draw); size.observe(el);
    return () => size.disconnect();
  }, [sim, week, view, dark, reach, paint, schools, campuses]);
  // The labels are drawn, so they wait for the font.
  useEffect(() => { let live = true; void document.fonts?.ready.then(() => { if (live) redraw.current(); }); return () => { live = false; }; }, []);

  // Drag, pinch, arrow keys. A plain scroll moves the page; Ctrl or Cmd with it zooms, as does a trackpad pinch.
  useEffect(() => {
    const el = canvas.current!, s = st.current, at = new Map<number, [number, number]>();
    const scale = (c: Cam) => Math.min((el.clientWidth - leftOf(el)) / c.w, el.clientHeight / c.h);
    const go = (c: Cam) => { s.free = { ...c, x: Math.max(0, Math.min(W, c.x)), y: Math.max(0, Math.min(H, c.y)) }; redraw.current(); onMoved(); };
    const pan = (dx: number, dy: number) => { const c = s.free ?? s.cam; if (c) { const z = scale(c); go({ ...c, x: c.x - dx / z, y: c.y - dy / z }); } };
    const zoom = (k: number, px: number, py: number) => {
      const c = s.free ?? s.cam; if (!c) return;
      const left = leftOf(el), z = scale(c), wide = (el.clientWidth - left) / z, next = Math.max(16, Math.min(W * 1.3, wide * k)), q = next / wide;
      const dx = (px - (el.clientWidth + left) / 2) / z, dy = (py - el.clientHeight / 2) / z;
      go({ x: c.x + dx * (1 - q), y: c.y + dy * (1 - q), w: next, h: el.clientHeight / z * q });
    };
    zoomBy.current = k => zoom(k, (el.clientWidth + leftOf(el)) / 2, el.clientHeight / 2);
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(e.deltaY * (e.deltaMode ? .05 : .004)), e.offsetX, e.offsetY); };
    const down = (e: PointerEvent) => { at.set(e.pointerId, [e.offsetX, e.offsetY]); el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const was = at.get(e.pointerId); if (!was) return;
      const other = [...at].find(([id]) => id !== e.pointerId)?.[1];
      at.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (other) zoom(Math.hypot(was[0] - other[0], was[1] - other[1]) / Math.max(1, Math.hypot(e.offsetX - other[0], e.offsetY - other[1])), other[0], other[1]);
      else if (e.offsetX !== was[0] || e.offsetY !== was[1]) pan(e.offsetX - was[0], e.offsetY - was[1]);
    };
    const up = (e: PointerEvent) => { at.delete(e.pointerId); };
    const keydown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = ({ ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] } as Record<string, [number, number]>)[e.key];
      if (step) pan(...step); else if (e.key === '+' || e.key === '=') zoomBy.current(.7); else if (e.key === '-') zoomBy.current(1.43); else return;
      e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('keydown', keydown);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('keydown', keydown); };
  }, [onMoved]);

  return (
    <div className={styles.map}>
      <canvas ref={canvas} tabIndex={0} role="application" aria-label={label} aria-description="Arrow keys move the map. Plus and minus zoom." />
      <div className={styles.zoom}>
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy.current(.7)}><Plus size={16} aria-hidden="true" /></button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy.current(1.43)}><Minus size={16} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
