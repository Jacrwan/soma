// Turns the website's icons (lucide-react, ISC license) into symbols the app can use like Apple's own: they take a font's
// size, weight and color. Run it after adding a name below:  node ios/design/icons/make.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const names = `arrow-down arrow-right arrow-up arrow-up-down ban bell book-open brain calendar calendar-check calendar-clock calendar-days calendar-minus calendar-plus
chart-column check chevron-down chevron-left chevron-right chevrons-up-down circle circle-alert circle-check circle-minus circle-question-mark circle-user-round
clock clock-alert copy crown door-open ellipsis external-link eye eye-off file-text flag flame gift graduation-cap history image layout-dashboard link-2 list list-filter list-todo
log-out mail map message-square mic mic-off minus palette pause pencil pin pin-off play plus redo-2 repeat share-2 shuffle sparkles square square-pen star star-off
timer trash-2 triangle-alert undo-2 user-minus user-plus user-round user-round-check users video video-off volume-2 volume-x wifi-off x`.split(/\s+/);
/** Filled in as well, and filled in with the mark on it cut out. */
const filled = ['star', 'pin'], cut = ['circle-check', 'circle-x', 'circle-arrow-up'];

const nodes = name => {
  const text = readFileSync(new URL(`../../../node_modules/lucide-react/dist/esm/icons/${name}.mjs`, import.meta.url), 'utf8');
  return new Function(`return ${text.match(/__iconNode = (\[[\s\S]*?\]);\n/)[1]}`)();
};

// ── Everything as lines and curves from absolute points ─────────────────────
function arc(x1, y1, rx, ry, turn, large, sweep, x2, y2) {
  if (!rx || !ry) return [['L', x2, y2]];
  const phi = turn * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x = c * dx + s * dy, y = -s * dx + c * dy, k = Math.sqrt(Math.max(1, x * x / (rx * rx) + y * y / (ry * ry)));
  rx = Math.abs(rx) * k; ry = Math.abs(ry) * k;
  const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x) / (rx * rx * y * y + ry * ry * x * x)));
  const cx = f * rx * y / ry, cy = -f * ry * x / rx, mx = c * cx - s * cy + (x1 + x2) / 2, my = s * cx + c * cy + (y1 + y2) / 2;
  const from = Math.atan2((y - cy) / ry, (x - cx) / rx); let by = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI; if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6)), step = by / n, h = 4 / 3 * Math.tan(step / 4);
  const at = (u, v) => [mx + c * rx * u - s * ry * v, my + s * rx * u + c * ry * v];
  return Array.from({ length: n }, (_, i) => { const a = from + i * step, b = a + step; return ['C', ...at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), ...at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)), ...at(Math.cos(b), Math.sin(b))]; });
}
const COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
function points(d) {
  const out = []; let x = 0, y = 0, sx = 0, sy = 0, last = null, quad = null;
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const up = letter.toUpperCase(), rel = letter !== up, n = COUNT[up], num = [];
    // An arc's two flags may be written without a space after them.
    let r = rest; while ((r = r.replace(/^[\s,]+/, ''))) { const flag = up === 'A' && [3, 4].includes(num.length % 7), m = r.match(flag ? /^[01]/ : /^-?(\d+\.?\d*|\.\d+)(e-?\d+)?/); num.push(+m[0]); r = r.slice(m[0].length); }
    for (let i = 0, first = true; first || i < num.length; i += n || 1, first = false) {
      const a = num.slice(i, i + n), px = k => a[k] + (rel ? x : 0), py = k => a[k] + (rel ? y : 0);
      if (up === 'Z') { out.push(['Z']); x = sx; y = sy; last = null; break; }
      if (up === 'M' && first) { x = sx = px(0); y = sy = py(1); out.push(['M', x, y]); last = null; }
      else if (up === 'M' || up === 'L') { x = px(0); y = py(1); out.push(['L', x, y]); last = null; }
      else if (up === 'H') { x = px(0); out.push(['L', x, y]); last = null; }
      else if (up === 'V') { y = py(0); out.push(['L', x, y]); last = null; }
      else if (up === 'C') { const c = [px(0), py(1), px(2), py(3), px(4), py(5)]; out.push(['C', ...c]); last = [c[2], c[3]]; x = c[4]; y = c[5]; }
      else if (up === 'S') { const c = [...(last ? [2 * x - last[0], 2 * y - last[1]] : [x, y]), px(0), py(1), px(2), py(3)]; out.push(['C', ...c]); last = [c[2], c[3]]; x = c[4]; y = c[5]; }
      else if (up === 'Q' || up === 'T') {
        const q = up === 'Q' ? [px(0), py(1)] : quad ? [2 * x - quad[0], 2 * y - quad[1]] : [x, y], e = up === 'Q' ? [px(2), py(3)] : [px(0), py(1)];
        out.push(['C', x + (q[0] - x) * 2 / 3, y + (q[1] - y) * 2 / 3, e[0] + (q[0] - e[0]) * 2 / 3, e[1] + (q[1] - e[1]) * 2 / 3, ...e]); [x, y] = e; last = null; quad = q; continue;
      }
      else if (up === 'A') { const e = [px(5), py(6)]; out.push(...arc(x, y, a[0], a[1], a[2], a[3], a[4], ...e)); [x, y] = e; last = null; }
      else throw new Error(`${letter} in ${d}`);
      quad = null;
    }
  }
  return out;
}
const oval = (cx, cy, rx, ry) => points(`M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`);
const shape = ([tag, p]) => {
  const n = k => +(p[k] ?? 0);
  if (tag === 'path') return points(p.d);
  if (tag === 'circle') return oval(n('cx'), n('cy'), n('r'), n('r'));
  if (tag === 'ellipse') return oval(n('cx'), n('cy'), n('rx'), n('ry'));
  if (tag === 'line') return points(`M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`);
  if (tag === 'polyline' || tag === 'polygon') return points(`M${p.points}${tag === 'polygon' ? 'Z' : ''}`);
  if (tag === 'rect') { const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(n), r = p.rx === undefined ? n('ry') : n('rx'); return points(r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`); }
  throw new Error(tag);
};
const icons = [...names.map(name => ({ name, mode: 'line', shapes: nodes(name).map(shape) })), ...filled.map(name => ({ name: `${name}-fill`, mode: 'fill', shapes: nodes(name).map(shape) })), ...cut.map(name => ({ name: `${name}-fill`, mode: 'cut', shapes: nodes(name).map(shape) }))];
const here = p => fileURLToPath(new URL(p, import.meta.url));
execFileSync('swift', [here('outline.swift'), here('../../Shared/Icons.xcassets')], { input: JSON.stringify(icons), stdio: ['pipe', 'inherit', 'inherit'] });
