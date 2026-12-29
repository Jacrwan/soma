import { useEffect, useRef } from 'react';
import { CAST, COLORS, KINDS, type Self } from './character';
import { useLab } from './lab';
import a from './Avatar.module.css';

/** three.js and the creatures load on their own, after the page is up. */
export const view = () => import('./three/view');

/** Where 3D can't run: the character's color and first letter. */
function flat(canvas: HTMLCanvasElement, { kind, color }: Self) {
  const c = canvas.getContext('2d')!, [, l, ch, h] = COLORS[color]; canvas.width = canvas.height = 200; canvas.dataset.flat = 'true';
  c.fillStyle = `oklch(${l}% ${ch} ${h})`; c.beginPath(); c.arc(100, 100, 92, 0, 7); c.fill(); c.fillStyle = l < 55 ? '#fff' : '#1b1b22'; c.font = '600 92px "DM Sans", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(KINDS[kind][0], 100, 106);
}

/** A 3D character. `live` moves; the rest are photos taken once. `who` 0 is you. */
export default function Avatar({ who = 0, self, live = false, away = false, title }: { who?: number; self?: Self; live?: boolean; away?: boolean; title?: string }) {
  const lab = useLab(), ref = useRef<HTMLCanvasElement>(null), is = self ?? (who === 0 ? lab.self : CAST[who]), school = lab.home.fill, key = JSON.stringify(is);
  useEffect(() => {
    let over = false, stop = () => {}; const canvas = ref.current!, self = JSON.parse(key) as Self;
    void view().then(async v => {
      if (over) return;
      if (!v.able()) { flat(canvas, self); return; }
      if (live) { stop = v.live(canvas, { self, who: away ? 'asleep' : who === 0 ? 'me' : who }, school); return; }
      const px = Math.max(64, Math.min(400, canvas.clientWidth * 2)), shot = await v.photo(self, school, away, px, canvas.clientWidth < 60);
      if (over || !shot) return; canvas.width = canvas.height = px; canvas.getContext('2d')!.drawImage(shot, 0, 0);
    });
    return () => { over = true; stop(); };
  }, [key, live, away, who, school]);
  return <canvas ref={ref} className={a.avatar} data-kind={is.kind} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>{KINDS[is.kind]}</canvas>;
}

/** The place behind one character, a little out of focus. */
export function Scene({ of }: { of: Self['scene'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let over = false; void view().then(v => { if (!over && ref.current) v.wall(ref.current, of); }); return () => { over = true; }; }, [of]);
  return <canvas ref={ref} className={a.scene} data-of={of} aria-hidden="true" />;
}
