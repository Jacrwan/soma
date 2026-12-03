/**
 * Soma's own screens for the landing page (scripts/landing-snap.mjs): the
 * app's markup and styles as the demo drew them. Fetched once, when the page
 * is about to need them.
 */
export type Snaps = { size: { width: number; height: number }; css: string; scenes: Record<string, string> };
export type Kind = 'desktop' | 'mobile';

const cache: Partial<Record<Kind, Promise<Snaps>>> = {};
export const loadSnaps = (kind: Kind): Promise<Snaps> =>
  cache[kind] ??= fetch(`/landing/${kind}.json`).then(r => { if (!r.ok) throw new Error('snaps'); return r.json() as Promise<Snaps>; });

/** Draws one screen inside `host`, its styles kept to itself. Pictures only: nothing in it can be focused or pressed. */
export function mount(host: HTMLElement, snaps: Snaps, scene: string): ShadowRoot {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const { width, height } = snaps.size;
  root.innerHTML = `<style>${snaps.css}
:host{display:block;width:${width}px;height:${height}px;overflow:hidden;contain:strict;color-scheme:light}
.snap{width:${width}px;height:${height}px;position:relative;overflow:hidden;transform:translateZ(0)}
.snap *{animation:none!important;caret-color:transparent}
*{scrollbar-width:none}::-webkit-scrollbar{display:none}</style><div class="snap" inert>${snaps.scenes[scene] ?? ''}</div>`;
  root.querySelectorAll<HTMLElement>('[data-st]').forEach(e => { e.scrollTop = Number(e.dataset.st); });
  return root;
}
