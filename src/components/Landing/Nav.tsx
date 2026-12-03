import { useEffect, useRef } from 'react';
import Magnet from './Magnet';

const Bar = ({ copy = false }: { copy?: boolean }) => <>
  <a href="/" className="ln-word" tabIndex={copy ? -1 : undefined}>soma</a>
  <nav aria-label="Page">{[['#how', 'How it works'], ['#others', 'Other planners'], ['/pricing', 'Pricing'], ['#faq', 'Questions']].map(([href, words]) => <a key={href} href={href} tabIndex={copy ? -1 : undefined}>{words}</a>)}</nav>
  <div><a href="/login" className="ln-login" tabIndex={copy ? -1 : undefined}>Log in</a><Magnet href="/signup" className="ln-small" pull={0.18} skip={copy}>Get started</Magnet></div>
</>;

/**
 * The top bar, twice in one place: as it is on paper, and as it is on a
 * coloured field ([data-field]). Each shows only over its own, cut at the
 * field's edge, so the change passes through the bar with the scroll.
 */
export default function Nav() {
  const paper = useRef<HTMLElement>(null), tint = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const draw = () => {
      const a = paper.current, b = tint.current; if (!a || !b) return;
      const h = a.offsetHeight;
      let from = h, to = h;
      for (const f of document.querySelectorAll<HTMLElement>('.ln [data-field]')) {
        // The story's field is held still inside a long section: the section is its edge.
        const r = f.getBoundingClientRect();
        if (r.top < h && r.bottom > 0) { from = Math.max(0, r.top); to = Math.min(h, r.bottom); b.style.backgroundColor = f.style.backgroundColor || f.style.background || getComputedStyle(f).backgroundColor; }
      }
      b.style.clipPath = `inset(${from}px 0 ${h - to}px 0)`;
      // The paper's is what is left: above the field, or below it.
      a.style.clipPath = from >= to ? 'none' : from > 0 ? `inset(0 0 ${h - from}px 0)` : `inset(${to}px 0 0 0)`;
    };
    let frame = 0;
    const wake = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
    draw();
    window.addEventListener('scroll', wake, { passive: true }); window.addEventListener('resize', wake); window.addEventListener('ln_field', wake);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', wake); window.removeEventListener('resize', wake); window.removeEventListener('ln_field', wake); };
  }, []);
  return <>
    <header ref={paper} className="ln-nav"><Bar /></header>
    <div ref={tint} className="ln-nav ln-nav-field" aria-hidden="true"><Bar copy /></div>
  </>;
}
