import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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

/** How wide each digit is, in em. DM Sans has no equal-width digits, so a strip has to know. */
const WIDE = [.69, .3, .53, .56, .61, .55, .59, .53, .58, .59];
/**
 * A number whose digits roll to the new one when it changes. It opens on the
 * number it's given: it never counts up from zero, which nobody ever had. The
 * digits seen are drawn by CSS; the text underneath is the real number.
 */
export function Roll({ children: text }: { children: string }) {
  const all = [...text], last = all.length - 1;
  return (
    <span className={styles.roll}>
      <span className={styles.said}>{text}</span>
      {/* Counted from the right, so 1,388 becoming 1,402 turns the same hundreds, tens and ones. */}
      <span className={styles.digits} aria-hidden="true">{all.map((c, i) => /\d/.test(c)
        ? <i key={last - i} data-digit={c} style={{ width: `${WIDE[+c]}em`, '--to': c, '--after': `${Math.min(last - i, 5) * 35}ms` } as CSSProperties} />
        : <i key={last - i} data-is={c === ' ' ? '\u00a0' : c} />)}</span>
    </span>
  );
}

/** Paper in the school's colors, once, for joining its team. Nothing else in Soma does this. `colors`: what stands out where it falls. */
export function Burst({ colors }: { colors: string[] }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const going = [...box.current!.children].map((bit, i, { length }) => {
      // A fan, up and out, then down: spread evenly, with a little chance in it.
      const turn = Math.PI * (1.08 - 1.16 * (i + Math.random() * .7) / length), far = 50 + Math.random() * 170, x = Math.cos(turn) * far, y = -Math.sin(turn) * far, spin = (Math.random() - .5) * 700;
      return bit.animate([
        { opacity: 1, transform: 'translate(0, 0) scale(.4)', easing: 'cubic-bezier(.1, .8, .3, 1)' },
        { opacity: 1, transform: `translate(${x}px, ${y}px) rotate(${spin}deg)`, offset: .4, easing: 'cubic-bezier(.5, 0, .9, .6)' },
        { opacity: 0, transform: `translate(${x * 1.25}px, ${y + 150}px) rotate(${spin * 2}deg)` },
      ], { duration: 1300 + Math.random() * 400, delay: 120 });
    });
    return () => going.forEach(g => g.cancel());
  }, []);
  return <span ref={box} className={styles.burst} aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ background: colors[i % colors.length] }} data-long={i % 3 === 0 || undefined} />)}</span>;
}

/** For a checkbox: `className={checkbox}`. */
export const checkbox = styles.box;
