/**
 * What happens in the window as the page is scrolled: a pure function of how
 * far along a step is (0 to 1), so scrolling back plays it backwards.
 */
export type Target = string | { x: number; y: number };
export type Key<T> = [at: number, value: T];
export type Step = {
  id: string;
  /** The field behind the window: a course's colour, as everywhere in Soma. */
  color: string;
  /** How long it runs as a clip, in ms. */
  ms?: number;
  title: string;
  body: string;
  scenes: Key<string>[];
  /** Where the window looks: a place in the app and how close. */
  look?: Key<{ at?: Target; zoom: number; /** Across: instead of the target's own place. */ x?: number }>[];
  cursor: Key<Target>[];
  /** Moments the cursor presses. */
  press?: number[];
  /** What the cursor is over, from and to. */
  over?: { on: string; from: number; to: number }[];
  /** Words typed into a field. */
  type?: { into: string; text: string; from: number; to: number };
  /** Something carried by the cursor: hidden where it was, drawn where it is. */
  carry?: { what: string; from: number; to: number };
  /** The page inside the window scrolls until this is in the middle. */
  scroll?: Key<string | 0>[];
  /** On a phone, what differs. */
  phone?: Partial<Pick<Step, 'ms' | 'title' | 'body' | 'scenes' | 'cursor' | 'press' | 'over' | 'scroll' | 'type' | 'carry'>>;
};

export const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
/** Slow at both ends. */
export const ease = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/** The keys around `t`, and how far between them. */
export function between<T>(keys: Key<T>[], t: number): { a: T; b: T; k: number } {
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
  const [at, a] = keys[i], next = keys[i + 1];
  if (!next) return { a, b: a, k: 0 };
  return { a, b: next[1], k: clamp((t - at) / Math.max(1e-6, next[0] - at)) };
}
/** The last key reached. */
export const current = <T>(keys: Key<T>[], t: number): T => { let v = keys[0][1]; for (const [at, x] of keys) if (at <= t) v = x; return v; };

/** Which step the page is in and how far, from its whole progress. */
export function place(progress: number, steps: number): { step: number; t: number } {
  const p = clamp(progress) * steps, step = Math.min(steps - 1, Math.floor(p));
  return { step, t: clamp(p - step) };
}
