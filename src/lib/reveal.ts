/**
 * What a page's placeholder turns into comes into focus instead of snapping in
 * (2026-12-30). Called as the placeholder goes away, in the same commit that
 * brings the real thing: whatever is new where it stood is what it became.
 * Nothing waits for it, and nothing is left on the element afterwards.
 */
export function reveal(gone: HTMLElement, shownSince: number) {
  // It barely showed: a fade now would be a second flash.
  if (performance.now() - shownSince < 200 || typeof gone.animate !== 'function') return;
  const around: { el: HTMLElement; had: Set<Element> }[] = [];
  for (let el = gone.parentElement; el && el !== document.body; el = el.parentElement) around.push({ el, had: new Set(el.children) });
  requestAnimationFrame(() => {
    const at = around.find(x => x.el.isConnected);
    if (!at) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const el of at.el.children) {
      if (at.had.has(el)) continue;
      // Blurring a whole tall page costs too much on a phone: that only fades.
      const blur = !still && el.clientHeight <= innerHeight * 1.2;
      el.animate([{ opacity: 0, ...(blur ? { filter: 'blur(4px)' } : {}) }, { opacity: 1, ...(blur ? { filter: 'blur(0)' } : {}) }], { duration: still ? 120 : 260, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    }
  });
}
