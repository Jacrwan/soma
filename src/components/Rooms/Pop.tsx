import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import styles from './Rooms.module.css';

/**
 * Something from the bar, floating above its button (`up`: under the room's name). Closes on Escape and on a
 * click anywhere but the bar. Not `open`, it's still there but out of sight
 * (not display: none, a browser may stop a video nobody can see).
 */
export default function Pop({ label, from, up, open = true, onClose, children }: { label: string; from: HTMLElement | null; up?: boolean; open?: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const el = box.current!, over = el.parentElement!;
    const place = () => { const a = over.getBoundingClientRect(), b = from?.getBoundingClientRect(); el.style.setProperty('--x', `${b ? b.left + b.width / 2 - a.left : a.width / 2}px`); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { shut.current(); from?.focus(); } };
    const down = (e: PointerEvent) => { const t = e.target as Element; if (!el.contains(t) && !t.closest('[data-bar]')) shut.current(); };
    place(); el.focus({ preventScroll: true });
    window.addEventListener('resize', place); document.addEventListener('keydown', key); document.addEventListener('pointerdown', down);
    return () => { window.removeEventListener('resize', place); document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', down); };
  }, [open, from]);
  return <section ref={box} tabIndex={-1} className={open ? styles.pop : styles.behind} data-up={up || undefined} aria-hidden={!open || undefined} aria-label={label} style={{ '--x': '50%' } as CSSProperties}>{children}</section>;
}
