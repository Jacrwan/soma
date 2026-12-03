import { useRef, type ReactNode } from 'react';

/**
 * A button that leans toward the cursor, with light that follows it. Mouse
 * only, and not for people who asked for less motion.
 */
export default function Magnet({ href, className = '', pull = 0.28, children }: { href: string; className?: string; pull?: number; children: ReactNode }) {
  const el = useRef<HTMLAnchorElement>(null);
  const move = (e: React.PointerEvent) => {
    const a = el.current; if (!a || e.pointerType !== 'mouse') return;
    const r = a.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    a.style.setProperty('--x', `${(x / r.width) * 100}%`); a.style.setProperty('--y', `${(y / r.height) * 100}%`);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    a.style.setProperty('--dx', `${(x - r.width / 2) * pull}px`); a.style.setProperty('--dy', `${(y - r.height / 2) * pull}px`);
  };
  const leave = () => { el.current?.style.setProperty('--dx', '0px'); el.current?.style.setProperty('--dy', '0px'); };
  // The ring around it feels the cursor before it arrives.
  return <span className="ln-magnet" onPointerMove={move} onPointerLeave={leave}><a ref={el} href={href} className={`ln-btn ${className}`}><span>{children}</span></a></span>;
}
