import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import styles from './UndoNote.module.css';

/**
 * What just happened, with a way to take it back. `note` null puts it away.
 * It doesn't leave on its own: with `onClose` they close it, and where time
 * does run out, `onHold` says when they're on it, so it can wait for them.
 */
export default function UndoNote({ note, busy, onUndo, onClose, onHold }: { note: string | null; busy?: boolean; onUndo: () => void; onClose?: () => void; onHold?: (on: boolean) => void }) {
  const [kept, keep] = useState(note), [at, setAt] = useState(0), place = useRef<HTMLDivElement>(null);
  if (note !== null && note !== kept) keep(note);
  useEffect(() => {
    if (note !== null || kept === null) return;
    const id = window.setTimeout(() => keep(null), 180);
    return () => window.clearTimeout(id);
  }, [note, kept]);
  // The middle of the page itself, not of the window with its sidebar.
  const showing = kept !== null;
  useLayoutEffect(() => {
    if (!showing) return;
    const put = () => { const r = place.current!.getBoundingClientRect(); setAt(r.left + r.width / 2); };
    put(); window.addEventListener('resize', put);
    return () => window.removeEventListener('resize', put);
  }, [showing]);
  return (
    <div ref={place} className={styles.place} aria-live="polite">
      {kept !== null && <div data-undo-note className={styles.note} style={{ left: at }} data-out={note === null || undefined} inert={note === null}
        onPointerEnter={() => onHold?.(true)} onPointerLeave={e => onHold?.(e.currentTarget.matches(':focus-within'))} onFocus={() => onHold?.(true)} onBlur={e => onHold?.(e.currentTarget.matches(':hover'))}>
        <span key={kept} className={styles.words} title={kept}>{kept}</span>
        <button type="button" disabled={busy} onClick={onUndo}>Undo</button>
        {onClose && <button type="button" className={styles.close} aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>}
      </div>}
    </div>
  );
}
