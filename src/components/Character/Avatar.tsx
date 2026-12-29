import { useEffect, useRef } from 'react';
import { COLORS, KINDS, type Self } from '../../lib/character';
import styles from './Character.module.css';

/** three.js and the creatures load on their own, after the page is up. */
export const view = () => import('./three/view');
/** Whether this browser can draw characters in 3D quickly enough. */
export const canDraw = () => view().then(v => v.able(), () => false);

/** Where 3D can't run: the character's color and first letter. */
function flat(canvas: HTMLCanvasElement, { kind, color }: Self) {
  const c = canvas.getContext('2d')!, [, l, ch, h] = COLORS[color];
  canvas.width = canvas.height = 200;
  c.fillStyle = `oklch(${l}% ${ch} ${h})`; c.beginPath(); c.arc(100, 100, 92, 0, 7); c.fill();
  c.fillStyle = l < 55 ? '#fff' : '#1b1b22'; c.font = '600 92px "DM Sans", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(KINDS[kind][0], 100, 106);
}

/** A character. `live` moves with your face; the rest are photos, taken once. `top` is the school color a top can have. */
export default function Avatar({ self, top, live = false, title }: { self: Self; top: string; live?: boolean; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), key = JSON.stringify(self);
  useEffect(() => {
    let over = false, stop = () => {};
    const canvas = ref.current!, look = JSON.parse(key) as Self;
    void (async () => {
      try {
        const v = await view();
        if (over) return;
        if (!v.able()) { flat(canvas, look); return; }
        if (live) { stop = v.live(canvas, look, top); return; }
        const px = Math.max(64, Math.min(400, canvas.clientWidth * 2)), shot = await v.photo(look, top, px, () => over);
        if (over || !shot) return;
        canvas.width = canvas.height = px; canvas.getContext('2d')!.drawImage(shot, 0, 0);
      } catch (e) { console.error('[character]', e); if (!over) flat(canvas, look); }
    })();
    return () => { over = true; stop(); };
  }, [key, top, live]);
  return <canvas ref={ref} className={styles.avatar} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} />;
}

/** The place behind a character, a little out of focus. */
export function Scene({ of }: { of: Self['scene'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let over = false;
    view().then(v => { if (!over && ref.current) v.wall(ref.current, of); }).catch(() => { /* its plain color stays */ });
    return () => { over = true; };
  }, [of]);
  return <canvas ref={ref} className={styles.scene} data-of={of} aria-hidden="true" />;
}
