import { useEffect, type RefObject } from 'react';

/** What a face is doing. This is all a room would send: numbers, never a picture. */
export type Face = { turn: number; nod: number; roll: number; left: number; right: number; mouth: number; smile: number; brow: number };
const REST: Face = { turn: 0, nod: .1, roll: 0, left: 1, right: 1, mouth: 0, smile: 0, brow: 0 };
const lim = (n: number) => Math.max(-1, Math.min(1, n));

/** You. The mockup has no camera: the pointer turns your head, the buttons pull faces, and left alone you study. */
export const me = { on: true, face: { ...REST }, held: -1e9, turn: 0, nod: 0, act: '' as Act | '', until: 0 };
export type Act = 'talk' | 'smile' | 'wink' | 'gasp' | 'yawn';
export const act = (a: Act) => { me.act = a; me.until = performance.now() + (a === 'talk' ? 2600 : a === 'yawn' ? 2200 : 1400); };

/** Someone reading: eyes down, along a line and back, now and then a look up. */
function study(t: number, seed: number): Face {
  const s = t / 1000 + seed * 7.3, line = (s * .55) % 1, up = Math.sin(s * .37 + seed) > .82, b = (s + seed) % (3.4 + seed % 3 * .7) < .13 ? .06 : 1;
  const y = (s + 5) % 41 - 39, yawn = y > 0 ? Math.sin(y / 2 * Math.PI) : 0;
  return { turn: up ? Math.sin(s * .37) * .5 : -.22 + line * .44, nod: up ? -.15 : .5 + Math.sin(s * .8) * .06, roll: Math.sin(s * .5) * .25, left: Math.min(b, 1 - yawn * .8), right: Math.min(b, 1 - yawn * .8), mouth: yawn, smile: up ? .5 : 0, brow: yawn * .6 };
}
function mine(t: number, still: boolean): Face {
  if (!me.on) return REST;
  const free = t - me.held > 3500;
  const f = free ? (still ? { ...REST } : study(t, 0)) : { ...REST, turn: me.turn, nod: me.nod, roll: me.turn * .35, left: t % 3700 < 130 ? .06 : 1, right: t % 3700 < 130 ? .06 : 1 };
  if (t < me.until) {
    if (free) { f.nod = 0; f.mouth = 0; }
    if (me.act === 'talk') f.mouth = .25 + Math.abs(Math.sin(t / 95) * Math.sin(t / 210)) * .7;
    if (me.act === 'smile') Object.assign(f, { smile: 1, mouth: .55, brow: .5 });
    if (me.act === 'wink') Object.assign(f, { left: .06, right: 1, smile: 1, roll: -.6 });
    if (me.act === 'gasp') Object.assign(f, { mouth: 1, brow: 1, left: 1.12, right: 1.12, smile: -.5 });
    if (me.act === 'yawn') Object.assign(f, { mouth: 1, left: .15, right: .15, nod: -.35, brow: .6 });
  }
  return f;
}

type Puppet = { el: SVGSVGElement; seed: number | 'me'; now: Face; lag: number; v: number };
const puppets = new Set<Puppet>();
let frame = 0, last = 0;
const KEYS = Object.keys(REST) as (keyof Face)[];
/** One loop moves every character on the page by setting CSS variables, so React never re-renders for it. */
function tick(t: number) {
  const dt = Math.min(50, t - last || 16) / 16.7, still = matchMedia('(prefers-reduced-motion: reduce)').matches; last = t;
  me.face = mine(t, still);
  for (const p of puppets) {
    const want = p.seed === 'me' ? me.face : still ? REST : study(t, p.seed);
    for (const k of KEYS) p.now[k] += (want[k] - p.now[k]) * Math.min(1, (k === 'left' || k === 'right' || k === 'mouth' ? .5 : .16) * dt);
    // Ears and hats hang behind the head and swing past it.
    p.v = (p.v + (p.now.turn - p.lag) * .09 * dt) * .84 ** dt; p.lag += p.v * dt;
    paint(p.el, p.now, p.now.turn - p.lag);
  }
  frame = requestAnimationFrame(tick);
}
function paint(el: SVGSVGElement, f: Face, swing: number) {
  const set = (k: string, v: number) => el.style.setProperty(k, v.toFixed(3));
  set('--t', f.turn); set('--n', f.nod); set('--r', f.roll); set('--a', Math.abs(f.turn)); set('--l', f.left); set('--e', f.right); set('--m', Math.max(0, f.mouth)); set('--s', f.smile); set('--b', f.brow); set('--w', swing);
}
/** `live` is 'me', a number for someone else, or undefined for a picture that holds still. */
export function usePuppet(ref: RefObject<SVGSVGElement | null>, live: number | 'me' | undefined) {
  useEffect(() => {
    if (live === undefined || !ref.current) return;
    const p: Puppet = { el: ref.current, seed: live, now: { ...REST }, lag: 0, v: 0 };
    puppets.add(p); if (puppets.size === 1) { last = 0; frame = requestAnimationFrame(tick); }
    return () => { puppets.delete(p); if (!puppets.size) cancelAnimationFrame(frame); };
  }, [ref, live]);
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
