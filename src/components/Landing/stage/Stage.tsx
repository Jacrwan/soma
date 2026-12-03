import { useEffect, useRef, useState } from 'react';
import { loadSnaps, type Kind, type Snaps } from './snaps';
import { Player } from './Player';
import { Pause, Play, Star } from 'lucide-react';
import { CLIPS, STEPS } from './steps';
import { REVIEWS } from '../reviews';
import { clamp, place } from './timeline';

/** How long a clip runs, unless it says. */
const CLIP_MS = 7500;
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

  // The top bar follows the field's colour.
  useEffect(() => { window.dispatchEvent(new Event('ln_field')); }, [at]);
  const jump = (i: number) => {
    const el = root.current; if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((i + 0.02) / STEPS.length) * (el.offsetHeight - window.innerHeight), behavior: still() ? 'auto' : 'smooth' });
  };
  return (
    <section ref={root} className="ln-story" id="how" style={{ height: `${STEPS.length * (still() ? 100 : 190) + 100}vh` }} aria-label="How Soma works">
      <div ref={field} className="ln-field" data-field="" style={{ background: STEPS[at].color }}>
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

/**
 * One review at a time beside what Soma does about it, as a clip. They go on
 * by themselves until one is picked; a button stops them.
 */
export function Reviews() {
  const root = useRef<HTMLDivElement>(null), view = useRef<HTMLDivElement>(null), bars = useRef<(HTMLElement | null)[]>([]);
  const kind = useKind(), snaps = useSnaps(root, kind);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(() => !still());
  const [picked, setPicked] = useState(false);
  const state = useRef({ at: 0, t: 0 });
  state.current.at = at;

  useEffect(() => {
    const el = root.current; if (!el || !snaps || !view.current) return;
    const player = new Player(view.current, snaps, CLIPS, kind === 'mobile');
    player.render(state.current.at, still() ? 1 : 0); player.prepare();
    let frame = 0, last = 0, seen = false;
    const draw = (now: number) => {
      const s = state.current;
      if (playing) s.t += Math.min(64, now - (last || now)) / (CLIPS[s.at].ms ?? CLIP_MS);
      last = now;
      // Holds on its last frame a moment before the next.
      if (s.t > 1.12) { s.t = 0; if (!picked) { const n = (s.at + 1) % CLIPS.length; s.at = n; setAt(n); } }
      player.render(s.at, clamp(s.t));
      bars.current.forEach((b, i) => { if (b) b.style.transform = `scaleX(${i === s.at ? clamp(s.t) : 0})`; });
      frame = seen ? requestAnimationFrame(draw) : 0;
    };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; if (seen && !frame) frame = requestAnimationFrame(draw); }, { threshold: 0.15 });
    io.observe(el);
    const again = () => player.render(state.current.at, clamp(state.current.t));
    window.addEventListener('resize', again);
    return () => { io.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('resize', again); player.destroy(); };
  }, [snaps, kind, playing, picked]);

  const pick = (i: number) => { state.current.t = still() ? 1 : 0; state.current.at = i; setPicked(true); setAt(i); if (!still()) setPlaying(true); };
  const r = REVIEWS[at];
  return (
    <div ref={root} className="ln-rv">
      <div className="ln-rv-words">
        <figure key={r.quote} className="ln-quote">
          <blockquote>“{r.quote}”</blockquote>
          <figcaption>
            <span className="ln-stars" role="img" aria-label={`${r.stars} of 5 stars`}>{[1, 2, 3, 4, 5].map(n => <Star key={n} size={14} fill={n <= r.stars ? 'currentColor' : 'none'} aria-hidden="true" />)}</span>
            <span><a href={r.where} target="_blank" rel="noopener noreferrer">{r.app} on the App Store</a>, {r.date}</span>
          </figcaption>
        </figure>
        <div key={r.title} className="ln-answer"><h3>{r.title}</h3><p>{r.answer}</p></div>
      </div>
      <div className="ln-rv-stage">
        <div className="ln-window" aria-hidden="true"><div ref={view} className="ln-view" /></div>
        <button type="button" className="ln-pause" onClick={() => setPlaying(p => !p)} aria-label={playing ? 'Pause the clips' : 'Play the clips'}>{playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}</button>
      </div>
      <ul className="ln-rv-list">
        {REVIEWS.map((x, i) => <li key={x.quote}><button type="button" aria-pressed={i === at} onClick={() => pick(i)}><span>{x.complaint}</span><small>{x.app}</small><i><b ref={b => { bars.current[i] = b; }} /></i></button></li>)}
      </ul>
    </div>
  );
}
