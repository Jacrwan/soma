import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './Motion.module.css';

/** One icon turning into another where it stands. `on` shows the first. */
export function Swap({ on, children: [a, b] }: { on: boolean; children: [ReactNode, ReactNode] }) {
  return <span className={styles.swap} aria-hidden="true">{[a, b].map((x, i) => <span key={i} style={{ display: 'grid' }} data-off={(i === 0) === on ? undefined : ''}>{x}</span>)}</span>;
}

/** A check that draws itself when `on` becomes true. Keep it mounted while it's off: one that arrives already on is just there. */
export function DrawnCheck({ on, size = 16, label }: { on: boolean; size?: number; label?: string }) {
  return (
    <svg className={styles.check} data-on={on ? '' : undefined} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      {...(on && label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}><path pathLength={1} d="M20 6 9 17l-5-5" /></svg>
  );
}

/** Words for work that is going on right now. Take it away when the work ends. */
export const Shimmer = ({ children }: { children: ReactNode }) => <span className={styles.shimmer}>{children}</span>;

/**
 * A button's words: what it does, that it's working and, where the button stays,
 * that it worked. They trade places in one spot, so the button keeps its size.
 * The button itself is disabled while `busy`, so one press is one save.
 */
export function Doing({ busy, working, done = false, worked, children }: { busy: boolean; working: string; done?: boolean; worked?: string; children: ReactNode }) {
  const now = busy ? 1 : done ? 2 : 0;
  return (
    <span className={styles.doing} data-worked={now === 2 || undefined}>
      <span data-on={now === 0 || undefined}>{children}</span>
      <span data-on={now === 1 || undefined}>{busy ? <Shimmer>{working}</Shimmer> : working}</span>
      {worked && <span data-on={now === 2 || undefined}><i className={styles.spot}><DrawnCheck on={now === 2} size={15} /></i>{worked}</span>}
    </span>
  );
}

/** True for a moment after it's called: long enough to read "Saved". */
export function useMoment(ms = 1800): [boolean, () => void] {
  const [on, set] = useState(false), id = useRef(0);
  useEffect(() => () => window.clearTimeout(id.current), []);
  return [on, useCallback(() => { set(true); window.clearTimeout(id.current); id.current = window.setTimeout(() => set(false), ms); }, [ms])];
}

/** For a checkbox: `className={checkbox}`. */
export const checkbox = styles.box;
