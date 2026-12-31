import type { ReactNode } from 'react';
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

/** For a checkbox: `className={checkbox}`. */
export const checkbox = styles.box;
