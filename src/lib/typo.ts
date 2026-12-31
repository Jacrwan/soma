/** What they typed is wrong, in words for them, and typing it again can fix it. A lost connection isn't one. */
export class Typo extends Error {}

/** The field that's wrong says so with one small shake. Always beside words: with less motion, the words are all there is. */
export function shake(field: HTMLElement | null | undefined) {
  if (!field?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  field.animate([0, -5, 4, -3, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: 'ease-out' });
}
