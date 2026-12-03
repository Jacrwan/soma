import { useEffect, useRef, useState } from 'react';
import { loadSnaps, mount, type Kind, type Snaps } from './snaps';
import { Player } from './Player';
import { STEPS } from './steps';
import { clamp, place } from './timeline';

export const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Soma's screens, once `near` is about to be seen. */
function useSnaps(near: React.RefObject<HTMLElement | null>, kind: Kind): Snaps | null {
  const [snaps, setSnaps] = useState<Snaps | null>(null);
  useEffect(() => {
    const el = near.current; if (!el) return;
    let gone = false;
    const io = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; io.disconnect(); loadSnaps(kind).then(s => { if (!gone) setSnaps(s); }).catch(() => { /* the words stand on their own */ }); }, { rootMargin: '1200px' });
    io.observe(el);
    return () => { gone = true; io.disconnect(); };
  }, [near, kind]);
  return snaps;
}
function useKind(): Kind {
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => { const m = window.matchMedia('(max-width: 760px)'); const on = () => setPhone(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return phone ? 'mobile' : 'desktop';
}

/**
 * The page's story: one window, held in place, that plays Soma as the page is
 * scrolled, back as well as forward. The field behind it is the course's colour.
 */
export function Story() {
  const root = useRef<HTMLElement>(null), view = useRef<HTMLDivElement>(null), field = useRef<HTMLDivElement>(null);
  const kind = useKind(), snaps = useSnaps(root, kind);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const el = root.current; if (!el || !snaps || !view.current) return;
    const player = new Player(view.current, snaps, STEPS, kind === 'mobile');
    player.prepare();
    let frame = 0, shown = -1, last = -1;
    const draw = () => {
      const r = el.getBoundingClientRect();
      el.closest('.ln')?.toggleAttribute('data-story', r.top <= 40 && r.bottom > window.innerHeight * 0.12);
      const target = clamp(-r.top / Math.max(1, r.height - window.innerHeight));
      // A little behind the wheel, so notches of it don't show.
      shown = shown < 0 || still() ? target : shown + (target - shown) * 0.16;
      if (Math.abs(target - shown) < 0.0001) shown = target;
      const { step, t } = place(shown, STEPS.length);
      player.render(step, still() ? 1 : t);
      if (step !== last) { last = step; setAt(step); }
      frame = shown === target ? 0 : requestAnimationFrame(draw);
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(draw); };
    wake();
    const late = window.setTimeout(wake, 600);
    window.addEventListener('scroll', wake, { passive: true }); window.addEventListener('resize', wake);
    return () => { window.clearTimeout(late); window.removeEventListener('scroll', wake); window.removeEventListener('resize', wake); cancelAnimationFrame(frame); player.destroy(); };
  }, [snaps, kind]);

  const jump = (i: number) => {
    const el = root.current; if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((i + 0.02) / STEPS.length) * (el.offsetHeight - window.innerHeight), behavior: still() ? 'auto' : 'smooth' });
  };
  return (
    <section ref={root} className="ln-story" id="how" style={{ height: `${STEPS.length * (still() ? 100 : 190) + 100}vh` }} aria-label="How Soma works">
      <div ref={field} className="ln-field" style={{ background: STEPS[at].color }}>
        <div className="ln-says">
          {STEPS.map((s, i) => <div key={s.id} className="ln-say" data-on={i === at || undefined} aria-hidden={i !== at}>
            <h2>{(kind === 'mobile' && s.phone?.title) || s.title}</h2>
            <p>{(kind === 'mobile' && s.phone?.body) || s.body}</p>
          </div>)}
        </div>
        <ol className="ln-steps" aria-label="Parts of the story">
          {STEPS.map((s, i) => <li key={s.id}><button type="button" aria-current={i === at || undefined} aria-label={s.title} onClick={() => jump(i)}/></li>)}
        </ol>
        <div className="ln-window" aria-hidden="true"><div ref={view} className="ln-view"/></div>
      </div>
      {/* The same story for anyone not following the window. */}
      <ul className="ln-sr">{STEPS.map(s => <li key={s.id}><h2>{s.title}</h2><p>{s.body}</p></li>)}</ul>
    </section>
  );
}

