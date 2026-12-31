import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import styles from './DashboardV2.module.css';

type Act = { words: string; label?: string; title?: string; onClick: () => void; disabled?: boolean };
/** A small decision. Always the same three places: what Soma suggests, "It's done" (when it's work), "Leave it". */
export type LooseEnd = { key: string; /** Lower is more urgent: asked first. */ rank: number; text: ReactNode; suggest: Act; done?: Omit<Act, 'words'>; /** More than hiding it for today, when leaving it decides something. */ onLeave?: () => void; /** What leaving it is called here, when it is more than leaving it. */ leaveWords?: string };

const readLeft = (key: string): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

/**
 * Everything today's plan would otherwise ask, behind one line (2026-12-03:
 * the plan had 34 buttons). Opened, it shows one at a time, with arrows back
 * and forth. It never opens itself. "Leave it" puts one away for the day on
 * this device; `leftKey` names the account and the day.
 */
export default function LooseEnds({ items: all, note, leftKey }: { items: LooseEnd[]; /** What just happened, e.g. 'Checked off "HW 4"'. */ note?: ReactNode; leftKey: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [left, setLeft] = useState(() => readLeft(leftKey));
  const box = useRef<HTMLDivElement>(null);
  // It's the plan's last line: opened, the buttons would be below the fold.
  // Most urgent first; a new one that outranks what's open waits its turn behind the arrows.
  const items = all.filter(x => !left.includes(x.key)).sort((a, b) => a.rank - b.rank);
  const i = Math.min(at, items.length - 1), key = items[i]?.key;
  // The last thing in the plan: all the way down, so a longer one keeps the same room under its buttons.
  useEffect(() => {
    if (!open) return;
    let p = box.current?.parentElement ?? null;
    while (p && !(/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1)) p = p.parentElement;
    if (p?.closest('[data-widget]')) p.scrollTop = p.scrollHeight;
    else box.current?.scrollIntoView({ block: 'nearest' });
  }, [open, key]);
  // The next one comes in from the side it was on. Its buttons stay the same ones, so the keyboard keeps its place.
  const way = useRef(1), last = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const was = last.current; last.current = open ? key : undefined;
    if (!open || !was || was === key || !box.current?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    box.current.animate([{ opacity: 0, transform: `translateX(${way.current * 22}px)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    way.current = 1;
  }, [open, key]);
  if (!items.length) return note ? <div className={styles.loose}>{note}</div> : null;
  const item = items[i];
  const go = (by: number) => { way.current = by; setAt((i + by + items.length) % items.length); };
  function leave() {
    setAt(i);
    if (item.onLeave) { item.onLeave(); return; }
    const next = [...left, item.key];
    setLeft(next);
    try { localStorage.setItem(leftKey, JSON.stringify(next)); } catch { /* put away for this visit */ }
  }
  return (
    <div className={styles.loose}>
      <button type="button" className={styles.foldLine} aria-expanded={open} onClick={() => { setOpen(!open); setAt(0); }}><ChevronRight size={14} aria-hidden="true"/>{items.length} loose {items.length === 1 ? 'end' : 'ends'}{open ? '' : ', when you have a minute'}</button>
      {note}
      {open && <div ref={box} className={styles.looseOne} role="group" aria-label="Loose end">
        <p aria-live="polite">{item.text}</p>
        <div className={styles.looseActs}>
          <button type="button" className={styles.looseSuggest} aria-label={item.suggest.label} title={item.suggest.title} disabled={item.suggest.disabled} onClick={item.suggest.onClick}>{item.suggest.words}</button>
          {item.done && <button type="button" aria-label={item.done.label} title={item.done.title} disabled={item.done.disabled} onClick={item.done.onClick}>It’s done</button>}
          <button type="button" onClick={leave}>{item.leaveWords ?? 'Leave it'}</button>
          {items.length > 1 && <span className={styles.looseNav}>
            <button type="button" aria-label="Previous loose end" onClick={() => go(-1)}><ChevronLeft size={15}/></button>
            <small>{i + 1} of {items.length}</small>
            <button type="button" aria-label="Next loose end" onClick={() => go(1)}><ChevronRight size={15}/></button>
          </span>}
        </div>
      </div>}
    </div>
  );
}
