import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import ui from './ui.module.css';
import styles from './Menu.module.css';

export type Item = { name: string; icon: LucideIcon; danger?: boolean; onPick: () => void };
// What's inside keeps its own Escape: it closes this, not what this is in.
const mine = (e: KeyboardEvent) => { if (e.key === 'Escape') e.stopPropagation(); };

/** The three dots and the small list they open, over the page, so nothing on it moves. */
export default function Menu({ label, items, className = '' }: { label: string; items: Item[]; className?: string }) {
  const button = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false), id = useId();
  useEffect(() => {
    if (!open) return;
    const el = list.current!, shut = () => el.hidePopover(), b = button.current!.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = el;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, b.right - w))}px`; el.style.top = `${b.bottom + 4 + h > innerHeight - 8 ? Math.max(8, b.top - h - 4) : b.bottom + 4}px`;
    el.querySelector('button')?.focus();
    document.addEventListener('scroll', shut, true); window.addEventListener('resize', shut);
    return () => { document.removeEventListener('scroll', shut, true); window.removeEventListener('resize', shut); };
  }, [open]);
  const move = (e: KeyboardEvent) => {
    mine(e); const all = [...list.current!.querySelectorAll('button')], i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key]; if (to === undefined) return;
    e.preventDefault(); all[(to + all.length) % all.length].focus();
  };
  return <>
    <button ref={button} type="button" className={`${ui.icon} ${className}`} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} popoverTarget={id}><MoreHorizontal size={16} aria-hidden="true" /></button>
    <div ref={list} id={id} popover="auto" role="menu" aria-label={label} className={styles.menu} onKeyDown={move} onToggle={e => setOpen(e.newState === 'open')}>
      {items.map(({ name, icon: Icon, danger, onPick }) => <button key={name} type="button" role="menuitem" tabIndex={-1} data-danger={danger || undefined} onClick={() => { list.current!.hidePopover(); onPick(); }}><Icon size={16} aria-hidden="true" />{name}</button>)}
    </div>
  </>;
}

/** A question in the middle of the page, before something that's hard to take back. `yes` is what the button does; without it, `children` has its own buttons. */
export function Ask({ title, yes, danger, busy, error, onYes, onClose, children }: { title: string; yes?: string; danger?: boolean; busy?: boolean; error?: string; onYes?: () => void; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  return (
    <dialog ref={box} className={styles.ask} aria-labelledby={id} onKeyDown={mine} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div>
        <header><h2 id={id}>{title}</h2><button type="button" className={ui.icon} aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button></header>
        {children}
        {error && <p role="alert" data-wrong>{error}</p>}
        {yes && <footer><button type="button" className={ui.btn} autoFocus onClick={onClose}>Cancel</button><button type="button" className={ui.primary} data-danger={danger || undefined} disabled={busy} onClick={onYes}>{yes}</button></footer>}
      </div>
    </dialog>
  );
}
