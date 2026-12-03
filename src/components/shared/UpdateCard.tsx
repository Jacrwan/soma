import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { isOwner } from '../../lib/widgetRequests';
import { storage } from '../../lib/storage';
import { markSeenHere, seenHere, shouldShow, UPDATE, updatesOff } from '../../lib/updates';
import UpdateScene from './UpdateScenes';
import styles from './UpdateCard.module.css';

/** How long a slide stays before the next comes by itself. */
const SLIDE_MS = 6000;
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * What's new, once (lib/updates.ts), as slides to swipe through, each with a
 * small animation (UpdateScenes.tsx). They move on by themselves until the
 * student takes over or points at them; with reduced motion nothing moves by
 * itself. Shown on the first load after an update, for
 * accounts that were here before it. Counted as seen when it opens, on the
 * account too, so a refresh or another device doesn't bring it back. `onDone`
 * once there's nothing to show or it was closed: the invite popup waits for it.
 * `replay` opens it again for the owner (is_soma_owner), seen or not.
 */
export default function UpdateCard({ user, replay = false, onDone }: { user: User; replay?: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    let gone = false;
    // ?updates (Settings → Appearance): opens it again, as often as wanted, for the owner's accounts only.
    if (replay) {
      void isOwner().then(yes => { if (gone) return; if (yes) setOpen(true); else done.current(); });
      return () => { gone = true; };
    }
    if (updatesOff() || seenHere(user.id) || !shouldShow(user, undefined)) { done.current(); return; }
    storage.getSettings().then(s => {
      if (gone) return;
      if (!shouldShow(user, s.updateSeen)) { markSeenHere(user.id); done.current(); return; }
      markSeenHere(user.id);
      setOpen(true);
      void storage.saveSettings({ updateSeen: UPDATE.id }).catch(() => { /* this browser remembers it */ });
    }).catch(() => { if (!gone) done.current(); });   // shows on a later load instead
    return () => { gone = true; };
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { setOpen(false); done.current(); };
  useEffect(() => {
    if (!open) return;
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which slide is on screen. The track scrolls (swipe, trackpad, keys); dots and Next move it.
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [own, setOwn] = useState(false);   // the student took over: it no longer moves by itself
  const last = UPDATE.items.length - 1;
  const go = (n: number, byHand = true) => {
    if (byHand) setOwn(true);
    const el = track.current, to = Math.min(last, Math.max(0, n));
    el?.scrollTo({ left: to * el.clientWidth, behavior: still() ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    if (!open || own || held || at >= last || still()) return;
    const id = window.setTimeout(() => go(at + 1, false), SLIDE_MS);
    return () => window.clearTimeout(id);
  }, [open, own, held, at]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  return (
    <div className={styles.overlay} onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className={styles.box} role="dialog" aria-modal="true" aria-labelledby="update-title"
        onPointerEnter={e => { if (e.pointerType === 'mouse') setHeld(true); }} onPointerLeave={() => setHeld(false)}
        onKeyDown={e => { if (e.key === 'ArrowRight') go(at + 1); else if (e.key === 'ArrowLeft') go(at - 1); }}>
        <header className={styles.head}>
          <h2 id="update-title" className={styles.title}>{UPDATE.title}</h2>
          <button type="button" className={styles.skip} onClick={close}>Skip</button>
        </header>
        <div ref={track} className={styles.track} role="group" aria-roledescription="carousel" aria-label="Updates" tabIndex={-1}
          onPointerDown={() => setOwn(true)} onWheel={() => setOwn(true)}
          onScroll={e => { const el = e.currentTarget; if (el.clientWidth) setAt(Math.round(el.scrollLeft / el.clientWidth)); }}>
          {UPDATE.items.map((item, i) => <section key={item.name} className={styles.slide} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${last + 1}`} data-active={i === at || undefined}>
            <UpdateScene scene={item.scene} />
            <h3>{item.name}</h3>
            <p>{item.body}</p>
          </section>)}
        </div>
        <div className={styles.foot}>
          <div className={styles.dots}>
            {UPDATE.items.map((item, i) => <button key={item.name} type="button" aria-label={`Go to ${item.name}`} aria-current={i === at || undefined} onClick={() => go(i)}><i /></button>)}
          </div>
          {at < last
            ? <button ref={button} type="button" className={styles.primary} onClick={() => go(at + 1)}>Next</button>
            : <button type="button" className={styles.primary} autoFocus onClick={close}>Got it</button>}
        </div>
      </div>
    </div>
  );
}