/** The hero's window: one step of the story, on a slow loop while it is in view. */
export function HeroWindow() {
  const root = useRef<HTMLDivElement>(null), view = useRef<HTMLDivElement>(null);
  const kind = useKind(), snaps = useSnaps(root, kind);
  useEffect(() => {
    if (!snaps || !view.current || !root.current) return;
    const steps = [{ ...STEPS[1], look: [[0, { zoom: 1 }]] as typeof STEPS[1]['look'], scroll: undefined, scenes: [[0, 'home']] as [number, string][], press: [0.5], cursor: [[0, { x: 0.62, y: 0.1 }], [0.16, '[class*="week"] button:nth-child(3)'], [0.3, { x: 0.36, y: 0.36 }], [0.52, '[aria-label^="Start focus: Physics reading"]'], [0.75, '[aria-label^="Edit: Calc III written"]'], [1, { x: 0.62, y: 0.1 }]] as typeof STEPS[1]['cursor'], over: [{ on: '[class*="week"] button:nth-child(3)', from: 0.12, to: 0.24 }, { on: '[aria-label^="Start focus: Physics reading"]', from: 0.46, to: 0.6 }, { on: '[aria-label^="Edit: Calc III written"]', from: 0.68, to: 0.86 }], phone: undefined }];
    const player = new Player(view.current, snaps, steps, kind === 'mobile');
    player.render(0, 0); player.prepare();
    if (still()) { player.render(0, 0.3); return () => player.destroy(); }
    let frame = 0, start = 0, seen = false;
    const LOOP = 11000;
    const draw = (now: number) => { if (!start) start = now; player.render(0, Math.min(0.999, ((now - start) % LOOP) / LOOP * 1.12)); frame = seen ? requestAnimationFrame(draw) : 0; };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !frame) frame = requestAnimationFrame(draw); });
    io.observe(root.current);
    return () => { io.disconnect(); cancelAnimationFrame(frame); player.destroy(); };
  }, [snaps, kind]);
  return <div ref={root} className="ln-window ln-hero-window" aria-hidden="true"><div ref={view} className="ln-view"/></div>;
}

/** A close look at one part of one screen. */
export function Crop({ scene, on, height, over }: { scene: string; on: string; height: number; over?: string }) {
  const root = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const kind = useKind(), snaps = useSnaps(root, kind);
  useEffect(() => {
    const box = root.current, host = layer.current; if (!box || !host || !snaps) return;
    const shadow = mount(host, snaps, scene);
    const fit = () => {
      const el = shadow.querySelector<HTMLElement>(on); if (!el) return;
      host.style.transform = '';
      const main = shadow.querySelector<HTMLElement>('main');
      if (main) main.scrollTop += el.getBoundingClientRect().top - host.getBoundingClientRect().top - 140;
      const a = host.getBoundingClientRect(), b = el.getBoundingClientRect();
      const k = Math.min(1.2, (box.clientWidth - 32) / b.width);
      const y = b.top - a.top, up = b.height * k > box.clientHeight - 32 ? 16 - y * k : (box.clientHeight - b.height * k) / 2 - y * k;
      host.style.transform = `translate(${(box.clientWidth - b.width * k) / 2 - (b.left - a.left) * k}px,${up}px) scale(${k})`;
      for (let e = over ? shadow.querySelector(over) : null; e; e = e.parentElement) e.classList.add('is-hover');
    };
    fit();
    const late = window.setTimeout(fit, 500), ro = new ResizeObserver(fit); ro.observe(box);
    return () => { window.clearTimeout(late); ro.disconnect(); };
  }, [snaps, scene, on, over]);
  return <div ref={root} className="ln-crop" style={{ height }} aria-hidden="true"><div ref={layer} className="ln-crop-in"/></div>;
}
