import { mount, type Snaps } from './snaps';
import { between, clamp, current, ease, type Key, type Step, type Target } from './timeline';

/**
 * Plays steps in a window: which of Soma's screens is up, how close it is, and
 * a cursor that moves, presses, types and drags. `render` draws one moment;
 * who calls it (scrolling, or a clock) decides when.
 */
export class Player {
  private layer = document.createElement('div');
  private cursor = document.createElement('div');
  private ring = document.createElement('i');
  private hosts = new Map<string, HTMLElement>();
  private hovered: Element[] = [];
  private shown = '';
  constructor(private view: HTMLElement, private snaps: Snaps, private steps: Step[], private phone: boolean) {
    this.layer.className = 'ln-layer';
    this.cursor.className = `ln-cursor${phone ? ' ln-touch' : ''}`;
    this.cursor.innerHTML = phone ? '<b></b>' : '<svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true"><path d="M2 2v18.2l4.9-4.6 3.2 7.6 3.5-1.5-3.2-7.4H17z" fill="#17181c" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    this.cursor.prepend(this.ring);
    view.replaceChildren(this.layer, this.cursor);
  }
  private step(i: number): Step { const s = this.steps[i]; return this.phone && s.phone ? { ...s, ...s.phone } : s; }
  private host(scene: string): HTMLElement {
    let h = this.hosts.get(scene);
    if (!h) { h = document.createElement('div'); this.layer.append(h); mount(h, this.snaps, scene); this.hosts.set(scene, h); }
    return h;
  }
  /** Draws every screen ahead, a little at a time, so none is drawn mid-scroll. */
  prepare() {
    const names = [...new Set(this.steps.flatMap((_, i) => this.step(i).scenes.map(s => s[1])))];
    const next = () => { const n = names.shift(); if (!n) return; this.host(n).style.opacity = n === this.shown ? '1' : '0'; window.setTimeout(next, 40); };
    next();
  }
  private find(scene: string, sel: string): HTMLElement | null { return this.host(scene).shadowRoot!.querySelector<HTMLElement>(sel); }
  /** Where a target's middle is, in the screen's own pixels. */
  private spots = new Map<string, { x: number; y: number; top: number }>();
  private spot(scene: string, target: Target): { x: number; y: number } {
    if (typeof target !== 'string') return { x: target.x * this.snaps.size.width, y: target.y * this.snaps.size.height };
    const host = this.host(scene), top = this.find(scene, 'main')?.scrollTop ?? 0, key = `${scene} ${target}`, known = this.spots.get(key);
    // Places only change when the screen inside scrolls, and then by that much.
    if (known) return { x: known.x, y: known.y + known.top - top };
    const el = this.find(scene, target);
    if (!el) return { x: this.snaps.size.width * 0.5, y: this.snaps.size.height * 0.6 };
    const a = host.getBoundingClientRect(), b = el.getBoundingClientRect(), k = a.width / this.snaps.size.width || 1;
    const at = { x: (b.left - a.left + Math.min(b.width / 2, 260 * k)) / k, y: (b.top - a.top + b.height / 2) / k };
    if (b.width) this.spots.set(key, { ...at, top });
    return at;
  }
  private moving<T extends Target>(scene: string, keys: Key<T>[], t: number) {
    const { a, b, k } = between(keys, t), from = this.spot(scene, a), to = this.spot(scene, b), e = ease(k);
    // A hand moves on a slight arc.
    const bend = Math.sin(e * Math.PI) * Math.min(26, Math.hypot(to.x - from.x, to.y - from.y) * 0.08);
    return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - bend };
  }
  render(index: number, t: number) {
    const s = this.step(index), { width: W, height: H } = this.snaps.size;
    const scene = current(s.scenes, t), host = this.host(scene);
    if (this.shown !== scene) { for (const [n, h] of this.hosts) h.style.opacity = n === scene ? '1' : '0'; this.shown = scene; }

    if (s.scroll) {
      const main = this.find(scene, 'main');
      if (main) {
        const at = (v: string | 0) => { if (!v) return 0; const el = this.find(scene, v); if (!el) return 0; const k = host.getBoundingClientRect().width / W || 1; return clamp((el.getBoundingClientRect().top - main.getBoundingClientRect().top) / k + main.scrollTop - H * 0.35, 0, main.scrollHeight - main.clientHeight); };
        const { a, b, k } = between(s.scroll, t); const from = at(a), to = at(b);
        const top = Math.round(from + (to - from) * ease(k));
        if (Math.abs(main.scrollTop - top) > 0.5) main.scrollTop = top;
      }
    }

    const c = this.moving(scene, s.cursor, t);
    const vw = this.view.clientWidth, vh = this.view.clientHeight;
    const base = this.phone ? vw / W : Math.max(vw / W, vh / H);
    let zoom = 1, cx = W / 2, cy = H / 2;
    if (s.look && !this.phone) {
      const { a, b, k } = between(s.look, t), e = ease(k);
      const p = a.at ? this.spot(scene, a.at) : { x: W / 2, y: H / 2 }, q = b.at ? this.spot(scene, b.at) : { x: W / 2, y: H / 2 };
      if (a.x !== undefined) p.x = a.x * W;
      if (b.x !== undefined) q.x = b.x * W;
      zoom = a.zoom + (b.zoom - a.zoom) * e; cx = p.x + (q.x - p.x) * e; cy = p.y + (q.y - p.y) * e;
    }
    if (this.phone) cy = c.y;   // the window is shorter than the screen: it follows the finger
    const scale = base * zoom;
    const tx = clamp(vw / 2 - cx * scale, Math.min(0, vw - W * scale), 0), ty = clamp(vh / 2 - cy * scale, Math.min(0, vh - H * scale), 0);
    this.layer.style.transform = `translate3d(${tx}px,${ty}px,0) scale(${scale})`;

    let press = 0;
    for (const at of s.press ?? []) { const d = (t - at) / 0.05; if (d > -0.5 && d < 1) press = Math.max(press, d < 0 ? (d + 0.5) * 2 : 1 - d); }
    const held = s.carry && t > s.carry.from && t < s.carry.to;
    if (held) press = 1;
    this.cursor.style.transform = `translate3d(${tx + c.x * scale}px,${ty + c.y * scale}px,0) scale(${1 - press * 0.14})`;
    this.ring.style.opacity = String(press * 0.55);
    this.ring.style.transform = `scale(${0.4 + (1 - press) * 0.9})`;

    const over = (s.over ?? []).find(o => t >= o.from && t < o.to);
    const chain: Element[] = [];
    for (let el: Element | null = over ? this.find(scene, over.on) : null; el; el = el.parentElement) chain.push(el);
    if (chain[0] !== this.hovered[0]) { this.hovered.forEach(e => e.classList.remove('is-hover')); chain.forEach(e => e.classList.add('is-hover')); this.hovered = chain; }

    if (s.type && t < s.type.to + 0.07) {
      const f = this.find(scene, s.type.into) as HTMLTextAreaElement | null;
      if (f) { const n = Math.round(clamp((t - s.type.from) / (s.type.to - s.type.from)) * s.type.text.length); const v = s.type.text.slice(0, n); if (f.value !== v) f.value = v; }
    }
    if (s.carry) {
      const el = this.find(scene, s.carry.what);
      if (el) {
        if (held) {
          const from = this.spot(scene, s.carry.what);
          el.style.transform = `translate(${c.x - from.x}px,${c.y - from.y}px) rotate(-1.5deg)`;
          el.style.position = 'relative'; el.style.zIndex = '5'; el.style.boxShadow = '0 14px 30px oklch(20% .02 265 / .22)';
        } else if (el.style.transform) { el.style.transform = el.style.boxShadow = el.style.zIndex = ''; }
      }
    }
  }
  destroy() { this.view.replaceChildren(); this.hosts.clear(); }
}
